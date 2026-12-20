import { z } from "zod";

const allowedContentTypes = z.enum([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "video/x-matroska",
]);

export const uploadUrlSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  contentType: allowedContentTypes,
  fileSize: z.number().int().positive().max(500 * 1024 * 1024),
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(1000).optional(),
  topic: z.string().trim().max(120).optional(),
  language: z.string().trim().min(2).max(16).optional(),
});

export const multipartInitiateSchema = uploadUrlSchema;

export const multipartPartUrlSchema = z.object({
  partNumber: z.number().int().min(1).max(10000),
  uploadId: z.string().min(1),
});

export const multipartCompleteSchema = z.object({
  uploadId: z.string().min(1),
  parts: z
    .array(
      z.object({
        partNumber: z.number().int().min(1).max(10000),
        etag: z.string().min(1),
      })
    )
    .min(1),
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(1000).optional(),
  topic: z.string().trim().max(120).optional(),
  language: z.string().trim().min(2).max(16).optional(),
});

export const multipartAbortSchema = z.object({
  uploadId: z.string().min(1),
});

export const completeUploadSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(1000).optional(),
  topic: z.string().trim().max(120).optional(),
  language: z.string().trim().min(2).max(16).optional(),
});

export const createVideoSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1000).optional(),
  topic: z.string().trim().max(120).optional(),
  language: z.string().trim().min(2).max(16).default("en-US"),
  originalObjectKey: z.string().trim().min(1).max(512),
  contentType: allowedContentTypes,
  fileSize: z.number().int().positive(),
  duration: z.number().min(0).optional(),
});

export const videoIdParamSchema = z.object({
  videoId: z.string().trim().min(4).max(128).regex(/^[a-zA-Z0-9_-]+$/),
});

export const jobIdParamSchema = z.object({
  jobId: z.string().trim().min(4).max(128).regex(/^[a-zA-Z0-9_-]+$/),
});

export const listVideosQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: z
    .enum([
      "all",
      "pending_upload",
      "uploaded",
      "queued",
      "processing",
      "transcribing",
      "analyzing",
      "synthesizing",
      "completed",
      "failed",
    ])
    .optional(),
  sortBy: z.enum(["createdAt", "title", "duration"]).optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  cursor: z.string().max(1024).optional(),
});
