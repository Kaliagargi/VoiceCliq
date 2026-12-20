import { randomUUID } from "node:crypto";
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getS3Client } from "../config/aws";
import { getConfig } from "../config/env";
import { memoryStore } from "../repositories/memory.store";
import { BadRequestError, NotFoundError } from "../utils/errors";
import { assertSafeObjectKey, buildUploadObjectKey, validateAndResolveExtension } from "../utils/sanitize";

export interface GeneratedUploadUrl {
  videoId: string;
  objectKey: string;
  uploadUrl: string;
  expiresIn: number;
}

export async function generateUploadUrl(params: {
  userId: string;
  filename: string;
  contentType: string;
  fileSize: number;
}): Promise<GeneratedUploadUrl> {
  const config = getConfig();
  const extension = validateAndResolveExtension(params.filename, params.contentType);

  if (params.fileSize <= 0 || params.fileSize > config.maxUploadSizeBytes) {
    throw new BadRequestError(
      `Video must be between 1 byte and ${Math.round(config.maxUploadSizeBytes / (1024 * 1024))} MB`,
      undefined,
      "INVALID_FILE_SIZE"
    );
  }

  const videoId = `vid_${randomUUID().replace(/-/g, "")}`;
  const objectKey = buildUploadObjectKey(config.environment, params.userId, videoId, extension);

  if (config.useMockAws) {
    return {
      videoId,
      objectKey,
      uploadUrl: `http://localhost:${config.port}/api/internal/mock-upload/${encodeURIComponent(objectKey)}`,
      expiresIn: config.presignedUrlExpiresInSeconds,
    };
  }

  const command = new PutObjectCommand({
    Bucket: config.awsS3Bucket,
    Key: objectKey,
    ContentType: params.contentType,
    // No ServerSideEncryption here: it would become a signed header the browser doesn't send (403).
    // The bucket already encrypts every object with S3-managed keys by default.
  });

  const uploadUrl = await getSignedUrl(getS3Client(), command, {
    expiresIn: config.presignedUrlExpiresInSeconds,
  });

  return {
    videoId,
    objectKey,
    uploadUrl,
    expiresIn: config.presignedUrlExpiresInSeconds,
  };
}

export async function initiateMultipartUpload(params: {
  userId: string;
  filename: string;
  contentType: string;
  fileSize: number;
}): Promise<{ videoId: string; objectKey: string; uploadId: string; partSize: number }> {
  const config = getConfig();
  const extension = validateAndResolveExtension(params.filename, params.contentType);

  if (params.fileSize <= 0 || params.fileSize > config.maxUploadSizeBytes) {
    throw new BadRequestError("Invalid video file size", undefined, "INVALID_FILE_SIZE");
  }

  const videoId = `vid_${randomUUID().replace(/-/g, "")}`;
  const objectKey = buildUploadObjectKey(config.environment, params.userId, videoId, extension);
  const partSize = 10 * 1024 * 1024; // 10 MB parts

  if (config.useMockAws) {
    return { videoId, objectKey, uploadId: `mock_mp_${randomUUID()}`, partSize };
  }

  const result = await getS3Client().send(
    new CreateMultipartUploadCommand({
      Bucket: config.awsS3Bucket,
      Key: objectKey,
      ContentType: params.contentType,
      ServerSideEncryption: "AES256",
    })
  );

  if (!result.UploadId) {
    throw new BadRequestError("Failed to initiate multipart upload");
  }

  return { videoId, objectKey, uploadId: result.UploadId, partSize };
}

export async function generateMultipartPartUrl(params: {
  objectKey: string;
  uploadId: string;
  partNumber: number;
}): Promise<{ uploadUrl: string; partNumber: number; expiresIn: number }> {
  assertSafeObjectKey(params.objectKey);
  const config = getConfig();

  if (config.useMockAws) {
    return {
      uploadUrl: `http://localhost:${config.port}/api/internal/mock-upload/${encodeURIComponent(params.objectKey)}?part=${params.partNumber}`,
      partNumber: params.partNumber,
      expiresIn: config.presignedUrlExpiresInSeconds,
    };
  }

  const uploadUrl = await getSignedUrl(
    getS3Client(),
    new UploadPartCommand({
      Bucket: config.awsS3Bucket,
      Key: params.objectKey,
      UploadId: params.uploadId,
      PartNumber: params.partNumber,
    }),
    { expiresIn: config.presignedUrlExpiresInSeconds }
  );

  return { uploadUrl, partNumber: params.partNumber, expiresIn: config.presignedUrlExpiresInSeconds };
}

export async function completeMultipartUpload(params: {
  objectKey: string;
  uploadId: string;
  parts: Array<{ partNumber: number; etag: string }>;
}): Promise<void> {
  assertSafeObjectKey(params.objectKey);
  const config = getConfig();

  if (config.useMockAws) {
    memoryStore.s3Objects.set(params.objectKey, {
      body: Buffer.alloc(0),
      contentType: "video/mp4",
      size: 1024,
    });
    return;
  }

  const sorted = [...params.parts].sort((a, b) => a.partNumber - b.partNumber);
  await getS3Client().send(
    new CompleteMultipartUploadCommand({
      Bucket: config.awsS3Bucket,
      Key: params.objectKey,
      UploadId: params.uploadId,
      MultipartUpload: {
        Parts: sorted.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })),
      },
    })
  );
}

