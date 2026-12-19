# DrishtiAI — Local Development Guide

## Option 1: Direct Node.js (Recommended — Zero AWS Required)
1. Copy env files:
   ```bash
   cp backend/.env.example backend/.env
   cp frontend/.env.example frontend/.env.local
   ```
   Defaults use `AUTH_MODE=mock`, `USE_MOCK_AWS=true`, and `USE_MOCK_AI=true`.
2. Start backend:
   ```bash
   npm --prefix backend run dev
   ```
3. Start frontend:
   ```bash
   npm --prefix frontend run dev
   ```
4. Visit `http://localhost:3000`, register any test account, and test upload -> mock processing -> video workspace -> audio description cues -> transcript -> tutor proxy!

## Option 2: Docker Compose
```bash
# Core frontend + backend
docker compose up --build

# Include FFmpeg video-worker
docker compose --profile worker up --build

# Include DynamoDB Local
docker compose --profile aws-local up --build
```

## Connecting Real AWS Services
Set `AUTH_MODE=cognito`, `USE_MOCK_AWS=false`, and populate your AWS resource identifiers in `backend/.env`. Authentication uses the standard AWS SDK credential chain (`AWS_PROFILE` / SSO / IAM role).

## Connecting Teammate's FastAPI AI Service
Set `USE_MOCK_AI=false`, `AI_SERVICE_URL=http://localhost:8000`, and `AI_SERVICE_API_KEY=<shared-key>` in `backend/.env`.
