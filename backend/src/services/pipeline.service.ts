import { getConfig } from "../config/env";
import { saveDescriptions } from "../repositories/description.repository";
import { findJobById, updateJob } from "../repositories/job.repository";
import { findUserById } from "../repositories/user.repository";
import { findVideoById, updateVideo } from "../repositories/video.repository";
import type { AudioDescriptionRecord, JobStage, VideoStatus } from "../types/domain";
import { AppError, NotFoundError } from "../utils/errors";
import { logger } from "../utils/logger";
import { requestVideoAnalysis } from "./ai-client.service";
import { synthesizeBatchDescriptions } from "./polly.service";
import { fetchAndNormalizeTranscript } from "./transcribe.service";
import type { VideoAnalysisInputContract } from "../validators/contracts.validator";

export async function recordJobProgress(params: {
  jobId: string;
  status: VideoStatus;
  currentStage: JobStage;
  progressPercent: number;
  errorCode?: string;
  errorMessage?: string;
  duration?: number;
  width?: number;
  height?: number;
  thumbnailObjectKey?: string;
  audioObjectKey?: string;
  transcriptObjectKey?: string;
  manifestObjectKey?: string;
}): Promise<void> {
  const job = await findJobById(params.jobId);
  if (!job) throw new NotFoundError(`Job ${params.jobId} not found`);

  const now = new Date().toISOString();
  await updateJob(params.jobId, {
    status: params.status,
    currentStage: params.currentStage,
    progressPercent: params.progressPercent,
    ...(params.status === "processing" && !job.startedAt ? { startedAt: now } : {}),
    ...(params.status === "completed" || params.status === "failed" ? { completedAt: now } : {}),
    ...(params.errorCode ? { errorCode: params.errorCode } : {}),
    ...(params.errorMessage ? { errorMessage: params.errorMessage } : {}),
  });

  await updateVideo(job.userId, job.videoId, {
    status: params.status,
    ...(params.duration !== undefined ? { duration: params.duration } : {}),
    ...(params.width !== undefined ? { width: params.width } : {}),
    ...(params.height !== undefined ? { height: params.height } : {}),
    ...(params.thumbnailObjectKey ? { thumbnailObjectKey: params.thumbnailObjectKey } : {}),
    ...(params.audioObjectKey ? { audioObjectKey: params.audioObjectKey } : {}),
    ...(params.transcriptObjectKey ? { transcriptObjectKey: params.transcriptObjectKey } : {}),
    ...(params.manifestObjectKey ? { manifestObjectKey: params.manifestObjectKey } : {}),
  });
}

/**
 * Validates AI service output (or mock fixture when USE_MOCK_AI=true), persists
 * descriptions in DynamoDB, and runs Amazon Polly TTS only on accepted items.
 */
