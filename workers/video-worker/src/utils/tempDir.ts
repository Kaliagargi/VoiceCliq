import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";

export async function withTempDir<T>(baseDir: string, prefix: string, fn: (dir: string) => Promise<T>): Promise<T> {
  const safeBase = baseDir || os.tmpdir();
  const dir = path.join(safeBase, `${prefix}-${randomUUID()}`);
  await mkdir(dir, { recursive: true });
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
