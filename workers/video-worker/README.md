# DrishtiAI Video Processing Worker

Containerized FFmpeg / FFprobe worker responsible for deterministic media extraction before transcription and AI analysis. It **does not** perform AI understanding or Bedrock calls.

## Responsibilities
1. Download private original video from S3 into a scoped temporary directory.
2. Probe duration, codecs, resolution, FPS, and audio track presence via `ffprobe`.
3. Extract mono 16kHz PCM WAV audio for Amazon Transcribe (gracefully skipped when silent/no audio).
4. Generate a JPEG thumbnail.
5. Extract deduplicated representative frames using scene-change detection + interval fallback.
6. Upload derived assets to `processed/{env}/{userId}/{videoId}/`.
7. Write versioned `manifest.json` matching `contracts/schemas/video-analysis-input.schema.json`.
8. Clean up all temporary files regardless of success or failure.

## Modes
- **Single-job mode (ECS RunTask / Step Functions)**: pass `JOB_PAYLOAD` JSON env var.
- **SQS polling mode**: set `WORKER_MODE=sqs` and `SQS_PROCESSING_QUEUE_URL`.

## Build & Run
```bash
docker build -t drishtiai-video-worker .
docker run --rm --env-file .env drishtiai-video-worker
```
