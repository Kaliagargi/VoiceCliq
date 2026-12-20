# AWS deployment guide

This guide deploys the code on this branch. Nothing in it has been run against a real AWS account
yet (no credentials were available during the integration); the CDK app synthesizes and the
scripts pass a syntax check, but treat your first deployment as the first test and follow
Step 8 closely.

**Use Profile A first.** It costs about $24 a month while idle (Step 10), has no load balancer or
NAT gateway, and runs everything a demo needs. Move to Profile B only when you need autoscaling or
high availability.

## Profile A at a glance

```mermaid
flowchart LR
    B[Browser] -->|HTTPS| CF[CloudFront<br/>xxxx.cloudfront.net]
    CF -->|HTTP + secret header<br/>CloudFront IPs only| H
    subgraph H[EC2 t3.small, public subnet]
      N[nginx :80] --> F[Next.js :3000]
      N -->|/api/*| E[Express :4000]
      N -->|/lessons*| A[AI service :8000]
      E --> A
    end
    B -->|presigned PUT/GET| S3[(S3)]
    E --> D[(DynamoDB)] & C[Cognito] & T[Transcribe] & P[Polly] & SF[Step Functions]
    SF --> W[Fargate task per video] -->|private IP :4000| E
    A --> G[Gemini API]
```

| Stack (`infrastructure/cdk`) | Creates | Idle cost |
|---|---|---|
| `DrishtiAI-<env>-Network` | VPC, 2 public + 2 isolated subnets, S3/DynamoDB gateway endpoints, worker security group. **No NAT gateway** in development. | none |
| `-Storage` | Private, encrypted media bucket with CORS for the app URL, lifecycle rules | storage only |
| `-Database` | DynamoDB table (on-demand) with GSI1 | none when idle |
| `-Auth` | Cognito user pool and web client | none at low volume |
| `-Processing` | Step Functions state machine, ECS cluster, worker task definition, SQS queue + DLQ (spare), two generated secrets, log groups | secrets $0.80 |
| `-AppHost` | EC2 instance with Docker Compose (frontend, backend, AI service, nginx), CloudFront distribution, Gemini secret, SSM parameters, log group | EC2, IPv4, EBS, secret |

## Step 1 — Prerequisites (Windows)

Install, then open a new PowerShell window:

| Tool | Install | Check |
|---|---|---|
| Git | `winget install Git.Git` | `git --version` |
| Node.js 22 | `winget install OpenJS.NodeJS.LTS` | `node -v` (v22.x) |
| Python 3.12 (only to run AI tests locally) | `winget install Python.Python.3.12` | `py -3.12 --version` |
| Docker Desktop | `winget install Docker.DockerDesktop` (enable WSL 2) | `docker version` |
| AWS CLI v2 | `winget install Amazon.AWSCLI` | `aws --version` |
| AWS CDK | used through `npx` from `infrastructure/cdk`; no global install needed | `npx cdk --version` (inside that folder) |

You also need a Gemini API key (Google AI Studio -> Get API key) on a project with billing enabled.

## Step 2 — AWS account preparation

1. **Sign-in identity.** Prefer IAM Identity Center. For a personal or student account an IAM user with access keys also works; give it `AdministratorAccess` only for the first CDK bootstrap and deployment, then reduce.

   ```powershell
   aws configure sso --profile drishtiai          # IAM Identity Center
   # or
   aws configure --profile drishtiai              # access key + secret, region ap-south-1, output json
   aws sts get-caller-identity --profile drishtiai
   $env:AWS_PROFILE = "drishtiai"; $env:AWS_REGION = "ap-south-1"
   ```

2. **Region.** `ap-south-1` (Mumbai) is the default. Transcribe batch is available there. Polly neural voices differ by region and voice; the default voice is `Joanna` (US English). Check that the voices you want offer the neural engine in your region:

   ```powershell
   aws polly describe-voices --engine neural --language-code en-IN --query "Voices[].Id"
   aws polly describe-voices --engine neural --language-code en-US --query "Voices[].Id"
   ```

   Gemini is called over the internet from the host; its region does not depend on AWS.

3. **Billing alerts.** Billing console -> Budgets -> Create budget -> "Monthly cost budget", e.g. $30 with alerts at 50 %, 80 % and 100 %.

4. **Credits.** Billing console -> Credits shows active credits, their expiry and the services they apply to. Do not assume they cover every service used here, and remember the Gemini API is billed by Google, not AWS.

5. **Quotas.** The defaults are enough for Profile A. Check Fargate vCPU and EC2 On-Demand standard instances:

   ```powershell
   aws service-quotas get-service-quota --service-code ec2 --quota-code L-1216C47A   # Running On-Demand Standard instances (vCPU)
   aws service-quotas get-service-quota --service-code fargate --quota-code L-3032A538  # Fargate On-Demand vCPU
   ```

