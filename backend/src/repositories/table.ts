import { getConfig } from "../config/env";
import { BadRequestError } from "../utils/errors";

export function getTableName(): string {
  return getConfig().dynamoTableName;
}

export function isMockAws(): boolean {
  return getConfig().useMockAws;
}

export function encodeCursor(lastEvaluatedKey?: Record<string, unknown>): string | undefined {
  if (!lastEvaluatedKey) return undefined;
  return Buffer.from(JSON.stringify(lastEvaluatedKey), "utf8").toString("base64url");
}

export function decodeCursor(cursor?: string): Record<string, unknown> | undefined {
  if (!cursor) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    throw new Error("Invalid cursor shape");
  } catch {
    throw new BadRequestError("Invalid pagination cursor", undefined, "INVALID_CURSOR");
  }
}

export function padTimestamp(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  return String(ms).padStart(12, "0");
}
