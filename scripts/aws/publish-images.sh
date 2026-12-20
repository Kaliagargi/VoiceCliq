#!/usr/bin/env bash
# Build the backend, AI service, video-worker and frontend images (linux/amd64) and push them to ECR.
# Usage: AWS_PROFILE=drishtiai AWS_REGION=ap-south-1 scripts/aws/publish-images.sh [tag]
# Needs Docker and AWS CLI v2. Creates the ECR repositories on first use (scan on push,
# immutable tags). Prints the tag to pass to scripts/aws/deploy.sh.
set -euo pipefail
REGION="${AWS_REGION:-ap-south-1}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TAG="${1:-$(git -C "$ROOT" rev-parse --short HEAD)-$(date +%Y%m%d%H%M)}"
ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
REGISTRY="${ACCOUNT_ID}.dkr.ecr.${REGION}.amazonaws.com"
aws ecr get-login-password --region "$REGION" | docker login --username AWS --password-stdin "$REGISTRY"

publish() { # publish <repository> <build context> [docker build args...]
  local repo="$1" context="$2"; shift 2
  aws ecr describe-repositories --repository-names "$repo" --region "$REGION" >/dev/null 2>&1 || \
    aws ecr create-repository --repository-name "$repo" --region "$REGION" \
      --image-scanning-configuration scanOnPush=true --image-tag-mutability IMMUTABLE >/dev/null
  docker build --platform linux/amd64 "$@" -t "$REGISTRY/$repo:$TAG" "$context"
  docker push "$REGISTRY/$repo:$TAG"
}
publish drishtiai/backend "$ROOT/backend"
publish drishtiai/ai "$ROOT/ai"
publish drishtiai/video-worker "$ROOT/workers/video-worker"
# Same-origin build for the Profile A host: the browser calls /api and /lessons on the CloudFront domain.
publish drishtiai/frontend "$ROOT/frontend" --build-arg NEXT_PUBLIC_API_URL=/api --build-arg NEXT_PUBLIC_LESSON_API=
echo
echo "Pushed tag: $TAG"
echo "Next: scripts/aws/deploy.sh $TAG"
