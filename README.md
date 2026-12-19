# DrishtiAI — Learn without limitations

DrishtiAI is an accessible EdTech SaaS platform that transforms educational videos into inclusive learning experiences with synchronized audio descriptions, searchable transcripts, keyboard-first playback controls, and a clean service boundary for contextual Q&A tutoring.

> **Team Ownership Boundary:** This repository contains the Next.js frontend, Express backend, FFmpeg video processing worker, AWS CDK infrastructure, shared API contracts, and AWS integrations (Cognito, S3, DynamoDB, Transcribe, Polly, SQS, Step Functions, ECS Fargate). The **Python FastAPI AI engine** (Amazon Bedrock, visual gap detection, AI description generation, and tutor intelligence) is owned separately by the AI teammate and integrated exclusively through `contracts/`.

## Features
- **Premium Accessible Frontend (Next.js 16 + React 19 + Tailwind CSS 4)**:
  - Landing page (`/`), Cognito auth pages (`/login`, `/register`, `/forgot-password`, `/reset-password`), Dashboard (`/dashboard`), Uploader (`/dashboard/upload`), Video Library (`/dashboard/videos`), Video Learning Workspace (`/dashboard/videos/[videoId]`), Settings (`/dashboard/settings`), System Status (`/health`).
  - Light & dark themes, high-contrast mode, font scaling, reduced motion, skip links, visible focus rings, ARIA live announcements, full keyboard shortcuts.
- **Direct Private S3 Uploads**:
  - Presigned PUT URLs for standard videos (`<= 25 MB`) and automatic multipart uploads for large videos (`<= 500 MB`).
  - Cancel, retry, progress bar, server-side `HeadObject` verification, and private key layout `uploads/{env}/{userId}/{videoId}/original.{ext}`.
- **FFmpeg Video Processing Worker (`workers/video-worker/`)**:
  - Containerized Docker worker for ECS Fargate / local execution: FFprobe metadata, 16 kHz mono WAV audio extraction for Transcribe, thumbnail creation, scene-change + interval keyframe extraction with SHA-256 deduplication, and versioned `manifest.json` generation.
- **AWS Service Integrations**:
  - Amazon Cognito JWT verification (`jwks-rsa` + `jsonwebtoken`) with strict ownership enforcement.
  - Amazon DynamoDB single-table architecture (`PK`/`SK` + `GSI1`, zero table scans).
  - Amazon Transcribe job management & timestamped transcript normalization.
  - Amazon Polly text-to-speech synthesis ONLY (SSML rate, text chunking, skips rejected descriptions).
  - Amazon SQS (+ DLQ) & Step Functions orchestration.
- **Synchronized Video Player & Audio Descriptions**:
  - Clock-anchored audio description scheduler (`src/lib/audio-sync.ts`) with seek reset, non-overlapping queue, replay, previous/next cue navigation, volume/speed controls, timeline markers, and searchable clickable transcript.
- **Versioned AI Service Contracts (`contracts/`)**:
  - Formal JSON Schema Draft 2020-12 specs + Zod validators + static mock fixture adapter (`USE_MOCK_AI=true`).

## Repository Structure
```
DrishtiAI/
├── frontend/               # Next.js 16 + React 19 + Tailwind CSS 4 SaaS app
├── backend/                # Express 5 + TypeScript REST API & AWS integrations
├── workers/video-worker/   # Dockerized FFmpeg/FFprobe ECS Fargate worker
├── contracts/              # Shared v1.0 JSON Schemas & mock fixtures
├── infrastructure/cdk/     # AWS CDK v2 TypeScript infrastructure stacks
├── docs/                   # Architecture, API, DB, Pipeline, Security & Setup docs
├── .github/workflows/      # CI & OIDC-based AWS CDK deployment workflows
└── docker-compose.yml      # Local multi-service development environment
```

## Quick Start (Local Mock Mode — No AWS Account Needed)
1. Copy env templates:
   ```bash
   cp backend/.env.example backend/.env
   cp frontend/.env.example frontend/.env.local
   ```
2. Start backend (`http://localhost:4000`):
   ```bash
   npm --prefix backend install
   npm --prefix backend run dev
   ```
3. Start frontend (`http://localhost:3000`):
   ```bash
   npm --prefix frontend install
   npm --prefix frontend run dev
   ```
4. Open `http://localhost:3000`, register an account, upload a video, and explore the workspace! API OpenAPI docs are available at `http://localhost:4000/api/docs`.

## Testing
```bash
npm --prefix backend test
npm --prefix workers/video-worker test
npm --prefix frontend run test:unit
npm --prefix frontend run typecheck && npm --prefix frontend run lint
```

## Documentation
- [Architecture](docs/ARCHITECTURE.md)
- [API Reference](docs/API.md)
- [Database Schema](docs/DATABASE.md)
- [AWS Setup](docs/AWS_SETUP.md)
- [Video Processing Pipeline](docs/VIDEO_PIPELINE.md)
- [AI Integration Contract](docs/AI_INTEGRATION.md)
- [Security & Privacy](docs/SECURITY.md)
- [Local Development](docs/LOCAL_DEVELOPMENT.md)
- [Implementation Status](docs/IMPLEMENTATION_STATUS.md)
