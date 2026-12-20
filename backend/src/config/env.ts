import dotenv from "dotenv";

// Load .env before reading any environment variables
dotenv.config();

export interface AppConfig {
  nodeEnv: "development" | "production" | "test";
  environment: string;
  port: number;
  frontendUrl: string;
  corsOrigins: string[];
  awsRegion: string;
  awsS3Bucket: string;
  dynamoTableName: string;
  cognitoUserPoolId: string;
  cognitoClientId: string;
  sqsProcessingQueueUrl: string;
  sqsDlqUrl: string;
  stepFunctionsArn: string;
  transcribeOutputPrefix: string;
  pollyDefaultVoice: string;
  pollyDefaultEngine: "neural" | "standard";
  aiServiceUrl: string;
  aiServiceApiKey: string;
  aiServiceTimeoutMs: number;
  /** Separate, longer budget for whole-video analysis (minutes, not seconds). */
  aiAnalysisTimeoutMs: number;
  internalApiKey: string;
  authMode: "cognito" | "mock";
  useMockAws: boolean;
  useMockAi: boolean;
  mockAuthSecret: string;
  maxUploadSizeBytes: number;
  maxVideoDurationSeconds: number;
  presignedUrlExpiresInSeconds: number;
  downloadUrlExpiresInSeconds: number;
  rateLimitWindowMs: number;
  rateLimitMaxRequests: number;
  logLevel: "debug" | "info" | "warn" | "error";
}

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return value.toLowerCase() === "true" || value === "1";
}

function parseIntSafe(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

let cachedConfig: AppConfig | null = null;

export function getConfig(): AppConfig {
  if (cachedConfig) return cachedConfig;

  const rawEnv = process.env.NODE_ENV ?? "development";
  const nodeEnv: AppConfig["nodeEnv"] =
    rawEnv === "production" || rawEnv === "test" ? rawEnv : "development";
  const frontendUrl = process.env.FRONTEND_URL ?? "http://localhost:3000";
  const extraOrigins = (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  const authMode: AppConfig["authMode"] =
    process.env.AUTH_MODE === "mock" && nodeEnv !== "production"
      ? "mock"
      : process.env.COGNITO_USER_POOL_ID
        ? "cognito"
        : nodeEnv === "production"
          ? "cognito"
          : "mock";

  const useMockAws =
    parseBool(process.env.USE_MOCK_AWS, nodeEnv !== "production" && !process.env.DYNAMODB_TABLE_NAME);
  const useMockAi =
    parseBool(process.env.USE_MOCK_AI, nodeEnv !== "production" && !process.env.AI_SERVICE_URL);

  cachedConfig = {
    nodeEnv,
    environment: process.env.APP_ENV ?? nodeEnv,
    port: parseIntSafe(process.env.PORT, 4000),
    frontendUrl,
    corsOrigins: Array.from(new Set([frontendUrl, ...extraOrigins])),
    awsRegion: process.env.AWS_REGION ?? "ap-south-1",
    awsS3Bucket: process.env.AWS_S3_BUCKET ?? "drishtiai-media-dev",
    dynamoTableName: process.env.DYNAMODB_TABLE_NAME ?? "DrishtiAI-dev",
    cognitoUserPoolId: process.env.COGNITO_USER_POOL_ID ?? "",
    cognitoClientId: process.env.COGNITO_CLIENT_ID ?? "",
    sqsProcessingQueueUrl: process.env.SQS_PROCESSING_QUEUE_URL ?? "",
    sqsDlqUrl: process.env.SQS_DLQ_URL ?? "",
    stepFunctionsArn: process.env.STEP_FUNCTIONS_STATE_MACHINE_ARN ?? "",
    transcribeOutputPrefix: process.env.TRANSCRIBE_OUTPUT_PREFIX ?? "transcribe-raw",
    pollyDefaultVoice: process.env.POLLY_DEFAULT_VOICE ?? "Joanna",
    pollyDefaultEngine: process.env.POLLY_DEFAULT_ENGINE === "standard" ? "standard" : "neural",
    aiServiceUrl: (process.env.AI_SERVICE_URL ?? "").replace(/\/+$/, ""),
    aiServiceApiKey: process.env.AI_SERVICE_API_KEY ?? "",
    aiServiceTimeoutMs: parseIntSafe(process.env.AI_SERVICE_TIMEOUT_MS, 30000),
    aiAnalysisTimeoutMs: parseIntSafe(process.env.AI_ANALYSIS_TIMEOUT_MS, 15 * 60_000),
    internalApiKey: process.env.INTERNAL_API_KEY ?? (nodeEnv === "production" ? "" : "local-dev-internal-key"),
    authMode,
    useMockAws,
    useMockAi,
    mockAuthSecret: process.env.MOCK_AUTH_SECRET ?? "drishtiai-local-dev-only-jwt-secret",
    maxUploadSizeBytes: parseIntSafe(process.env.MAX_UPLOAD_SIZE_BYTES, 500 * 1024 * 1024),
    maxVideoDurationSeconds: parseIntSafe(process.env.MAX_VIDEO_DURATION_SECONDS, 900),
    presignedUrlExpiresInSeconds: parseIntSafe(process.env.PRESIGNED_URL_EXPIRES_IN, 300),
    downloadUrlExpiresInSeconds: parseIntSafe(process.env.DOWNLOAD_URL_EXPIRES_IN, 900),
    rateLimitWindowMs: parseIntSafe(process.env.RATE_LIMIT_WINDOW_MS, 60_000),
    rateLimitMaxRequests: parseIntSafe(process.env.RATE_LIMIT_MAX_REQUESTS, 120),
    logLevel: (process.env.LOG_LEVEL as AppConfig["logLevel"]) || "info",
  };

  if (nodeEnv === "production") {
    const missing = [
      ["INTERNAL_API_KEY", cachedConfig.internalApiKey.length >= 32],
      ["AI_SERVICE_API_KEY", cachedConfig.useMockAi || cachedConfig.aiServiceApiKey.length >= 32],
      ["AI_SERVICE_URL", cachedConfig.useMockAi || Boolean(cachedConfig.aiServiceUrl)],
    ]
      .filter(([, ok]) => !ok)
      .map(([name]) => name);
    if (missing.length) {
      throw new Error(
        `Production configuration incomplete (secrets need at least 32 characters): ${missing.join(", ")}`
      );
    }
  }

  return cachedConfig;
}

export function resetConfigCache(): void {
  cachedConfig = null;
}
