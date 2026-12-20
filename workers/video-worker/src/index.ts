import path from "node:path";
import { DeleteMessageCommand, ReceiveMessageCommand, SQSClient } from "@aws-sdk/client-sqs";
import { getWorkerConfig } from "./config/env";
import { extractAudioForTranscribe } from "./processors/audio.processor";
import { extractRepresentativeFrames } from "./processors/frame.processor";
import { buildManifest } from "./processors/manifest.processor";
import { probeVideo } from "./processors/probe.processor";
import { generateThumbnail } from "./processors/thumbnail.processor";
import { callInternal, reportProgress } from "./services/callback.service";
import { downloadObjectToFile, uploadFileToS3, uploadJsonToS3 } from "./services/s3.service";
import type { ProcessingJobMessage } from "./types/manifest";
import { workerLogger } from "./utils/logger";
import { withTempDir } from "./utils/tempDir";

/** Failures that retrying cannot fix (too long, unreadable); the job is marked failed with this code. */
export class PermanentJobError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "PermanentJobError";
  }
}

export async function waitForTranscript(
  jobId: string,
  audioObjectKey: string | undefined,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))
): Promise<string> {
  const config = getWorkerConfig();
  const deadline = Date.now() + config.transcriptionTimeoutSeconds * 1000;
  for (;;) {
    const state = await callInternal<{
      status: "IN_PROGRESS" | "COMPLETED" | "FAILED";
      transcriptObjectKey?: string;
      errorMessage?: string;
    }>("/pipeline/transcription", { jobId, ...(audioObjectKey ? { audioObjectKey } : {}) });
    if (state.status === "COMPLETED" && state.transcriptObjectKey) return state.transcriptObjectKey;
    if (state.status === "FAILED") {
      throw new PermanentJobError("TRANSCRIPTION_FAILED", state.errorMessage ?? "Transcription failed");
    }
    if (Date.now() > deadline) throw new Error("Transcription did not finish in time");
    await sleep(config.transcriptionPollSeconds * 1000);
  }
}

export async function processVideoJob(job: ProcessingJobMessage): Promise<string> {
  const config = getWorkerConfig();
  const processedPrefix = `processed/${config.environment}/${job.userId}/${job.videoId}`;
  const manifestObjectKey = `${processedPrefix}/manifest.json`;

  workerLogger.info("Starting video processing job", { jobId: job.jobId, videoId: job.videoId });

  return withTempDir(config.tempBaseDir, job.videoId, async (workDir) => {
    try {
      await reportProgress({
        jobId: job.jobId,
        status: "processing",
        currentStage: "downloading",
        progressPercent: 15,
      });

      const ext = path.extname(job.originalObjectKey) || ".mp4";
      const localVideoPath = path.join(workDir, `original${ext}`);
      await downloadObjectToFile(job.originalObjectKey, localVideoPath);

      const probe = await probeVideo(localVideoPath);
      if (probe.duration > config.maxVideoDurationSeconds) {
        throw new PermanentJobError(
          "VIDEO_TOO_LONG",
          `Video is ${Math.round(probe.duration)} s; the limit is ${config.maxVideoDurationSeconds} s.`
        );
      }
      workerLogger.info("FFprobe metadata extracted", {
        jobId: job.jobId,
        duration: probe.duration,
        resolution: `${probe.width}x${probe.height}`,
        hasAudio: probe.hasAudio,
      });

      await reportProgress({
        jobId: job.jobId,
        status: "processing",
        currentStage: "extracting_media",
        progressPercent: 25,
        duration: probe.duration,
        width: probe.width,
        height: probe.height,
      });

      // Extract audio (null gracefully if video has no audio track)
      const audioLocalPath = await extractAudioForTranscribe(localVideoPath, workDir, probe.hasAudio);
      let audioObjectKey: string | undefined;
      if (audioLocalPath) {
        audioObjectKey = `${processedPrefix}/audio/extracted.wav`;
        await uploadFileToS3(audioLocalPath, audioObjectKey, "audio/wav");
      }

      // Generate thumbnail
      const thumbLocalPath = await generateThumbnail(localVideoPath, workDir, probe.duration);
      const thumbnailObjectKey = `${processedPrefix}/thumbnail.jpg`;
      await uploadFileToS3(thumbLocalPath, thumbnailObjectKey, "image/jpeg");

      // Extract deduplicated representative frames
      const framesDir = path.join(workDir, "frames");
      const { mkdir } = await import("node:fs/promises");
      await mkdir(framesDir, { recursive: true });
      const { frames, extractedCount, deduplicatedCount } = await extractRepresentativeFrames({
        inputVideoPath: localVideoPath,
        outputDir: framesDir,
        duration: probe.duration,
      });

      for (const frame of frames) {
        const tsMs = Math.round(frame.timestamp * 1000);
        const key = `${processedPrefix}/frames/frame_${String(frame.frameIndex).padStart(4, "0")}_${tsMs}.jpg`;
        await uploadFileToS3(frame.localPath, key, "image/jpeg");
        frame.objectKey = key;
      }

      await reportProgress({
        jobId: job.jobId,
        status: "transcribing",
        currentStage: "transcribing",
        progressPercent: 45,
        duration: probe.duration,
        width: probe.width,
        height: probe.height,
        thumbnailObjectKey,
        audioObjectKey,
      });

      const transcriptObjectKey = await waitForTranscript(job.jobId, audioObjectKey);

      const manifest = buildManifest({
        job,
        probe,
        transcriptObjectKey,
        frames,
        audioObjectKey,
        thumbnailObjectKey,
        extractedCount,
        deduplicatedCount,
      });
      await uploadJsonToS3(manifestObjectKey, manifest);

      workerLogger.info("Media extraction and transcription completed; requesting AI analysis", {
        jobId: job.jobId,
        videoId: job.videoId,
        framesUploaded: frames.length,
        deduplicatedCount,
        manifestObjectKey,
      });

      // The backend calls the AI service, validates the contract, synthesises speech and persists
      // results. It ignores duplicate calls for a completed job, so retries are safe.
      const result = await callInternal<{ descriptionCount: number; synthesizedCount: number }>(
        "/pipeline/analyze-and-synthesize",
        manifest,
        config.analysisTimeoutSeconds
      );
      workerLogger.info("Video processing job completed", { jobId: job.jobId, ...result });

      return manifestObjectKey;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Unknown worker failure";
      workerLogger.error("Video processing job failed", {
        jobId: job.jobId,
        videoId: job.videoId,
        error: errorMessage,
      });
      await reportProgress({
        jobId: job.jobId,
        status: "failed",
        currentStage: "failed",
        progressPercent: 0,
        errorCode: error instanceof PermanentJobError ? error.code : "WORKER_PROCESSING_ERROR",
        errorMessage,
      });
      throw error;
    }
  });
}

