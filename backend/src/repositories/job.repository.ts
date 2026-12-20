import { DeleteCommand, GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { getDynamoClient } from "../config/aws";
import type { JobStage, ProcessingJobRecord, VideoStatus } from "../types/domain";
import { memoryStore } from "./memory.store";
import { getTableName, isMockAws } from "./table";

function stripKeys(item: Record<string, unknown>): ProcessingJobRecord {
  const copy = { ...item };
  delete copy.PK;
  delete copy.SK;
  delete copy.GSI1PK;
  delete copy.GSI1SK;
  delete copy.entityType;
  return copy as unknown as ProcessingJobRecord;
}

export async function createJob(job: ProcessingJobRecord): Promise<ProcessingJobRecord> {
  if (isMockAws()) {
    memoryStore.jobs.set(job.jobId, job);
    return job;
  }
  await getDynamoClient().send(
    new PutCommand({
      TableName: getTableName(),
      Item: {
        PK: `JOB#${job.jobId}`,
        SK: "METADATA",
        GSI1PK: `VIDEO#${job.videoId}`,
        GSI1SK: `JOB#${job.createdAt}#${job.jobId}`,
        entityType: "JOB",
        ...job,
      },
      ConditionExpression: "attribute_not_exists(PK)",
    })
  );
  return job;
}

export async function findJobById(jobId: string): Promise<ProcessingJobRecord | null> {
  if (isMockAws()) {
    return memoryStore.jobs.get(jobId) ?? null;
  }
  const result = await getDynamoClient().send(
    new GetCommand({
      TableName: getTableName(),
      Key: { PK: `JOB#${jobId}`, SK: "METADATA" },
    })
  );
  return result.Item ? stripKeys(result.Item) : null;
}

export async function findJobsByVideoId(videoId: string): Promise<ProcessingJobRecord[]> {
  if (isMockAws()) {
    return Array.from(memoryStore.jobs.values())
      .filter((j) => j.videoId === videoId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  const result = await getDynamoClient().send(
    new QueryCommand({
      TableName: getTableName(),
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :pk AND begins_with(GSI1SK, :prefix)",
      ExpressionAttributeValues: {
        ":pk": `VIDEO#${videoId}`,
        ":prefix": "JOB#",
      },
      ScanIndexForward: false,
    })
  );
  return (result.Items ?? []).map(stripKeys);
}

export async function updateJob(
  jobId: string,
  updates: Partial<{
    status: VideoStatus;
    currentStage: JobStage;
    progressPercent: number;
    executionArn: string;
    transcribeJobName: string;
    retryCount: number;
    errorCode: string;
    errorMessage: string;
    startedAt: string;
    completedAt: string;
  }>
): Promise<ProcessingJobRecord | null> {
  const now = new Date().toISOString();
  if (isMockAws()) {
    const existing = memoryStore.jobs.get(jobId);
    if (!existing) return null;
    const updated: ProcessingJobRecord = { ...existing, ...updates, updatedAt: now };
    memoryStore.jobs.set(jobId, updated);
    return updated;
  }

  const exprParts: string[] = ["updatedAt = :updatedAt"];
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = { ":updatedAt": now };

  for (const [key, val] of Object.entries(updates)) {
    if (val === undefined) continue;
    names[`#${key}`] = key;
    values[`:${key}`] = val;
    exprParts.push(`#${key} = :${key}`);
  }

  const result = await getDynamoClient().send(
    new UpdateCommand({
      TableName: getTableName(),
      Key: { PK: `JOB#${jobId}`, SK: "METADATA" },
      UpdateExpression: `SET ${exprParts.join(", ")}`,
      ...(Object.keys(names).length > 0 ? { ExpressionAttributeNames: names } : {}),
      ExpressionAttributeValues: values,
      ConditionExpression: "attribute_exists(PK)",
      ReturnValues: "ALL_NEW",
    })
  );
  return result.Attributes ? stripKeys(result.Attributes) : null;
}

export async function deleteJobsByVideoId(videoId: string): Promise<void> {
  const jobs = await findJobsByVideoId(videoId);
  if (isMockAws()) {
    for (const j of jobs) memoryStore.jobs.delete(j.jobId);
    return;
  }
  await Promise.all(
    jobs.map((j) =>
      getDynamoClient().send(
        new DeleteCommand({
          TableName: getTableName(),
          Key: { PK: `JOB#${j.jobId}`, SK: "METADATA" },
        })
      )
    )
  );
}
