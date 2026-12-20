# DrishtiAI — Video Processing Pipeline

## End-to-End Stages
1. **Upload URL (`POST /api/videos/upload-url` or multipart)** — Backend validates format/size and writes record (`pending_upload`).
2. **Direct S3 Upload** — Browser uploads to `uploads/{env}/{userId}/{videoId}/original.{ext}`.
3. **Upload Verification (`POST /api/videos/:videoId/complete-upload`)** — Backend verifies object via `HeadObject`, creates `ProcessingJob`, enqueues SQS message, and starts Step Functions execution.
4. **FFmpeg Worker (`workers/video-worker/`)**:
   - Downloads video to isolated temporary directory (always cleaned up in `finally`).
   - Runs `ffprobe` for duration, resolution, codec, FPS, and audio track check.
   - Extracts mono 16 kHz PCM WAV audio for Amazon Transcribe (skips gracefully if no audio track).
   - Generates thumbnail (`thumbnail.jpg`).
   - Runs scene-change detection + interval fallback with `showinfo` timestamp parsing and SHA-256 deduplication, capped at `WORKER_MAX_FRAMES`.
   - Uploads artifacts to `processed/{env}/{userId}/{videoId}/` and writes `manifest.json`.
5. **Amazon Transcribe** — Backend/orchestration runs transcription, normalizes `audio_segments`/word items into timestamped `transcript.json` saved in S3.
6. **External AI Service Boundary** — Express sends validated `VideoAnalysisInput` manifest to teammate's private FastAPI `/analyze` and validates returned `VideoAnalysisOutput` with Zod.
7. **Amazon Polly (TTS Only)** — Generates MP3 speech audio only for items with `requiresDescription === true`, with SSML speech rate, text chunking, retries, and private S3 storage.
8. **Completion** — Descriptions and signed audio keys are persisted in DynamoDB and job/video status moves to `completed`.
