import { DeleteCommand, GetCommand, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { getDynamoClient } from "../config/aws";
import type { TutorConversationRecord } from "../types/domain";
import { memoryStore } from "./memory.store";
import { decodeCursor, encodeCursor, getTableName, isMockAws } from "./table";

function stripKeys(item: Record<string, unknown>): TutorConversationRecord {
  const copy = { ...item };
  delete copy.PK;
  delete copy.SK;
  delete copy.GSI1PK;
  delete copy.GSI1SK;
  delete copy.entityType;
  return copy as unknown as TutorConversationRecord;
}

export async function saveConversation(
  conversation: TutorConversationRecord
): Promise<TutorConversationRecord> {
  if (isMockAws()) {
    memoryStore.conversations.set(conversation.conversationId, conversation);
    return conversation;
  }
  await getDynamoClient().send(
    new PutCommand({
      TableName: getTableName(),
      Item: {
        PK: `USER#${conversation.userId}`,
        SK: `CONV#${conversation.conversationId}`,
        GSI1PK: `VIDEO#${conversation.videoId}`,
        GSI1SK: `CONV#${conversation.updatedAt}#${conversation.conversationId}`,
        entityType: "CONVERSATION",
        ...conversation,
      },
    })
  );
  return conversation;
}

export async function findConversationByUserAndId(
  userId: string,
  conversationId: string
): Promise<TutorConversationRecord | null> {
  if (isMockAws()) {
    const conv = memoryStore.conversations.get(conversationId);
    return conv && conv.userId === userId ? conv : null;
  }
  const result = await getDynamoClient().send(
    new GetCommand({
      TableName: getTableName(),
      Key: { PK: `USER#${userId}`, SK: `CONV#${conversationId}` },
    })
  );
  return result.Item ? stripKeys(result.Item) : null;
}

export async function listConversationsByUser(
  userId: string,
  options: { videoId?: string; limit?: number; cursor?: string } = {}
): Promise<{ items: TutorConversationRecord[]; nextCursor?: string }> {
  const limit = options.limit ?? 30;
  if (isMockAws()) {
    const items = Array.from(memoryStore.conversations.values())
      .filter((c) => c.userId === userId && (!options.videoId || c.videoId === options.videoId))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { items: items.slice(0, limit) };
  }

  const result = await getDynamoClient().send(
    new QueryCommand({
      TableName: getTableName(),
      KeyConditionExpression: "PK = :pk AND begins_with(SK, :prefix)",
      ExpressionAttributeValues: {
        ":pk": `USER#${userId}`,
        ":prefix": "CONV#",
      },
      Limit: limit,
      ExclusiveStartKey: decodeCursor(options.cursor),
    })
  );
  const all = (result.Items ?? []).map(stripKeys);
  const filtered = options.videoId ? all.filter((c) => c.videoId === options.videoId) : all;
  return {
    items: filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    nextCursor: encodeCursor(result.LastEvaluatedKey),
  };
}

export async function deleteConversation(userId: string, conversationId: string): Promise<void> {
  if (isMockAws()) {
    const conv = memoryStore.conversations.get(conversationId);
    if (conv && conv.userId === userId) {
      memoryStore.conversations.delete(conversationId);
    }
    return;
  }
  await getDynamoClient().send(
    new DeleteCommand({
      TableName: getTableName(),
      Key: { PK: `USER#${userId}`, SK: `CONV#${conversationId}` },
    })
  );
}
