import express, { Router } from "express";
import { z } from "zod";
import { getConfig } from "../config/env";
import { authenticateInternal } from "../middleware/authenticate";
import { validateRequest } from "../middleware/validateRequest";
import { memoryStore } from "../repositories/memory.store";
import { findJobById, updateJob } from "../repositories/job.repository";
import { findVideoById } from "../repositories/video.repository";
import { processAnalysisAndSynthesize, recordJobProgress } from "../services/pipeline.service";
import { advanceJobTranscription } from "../services/transcribe.service";
import { NotFoundError } from "../utils/errors";
import { sendSuccess } from "../utils/response";
import { buildProcessedPrefix } from "../utils/sanitize";
import { videoAnalysisInputSchema } from "../validators/contracts.validator";

const router = Router();

const progressSchema = z.object({
  jobId: z.string().min(1),
  status: z.enum([
    "pending_upload",
    "uploaded",
    "queued",
    "processing",
    "transcribing",
    "analyzing",
    "synthesizing",
    "completed",
    "failed",
  ]),
  currentStage: z.enum([
    "queued",
    "downloading",
    "extracting_media",
    "transcribing",
    "awaiting_ai_analysis",
    "validating_descriptions",
    "synthesizing_audio",
    "completed",
    "failed",
  ]),
  progressPercent: z.number().min(0).max(100),
  errorCode: z.string().optional(),
  errorMessage: z.string().optional(),
  duration: z.number().min(0).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  thumbnailObjectKey: z.string().optional(),
  audioObjectKey: z.string().optional(),
  transcriptObjectKey: z.string().optional(),
  manifestObjectKey: z.string().optional(),
});

// Service-to-service callbacks from ECS video-worker / Step Functions
router.post(
  "/pipeline/progress",
  authenticateInternal,
  validateRequest({ body: progressSchema }),
  async (req, res) => {
    await recordJobProgress(req.body);
    sendSuccess(res, { recorded: true }, "Job progress updated");
  }
);

const transcriptionSchema = z.object({
  jobId: z.string().min(1).max(100),
  audioObjectKey: z.string().min(1).max(1024).optional(),
});

// Worker drives transcription through the backend: start once, then poll until COMPLETED/FAILED.
router.post(
  "/pipeline/transcription",
  authenticateInternal,
  validateRequest({ body: transcriptionSchema }),
  async (req, res) => {
    const job = await findJobById(req.body.jobId);
    if (!job) throw new NotFoundError("Job not found");
    const video = await findVideoById(job.videoId);
    if (!video) throw new NotFoundError("Video not found");
    const expectedPrefix = `${buildProcessedPrefix(getConfig().environment, job.userId, job.videoId)}/`;
    if (req.body.audioObjectKey && !req.body.audioObjectKey.startsWith(expectedPrefix)) {
      throw new NotFoundError("Audio object does not belong to this job");
    }
    const result = await advanceJobTranscription({
      job,
      language: video.language,
      audioObjectKey: req.body.audioObjectKey,
    });
    if (result.transcribeJobName && result.transcribeJobName !== job.transcribeJobName) {
      await updateJob(job.jobId, { transcribeJobName: result.transcribeJobName });
    }
    if (result.status === "COMPLETED" && result.transcriptObjectKey) {
      await recordJobProgress({
        jobId: job.jobId,
        status: "transcribing",
        currentStage: "transcribing",
        progressPercent: 55,
        transcriptObjectKey: result.transcriptObjectKey,
      });
    }
    sendSuccess(res, result, "Transcription state");
  }
);

router.post(
  "/pipeline/analyze-and-synthesize",
  authenticateInternal,
  validateRequest({ body: videoAnalysisInputSchema }),
  async (req, res) => {
    const result = await processAnalysisAndSynthesize({
      jobId: req.body.jobId,
      videoId: req.body.videoId,
      manifest: req.body,
    });
    sendSuccess(res, result, "Analysis validated and Polly audio synthesized");
  }
);

// Local mock-S3 endpoints ONLY enabled when USE_MOCK_AWS=true outside production
router.put(
  "/mock-upload/:objectKey",
  express.raw({ type: "*/*", limit: "50mb" }),
  (req, res) => {
    const config = getConfig();
    if (!config.useMockAws || config.nodeEnv === "production") {
      throw new NotFoundError("Mock upload endpoint is disabled");
    }
    const key = decodeURIComponent(String(req.params.objectKey));
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    memoryStore.s3Objects.set(key, {
      body,
      contentType: req.header("content-type") ?? "video/mp4",
      size: body.length || 1,
    });
    res.setHeader("ETag", '"mock-etag-1"');
    res.status(200).send();
  }
);

router.get("/mock-object/:objectKey", (req, res) => {
  const config = getConfig();
  if (!config.useMockAws || config.nodeEnv === "production") {
    throw new NotFoundError("Mock object endpoint is disabled");
  }
  const key = decodeURIComponent(String(req.params.objectKey));
  const obj = memoryStore.s3Objects.get(key);
  if (!obj) {
    throw new NotFoundError("Mock object not found");
  }
  res.setHeader("Content-Type", obj.contentType);
  res.setHeader("Accept-Ranges", "bytes");
  res.status(200).send(obj.body);
});

export default router;
