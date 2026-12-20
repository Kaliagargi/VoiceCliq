# Troubleshooting

## Local

| Symptom | Cause | Fix |
|---|---|---|
| Job stays at "Waiting to start" locally | Mock AWS mode processes jobs in the backend after 0.6 s; the backend was restarted mid-job (in-memory store) | Upload again; the in-memory store is lost on restart |
| Job fails with `AI_SERVICE_NOT_CONFIGURED` | `USE_MOCK_AI=false` but `AI_SERVICE_URL` empty | Set `AI_SERVICE_URL=http://localhost:8000` |
| Job fails with `AI_SERVICE_KEY_NOT_CONFIGURED` / `UNAUTHORIZED` | `AI_SERVICE_API_KEY` missing on the AI service or different from the backend's | Use the same value (≥ 16 characters) in both |
| Job fails with `AI_NOT_CONFIGURED` | No `DRISHTIAI_INTENT_MODEL`/`GEMINI_API_KEY` on the AI service | Set them, restart the AI service |
| Job fails with `OBJECT_NOT_FOUND` locally | AI service in `STORAGE_MODE=s3` while the backend uses mock AWS | `STORAGE_MODE=backend-mock`, `BACKEND_INTERNAL_URL=http://localhost:4000` |
| "Test data, not real AI output" banner | `USE_MOCK_AI=true` | Expected in default local mode |
| Descriptions read by a robotic voice | Mock AWS (no Polly) uses browser speech | Expected locally |
| `next build` fails fetching Google Fonts | No internet access to fonts.googleapis.com | Build with internet access; `next dev` falls back automatically |
| `test_whisper_asr` errors with `No module named numpy` | Only `requirements-live.txt` installs numpy | `pip install -r ai/requirements-live.txt` |
| Port 8000 in use | DynamoDB Local used to map to 8000 | It now maps to 8001 (`--profile aws-local`) |

## AWS (Profile A)

| Symptom | Where to look | Fix |
|---|---|---|
| CloudFront 502/504 | Session Manager: `sudo systemctl status drishtiai`, `sudo docker compose -f /opt/drishtiai/compose.yaml ps` | `sudo cloud-init status --long` for first-boot errors; `sudo systemctl restart drishtiai` |
| CloudFront 403 from nginx | origin header mismatch | Redeploy with the same `.origin-verify-<env>` file; never delete it between deploys |
| Containers missing after deploy | `start.sh` failed: image tag not in ECR, or secrets unreadable | `sudo journalctl -u drishtiai`; publish the tag first; check the instance role |
| Host killed processes (OOM) | `dmesg | grep -i oom` | Use `--context hostInstanceType=t3.medium` |
| Upload fails with a CORS error | Bucket CORS still has the placeholder origin | Run the deploy script again (second pass sets the CloudFront URL) |
| Job stuck at "Waiting to start" | Step Functions console: no execution | Backend log: `STEP_FUNCTIONS_STATE_MACHINE_ARN` missing or `states:StartExecution` denied |
| Execution fails immediately | Step Functions -> task stopped reason | `CannotPullContainerError`: worker tag not in ECR; `ResourceInitializationError`: SSM/secret access or no public IP |
| Worker log "Backend /pipeline/transcription unreachable" | `/drishtiai/<env>/video-worker` | Host security group must allow 4000 from the worker security group; SSM parameter `/drishtiai/<env>/backend-internal-url` must hold the host's private IP (redeploy AppHost) |
| `TRANSCRIPTION_FAILED` | Transcribe console -> job -> failure reason | Usually unsupported language code or silent audio; set the video language |
| `AccessDenied` on S3 in logs | CloudWatch | Instance role covers the media bucket; Transcribe reads with the caller's (backend) role |
| `AI_PROVIDER_ERROR` | AI service log | Gemini key, model access, quota or billing; check with `scripts/list_gemini_models.py` |
| `AI_INVALID_OUTPUT` | AI service log | Model returned unparseable JSON; retry the job; if repeatable, pin a different model |
| `AI_CONTRACT_VIOLATION` | Backend log (issues listed) | AI service and backend on different contract versions: deploy matching images |
| `AI_BUSY` | AI service log | Another analysis held the slot for 10 minutes; raise `MAX_CONCURRENT_ANALYSES` only on a bigger host |
| Login works but `/lessons` returns 401 | AI service calls `PROFILE_URL` | Must be `http://127.0.0.1:4000/api/users/me` on the host |
| Long YouTube lesson submissions time out | CloudFront origin timeout is 60 s | Request a CloudFront origin read timeout increase (up to 180 s) or use shorter videos; uploaded videos are not affected (they process in the background) |
| No verification email | Cognito default email limit | Configure SES for the user pool |
