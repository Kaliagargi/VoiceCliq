# DrishtiAI — AI Integration Contract (For AI Teammate)

This document defines the exact integration boundary between the **Express backend / media pipeline** and the **Python FastAPI AI service**.

## Architectural Boundaries
- The Express backend calls your private FastAPI endpoints using `AI_SERVICE_URL`, `AI_SERVICE_API_KEY`, and `AI_SERVICE_TIMEOUT_MS`.
- Send `X-API-Key` and `X-Contract-Version: 1.0` headers for service-to-service authentication.
- FastAPI must **never** be exposed publicly and must **never** write directly to DynamoDB.
- Express strictly validates every response against the Zod mirrors of `contracts/schemas/*.schema.json`. Invalid responses fail with `AI_CONTRACT_VIOLATION` and are not persisted or sent to Amazon Polly.

## Endpoints Required from FastAPI Service

### 1. `POST {AI_SERVICE_URL}/analyze`
- **Request Schema**: `contracts/schemas/video-analysis-input.schema.json`
- **Response Schema**: `contracts/schemas/video-analysis-output.schema.json`
- **Fixture Examples**: `contracts/examples/video-analysis-input.example.json` & `video-analysis-output.example.json`
- **Key behavior**:
  - Read `transcriptObjectKey` and `frames[].objectKey` from the private S3 bucket.
  - Set `requiresDescription: false` on visual moments that do not need spoken description — Polly TTS will automatically skip them.
  - Return exact `jobId`, `videoId`, and `schemaVersion: "1.0"`.

### 2. `POST {AI_SERVICE_URL}/tutor/ask`
- **Request Schema**: `contracts/schemas/tutor-request.schema.json`
- **Response Schema**: `contracts/schemas/tutor-response.schema.json`
- **Fixture Examples**: `contracts/examples/tutor-request.example.json` & `tutor-response.example.json`
- **Key behavior**:
  - Express pre-fetches nearby transcript segments and descriptions around `currentTimestamp` (±45s) and supplies recent conversation `history`.
  - Return `answer`, timestamped `citations`, and optional `followUpQuestions`.

## Testing Integration Locally
1. Start your FastAPI server locally (e.g. `http://localhost:8000`).
2. Configure `backend/.env`:
   ```env
   USE_MOCK_AI=false
   AI_SERVICE_URL=http://localhost:8000
   AI_SERVICE_API_KEY=your-shared-dev-key
   ```
3. Restart Express and test `/dashboard/videos/[videoId]` Tutor tab and `POST /api/internal/pipeline/analyze-and-synthesize`.
