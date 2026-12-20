# DrishtiAI Shared Contracts (`v1.0`)

These versioned JSON Schemas define the strict service-to-service boundary between the **Express backend / pipeline** and the **external FastAPI AI service** (owned by the AI teammate).

## Rules
1. The frontend **never** calls the FastAPI AI service directly. All traffic flows through Express.
2. The AI service **never** writes directly to DynamoDB. Express validates every response against these schemas with Zod before persisting and triggering Amazon Polly TTS.
3. All object references use **private S3 keys** (`transcriptObjectKey`, `frames[].objectKey`, `evidence.frameObjectKey`). No public URLs are exchanged.
4. Breaking changes must increment `schemaVersion` (e.g. `1.1`, `2.0`).

## Schemas
- `schemas/video-analysis-input.schema.json` — Sent to `POST {AI_SERVICE_URL}/analyze`
- `schemas/video-analysis-output.schema.json` — Returned from `POST {AI_SERVICE_URL}/analyze`
- `schemas/tutor-request.schema.json` — Sent to `POST {AI_SERVICE_URL}/tutor/ask`
- `schemas/tutor-response.schema.json` — Returned from `POST {AI_SERVICE_URL}/tutor/ask`

## Fixtures (`examples/`)
Static mock payloads used exclusively when `USE_MOCK_AI=true` or during automated contract/integration testing.
