import { GetCommand, PutCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { getDynamoClient } from "../config/aws";
import type { UserPreferences, UserRecord } from "../types/domain";
import { memoryStore } from "./memory.store";
import { getTableName, isMockAws } from "./table";

function userKey(userId: string) {
  return { PK: `USER#${userId}`, SK: "PROFILE" };
}

export async function findUserById(userId: string): Promise<UserRecord | null> {
  if (isMockAws()) {
    return memoryStore.users.get(userId) ?? null;
  }
  const result = await getDynamoClient().send(
    new GetCommand({ TableName: getTableName(), Key: userKey(userId) })
  );
  if (!result.Item) return null;
  return stripKeys(result.Item) as UserRecord;
}

export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  const normalized = email.trim().toLowerCase();
  if (isMockAws()) {
    const id = memoryStore.usersByEmail.get(normalized);
    return id ? memoryStore.users.get(id) ?? null : null;
  }
  const result = await getDynamoClient().send(
    new QueryCommand({
      TableName: getTableName(),
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :pk",
      ExpressionAttributeValues: { ":pk": `EMAIL#${normalized}` },
      Limit: 1,
    })
  );
  const item = result.Items?.[0];
  return item ? (stripKeys(item) as UserRecord) : null;
}

export async function createUser(user: UserRecord): Promise<UserRecord> {
  const normalizedEmail = user.email.trim().toLowerCase();
  const record: UserRecord = { ...user, email: normalizedEmail };
  if (isMockAws()) {
    if (!memoryStore.users.has(record.userId)) {
      memoryStore.users.set(record.userId, record);
      memoryStore.usersByEmail.set(normalizedEmail, record.userId);
    }
    return memoryStore.users.get(record.userId)!;
  }
  await getDynamoClient().send(
    new PutCommand({
      TableName: getTableName(),
      Item: {
        ...userKey(record.userId),
        GSI1PK: `EMAIL#${normalizedEmail}`,
        GSI1SK: `USER#${record.userId}`,
        entityType: "USER",
        ...record,
      },
      ConditionExpression: "attribute_not_exists(PK)",
    })
  );
  return record;
}

export async function updateUserProfile(
  userId: string,
  updates: { name?: string; preferences?: UserPreferences }
): Promise<UserRecord | null> {
  const now = new Date().toISOString();
  if (isMockAws()) {
    const existing = memoryStore.users.get(userId);
    if (!existing) return null;
    const updated: UserRecord = {
      ...existing,
      ...(updates.name !== undefined ? { name: updates.name } : {}),
      ...(updates.preferences !== undefined ? { preferences: updates.preferences } : {}),
      updatedAt: now,
    };
    memoryStore.users.set(userId, updated);
    return updated;
  }

  const exprParts: string[] = ["updatedAt = :updatedAt"];
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = { ":updatedAt": now };

  if (updates.name !== undefined) {
    exprParts.push("#name = :name");
    names["#name"] = "name";
    values[":name"] = updates.name;
  }
  if (updates.preferences !== undefined) {
    exprParts.push("preferences = :preferences");
    values[":preferences"] = updates.preferences;
  }

  const result = await getDynamoClient().send(
    new UpdateCommand({
      TableName: getTableName(),
      Key: userKey(userId),
      UpdateExpression: `SET ${exprParts.join(", ")}`,
      ...(Object.keys(names).length > 0 ? { ExpressionAttributeNames: names } : {}),
      ExpressionAttributeValues: values,
      ConditionExpression: "attribute_exists(PK)",
      ReturnValues: "ALL_NEW",
    })
  );
  return result.Attributes ? (stripKeys(result.Attributes) as UserRecord) : null;
}

function stripKeys(item: Record<string, unknown>): UserRecord {
  const copy = { ...item };
  delete copy.PK;
  delete copy.SK;
  delete copy.GSI1PK;
  delete copy.GSI1SK;
  delete copy.entityType;
  return copy as unknown as UserRecord;
}