async function runSqsLoop(): Promise<void> {
  const config = getWorkerConfig();
  if (!config.sqsQueueUrl) {
    throw new Error("SQS_PROCESSING_QUEUE_URL is required in sqs mode");
  }
  const sqs = new SQSClient({ region: config.awsRegion });
  workerLogger.info("Starting SQS polling loop", { queueUrl: config.sqsQueueUrl });

  while (true) {
    const res = await sqs.send(
      new ReceiveMessageCommand({
        QueueUrl: config.sqsQueueUrl,
        MaxNumberOfMessages: 1,
        WaitTimeSeconds: config.pollWaitSeconds,
        VisibilityTimeout: 900,
      })
    );

    const messages = res.Messages ?? [];
    for (const msg of messages) {
      if (!msg.Body || !msg.ReceiptHandle) continue;
      let job: ProcessingJobMessage;
      try {
        job = JSON.parse(msg.Body) as ProcessingJobMessage;
      } catch {
        workerLogger.error("Discarding malformed queue message");
        await sqs.send(new DeleteMessageCommand({ QueueUrl: config.sqsQueueUrl, ReceiptHandle: msg.ReceiptHandle }));
        continue;
      }
      try {
        await processVideoJob(job);
        await sqs.send(
          new DeleteMessageCommand({
            QueueUrl: config.sqsQueueUrl,
            ReceiptHandle: msg.ReceiptHandle,
          })
        );
      } catch (error) {
        if (error instanceof PermanentJobError) {
          // Retrying cannot help; the job is already marked failed.
          await sqs.send(new DeleteMessageCommand({ QueueUrl: config.sqsQueueUrl, ReceiptHandle: msg.ReceiptHandle }));
        }
        // Otherwise leave the message: visibility timeout + DLQ redrive handle retries.
      }
    }
  }
}

async function main(): Promise<void> {
  const config = getWorkerConfig();
  if (process.env.JOB_PAYLOAD) {
    const job = JSON.parse(process.env.JOB_PAYLOAD) as ProcessingJobMessage;
    await processVideoJob(job);
    return;
  }
  if (config.workerMode === "sqs") {
    await runSqsLoop();
    return;
  }
  workerLogger.warn("No JOB_PAYLOAD provided and WORKER_MODE is not sqs. Exiting.");
}

if (require.main === module) {
  main().catch((err) => {
    workerLogger.error("Fatal worker error", { error: err instanceof Error ? err.message : String(err) });
    process.exit(1);
  });
}
