import { DeleteCommand, GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { getDynamoClient } from "../config/aws";
import type { VideoRecord, VideoStatus } from "../types/domain";
import { memoryStore } from "./memory.store";
import { decodeCursor, encodeCursor, getTableName, isMockAws } from "./table";

function stripKeys(item: Record<string, unknown>): VideoRecord {
  const copy = { ...item };
  delete copy.PK;
  delete copy.SK;
  delete copy.GSI1PK;
  delete copy.GSI1SK;
  delete copy.entityType;
  return copy as unknown as VideoRecord;
}

export async function createVideo(video: VideoRecord): Promise<VideoRecord> {
  if (isMockAws()) {
    memoryStore.videos.set(video.videoId, video);
    return video;
  }
  await getDynamoClient().send(
    new PutCommand({
      TableName: getTableName(),
      Item: {
        PK: `USER#${video.userId}`,
        SK: `VIDEO#${video.videoId}`,
        GSI1PK: `VIDEO#${video.videoId}`,
        GSI1SK: `USER#${video.userId}`,
        entityType: "VIDEO",
        ...video,
      },
      ConditionExpression: "attribute_not_exists(PK)",
    })
  );
  return video;
}

export async function findVideoById(videoId: string): Promise<VideoRecord | null> {
  if (isMockAws()) {
    return memoryStore.videos.get(videoId) ?? null;
  }
  const result = await getDynamoClient().send(
    new QueryCommand({
      TableName: getTableName(),
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :pk AND begins_with(GSI1SK, :owner)",
      ExpressionAttributeValues: { ":pk": `VIDEO#${videoId}`, ":owner": "USER#" },
      Limit: 1,
    })
  );
  const item = result.Items?.[0];
  return item && item.entityType === "VIDEO" ? stripKeys(item) : null;
}

export async function findVideoByUserAndId(userId: string, videoId: string): Promise<VideoRecord | null> {
  if (isMockAws()) {
    const v = memoryStore.videos.get(videoId);
    return v && v.userId === userId ? v : null;
  }
  const result = await getDynamoClient().send(
    new GetCommand({
      TableName: getTableName(),
      Key: { PK: `USER#${userId}`, SK: `VIDEO#${videoId}` },
    })
  );
  return result.Item ? stripKeys(result.Item) : null;
}

export async function listVideosByUser(
  userId: string,
  options: { limit?: number; cursor?: string } = {}
): Promise<{ items: VideoRecord[]; nextCursor?: string }> {
  const limit = options.limit ?? 50;
  if (isMockAws()) {
    const all = Array.from(memoryStore.videos.values())
      .filter((v) => v.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { items: all.slice(0, limit) };
  }
  const result = await getDynamoClient().send(
    new QueryCommand({
      TableName: getTableName(),
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: {
        ":pk": `USER#${userId}`,
        ":prefix": "VIDEO#",
      },
      Limit: limit,
      ExclusiveStartKey: decodeCursor(options.cursor),
    })
  );
  return {
    items: (result.Items ?? []).map((item) => stripKeys(item)),
    nextCursor: encodeCursor(result.LastEvaluatedKey),
  };
}

export async function updateVideo(
  userId: string,
  videoId: string,
  updates: Partial<{
    title: string;
    description: string;
    topic: string;
    language: string;
    status: VideoStatus;
    duration: number;
    width: number;
    height: number;
    fileSize: number;
    thumbnailObjectKey: string;
    transcriptObjectKey: string;
    manifestObjectKey: string;
    audioObjectKey: string;
    processingJobId: string;
    descriptionCount: number;
    analysisProvider: VideoRecord["analysisProvider"];
  }>
): Promise<VideoRecord | null> {
  const now = new Date().toISOString();
  if (isMockAws()) {
    const existing = memoryStore.videos.get(videoId);
    if (!existing || existing.userId !== userId) return null;
    const updated: VideoRecord = { ...existing, ...updates, updatedAt: now };
    memoryStore.videos.set(videoId, updated);
    return updated;
  }

  const exprParts: string[] = ["updatedAt = :updatedAt"];
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = { ":updatedAt": now };

  const entries = Object.entries(updates).filter(([, v]) => v !== undefined);
  for (const [key, val] of entries) {
    const nameToken = `#${key}`;
    const valToken = `:${key}`;
    names[nameToken] = key;
    values[valToken] = val;
    exprParts.push(`${nameToken} = ${valToken}`);
  }

  const result = await getDynamoClient().send(
    new UpdateCommand({
      TableName: getTableName(),
      Key: { PK: `USER#${userId}`, SK: `VIDEO#${videoId}` },
      UpdateExpression: `SET ${exprParts.join(", ")}`,
      ...(Object.keys(names).length > 0 ? { ExpressionAttributeNames: names } : {}),
      ExpressionAttributeValues: values,
      ConditionExpression: "attribute_exists(PK)",
      ReturnValues: "ALL_NEW",
    })
  );
  return result.Attributes ? stripKeys(result.Attributes) : null;
}

export async function deleteVideoRecord(userId: string, videoId: string): Promise<void> {
  if (isMockAws()) {
    const existing = memoryStore.videos.get(videoId);
    if (existing && existing.userId === userId) {
      memoryStore.videos.delete(videoId);
    }
    return;
  }
  await getDynamoClient().send(
    new DeleteCommand({
      TableName: getTableName(),
      Key: { PK: `USER#${userId}`, SK: `VIDEO#${videoId}` },
    })
  );
}
