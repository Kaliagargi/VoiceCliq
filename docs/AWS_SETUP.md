# DrishtiAI — AWS Setup & CDK Guide

> **Cost Notice:** Do NOT deploy AWS resources until you have reviewed estimated costs and approved the deployment.

## Prerequisites
- AWS CLI v2 configured via `aws configure sso` or `aws login` (no static access keys in frontend or git).
- Node.js 22+ and AWS CDK CLI (`npx cdk`).
- Docker (only needed when publishing `workers/video-worker` image to ECR).

## Stacks (`infrastructure/cdk/`)
1. `DrishtiAI-{env}-Network` — VPC, public/private subnets, S3 & DynamoDB Gateway Endpoints, worker security group.
2. `DrishtiAI-{env}-Storage` — Private encrypted S3 bucket, Block Public Access, SSL enforced, CORS, multipart abort lifecycle rule.
3. `DrishtiAI-{env}-Database` — DynamoDB single-table `DrishtiAI-{env}` with `GSI1` and production PITR/deletion protection.
4. `DrishtiAI-{env}-Auth` — Amazon Cognito User Pool, email verification, password policy, web app client.
5. `DrishtiAI-{env}-Processing` — SQS queue + DLQ, Secrets Manager secret reference for external AI service, ECS Cluster + Fargate task definition for `video-worker`, Step Functions state machine, CloudWatch log groups. **No Bedrock or AI resources are provisioned.**

## Validation (Safe — No AWS Changes)
```bash
cd infrastructure/cdk
npm ci
npm run typecheck
npx cdk synth --context env=development
```

## Deployment (Requires Approval)
```bash
npx cdk bootstrap aws://<ACCOUNT_ID>/<REGION>
npx cdk diff --context env=development
npx cdk deploy --all --context env=development
```

Copy the stack outputs (`MediaBucketName`, `DynamoTableName`, `CognitoUserPoolId`, `CognitoClientId`, `ProcessingQueueUrl`, `StateMachineArn`) into your backend environment variables and set:
```env
AUTH_MODE=cognito
USE_MOCK_AWS=false
```