6. **Cognito email.** The user pool sends verification and reset emails with Cognito's built-in sender, which has a low daily limit. Configure SES for anything beyond a demo.

## Step 3 — Configuration checklist

Everything is wired by CDK; you only provide the Gemini values (Step 7). For reference:

| Value | Where it comes from | Secret? |
|---|---|---|
| Bucket, table, Cognito pool/client, state machine ARN | CDK outputs -> SSM parameter `/drishtiai/<env>/host-config` | no |
| `INTERNAL_API_KEY` (worker -> backend) | generated, Secrets Manager `drishtiai/<env>/internal-api-key` | yes |
| `AI_SERVICE_API_KEY` (backend -> AI service) | generated, `drishtiai/<env>/ai-service-api-key` | yes |
| `GEMINI_API_KEY`, `DRISHTIAI_INTENT_MODEL`, `YOUTUBE_API_KEY` | you, Secrets Manager `drishtiai/<env>/gemini` | key: yes |
| Backend URL for the worker | written by AppHost to `/drishtiai/<env>/backend-internal-url` | no |
| CloudFront origin header | `infrastructure/cdk/.origin-verify-<env>` (created by the deploy script, ignored by Git) | yes |

All variables per service: [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md). No AWS access keys are placed on the host or in containers; they use the instance role and task roles.

## Step 4 and 5 — Build images and deploy infrastructure

Docker Desktop must be running. From the repository root:

```powershell
$env:AWS_PROFILE = "drishtiai"; $env:AWS_REGION = "ap-south-1"
.\scripts\aws\publish-images.ps1
#   creates ECR repositories drishtiai/{backend,ai,video-worker,frontend} (scan on push, immutable tags),
#   builds linux/amd64 images and prints the tag, e.g. 3f1c2ab-202612201530

.\scripts\aws\deploy.ps1 -Tag 3f1c2ab-202612201530
#   npm ci, cdk bootstrap, cdk deploy --all (asks before changing IAM/security groups),
#   second pass with the real CloudFront URL on the first run, restarts the host service,
#   writes infrastructure\cdk\outputs-development.json
```

Bash equivalents: `scripts/aws/publish-images.sh` and `scripts/aws/deploy.sh <tag>`.

Manual CDK commands, if you prefer them (run inside `infrastructure\cdk`):

```powershell
npm ci
npx cdk bootstrap aws://<account-id>/ap-south-1
npx cdk synth --context env=development
npx cdk diff  --context env=development --context backendImageTag=<tag> --context aiImageTag=<tag> --context frontendImageTag=<tag> --context workerImageTag=<tag>
npx cdk deploy --all --context env=development --context backendImageTag=<tag> --context aiImageTag=<tag> --context frontendImageTag=<tag> --context workerImageTag=<tag> --context frontendOrigin=https://<distribution>.cloudfront.net --context originVerify=<random hex> --context cloudFrontPrefixListId=<pl-...>
```

Stack outputs: `aws cloudformation describe-stacks --stack-name DrishtiAI-development-AppHost --query "Stacks[0].Outputs"`. `AppUrl` is the application.

**How the host runs the containers.** First boot installs Docker, the Compose plugin, nginx config and a `drishtiai` systemd service. `/opt/drishtiai/start.sh` reads `/drishtiai/<env>/host-config` and the three secrets, writes `backend.env`, `ai.env` and `secrets.env` (mode 600), logs in to ECR, pulls and starts the containers. Container logs go to CloudWatch `/drishtiai/<env>/app-host` (streams `backend`, `ai`, `frontend`). A new image tag means: publish, deploy with the new tag, and the script restarts the service. Shell access: Systems Manager -> Session Manager (no SSH key or port 22).

## Step 6 — Frontend

Profile A serves the Next.js app from the host behind the same CloudFront domain, so `/api` and `/lessons` are same-origin and no CORS configuration is needed between them. The image is built with `NEXT_PUBLIC_API_URL=/api` and an empty `NEXT_PUBLIC_LESSON_API` (both baked in at build time).

S3 CORS, the backend's `FRONTEND_URL` and the lesson service's `WEB_ORIGIN` are set to the CloudFront URL by the second deploy pass.

**Custom domain (optional).** Request an ACM certificate in `us-east-1` for your domain, add it and the alias to the CloudFront distribution (console or a small CDK change), point a CNAME at the distribution, then redeploy with that origin (`-FrontendOrigin` is derived from `AppUrl`, so update `deploy.ps1` or run `cdk deploy` with `--context frontendOrigin=https://your.domain`).

