import { BatchWriteCommand, DeleteCommand, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { getDynamoClient } from "../config/aws";
import type { AudioDescriptionRecord } from "../types/domain";
import { memoryStore } from "./memory.store";
import { getTableName, isMockAws, padTimestamp } from "./table";

function stripKeys(item: Record<string, unknown>): AudioDescriptionRecord {
  const copy = { ...item };
  delete copy.PK;
  delete copy.SK;
  delete copy.GSI1PK;
  delete copy.GSI1SK;
  delete copy.entityType;
  return copy as unknown as AudioDescriptionRecord;
}

export async function saveDescriptions(
  videoId: string,
  descriptions: AudioDescriptionRecord[]
): Promise<void> {
  const sorted = [...descriptions].sort((a, b) => a.timestamp - b.timestamp);
  if (isMockAws()) {
    memoryStore.descriptions.set(videoId, sorted);
    return;
  }

  // Delete prior descriptions for idempotent re-runs
  await deleteDescriptionsByVideoId(videoId);

  // DynamoDB BatchWrite allows max 25 items per request
  for (let i = 0; i < sorted.length; i += 25) {
    const chunk = sorted.slice(i, i + 25);
    await getDynamoClient().send(
      new BatchWriteCommand({
        RequestItems: {
          [getTableName()]: chunk.map((d) => ({
            PutRequest: {
              Item: {
                PK: `VIDEO#${videoId}`,
                SK: `DESC#${padTimestamp(d.timestamp)}#${d.descriptionId}`,
                GSI1PK: `USER#${d.userId}`,
                GSI1SK: `DESC#${videoId}#${d.descriptionId}`,
                entityType: "DESCRIPTION",
                ...d,
              },
            },
          })),
        },
      })
    );
  }
}

export async function saveSingleDescription(desc: AudioDescriptionRecord): Promise<void> {
  if (isMockAws()) {
    const existing = memoryStore.descriptions.get(desc.videoId) ?? [];
    const filtered = existing.filter((d) => d.descriptionId !== desc.descriptionId);
    filtered.push(desc);
    filtered.sort((a, b) => a.timestamp - b.timestamp);
    memoryStore.descriptions.set(desc.videoId, filtered);
    return;
  }
  await getDynamoClient().send(
    new PutCommand({
      TableName: getTableName(),
      Item: {
        PK: `VIDEO#${desc.videoId}`,
        SK: `DESC#${padTimestamp(desc.timestamp)}#${desc.descriptionId}`,
        GSI1PK: `USER#${desc.userId}`,
        GSI1SK: `DESC#${desc.videoId}#${desc.descriptionId}`,
        entityType: "DESCRIPTION",
        ...desc,
      },
    })
  );
}

export async function listDescriptionsByVideoId(
  videoId: string,
  options: { includeRejected?: boolean } = {}
): Promise<AudioDescriptionRecord[]> {
  let items: AudioDescriptionRecord[];
  if (isMockAws()) {
    items = [...(memoryStore.descriptions.get(videoId) ?? [])];
  } else {
    const result = await getDynamoClient().send(
      new QueryCommand({
        TableName: getTableName(),
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
        ExpressionAttributeValues: {
          ":pk": `VIDEO#${videoId}`,
          ":prefix": "DESC#",
        },
        ScanIndexForward: true,
      })
    );
    items = (result.Items ?? []).map(stripKeys);
  }
  return options.includeRejected ? items : items.filter((d) => d.requiresDescription);
}

export async function deleteDescriptionsByVideoId(videoId: string): Promise<void> {
  if (isMockAws()) {
    memoryStore.descriptions.delete(videoId);
    return;
  }
  const result = await getDynamoClient().send(
    new QueryCommand({
      TableName: getTableName(),
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: {
        ":pk": `VIDEO#${videoId}`,
        ":prefix": "DESC#",
      },
      ProjectionExpression: "PK, SK",
    })
  );
  const keys = result.Items ?? [];
  await Promise.all(
    keys.map((k) =>
      getDynamoClient().send(
        new DeleteCommand({
          TableName: getTableName(),
          Key: { PK: k.PK, SK: k.SK },
        })
      )
    )
  );
}