export async function processAnalysisAndSynthesize(params: {
  jobId: string;
  videoId: string;
  manifest: VideoAnalysisInputContract;
}): Promise<{ descriptionCount: number; synthesizedCount: number }> {
  const video = await findVideoById(params.videoId);
  if (!video) throw new NotFoundError(`Video ${params.videoId} not found`);

  const job = await findJobById(params.jobId);
  if (!job || job.videoId !== params.videoId) {
    throw new NotFoundError(`Job ${params.jobId} not found for video ${params.videoId}`);
  }
  if (job.status === "completed") {
    // Duplicate callback (worker retry, Step Functions retry): never analyse or pay twice.
    logger.info("Analysis already completed; ignoring duplicate request", { jobId: params.jobId });
    return { descriptionCount: video.descriptionCount, synthesizedCount: 0 };
  }

  // The storage reference always comes from the owned video record, never from the caller.
  const manifest: VideoAnalysisInputContract = {
    ...params.manifest,
    jobId: params.jobId,
    videoId: params.videoId,
    source: {
      objectKey: video.originalObjectKey,
      contentType: toAnalysisContentType(video.contentType),
    },
  };

  const user = await findUserById(video.userId);
  const voiceId = user?.preferences.voiceId ?? getConfig().pollyDefaultVoice;
  const speechRate = user?.preferences.speechRate ?? 1.0;

  try {
    await recordJobProgress({
      jobId: params.jobId,
      status: "analyzing",
      currentStage: "awaiting_ai_analysis",
      progressPercent: 60,
    });

    const aiOutput = await requestVideoAnalysis(manifest);
    const provider = aiOutput.provider ?? {
      name: getConfig().useMockAi ? "fixture" : "unknown",
      model: "unspecified",
      review: getConfig().useMockAi ? ("fixture" as const) : ("automatic" as const),
    };

    await recordJobProgress({
      jobId: params.jobId,
      status: "analyzing",
      currentStage: "validating_descriptions",
      progressPercent: 72,
    });

    const now = new Date().toISOString();
    const rawDescriptions: AudioDescriptionRecord[] = aiOutput.descriptions.map((d) => ({
      descriptionId: d.id,
      videoId: params.videoId,
      userId: video.userId,
      timestamp: d.timestamp,
      endTimestamp: d.endTimestamp,
      description: d.description,
      visualType: d.visualType,
      confidence: d.confidence,
      importance: d.importance,
      requiresDescription: d.requiresDescription,
      reason: d.reason,
      evidence: d.evidence,
      playbackPolicy: d.playbackPolicy ?? "pause_video",
      reviewState: d.reviewState ?? provider.review,
      audioStatus: d.requiresDescription ? "pending" : "skipped",
      createdAt: now,
    }));

    await recordJobProgress({
      jobId: params.jobId,
      status: "synthesizing",
      currentStage: "synthesizing_audio",
      progressPercent: 85,
    });

    const withAudio = await synthesizeBatchDescriptions({
      userId: video.userId,
      videoId: params.videoId,
      descriptions: rawDescriptions,
      voiceId,
      speechRate,
    });

    await saveDescriptions(params.videoId, withAudio);

    const acceptedCount = withAudio.filter((d) => d.requiresDescription).length;
    const synthesizedCount = withAudio.filter((d) => d.audioStatus === "ready").length;

    await updateVideo(video.userId, video.videoId, {
      status: "completed",
      descriptionCount: acceptedCount,
      transcriptObjectKey: manifest.transcriptObjectKey,
      analysisProvider: provider,
    });

    await updateJob(params.jobId, {
      status: "completed",
      currentStage: "completed",
      progressPercent: 100,
      completedAt: new Date().toISOString(),
    });

    logger.info("Pipeline completed", {
      jobId: params.jobId,
      videoId: params.videoId,
      acceptedCount,
      synthesizedCount,
    });

    return { descriptionCount: acceptedCount, synthesizedCount };
  } catch (error) {
    // Only user-safe text reaches the job record: the AI service sends user-safe messages and
    // codes; anything else is replaced by a generic message (details stay in the server log).
    const details = (error as { details?: { upstreamCode?: string } }).details;
    const known = error instanceof AppError && (details?.upstreamCode || error.code !== "AI_SERVICE_HTTP_ERROR");
    const message = known ? (error as Error).message : "Video processing failed. Please retry.";
    logger.error("Analysis failed", {
      jobId: params.jobId,
      error: error instanceof Error ? error.message : String(error),
    });
    await recordJobProgress({
      jobId: params.jobId,
      status: "failed",
      currentStage: "failed",
      progressPercent: 0,
      errorCode: details?.upstreamCode ?? (error instanceof AppError ? error.code : "PIPELINE_ERROR"),
      errorMessage: message,
    });
    throw error;
  }
}

/**
 * In local mock mode (USE_MOCK_AWS=true), advances a newly uploaded video through
 * the pipeline stages using static contract fixtures so developers can test the
 * full UI player, timeline, transcript, and audio sync workflow end-to-end.
 */
export async function runMockPipeline(jobId: string, videoId: string, userId: string): Promise<void> {
  const config = getConfig();
  if (!config.useMockAws) return;

  try {
    await recordJobProgress({
      jobId,
      status: "transcribing",
      currentStage: "transcribing",
      progressPercent: 35,
    });

    const video = await findVideoById(videoId);
    if (!video) return;

    const transcriptResult = await fetchAndNormalizeTranscript({
      videoId,
      userId,
      transcribeJobName: `mock-${jobId}`,
      rawOutputKey: `transcribe-raw/${config.environment}/${userId}/${videoId}/mock.json`,
      language: video.language,
    });

    if (transcriptResult.status !== "COMPLETED" || !transcriptResult.transcriptObjectKey) {
      throw new Error("Mock transcription failed");
    }

    await processAnalysisAndSynthesize({
      jobId,
      videoId,
      manifest: {
        schemaVersion: "1.1",
        jobId,
        videoId,
        source: { objectKey: video.originalObjectKey, contentType: toAnalysisContentType(video.contentType) },
        duration: video.duration || 120,
        language: video.language,
        topic: video.topic,
        transcriptObjectKey: transcriptResult.transcriptObjectKey,
        frames: [
          {
            timestamp: 12.5,
            objectKey: `processed/${config.environment}/${userId}/${videoId}/frames/frame_0001_12500.jpg`,
            frameIndex: 0,
          },
          {
            timestamp: 45.5,
            objectKey: `processed/${config.environment}/${userId}/${videoId}/frames/frame_0002_45500.jpg`,
            frameIndex: 1,
          },
        ],
        analysisConfig: {
          detectVisualGaps: true,
          generateDescriptions: true,
          confidenceThreshold: 0.75,
          verbosity: "standard",
        },
      },
    });
  } catch (error) {
    logger.warn("Mock pipeline background execution failed", {
      jobId,
      videoId,
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

function toAnalysisContentType(contentType: string): "video/mp4" | "video/webm" | "video/quicktime" {
  if (contentType === "video/webm" || contentType === "video/quicktime") return contentType;
  return "video/mp4";
}