export async function abortMultipartUpload(params: {
  objectKey: string;
  uploadId: string;
}): Promise<void> {
  assertSafeObjectKey(params.objectKey);
  const config = getConfig();
  if (config.useMockAws) return;

  await getS3Client().send(
    new AbortMultipartUploadCommand({
      Bucket: config.awsS3Bucket,
      Key: params.objectKey,
      UploadId: params.uploadId,
    })
  );
}

export async function verifyObjectExists(
  objectKey: string
): Promise<{ exists: boolean; contentLength?: number; contentType?: string }> {
  assertSafeObjectKey(objectKey);
  const config = getConfig();

  if (config.useMockAws) {
    const obj = memoryStore.s3Objects.get(objectKey);
    if (!obj) {
      return { exists: false };
    }
    return { exists: true, contentLength: obj.size, contentType: obj.contentType };
  }

  try {
    const head = await getS3Client().send(
      new HeadObjectCommand({
        Bucket: config.awsS3Bucket,
        Key: objectKey,
      })
    );
    return {
      exists: true,
      contentLength: head.ContentLength,
      contentType: head.ContentType,
    };
  } catch (error: unknown) {
    const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
    if (err.name === "NotFound" || err.name === "NoSuchKey" || err.$metadata?.httpStatusCode === 404) {
      return { exists: false };
    }
    throw error;
  }
}

export async function generateDownloadUrl(objectKey: string, expiresIn?: number): Promise<string> {
  assertSafeObjectKey(objectKey);
  const config = getConfig();
  if (config.useMockAws) {
    return `http://localhost:${config.port}/api/internal/mock-object/${encodeURIComponent(objectKey)}`;
  }

  return getSignedUrl(
    getS3Client(),
    new GetObjectCommand({
      Bucket: config.awsS3Bucket,
      Key: objectKey,
    }),
    { expiresIn: expiresIn ?? config.downloadUrlExpiresInSeconds }
  );
}

export async function putObjectBuffer(
  objectKey: string,
  body: Buffer,
  contentType: string
): Promise<void> {
  assertSafeObjectKey(objectKey);
  const config = getConfig();
  if (config.useMockAws) {
    memoryStore.s3Objects.set(objectKey, { body, contentType, size: body.length });
    return;
  }

  await getS3Client().send(
    new PutObjectCommand({
      Bucket: config.awsS3Bucket,
      Key: objectKey,
      Body: body,
      ContentType: contentType,
      ServerSideEncryption: "AES256",
    })
  );
}

export async function putJsonObject(objectKey: string, data: unknown): Promise<void> {
  await putObjectBuffer(objectKey, Buffer.from(JSON.stringify(data, null, 2), "utf8"), "application/json");
}

export async function getJsonObject<T>(objectKey: string): Promise<T> {
  assertSafeObjectKey(objectKey);
  const config = getConfig();
  if (config.useMockAws) {
    const obj = memoryStore.s3Objects.get(objectKey);
    if (!obj) throw new NotFoundError(`Object not found: ${objectKey}`);
    return JSON.parse(obj.body.toString("utf8")) as T;
  }

  const res = await getS3Client().send(
    new GetObjectCommand({ Bucket: config.awsS3Bucket, Key: objectKey })
  );
  if (!res.Body) {
    throw new NotFoundError(`Empty S3 response for ${objectKey}`);
  }
  const text = await res.Body.transformToString();
  return JSON.parse(text) as T;
}

export async function deleteObject(objectKey: string): Promise<void> {
  assertSafeObjectKey(objectKey);
  const config = getConfig();
  if (config.useMockAws) {
    memoryStore.s3Objects.delete(objectKey);
    return;
  }

  await getS3Client().send(
    new DeleteObjectCommand({ Bucket: config.awsS3Bucket, Key: objectKey })
  );
}

export async function deletePrefix(prefix: string): Promise<number> {
  assertSafeObjectKey(prefix);
  const config = getConfig();
  if (config.useMockAws) {
    let deleted = 0;
    for (const key of Array.from(memoryStore.s3Objects.keys())) {
      if (key.startsWith(prefix)) {
        memoryStore.s3Objects.delete(key);
        deleted++;
      }
    }
    return deleted;
  }

  let deleted = 0;
  let continuationToken: string | undefined;
  do {
    const listed = await getS3Client().send(
      new ListObjectsV2Command({
        Bucket: config.awsS3Bucket,
        Prefix: prefix,
        ContinuationToken: continuationToken,
      })
    );
    const objects = (listed.Contents ?? [])
      .map((obj) => obj.Key)
      .filter((k): k is string => Boolean(k))
      .map((Key) => ({ Key }));
    if (objects.length > 0) {
      await getS3Client().send(
        new DeleteObjectsCommand({
          Bucket: config.awsS3Bucket,
          Delete: { Objects: objects, Quiet: true },
        })
      );
      deleted += objects.length;
    }
    continuationToken = listed.NextContinuationToken;
  } while (continuationToken);

  return deleted;
}
