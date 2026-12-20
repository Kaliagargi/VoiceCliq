# Video processing

How an uploaded video becomes timestamped audio descriptions. Stage names are the values stored on
the job record (`currentStage`) and shown in the UI as "Step n of 7".

```mermaid
sequenceDiagram
    participant B as Browser
    participant E as Express backend
    participant S3 as S3 (private)
    participant SF as Step Functions
    participant W as Video worker (Fargate task)
    participant T as Amazon Transcribe
    participant AI as AI service (FastAPI + pipeline)
    participant G as Gemini API
    participant P as Amazon Polly
    B->>E: POST /videos/upload-url
    E-->>B: presigned PUT (5 min)
    B->>S3: PUT original video
    B->>E: POST /videos/:id/complete-upload
    E->>S3: HeadObject (exists, real size)
    E->>SF: StartExecution (one per job)
    SF->>W: RunTask (JOB_PAYLOAD)
    W->>S3: download, ffprobe, audio, thumbnail, frames
    W->>E: /internal/pipeline/transcription (start, then poll)
    E->>T: StartTranscriptionJob / GetTranscriptionJob
    W->>E: /internal/pipeline/analyze-and-synthesize (manifest 1.1)
    E->>AI: POST /analyze (X-API-Key)
    AI->>S3: download original + transcript
    AI->>G: Files API upload, one call per 60 s clip
    AI-->>E: VideoAnalysisOutput 1.1 (validated with Zod)
    E->>P: SynthesizeSpeech for each required description
    E->>E: save descriptions, job completed
    B->>E: GET /videos/:id/status (polling)
```

| Step | Stage | Where | What actually happens |
|---|---|---|---|
| 1 | `queued` | backend | Job created; `complete-upload` is idempotent, so a double click reuses the job |
| 2 | `downloading` | worker | Original copied to a private temp dir (always removed afterwards) |
| 3 | `extracting_media` | worker | FFprobe metadata and duration limit (`MAX_VIDEO_DURATION_SECONDS`), 16 kHz mono WAV (skipped if no audio), thumbnail, scene-change frames (deduplicated by SHA-256, capped by `WORKER_MAX_FRAMES`) |
| 4 | `transcribing` | backend + Transcribe | Started once per attempt, polled by the worker every 10 s; a video without audio gets an explicit empty transcript (`provider: "none"`) |
| 5 | `awaiting_ai_analysis` | AI service | See [AI_PIPELINE.md](AI_PIPELINE.md) |
| 6 | `validating_descriptions` | backend | Output validated against the contract; invalid output fails the job with `AI_CONTRACT_VIOLATION` |
| 7 | `synthesizing_audio` | backend + Polly | MP3 per description with `requiresDescription: true`, in the learner's voice and rate |

## Media handling

| Case | Behaviour | Tested |
|---|---|---|
| MP4, MOV, WebM | Accepted end to end (browser, backend validator, worker, AI service, Gemini) | MP4 in E2E; MOV/WebM mapping unit-tested only |
| MKV and other types | Rejected at `upload-url` (400) | E2E failure script |
| Over 500 MB | Rejected at `upload-url` and again at `complete-upload` using the stored object's real size | E2E (request); stored-size check by code review only |
| Corrupt or not a video | FFprobe fails; job `failed` with `VIDEO_UNREADABLE`, no model call | E2E + unit |
| Longer than the limit | `VIDEO_TOO_LONG` in worker and AI service | unit |
| No audio track | Empty transcript, descriptions still produced | unit (AI service) |
| Transcript running past the end | Clamped before gap scheduling | unit (found by E2E) |

All FFmpeg/FFprobe calls pass arguments as arrays (`spawn`/`subprocess.run` without a shell).

## Retries and duplicates

- Step Functions retries a failed worker task twice (15 s, then 30 s).
- The backend ignores `analyze-and-synthesize` for a job that is already `completed`.
- The AI service caches each finished analysis by `jobId` for `ANALYSIS_CACHE_DAYS`, so a retry after a dropped connection never pays Gemini twice. Timeouts are not retried by the backend.
- `POST /api/jobs/:jobId/retry` re-dispatches a failed job (max 5); a failed transcription gets a new Transcribe job name.

## Local modes

| Mode | Storage | Transcript | Analysis | Speech |
|---|---|---|---|---|
| Default (`USE_MOCK_AWS=true`, `USE_MOCK_AI=true`) | in memory | labelled mock | fixture, banner "Test data, not real AI output" | browser speech |
| Mock AWS + real AI (`USE_MOCK_AI=false`) | in memory, AI reads via `STORAGE_MODE=backend-mock` | labelled mock | real AI service | browser speech |
| Real AWS (`USE_MOCK_AWS=false`) | S3 | Amazon Transcribe | real AI service | Polly |

With mock AWS the worker is not used; `runMockPipeline` in the backend stands in for steps 2–4.
