import { BadRequestError } from "./errors";

export const ALLOWED_VIDEO_MIME_TYPES = new Map<string, string[]>([
  ["video/mp4", ["mp4", "m4v"]],
  ["video/webm", ["webm"]],
  ["video/quicktime", ["mov"]],
  ["video/x-matroska", ["mkv"]],
]);

export function sanitizeFilename(raw: string): string {
  // Strip directory components and unsafe characters to prevent path traversal
  const basename = raw.replace(/\\/g, "/").split("/").pop() ?? "video";
  const cleaned = basename
    .normalize("NFKC")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/_{2,}/g, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/^[._-]+/, "")
    .slice(0, 120);
  return cleaned || "video.mp4";
}

export function validateAndResolveExtension(filename: string, contentType: string): string {
  const allowedExts = ALLOWED_VIDEO_MIME_TYPES.get(contentType);
  if (!allowedExts) {
    throw new BadRequestError(
      `Unsupported video content type: ${contentType}. Allowed: ${Array.from(ALLOWED_VIDEO_MIME_TYPES.keys()).join(", ")}`,
      undefined,
      "UNSUPPORTED_FORMAT"
    );
  }
  const safeName = sanitizeFilename(filename);
  const rawExt = safeName.includes(".") ? safeName.split(".").pop()?.toLowerCase() ?? "" : "";
  if (rawExt && allowedExts.includes(rawExt)) {
    return rawExt;
  }
  return allowedExts[0];
}

export function assertSafeObjectKey(key: string): void {
  if (
    !key ||
    key.startsWith("/") ||
    key.includes("..") ||
    key.includes("\\") ||
    key.includes("\0")
  ) {
    throw new BadRequestError("Invalid object key", undefined, "INVALID_OBJECT_KEY");
  }
}

export function buildUploadObjectKey(
  environment: string,
  userId: string,
  videoId: string,
  extension: string
): string {
  const cleanEnv = environment.replace(/[^a-zA-Z0-9_-]/g, "");
  const cleanUser = userId.replace(/[^a-zA-Z0-9_-]/g, "");
  const cleanVideo = videoId.replace(/[^a-zA-Z0-9_-]/g, "");
  const cleanExt = extension.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  const key = `uploads/${cleanEnv}/${cleanUser}/${cleanVideo}/original.${cleanExt}`;
  assertSafeObjectKey(key);
  return key;
}

export function buildProcessedPrefix(environment: string, userId: string, videoId: string): string {
  const cleanEnv = environment.replace(/[^a-zA-Z0-9_-]/g, "");
  const cleanUser = userId.replace(/[^a-zA-Z0-9_-]/g, "");
  const cleanVideo = videoId.replace(/[^a-zA-Z0-9_-]/g, "");
  return `processed/${cleanEnv}/${cleanUser}/${cleanVideo}`;
}