**Amplify Hosting (alternative, not verified).** AWS documents Amplify SSR support for Next.js 12–15; this app uses Next.js 16. If you try it, build with `NEXT_PUBLIC_API_URL=https://<distribution>/api` and `NEXT_PUBLIC_LESSON_API=https://<distribution>`, and deploy with `frontendOrigin` set to the Amplify URL so CORS allows it.

## Step 7 — AI provider configuration

The AI service uses the Gemini Developer API (`google-genai`). The pipeline was evaluated with `gemini-3.8-flash`.

```powershell
# 1. Check the key and list models (uses the free models.list call)
cd ai; py -3.12 -m venv .venv; .\.venv\Scripts\pip install -r requirements-service.txt
$env:GEMINI_API_KEY = "<key>"; .\.venv\Scripts\python scripts\list_gemini_models.py; cd ..

# 2. Store the values (a file keeps the key out of your shell history)
@'
{"GEMINI_API_KEY":"<key>","DRISHTIAI_INTENT_MODEL":"gemini-3.8-flash","YOUTUBE_API_KEY":""}
'@ | Set-Content -NoNewline gemini.json
aws secretsmanager put-secret-value --secret-id drishtiai/development/gemini --secret-string file://gemini.json
Remove-Item gemini.json

# 3. Restart the services so they read it
$id = aws cloudformation describe-stacks --stack-name DrishtiAI-development-AppHost --query "Stacks[0].Outputs[?OutputKey=='InstanceId'].OutputValue" --output text
aws ssm send-command --instance-ids $id --document-name AWS-RunShellScript --parameters 'commands=["systemctl restart drishtiai"]'
```

`YOUTUBE_API_KEY` is only needed for YouTube lessons. Data sent to Google: the uploaded video (deleted from the Files API after each analysis), tutor questions with nearby transcript and descriptions, and PDF crops for lessons. Model limits enforced by the service: 20 Gemini calls per video, 900 s analysed, one analysis at a time.

## Step 8 — Post-deployment verification

Replace `$APP` with `AppUrl`.

| Check | How | Expected |
|---|---|---|
| Frontend | open `$APP` | landing page over HTTPS |
| Backend | `curl.exe -s $APP/api/health` | `"auth":"cognito","aws":"live","aiService":"external-fastapi"` |
| Internal API blocked | `curl.exe -s -o NUL -w "%{http_code}" -X POST $APP/api/internal/pipeline/progress` | `404` |
| Origin locked | `curl.exe -s -o NUL -w "%{http_code}" http://<instance public DNS>/api/health` | `403` (no header) or timeout (not a CloudFront IP) |
| AI service | Session Manager on the host: `curl -s localhost:8000/ready` | `"ready": true` and every check `true` (no secrets are shown) |
| Lesson API | `curl.exe -s -o NUL -w "%{http_code}" $APP/lessons` | `401` without a token |
| Auth | register in the UI, enter the emailed code, sign in | dashboard |
| Upload + queue | upload a 1–2 minute MP4 | status moves through the steps; Step Functions console shows one execution |
| Worker | CloudWatch `/drishtiai/development/video-worker` | "Video processing job completed" |
| Transcript | Transcript tab | text with timestamps, provider `amazon-transcribe` |
| Descriptions | Descriptions tab; note under the player names the Gemini model | timestamps within the video, no `[TEST DOUBLE]` text |
| Speech | play the video | lesson pauses, Polly voice reads the description, lesson resumes |
| Tutor | ask "What is on the screen now?" | answer with citations or labelled general knowledge |

A synthetic test video with an equation slide and a graph: `bash scripts/e2e/make-test-video.sh lesson.mp4` (Git Bash or WSL).

## Step 9 — Monitoring and troubleshooting

| Where | What |
|---|---|
| CloudWatch Logs `/drishtiai/<env>/app-host` | backend, AI service and frontend containers |
| `/drishtiai/<env>/video-worker` | worker tasks |
| `/drishtiai/<env>/step-functions` | failed executions (ERROR level) |
| Step Functions console | one execution per job; failed task -> "Task stopped reason" |
| SQS console | `drishtiai-processing-dlq-<env>` (only used with an SQS worker) |
| Host | Session Manager: `sudo systemctl status drishtiai`, `sudo docker compose -f /opt/drishtiai/compose.yaml ps`, `sudo cloud-init status --long` |

Common problems and fixes: [TROUBLESHOOTING.md](TROUBLESHOOTING.md).

## Step 10 — Cost estimate

Prices checked on 20 December 2026 for `ap-south-1` where available. Verify before relying on them; Gemini prices in particular change on 1 January 2027.

**Idle (no videos), per month**

