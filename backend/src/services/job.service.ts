import { assertOwnership } from "../middleware/authorize";
import { findJobById, updateJob } from "../repositories/job.repository";
import { findVideoById, updateVideo } from "../repositories/video.repository";
import type { AuthenticatedUser } from "../types/domain";
import { BadRequestError, NotFoundError } from "../utils/errors";
import { getConfig } from "../config/env";
import { dispatchProcessingJob } from "./orchestration.service";
import { runMockPipeline } from "./pipeline.service";

export async function getOwnedJob(actor: AuthenticatedUser, jobId: string) {
  const job = await findJobById(jobId);
  if (!job) throw new NotFoundError("Processing job not found", "JOB_NOT_FOUND");
  assertOwnership(job.userId, actor);
  return job;
}

export async function retryJob(actor: AuthenticatedUser, jobId: string) {
  const job = await getOwnedJob(actor, jobId);
  if (job.status !== "failed") {
    throw new BadRequestError("Only failed processing jobs can be retried", undefined, "JOB_NOT_RETRYABLE");
  }
  if (job.retryCount >= 5) {
    throw new BadRequestError("Maximum retry attempts reached for this job", undefined, "MAX_RETRIES_EXCEEDED");
  }

  const video = await findVideoById(job.videoId);
  if (!video) throw new NotFoundError("Associated video not found");

  const nextRetry = job.retryCount + 1;
  const idempotencyKey = `${video.videoId}-${job.jobId}-r${nextRetry}`;

  const dispatch = await dispatchProcessingJob({
    jobId: job.jobId,
    videoId: video.videoId,
    userId: video.userId,
    originalObjectKey: video.originalObjectKey,
    language: video.language,
    topic: video.topic,
    idempotencyKey,
    attempt: nextRetry + 1,
  });

  const updated = await updateJob(job.jobId, {
    status: "queued",
    currentStage: "queued",
    progressPercent: 10,
    retryCount: nextRetry,
    errorCode: "",
    errorMessage: "",
    // A failed transcription cannot be polled back to life; the next attempt starts a new one.
    ...(job.errorCode === "TRANSCRIPTION_FAILED" ? { transcribeJobName: "" } : {}),
    ...(dispatch.executionArn ? { executionArn: dispatch.executionArn } : {}),
  });
  await updateVideo(video.userId, video.videoId, { status: "queued" });

  if (getConfig().useMockAws && getConfig().nodeEnv !== "test") {
    setTimeout(() => void runMockPipeline(job.jobId, video.videoId, video.userId), 600);
  }

  return updated;
}
