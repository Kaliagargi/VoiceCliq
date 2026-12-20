import { randomUUID } from "node:crypto";
import { getConfig } from "../config/env";
import { assertOwnership } from "../middleware/authorize";
import {
  deleteDescriptionsByVideoId,
  listDescriptionsByVideoId,
} from "../repositories/description.repository";
import { deleteConversation, listConversationsByUser } from "../repositories/conversation.repository";
import { createJob, deleteJobsByVideoId, findJobById, findJobsByVideoId, updateJob } from "../repositories/job.repository";
import {
  createVideo,
  deleteVideoRecord,
  findVideoById,
  listVideosByUser,
  updateVideo,
} from "../repositories/video.repository";
import type { AuthenticatedUser, ProcessingJobRecord, VideoRecord, VideoStatus } from "../types/domain";
import { BadRequestError, NotFoundError } from "../utils/errors";
import { buildProcessedPrefix, sanitizeFilename } from "../utils/sanitize";
import { dispatchProcessingJob } from "./orchestration.service";
import { runMockPipeline } from "./pipeline.service";
import {
  abortMultipartUpload,
  completeMultipartUpload,
  deleteObject,
  deletePrefix,
  generateDownloadUrl,
  generateMultipartPartUrl,
  generateUploadUrl,
  initiateMultipartUpload,
  verifyObjectExists,
} from "./s3.service";
import { getStoredTranscript } from "./transcribe.service";

