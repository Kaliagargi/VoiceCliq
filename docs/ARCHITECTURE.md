# DrishtiAI — System Architecture

## High-Level Flow

```mermaid
flowchart LR
  User["Browser (Next.js 16)"] -->|HTTPS + Bearer JWT| API["Express 5 REST API"]
  User -->|Presigned PUT / Multipart| S3["Private S3 Bucket"]
  API -->|Auth Verification| Cognito["Amazon Cognito"]
  API -->|CRUD / Queries| DDB["DynamoDB Single-Table"]
  API -->|Enqueue Job| SQS["SQS + DLQ"]
  API -->|Start Workflow| SFN["Step Functions"]
  SFN -->|RunTask| ECS["ECS Fargate FFmpeg Worker"]
  ECS -->|Read Original / Write Frames & Audio| S3
  API -->|Start/Normalize| Transcribe["Amazon Transcribe"]
  Transcribe -->|Raw & Normalized JSON| S3
  API -->|POST /analyze & /tutor/ask| AI["External FastAPI AI Service (Teammate)"]
  API -->|TTS Only| Polly["Amazon Polly"]
  Polly -->|Private MP3 Tracks| S3
```

## Key Architectural Principles
1. **Strict Ownership Boundary**: The Express API never performs AI reasoning or Amazon Bedrock calls. It sends versioned `contracts/` payloads to the private FastAPI service and strictly validates responses with Zod before persistence.
2. **Zero Direct Browser-to-AI or AI-to-DB Access**: The frontend only talks to Express. The AI service never writes directly to DynamoDB.
3. **Private Media Everywhere**: Original videos, extracted frames, transcripts, and Polly audio tracks reside in a private encrypted S3 bucket with Block Public Access enabled. Access uses short-lived presigned URLs after ownership verification.
4. **Clear Mode Separation**: `AUTH_MODE`, `USE_MOCK_AWS`, and `USE_MOCK_AI` cleanly toggle between local/CI mock adapters and live AWS/FastAPI services.
