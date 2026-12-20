# Local development

## Mode A — Node.js and Python directly

Prerequisites: Node.js 22, Python 3.12+, FFmpeg/FFprobe on `PATH` (`winget install Gyan.FFmpeg` on Windows).

```powershell
# one-time
npm ci --prefix backend; npm ci --prefix frontend; npm ci --prefix workers/video-worker
Copy-Item backend/.env.example backend/.env
Copy-Item frontend/.env.example frontend/.env.local
Copy-Item ai/.env.example ai/.env
cd ai; py -3.12 -m venv .venv; .\.venv\Scripts\pip install -r requirements-service.txt; cd ..
```

Pick how real the AI should be:

| Goal | backend/.env | ai/.env |
|---|---|---|
| UI only, no keys (default) | `USE_MOCK_AWS=true`, `USE_MOCK_AI=true` | AI service optional |
| Real AI analysis, no AWS | `USE_MOCK_AWS=true`, `USE_MOCK_AI=false`, `AI_SERVICE_URL=http://localhost:8000`, `AI_SERVICE_API_KEY=<same>` | `AI_SERVICE_API_KEY=<same>`, `STORAGE_MODE=backend-mock`, `GEMINI_API_KEY`, `DRISHTIAI_INTENT_MODEL=gemini-3.8-flash` |
| Everything real | additionally `USE_MOCK_AWS=false`, `AUTH_MODE=cognito`, resource names from the deployed stacks, `AWS_PROFILE` | `STORAGE_MODE=s3`, `AWS_S3_BUCKET` |

Start (three terminals):

```powershell
npm --prefix backend run dev                                     # http://localhost:4000/api/health
cd ai; .\.venv\Scripts\python -m uvicorn server:app --port 8000   # http://localhost:8000/health
npm --prefix frontend run dev                                    # http://localhost:3000
```

**YouTube and PDF lessons** are under Dashboard → *YouTube & PDF Lessons* (pasting a YouTube link into the dashboard search also offers it). Every new lesson waits for a teacher's review. With mock auth, register a second account with an email listed in `MOCK_EDUCATOR_EMAILS` (default in the template: `teacher@example.com`) to review and approve; the learner account then sees the lesson.

In mock AWS mode uploads go to the backend's memory and processing runs inside the backend (`runMockPipeline`), with a labelled mock transcript. The video worker is used only with real AWS (`WORKER_MODE=sqs`, or Step Functions in AWS).

## Mode B — Docker Compose

```powershell
Copy-Item .env.example .env     # optional: Gemini values, USE_MOCK_AI=false
docker compose up --build       # frontend :3000, backend :4000, AI service :8000
docker compose --profile worker up --build    # + video worker against real AWS (needs AWS profile)
docker compose --profile aws-local up         # + DynamoDB Local on :8001
```

Containers reach each other by service name (`http://backend:4000`, `http://ai:8000`).

## Tests

```powershell
npm --prefix backend test; npm --prefix backend run typecheck
npm --prefix workers/video-worker test
npm --prefix frontend run typecheck; npm --prefix frontend run lint; npm --prefix frontend run test:unit
cd ai; .\.venv\Scripts\pip install -r requirements-live.txt; .\.venv\Scripts\python -m unittest discover -s tests; cd ..
cd infrastructure/cdk; npm ci; npx cdk synth --context env=development; cd ../..
```

### End-to-end test (no keys, no AWS)

Runs the real backend, the real AI service (FFprobe, pipeline algorithms, contracts) and a Gemini **test double** whose outputs start with `[TEST DOUBLE]`.

```bash
# bash (Git Bash or WSL); PowerShell: set the variables with $env:NAME="value"
KEY=e2e-internal-ai-key-0123456789abcdef
(cd backend && AUTH_MODE=mock USE_MOCK_AWS=true USE_MOCK_AI=false AI_SERVICE_URL=http://127.0.0.1:8000 AI_SERVICE_API_KEY=$KEY npx tsx src/server.ts) &
AI_SERVICE_API_KEY=$KEY STORAGE_MODE=backend-mock BACKEND_INTERNAL_URL=http://127.0.0.1:4000 python scripts/e2e/ai_with_test_double.py --port 8000 &
scripts/e2e/make-test-video.sh /tmp/lesson.mp4
node tests/integration/upload-to-descriptions.e2e.mjs /tmp/lesson.mp4
node tests/integration/failure-scenarios.e2e.mjs
cd frontend && npx playwright install chromium && E2E_FULL_STACK=1 E2E_VIDEO=/tmp/lesson.mp4 npx playwright test
```

With a real Gemini key, start `ai/server.py` normally instead of the test-double launcher and run the API script with `E2E_EXPECT_TEST_DOUBLE=false` (costs a few cents).
