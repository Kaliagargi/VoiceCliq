import { readFileSync } from "node:fs";
import path from "node:path";
import { getConfig } from "../config/env";
import { UpstreamServiceError } from "../utils/errors";
import { logger } from "../utils/logger";
import { withRetry } from "../utils/retry";
import {
  tutorRequestContractSchema,
  tutorResponseContractSchema,
  videoAnalysisInputSchema,
  videoAnalysisOutputSchema,
  type TutorRequestContract,
  type TutorResponseContract,
  type VideoAnalysisInputContract,
  type VideoAnalysisOutputContract,
} from "../validators/contracts.validator";

function loadFixture<T>(filename: string): T {
  const candidatePaths = [
    path.resolve(process.cwd(), "../contracts/examples", filename),
    path.resolve(process.cwd(), "contracts/examples", filename),
    path.resolve(__dirname, "../../../contracts/examples", filename),
  ];
  for (const filePath of candidatePaths) {
    try {
      return JSON.parse(readFileSync(filePath, "utf8")) as T;
    } catch {
      // Try next location
    }
  }
  throw new UpstreamServiceError(`Mock contract fixture not found: ${filename}`, "FIXTURE_MISSING");
}

async function postToAiService(endpoint: string, payload: unknown): Promise<unknown> {
  const config = getConfig();
  if (!config.aiServiceUrl) {
    throw new UpstreamServiceError(
      "AI_SERVICE_URL is not configured and USE_MOCK_AI is disabled",
      "AI_SERVICE_NOT_CONFIGURED"
    );
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), config.aiServiceTimeoutMs);

  try {
    const response = await fetch(`${config.aiServiceUrl}${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(config.aiServiceApiKey ? { "X-API-Key": config.aiServiceApiKey } : {}),
        "X-Contract-Version": "1.0",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new UpstreamServiceError(
        `External AI service responded with HTTP ${response.status}`,
        "AI_SERVICE_HTTP_ERROR",
        { status: response.status, preview: errorText.slice(0, 200) }
      );
    }

    return await response.json();
  } catch (error) {
    if (error instanceof UpstreamServiceError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new UpstreamServiceError("External AI service request timed out", "AI_SERVICE_TIMEOUT");
    }
    throw new UpstreamServiceError(
      `Failed to communicate with external AI service: ${error instanceof Error ? error.message : "unknown"}`,
      "AI_SERVICE_UNREACHABLE"
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Sends a validated video analysis manifest to the teammate's private FastAPI AI service.
 * NO AI analysis logic is implemented here.
 */
export async function requestVideoAnalysis(
  input: VideoAnalysisInputContract
): Promise<VideoAnalysisOutputContract> {
  const validatedInput = videoAnalysisInputSchema.parse(input);
  const config = getConfig();

  if (config.useMockAi) {
    logger.info("Using static mock AI fixture for video analysis contract", {
      videoId: validatedInput.videoId,
      jobId: validatedInput.jobId,
    });
    const fixture = loadFixture<VideoAnalysisOutputContract>("video-analysis-output.example.json");
    return videoAnalysisOutputSchema.parse({
      ...fixture,
      jobId: validatedInput.jobId,
      videoId: validatedInput.videoId,
    });
  }

  const rawResponse = await withRetry(() => postToAiService("/analyze", validatedInput), {
    attempts: 2,
    baseDelayMs: 500,
    shouldRetry: (err) =>
      err instanceof UpstreamServiceError && err.code !== "AI_SERVICE_NOT_CONFIGURED",
  });

  const parsed = videoAnalysisOutputSchema.safeParse(rawResponse);
  if (!parsed.success) {
    logger.error("External AI service output failed contract validation", {
      videoId: validatedInput.videoId,
      issues: parsed.error.issues,
    });
    throw new UpstreamServiceError(
      "External AI service returned invalid contract payload",
      "AI_CONTRACT_VIOLATION",
      parsed.error.issues
    );
  }

  return parsed.data;
}

/**
 * Forwards a validated tutor request to the teammate's private FastAPI AI service.
 * NO tutor reasoning or prompting is implemented here.
 */
export async function requestTutorAnswer(
  input: TutorRequestContract
): Promise<TutorResponseContract> {
  const validatedInput = tutorRequestContractSchema.parse(input);
  const config = getConfig();

  if (config.useMockAi) {
    logger.info("Using static mock AI fixture for tutor contract", {
      videoId: validatedInput.videoId,
      conversationId: validatedInput.conversationId,
    });
    const fixture = loadFixture<TutorResponseContract>("tutor-response.example.json");
    return tutorResponseContractSchema.parse({
      ...fixture,
      conversationId: validatedInput.conversationId,
    });
  }

  const rawResponse = await postToAiService("/tutor/ask", validatedInput);
  const parsed = tutorResponseContractSchema.safeParse(rawResponse);
  if (!parsed.success) {
    logger.error("External AI tutor response failed contract validation", {
      videoId: validatedInput.videoId,
      issues: parsed.error.issues,
    });
    throw new UpstreamServiceError(
      "External AI tutor service returned invalid contract payload",
      "AI_CONTRACT_VIOLATION",
      parsed.error.issues
    );
  }

  return parsed.data;
}
