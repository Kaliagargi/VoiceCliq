import type { Request, Response } from "express";
import {
  cancelMultipartUpload,
  completeVideoUpload,
  createVideoUploadUrl,
  finishMultipartUpload,
  getMultipartPartUrl,
  getVideoDescriptions,
  getVideoStatus,
  getVideoTranscript,
  getVideoWithUrls,
  listUserVideos,
  registerExistingVideo,
  removeVideo,
  startMultipartVideoUpload,
} from "../services/video.service";
import { UnauthorizedError } from "../utils/errors";
import { sendSuccess } from "../utils/response";

function requireUser(req: Request) {
  if (!req.user) throw new UnauthorizedError();
  return req.user;
}

export async function createUploadUrl(req: Request, res: Response): Promise<void> {
  const result = await createVideoUploadUrl(requireUser(req), req.body);
  sendSuccess(res, result, "Presigned upload URL generated", 201);
}

export async function initiateMultipart(req: Request, res: Response): Promise<void> {
  const result = await startMultipartVideoUpload(requireUser(req), req.body);
  sendSuccess(res, result, "Multipart upload initiated", 201);
}

export async function getPartUrl(req: Request, res: Response): Promise<void> {
  const result = await getMultipartPartUrl(
    requireUser(req),
    String(req.params.videoId),
    req.body.uploadId,
    req.body.partNumber
  );
  sendSuccess(res, result, "Multipart part URL generated");
}

export async function completeMultipart(req: Request, res: Response): Promise<void> {
  const result = await finishMultipartUpload(requireUser(req), String(req.params.videoId), req.body);
  sendSuccess(res, result, "Multipart upload completed and job queued");
}

export async function abortMultipart(req: Request, res: Response): Promise<void> {
  await cancelMultipartUpload(requireUser(req), String(req.params.videoId), req.body.uploadId);
  sendSuccess(res, { aborted: true }, "Multipart upload aborted");
}

export async function completeUpload(req: Request, res: Response): Promise<void> {
  const result = await completeVideoUpload(requireUser(req), String(req.params.videoId), req.body ?? {});
  sendSuccess(res, result, "Upload verified and processing job queued");
}

export async function createVideo(req: Request, res: Response): Promise<void> {
  const video = await registerExistingVideo(requireUser(req), req.body);
  sendSuccess(res, { video }, "Video registered successfully", 201);
}

export async function listVideos(req: Request, res: Response): Promise<void> {
  const query = (res.locals.validatedQuery ?? {}) as Parameters<typeof listUserVideos>[1];
  const result = await listUserVideos(requireUser(req), query);
  sendSuccess(res, result, "Videos retrieved successfully");
}

export async function getVideo(req: Request, res: Response): Promise<void> {
  const video = await getVideoWithUrls(requireUser(req), String(req.params.videoId));
  sendSuccess(res, { video }, "Video retrieved successfully");
}

export async function deleteVideo(req: Request, res: Response): Promise<void> {
  await removeVideo(requireUser(req), String(req.params.videoId));
  sendSuccess(res, { deleted: true }, "Video and associated assets deleted");
}

export async function getStatus(req: Request, res: Response): Promise<void> {
  const status = await getVideoStatus(requireUser(req), String(req.params.videoId));
  sendSuccess(res, status, "Video status retrieved");
}

export async function getDescriptions(req: Request, res: Response): Promise<void> {
  const result = await getVideoDescriptions(requireUser(req), String(req.params.videoId));
  sendSuccess(res, result, "Audio descriptions retrieved");
}

export async function getTranscript(req: Request, res: Response): Promise<void> {
  const result = await getVideoTranscript(requireUser(req), String(req.params.videoId));
  sendSuccess(res, result, "Transcript retrieved");
}
