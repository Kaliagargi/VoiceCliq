# DrishtiAI — Security & Privacy

## Authentication & Authorization
- Production mode uses **Amazon Cognito JWT verification** via `jwks-rsa` + `jsonwebtoken` (`RS256`, issuer & audience checks).
- Mock auth (`AUTH_MODE=mock`) is **hard-blocked** whenever `NODE_ENV=production`.
- Every protected route extracts identity exclusively from the verified token — client-supplied `userId` values are never trusted.
- Ownership checks (`assertOwnership`) protect every video, job, description, transcript, and tutor conversation.

## Backend Hardening
- `helmet` security headers, strict CORS origin allowlist, `2 MB` JSON body limit, request ID tracing.
- Sliding-window rate limiting on general API and auth endpoints.
- Strict Zod validation on params, query, body, and incoming external AI contract payloads.
- Filename sanitization, extension allowlist, and object-key path traversal guards (`assertSafeObjectKey`).
- Structured JSON logger redacting passwords, tokens, API keys, and secrets.
- Global error handler never leaks stack traces or internal secrets.

## AWS & Data Privacy
- Private S3 buckets (`BLOCK_ALL` public access, SSL enforced, AES-256 SSE).
- Short-lived presigned URLs for uploads (300s) and downloads (900s).
- Least-privilege IAM roles scoped to `uploads/*` read and `processed/*` read/write on ECS workers.
- External AI service credentials stored in AWS Secrets Manager (no hardcoded keys).
- Cascading deletion removes original video, derived frames/audio/transcripts, descriptions, jobs, and metadata when a user deletes a video.
- **Retention policy**: Incomplete multipart uploads expire after 2 days; raw Transcribe outputs expire after 30 days; user media persists until explicitly deleted by the owner.
