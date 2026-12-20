import dotenv from "dotenv";

dotenv.config();

export interface WorkerConfig {
  environment: string;
  awsRegion: string;
  awsS3Bucket: string;
  sqsQueueUrl: string;
  backendCallbackUrl: string;
  internalApiKey: string;
  maxFrames: number;
  sceneThreshold: number;
  fallbackIntervalSeconds: number;
  frameWidth: number;
  ffmpegPath: string;
  ffprobePath: string;
  tempBaseDir: string;
  workerMode: "job" | "sqs";
  pollWaitSeconds: number;
  maxVideoDurationSeconds: number;
  transcriptionTimeoutSeconds: number;
  transcriptionPollSeconds: number;
  analysisTimeoutSeconds: number;
}

function intEnv(key: string, fallback: number): number {
  const n = Number.parseInt(process.env[key] ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function floatEnv(key: string, fallback: number): number {
  const n = Number.parseFloat(process.env[key] ?? "");
  return Number.isFinite(n) ? n : fallback;
}

export function getWorkerConfig(): WorkerConfig {
  return {
    environment: process.env.APP_ENV ?? process.env.NODE_ENV ?? "development",
    awsRegion: process.env.AWS_REGION ?? "ap-south-1",
    awsS3Bucket: process.env.AWS_S3_BUCKET ?? "drishtiai-media-dev",
    sqsQueueUrl: process.env.SQS_PROCESSING_QUEUE_URL ?? "",
    backendCallbackUrl: (process.env.BACKEND_CALLBACK_URL ?? "http://localhost:4000/api/internal").replace(/\/+$/, ""),
    internalApiKey:
      process.env.INTERNAL_API_KEY ?? (process.env.NODE_ENV === "production" ? "" : "local-dev-internal-key"),
    maxFrames: intEnv("WORKER_MAX_FRAMES", 60),
    sceneThreshold: floatEnv("WORKER_SCENE_THRESHOLD", 0.28),
    fallbackIntervalSeconds: intEnv("WORKER_FALLBACK_INTERVAL_SECONDS", 15),
    frameWidth: intEnv("WORKER_FRAME_WIDTH", 1280),
    ffmpegPath: process.env.FFMPEG_PATH ?? "ffmpeg",
    ffprobePath: process.env.FFPROBE_PATH ?? "ffprobe",
    tempBaseDir: process.env.WORKER_TEMP_DIR ?? "/tmp/drishtiai-worker",
    workerMode: process.env.WORKER_MODE === "sqs" ? "sqs" : "job",
    pollWaitSeconds: intEnv("SQS_POLL_WAIT_SECONDS", 20),
    maxVideoDurationSeconds: intEnv("MAX_VIDEO_DURATION_SECONDS", 900),
    transcriptionTimeoutSeconds: intEnv("WORKER_TRANSCRIPTION_TIMEOUT_SECONDS", 1800),
    transcriptionPollSeconds: intEnv("WORKER_TRANSCRIPTION_POLL_SECONDS", 10),
    analysisTimeoutSeconds: intEnv("WORKER_ANALYSIS_TIMEOUT_SECONDS", 1200),
  };
}
