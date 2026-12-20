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