| Item | Calculation | USD |
|---|---|---|
| EC2 t3.small | $0.0224/h on demand × 730 h | 16.35 |
| Public IPv4 address | $0.005/h × 730 h (AWS public IPv4 charge) | 3.65 |
| EBS gp3 30 GB | ≈ $0.09/GB-month | ≈ 2.70 |
| Secrets Manager | 3 secrets × $0.40 | 1.20 |
| CloudWatch Logs, S3, DynamoDB, CloudFront, SQS, SSM | low volume; CloudFront and DynamoDB free tiers cover a demo | < 1 |
| **Total** | | **≈ 24** |

Stopping the instance removes the EC2 line but not IPv4, EBS or secrets (≈ $8/month).

**Per processed video**, assuming 10 minutes long, 1 frame per second, ~10 descriptions of 150 characters:

| Item | Assumption | Until 31 Dec 2026 | From 1 Jan 2027 |
|---|---|---|---|
| Gemini 3.8 Flash input | (263 video + 32 audio) tokens/s × 600 s + 8 % window overlap ≈ 191k tokens | $0.14 at $0.75/M | $0.29 at $1.50/M |
| Gemini output incl. thinking | ≈ 3k tokens × 11 clips ≈ 33k tokens | $0.12 at $3.75/M | $0.25 at $7.50/M |
| Amazon Transcribe | 10 min × $0.024/min (US list price; check Mumbai) | $0.24 | $0.24 |
| Amazon Polly neural | 1,500 chars × $16/M (first 12 months: 1M chars/month free) | $0.02 | $0.02 |
| Fargate worker | 1 vCPU, 2 GB for ~15 min (it waits for transcription and analysis) | ≈ $0.02 | ≈ $0.02 |
| S3, requests, transfer | small | < $0.01 | < $0.01 |
| **Per video** | | **≈ $0.55** | **≈ $0.82** |

| Videos per month | Until 31 Dec 2026 | From 1 Jan 2027 |
|---|---|---|
| 10 | ≈ $30 | ≈ $32 |
| 50 | ≈ $52 | ≈ $65 |
| 100 | ≈ $79 | ≈ $106 |

The Gemini part is an estimate from Google's published token rates. The pipeline's author measured about $0.20–0.30 for three YouTube videos of unstated length (`ai/docs/implementation/phase_09_handoff.md`). Check the real token counts in the AI service log after your first runs. Tutor questions add roughly $0.001–0.005 each. Transcribe's free tier (60 minutes a month for 12 months) and Polly's free tier lower the first year.

## Step 11 — Resource cleanup

Non-destructive first:

```powershell
# Stop compute while not demonstrating (keeps data; IPv4/EBS/secrets still bill)
aws ec2 stop-instances --instance-ids $id
aws ec2 start-instances --instance-ids $id      # later; services start on boot

# Remove old images (ECR storage) - keep the tag you run
aws ecr list-images --repository-name drishtiai/ai --query "imageIds[].imageTag"
aws ecr batch-delete-image --repository-name drishtiai/ai --image-ids imageTag=<old-tag>
```

Media under `uploads/` and `processed/` stays until a user deletes the video; raw Transcribe output expires after 30 days and incomplete multipart uploads after 2 days (bucket lifecycle rules).

**Destructive — deletes data. Read before running.**

```powershell
# Back up anything you want to keep first, e.g.
aws s3 sync s3://<media-bucket> .\backup-media
aws dynamodb create-backup --table-name DrishtiAI-development --backup-name before-destroy

cd infrastructure\cdk
npx cdk destroy --all --context env=development
```

In `development` the bucket and table are created with `DESTROY` removal policies (the bucket is emptied automatically). In `production` they are retained and must be deleted by hand. ECR repositories were created by the publish script and are not removed by CDK: `aws ecr delete-repository --repository-name drishtiai/ai --force` (repeat per repository). Secrets enter a 7–30 day recovery window. The CDK bootstrap stack (`CDKToolkit`) can stay; it costs cents.

## Profile B — scalable production (not implemented)

| Concern | Profile A | Profile B |
|---|---|---|
| Compute | one EC2 host | ECS Fargate services: frontend, backend (2+ tasks), AI service (1+ tasks, EFS or S3 for `/data`) |
| Entry | CloudFront -> instance | CloudFront -> ALB (HTTPS) in public subnets; services in private subnets |
| Egress | public subnet | NAT gateway(s) (≈ $33/month each plus data) or VPC endpoints |
| Workers | Step Functions per job | same, or an SQS-driven worker service with DLQ alarms |
| AI service | same host, `/lessons` public via nginx | internal ALB for `/analyze` and `/tutor`; `/lessons` via the public ALB path |
| State | lesson SQLite on the instance disk | managed storage (the lesson service needs a single writer or a database migration) |
| Security | security group + origin header | WAF on CloudFront, private subnets, Secrets Manager rotation |
| Observability | logs | Container Insights, alarms on DLQ depth, 5xx, job failure rate |

Profile B costs roughly $100–200 a month before usage, mostly ALB, NAT and always-on tasks.
