import { createReadStream, createWriteStream } from "node:fs";
import { stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getWorkerConfig } from "../config/env";
import { retryAsync } from "../utils/retry";

let cachedS3: S3Client | null = null;

function getS3(): S3Client {
  if (!cachedS3) {
    cachedS3 = new S3Client({ region: getWorkerConfig().awsRegion, maxAttempts: 3 });
  }
  return cachedS3;
}

export async function downloadObjectToFile(objectKey: string, destinationPath: string): Promise<number> {
  const { awsS3Bucket } = getWorkerConfig();
  await retryAsync(async () => {
    const res = await getS3().send(new GetObjectCommand({ Bucket: awsS3Bucket, Key: objectKey }));
    if (!res.Body) throw new Error(`Empty response body for s3://${awsS3Bucket}/${objectKey}`);
    const stream = res.Body as NodeJS.ReadableStream;
    await pipeline(stream, createWriteStream(destinationPath));
  });
  const info = await stat(destinationPath);
  return info.size;
}

export async function uploadFileToS3(
  localPath: string,
  objectKey: string,
  contentType: string
): Promise<void> {
  const { awsS3Bucket } = getWorkerConfig();
  await retryAsync(async () => {
    await getS3().send(
      new PutObjectCommand({
        Bucket: awsS3Bucket,
        Key: objectKey,
        Body: createReadStream(localPath),
        ContentType: contentType,
        ServerSideEncryption: "AES256",
      })
    );
  });
}

export async function uploadJsonToS3(objectKey: string, data: unknown): Promise<void> {
  const { awsS3Bucket } = getWorkerConfig();
  await retryAsync(async () => {
    await getS3().send(
      new PutObjectCommand({
        Bucket: awsS3Bucket,
        Key: objectKey,
        Body: Buffer.from(JSON.stringify(data, null, 2), "utf8"),
        ContentType: "application/json",
        ServerSideEncryption: "AES256",
      })
    );
  });
}