export async function createVideoUploadUrl(
  actor: AuthenticatedUser,
  input: {
    filename: string;
    contentType: string;
    fileSize: number;
    title?: string;
    description?: string;
    topic?: string;
    language?: string;
  }
) {
  const safeName = sanitizeFilename(input.filename);
  const generated = await generateUploadUrl({
    userId: actor.userId,
    filename: safeName,
    contentType: input.contentType,
    fileSize: input.fileSize,
  });

  const now = new Date().toISOString();
  const title = input.title?.trim() || safeName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");

  const video: VideoRecord = {
    videoId: generated.videoId,
    userId: actor.userId,
    title,
    description: input.description ?? "",
    topic: input.topic,
    language: input.language ?? "en-US",
    originalObjectKey: generated.objectKey,
    duration: 0,
    fileSize: input.fileSize,
    contentType: input.contentType,
    status: "pending_upload",
    descriptionCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  await createVideo(video);

  return {
    videoId: generated.videoId,
    objectKey: generated.objectKey,
    uploadUrl: generated.uploadUrl,
    expiresIn: generated.expiresIn,
    video,
  };
}

export async function startMultipartVideoUpload(
  actor: AuthenticatedUser,
  input: {
    filename: string;
    contentType: string;
    fileSize: number;
    title?: string;
    description?: string;
    topic?: string;
    language?: string;
  }
) {
  const safeName = sanitizeFilename(input.filename);
  const init = await initiateMultipartUpload({
    userId: actor.userId,
    filename: safeName,
    contentType: input.contentType,
    fileSize: input.fileSize,
  });

  const now = new Date().toISOString();
  const title = input.title?.trim() || safeName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");

  await createVideo({
    videoId: init.videoId,
    userId: actor.userId,
    title,
    description: input.description ?? "",
    topic: input.topic,
    language: input.language ?? "en-US",
    originalObjectKey: init.objectKey,
    duration: 0,
    fileSize: input.fileSize,
    contentType: input.contentType,
    status: "pending_upload",
    descriptionCount: 0,
    createdAt: now,
    updatedAt: now,
  });

  return init;
}

export async function getMultipartPartUrl(
  actor: AuthenticatedUser,
  videoId: string,
  uploadId: string,
  partNumber: number
) {
  const video = await getOwnedVideo(actor, videoId);
  return generateMultipartPartUrl({
    objectKey: video.originalObjectKey,
    uploadId,
    partNumber,
  });
}

export async function finishMultipartUpload(
  actor: AuthenticatedUser,
  videoId: string,
  input: {
    uploadId: string;
    parts: Array<{ partNumber: number; etag: string }>;
    title?: string;
    description?: string;
    topic?: string;
    language?: string;
  }
) {
  const video = await getOwnedVideo(actor, videoId);
  await completeMultipartUpload({
    objectKey: video.originalObjectKey,
    uploadId: input.uploadId,
    parts: input.parts,
  });
  return completeVideoUpload(actor, videoId, {
    title: input.title,
    description: input.description,
    topic: input.topic,
    language: input.language,
  });
}

export async function cancelMultipartUpload(
  actor: AuthenticatedUser,
  videoId: string,
  uploadId: string
) {
  const video = await getOwnedVideo(actor, videoId);
  await abortMultipartUpload({ objectKey: video.originalObjectKey, uploadId });
  await deleteVideoRecord(video.userId, video.videoId);
}

export async function completeVideoUpload(
  actor: AuthenticatedUser,
  videoId: string,
  metadata: { title?: string; description?: string; topic?: string; language?: string } = {}
) {
  const video = await getOwnedVideo(actor, videoId);

  // Duplicate completion requests (double click, network retry) must not start a second job.
  if (video.processingJobId && video.status !== "pending_upload") {
    const existingJob = await findJobById(video.processingJobId);
    if (existingJob) return { video, job: existingJob };
  }

  const verification = await verifyObjectExists(video.originalObjectKey);
  if (!verification.exists) {
    throw new BadRequestError(
      "Uploaded video object not found in storage. Please retry uploading.",
      undefined,
      "UPLOAD_OBJECT_MISSING"
    );
  }
  if (verification.contentLength && verification.contentLength > getConfig().maxUploadSizeBytes) {
    throw new BadRequestError(
      "Uploaded video exceeds the maximum allowed size.",
      { maxBytes: getConfig().maxUploadSizeBytes, actualBytes: verification.contentLength },
      "UPLOAD_TOO_LARGE"
    );
  }

  const jobId = `job_${randomUUID().replace(/-/g, "")}`;
  const now = new Date().toISOString();
  const idempotencyKey = `${video.videoId}-${jobId}`;

  const job: ProcessingJobRecord = {
    jobId,
    videoId: video.videoId,
    userId: video.userId,
    status: "queued",
    currentStage: "queued",
    progressPercent: 10,
    idempotencyKey,
    retryCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  await createJob(job);

  const updatedVideo = await updateVideo(video.userId, video.videoId, {
    status: "queued",
    processingJobId: jobId,
    ...(verification.contentLength ? { fileSize: verification.contentLength } : {}),
    ...(metadata.title ? { title: metadata.title } : {}),
    ...(metadata.description !== undefined ? { description: metadata.description } : {}),
    ...(metadata.topic !== undefined ? { topic: metadata.topic } : {}),
    ...(metadata.language ? { language: metadata.language } : {}),
  });

  const dispatch = await dispatchProcessingJob({
    jobId,
    videoId: video.videoId,
    userId: video.userId,
    originalObjectKey: video.originalObjectKey,
    language: metadata.language ?? video.language,
    topic: metadata.topic ?? video.topic,
    idempotencyKey,
    attempt: 1,
  });

  if (dispatch.executionArn) {
    await updateJob(jobId, { executionArn: dispatch.executionArn });
    job.executionArn = dispatch.executionArn;
  }

  // In mock AWS mode only, simulate async processing completion using contract fixtures
  if (getConfig().useMockAws && getConfig().nodeEnv !== "test") {
    setTimeout(() => {
      void runMockPipeline(jobId, video.videoId, video.userId);
    }, 600);
  }

  return { video: updatedVideo ?? video, job };
}

export async function registerExistingVideo(
  actor: AuthenticatedUser,
  input: {
    title: string;
    description?: string;
    topic?: string;
    language: string;
    originalObjectKey: string;
    contentType: string;
    fileSize: number;
    duration?: number;
  }
) {
  const expectedPrefix = `uploads/${getConfig().environment}/${actor.userId}/`;
  if (!input.originalObjectKey.startsWith(expectedPrefix)) {
    throw new BadRequestError("Object key does not belong to authenticated user namespace");
  }
  const now = new Date().toISOString();
  const video: VideoRecord = {
    videoId: `vid_${randomUUID().replace(/-/g, "")}`,
    userId: actor.userId,
    title: input.title,
    description: input.description ?? "",
    topic: input.topic,
    language: input.language,
    originalObjectKey: input.originalObjectKey,
    duration: input.duration ?? 0,
    fileSize: input.fileSize,
    contentType: input.contentType,
    status: "uploaded",
    descriptionCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  await createVideo(video);
  return video;
}

export async function getOwnedVideo(actor: AuthenticatedUser, videoId: string): Promise<VideoRecord> {
  const video = await findVideoById(videoId);
  if (!video) throw new NotFoundError("Video not found", "VIDEO_NOT_FOUND");
  assertOwnership(video.userId, actor);
  return video;
}

export async function getVideoWithUrls(actor: AuthenticatedUser, videoId: string) {
  const video = await getOwnedVideo(actor, videoId);
  const [playbackUrl, thumbnailUrl, latestJobs] = await Promise.all([
    video.status !== "pending_upload" ? generateDownloadUrl(video.originalObjectKey) : Promise.resolve(undefined),
    video.thumbnailObjectKey ? generateDownloadUrl(video.thumbnailObjectKey) : Promise.resolve(undefined),
    findJobsByVideoId(video.videoId),
  ]);

  return {
    ...video,
    playbackUrl,
    thumbnailUrl,
    latestJob: latestJobs[0] ?? null,
  };
}

export async function listUserVideos(
  actor: AuthenticatedUser,
  query: {
    search?: string;
    status?: VideoStatus | "all";
    sortBy?: "createdAt" | "title" | "duration";
    sortOrder?: "asc" | "desc";
    limit?: number;
    cursor?: string;
  }
) {
  const { items, nextCursor } = await listVideosByUser(actor.userId, {
    limit: query.limit ?? 50,
    cursor: query.cursor,
  });

  let filtered = items;
  if (query.status && query.status !== "all") {
    filtered = filtered.filter((v) => v.status === query.status);
  }
  if (query.search) {
    const needle = query.search.toLowerCase();
    filtered = filtered.filter(
      (v) =>
        v.title.toLowerCase().includes(needle) ||
        v.description.toLowerCase().includes(needle) ||
        (v.topic?.toLowerCase().includes(needle) ?? false)
    );
  }

  const sortBy = query.sortBy ?? "createdAt";
  const dir = query.sortOrder === "asc" ? 1 : -1;
  filtered.sort((a, b) => {
    if (sortBy === "title") return a.title.localeCompare(b.title) * dir;
    if (sortBy === "duration") return (a.duration - b.duration) * dir;
    return a.createdAt.localeCompare(b.createdAt) * dir;
  });

  const enriched = await Promise.all(
    filtered.map(async (video) => ({
      ...video,
      thumbnailUrl: video.thumbnailObjectKey
        ? await generateDownloadUrl(video.thumbnailObjectKey).catch(() => undefined)
        : undefined,
    }))
  );

  // Calculate real analytics strictly from stored records
  const totalVideos = items.length;
  const completedVideos = items.filter((v) => v.status === "completed").length;
  const failedVideos = items.filter((v) => v.status === "failed").length;
  const processingStatuses: VideoStatus[] = [
    "uploaded",
    "queued",
    "processing",
    "transcribing",
    "analyzing",
    "synthesizing",
  ];
  const processingVideos = items.filter((v) => processingStatuses.includes(v.status)).length;
  const totalDurationSeconds = items.reduce((sum, v) => sum + (v.duration || 0), 0);
  const totalDescriptions = items.reduce((sum, v) => sum + (v.descriptionCount || 0), 0);

  return {
    videos: enriched,
    nextCursor,
    analytics: {
      totalVideos,
      completedVideos,
      processingVideos,
      failedVideos,
      pendingUploadVideos: items.filter((v) => v.status === "pending_upload").length,
      totalDurationSeconds,
      totalDescriptions,
    },
  };
}

export async function getVideoStatus(actor: AuthenticatedUser, videoId: string) {
  const video = await getOwnedVideo(actor, videoId);
  const job = video.processingJobId ? await findJobById(video.processingJobId) : null;
  return {
    videoId: video.videoId,
    status: video.status,
    job,
    updatedAt: video.updatedAt,
  };
}

export async function getVideoDescriptions(actor: AuthenticatedUser, videoId: string) {
  const video = await getOwnedVideo(actor, videoId);
  const descriptions = await listDescriptionsByVideoId(video.videoId, { includeRejected: false });

  const enriched = await Promise.all(
    descriptions.map(async (d) => ({
      ...d,
      audioUrl:
        d.audioObjectKey && d.audioStatus === "ready"
          ? await generateDownloadUrl(d.audioObjectKey).catch(() => undefined)
          : undefined,
    }))
  );

  return {
    videoId: video.videoId,
    descriptions: enriched,
    count: enriched.length,
  };
}

export async function getVideoTranscript(actor: AuthenticatedUser, videoId: string) {
  const video = await getOwnedVideo(actor, videoId);
  if (!video.transcriptObjectKey) {
    return { videoId: video.videoId, available: false, transcript: null };
  }
  const transcript = await getStoredTranscript(video.transcriptObjectKey);
  return {
    videoId: video.videoId,
    available: Boolean(transcript),
    transcript,
  };
}

export async function removeVideo(actor: AuthenticatedUser, videoId: string) {
  const video = await getOwnedVideo(actor, videoId);
  const config = getConfig();
  const processedPrefix = buildProcessedPrefix(config.environment, video.userId, video.videoId);

  // Tutor conversations about this video and raw Transcribe output are derived data too.
  const conversations = (
    await listConversationsByUser(video.userId, { videoId: video.videoId, limit: 100 }).catch(() => ({ items: [] }))
  ).items;
  const rawTranscripts = `${config.transcribeOutputPrefix}/${config.environment}/${video.userId}/${video.videoId}/`;

  await Promise.allSettled([
    deleteObject(video.originalObjectKey),
    deletePrefix(processedPrefix),
    deletePrefix(rawTranscripts),
    deleteDescriptionsByVideoId(video.videoId),
    deleteJobsByVideoId(video.videoId),
    ...conversations.map((c) => deleteConversation(video.userId, c.conversationId)),
  ]);

  await deleteVideoRecord(video.userId, video.videoId);
}
