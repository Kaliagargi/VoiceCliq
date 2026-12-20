#!/usr/bin/env bash
# Build the video-worker image for Fargate (linux/amd64) and push it to ECR.
# Usage: AWS_REGION=ap-south-1 ./scripts/publish-image.sh [tag]
# Needs: Docker running, AWS CLI v2 logged in (aws sso login / aws configure).
set -euo pipefail

REGION="${AWS_REGION:-ap-south-1}"
REPO="${WORKER_REPOSITORY_NAME:-drishtiai/video-worker}"
cd "$(dirname "$0")/.."

TAG="${1:-$(git rev-parse --short HEAD 2>/dev/null || date +%Y%m%d%H%M%S)}"
ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
REGISTRY="${ACCOUNT_ID}.dkr.ecr.${REGION}.amazonaws.com"
IMAGE="${REGISTRY}/${REPO}:${TAG}"

echo "Account: ${ACCOUNT_ID}  Region: ${REGION}  Image: ${IMAGE}"

# Create the repository once (scan on push, immutable tags so a tag always means the same image)
aws ecr describe-repositories --repository-names "${REPO}" --region "${REGION}" >/dev/null 2>&1 || \
  aws ecr create-repository --repository-name "${REPO}" --region "${REGION}" \
    --image-scanning-configuration scanOnPush=true --image-tag-mutability IMMUTABLE >/dev/null

aws ecr get-login-password --region "${REGION}" | docker login --username AWS --password-stdin "${REGISTRY}"

# --platform matters on Apple Silicon: Fargate task defs in this repo run x86_64
docker build --platform linux/amd64 -t "${IMAGE}" .
docker push "${IMAGE}"

echo
echo "Pushed ${IMAGE}"
echo "Deploy with:  cd infrastructure/cdk && npx cdk deploy DrishtiAI-development-Processing --context env=development --context workerImageTag=${TAG}"
