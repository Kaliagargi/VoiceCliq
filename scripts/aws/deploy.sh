#!/usr/bin/env bash
# Deploy all DrishtiAI stacks (Profile A) with the image tag from publish-images.sh.
# Usage: AWS_PROFILE=drishtiai AWS_REGION=ap-south-1 scripts/aws/deploy.sh <tag> [environment]
# The app is served from its CloudFront domain, which exists only after the first deployment, so
# the first run deploys with a placeholder origin and then redeploys Storage and AppHost with the
# real domain (S3 CORS, backend FRONTEND_URL, lesson service WEB_ORIGIN).
# Creates billable resources (docs/AWS_DEPLOYMENT_GUIDE.md, Step 10). Asks before deploying.
set -euo pipefail
TAG="${1:?image tag from publish-images.sh}"; ENVIRONMENT="${2:-development}"
export AWS_REGION="${AWS_REGION:-ap-south-1}" AWS_DEFAULT_REGION="${AWS_REGION:-ap-south-1}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CDK="$ROOT/infrastructure/cdk"
ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
export CDK_DEFAULT_ACCOUNT="$ACCOUNT_ID" CDK_DEFAULT_REGION="$AWS_REGION"
STACK="DrishtiAI-$ENVIRONMENT-AppHost"

# Random origin header, generated once per environment and kept out of Git.
SECRET_FILE="$CDK/.origin-verify-$ENVIRONMENT"
[[ -f "$SECRET_FILE" ]] || (umask 077; openssl rand -hex 32 > "$SECRET_FILE")
PREFIX_LIST="$(aws ec2 describe-managed-prefix-lists \
  --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing \
  --query 'PrefixLists[0].PrefixListId' --output text)"
app_url() {
  aws cloudformation describe-stacks --stack-name "$STACK" \
    --query "Stacks[0].Outputs[?OutputKey=='AppUrl'].OutputValue" --output text 2>/dev/null || true
}
ORIGIN="$(app_url)"; [[ -n "$ORIGIN" && "$ORIGIN" != "None" ]] || ORIGIN="https://pending-first-deploy.invalid"

echo "Account $ACCOUNT_ID, region $AWS_REGION, environment $ENVIRONMENT, images $TAG, origin $ORIGIN"
read -r -p "This creates or updates billable AWS resources. Continue? [y/N] " ok
[[ "$ok" =~ ^[Yy]$ ]] || exit 1
cd "$CDK"
npm ci
npx cdk bootstrap "aws://$ACCOUNT_ID/$AWS_REGION"
deploy() {
  npx cdk deploy "$@" --require-approval broadening \
    --context env="$ENVIRONMENT" --context frontendOrigin="$ORIGIN" \
    --context workerImageTag="$TAG" --context backendImageTag="$TAG" \
    --context aiImageTag="$TAG" --context frontendImageTag="$TAG" \
    --context originVerify="$(cat "$SECRET_FILE")" --context cloudFrontPrefixListId="$PREFIX_LIST" \
    --outputs-file "$CDK/outputs-$ENVIRONMENT.json"
}
deploy --all
REAL="$(app_url)"
if [[ "$REAL" != "$ORIGIN" ]]; then
  echo "Second pass with the real origin $REAL"
  ORIGIN="$REAL"
  deploy --all
fi
# Apply the new host configuration and images (no instance replacement).
INSTANCE="$(aws cloudformation describe-stacks --stack-name "$STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='InstanceId'].OutputValue" --output text)"
aws ssm send-command --instance-ids "$INSTANCE" --document-name AWS-RunShellScript \
  --comment "DrishtiAI restart after deploy" \
  --parameters 'commands=["systemctl restart drishtiai"]' --query Command.CommandId --output text
echo "App: $ORIGIN   Outputs: infrastructure/cdk/outputs-$ENVIRONMENT.json"
echo "Next: store the Gemini key (AWS_DEPLOYMENT_GUIDE.md, Step 7)."
