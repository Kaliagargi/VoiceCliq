# DrishtiAI — REST API Reference

Base URL: `http://localhost:4000/api` | Interactive OpenAPI spec: `/api/docs` & `/api/docs.json`

All success responses use the envelope:
```json
{ "success": true, "data": {}, "message": "Operation successful" }
```

All error responses use:
```json
{ "success": false, "error": { "code": "ERROR_CODE", "message": "Human readable message" }, "message": "..." }
```

## Endpoints

### System
- `GET /api/health` — Liveness & active runtime modes (`auth`, `aws`, `aiService`).

### Auth (`/api/auth`)
- `POST /api/auth/register` — Register account (`name`, `email`, `password`).
- `POST /api/auth/login` — Authenticate and receive `accessToken`, `idToken`, `refreshToken`, `user`.
- `POST /api/auth/refresh` — Refresh tokens.
- `POST /api/auth/logout` *(Auth)* — Sign out (global sign-out in Cognito mode).
- `POST /api/auth/verify-email` — Confirm email code.
- `POST /api/auth/resend-code` — Resend verification code.
- `POST /api/auth/forgot-password` — Trigger password reset code.
- `POST /api/auth/reset-password` — Confirm reset code and update password.

### Videos (`/api/videos`, Auth Required)
- `POST /api/videos/upload-url` — Generate presigned S3 PUT URL (`<= 500 MB`).
- `POST /api/videos/multipart/initiate` — Initiate multipart upload for large videos.
- `POST /api/videos/:videoId/multipart/part-url` — Sign multipart chunk URL.
- `POST /api/videos/:videoId/multipart/complete` — Assemble parts, verify, and queue processing.
- `POST /api/videos/:videoId/multipart/abort` — Abort multipart upload and clean up record.
- `POST /api/videos/:videoId/complete-upload` — Verify uploaded S3 object via `HeadObject`, register job, enqueue processing.
- `POST /api/videos` — Register an existing user-namespaced video object.
- `GET /api/videos` — List user's videos with `search`, `status`, `sortBy`, `sortOrder`, `limit`, `cursor`, plus real calculated `analytics`.
- `GET /api/videos/:videoId` — Video details with signed playback/thumbnail URLs and latest job.
- `DELETE /api/videos/:videoId` — Cascade delete S3 video/derived assets, descriptions, jobs, and DynamoDB record.
- `GET /api/videos/:videoId/status` — Current video & job stage/progress.
- `GET /api/videos/:videoId/descriptions` — Accepted audio descriptions with signed Polly MP3 URLs.
- `GET /api/videos/:videoId/transcript` — Normalized timestamped transcript JSON from S3.

### Jobs (`/api/jobs`, Auth Required)
- `GET /api/jobs/:jobId` — Retrieve full job record (ownership enforced).
- `GET /api/jobs/:jobId/status` — Stage & progress percentage.
- `POST /api/jobs/:jobId/retry` — Re-queue a failed job (max 5 retries).

### Tutor Integration Proxy (`/api/tutor`, Auth Required)
- `POST /api/tutor/ask` — Validates question & timestamp, retrieves nearby transcript/description context, forwards to external FastAPI `/tutor/ask`, validates response, persists conversation.
- `GET /api/tutor/conversations` — List user's conversations (optional `?videoId=`).
- `GET /api/tutor/conversations/:conversationId` — Retrieve full conversation messages.
- `DELETE /api/tutor/conversations/:conversationId` — Delete conversation.

### Users (`/api/users`, Auth Required)
- `GET /api/users/me` — Fetch profile.
- `PATCH /api/users/me` — Update display name.
- `GET /api/users/me/preferences` — Fetch accessibility/AD preferences & supported Polly voices.
- `PATCH /api/users/me/preferences` — Update preferences.

### Internal Service Webhooks (`/api/internal`, `X-Internal-API-Key` Required)
- `POST /api/internal/pipeline/progress` — Worker stage/progress callback.
- `POST /api/internal/pipeline/analyze-and-synthesize` — Validate manifest, call external AI service, persist descriptions, run Polly TTS.
