import { getWorkerConfig } from "../config/env";
import { workerLogger } from "../utils/logger";

export async function reportProgress(payload: {
  jobId: string;
  status: string;
  currentStage: string;
  progressPercent: number;
  errorCode?: string;
  errorMessage?: string;
  duration?: number;
  width?: number;
  height?: number;
  thumbnailObjectKey?: string;
  audioObjectKey?: string;
  manifestObjectKey?: string;
}): Promise<void> {
  const config = getWorkerConfig();
  try {
    const res = await fetch(`${config.backendCallbackUrl}/pipeline/progress`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-API-Key": config.internalApiKey,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      workerLogger.warn("Progress callback returned non-2xx", { status: res.status, jobId: payload.jobId });
    }
  } catch (err) {
    workerLogger.warn("Progress callback failed", {
      jobId: payload.jobId,
      error: err instanceof Error ? err.message : "unknown",
    });
  }
}

export class InternalCallError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string
  ) {
    super(message);
    this.name = "InternalCallError";
  }
}

/** Required backend call: throws on failure (unlike best-effort progress reports). */
export async function callInternal<T>(path: string, body: unknown, timeoutSeconds = 60): Promise<T> {
  const config = getWorkerConfig();
  if (!config.internalApiKey) throw new InternalCallError("INTERNAL_API_KEY is not configured");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutSeconds * 1000);
  try {
    const res = await fetch(`${config.backendCallbackUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Internal-API-Key": config.internalApiKey },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const payload = (await res.json().catch(() => ({}))) as {
      data?: T;
      error?: { code?: string; message?: string };
    };
    if (!res.ok) {
      throw new InternalCallError(
        payload.error?.message ?? `Backend ${path} returned HTTP ${res.status}`,
        res.status,
        payload.error?.code
      );
    }
    return payload.data as T;
  } catch (err) {
    if (err instanceof InternalCallError) throw err;
    const aborted = err instanceof Error && err.name === "AbortError";
    throw new InternalCallError(aborted ? `Backend ${path} timed out` : `Backend ${path} unreachable`);
  } finally {
    clearTimeout(timer);
  }
}
