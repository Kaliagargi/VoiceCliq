#!/usr/bin/env bash
# Deploy all DrishtiAI stacks (Profile A) with the image tag from publish-images.sh.
# Usage: AWS_PROFILE=drishtiai AWS_REGION=ap-south-1 scripts/aws/deploy.sh <tag> <frontend-origin> [environment]
# Example: scripts/aws/deploy.sh 1a2b3c4-202612201200 https://main.d123.amplifyapp.com development
# Creates billable resources (see docs/AWS_DEPLOYMENT_GUIDE.md, Step 10). Asks before deploying.
set -euo pipefail
TAG="${1:?image tag}"; ORIGIN="${2:?frontend origin, e.g. https://main.xxxx.amplifyapp.com}"; ENVIRONMENT="${3:-development}"
export AWS_REGION="${AWS_REGION:-ap-south-1}" AWS_DEFAULT_REGION="${AWS_REGION:-ap-south-1}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
export CDK_DEFAULT_ACCOUNT="$ACCOUNT_ID" CDK_DEFAULT_REGION="$AWS_REGION"

# Random origin header, generated once per environment and kept out of Git.
SECRET_FILE="$ROOT/infrastructure/cdk/.origin-verify-$ENVIRONMENT"
[[ -f "$SECRET_FILE" ]] || (umask 077; openssl rand -hex 32 > "$SECRET_FILE")
PREFIX_LIST="$(aws ec2 describe-managed-prefix-lists --region "$AWS_REGION" \
  --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing \
  --query 'PrefixLists[0].PrefixListId' --output text)"

echo "Account $ACCOUNT_ID, region $AWS_REGION, environment $ENVIRONMENT, images $TAG, frontend $ORIGIN"
read -r -p "This creates or updates billable AWS resources. Continue? [y/N] " ok
[[ "$ok" =~ ^[Yy]$ ]] || exit 1
cd "$ROOT/infrastructure/cdk"
npm ci
npx cdk bootstrap "aws://$ACCOUNT_ID/$AWS_REGION"
npx cdk deploy --all --require-approval broadening \
  --context env="$ENVIRONMENT" --context frontendOrigin="$ORIGIN" \
  --context workerImageTag="$TAG" --context backendImageTag="$TAG" --context aiImageTag="$TAG" \
  --context originVerify="$(cat "$SECRET_FILE")" --context cloudFrontPrefixListId="$PREFIX_LIST" \
  --outputs-file "$ROOT/infrastructure/cdk/outputs-$ENVIRONMENT.json"
echo "Outputs written to infrastructure/cdk/outputs-$ENVIRONMENT.json"
