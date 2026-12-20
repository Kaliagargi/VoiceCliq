#!/usr/bin/env bash
# Deploy all DrishtiAI stacks to your AWS account and generate backend/.env from the real outputs.
# Usage: AWS_REGION=ap-south-1 ./scripts/connect-aws.sh <worker-image-tag> [environment]
# Run publish-image.sh first. Needs: AWS CLI logged in, Node 22.
set -euo pipefail

TAG="${1:?Usage: connect-aws.sh <worker-image-tag> [environment]}"
ENVIRONMENT="${2:-development}"
export AWS_REGION="${AWS_REGION:-ap-south-1}"
export AWS_DEFAULT_REGION="$AWS_REGION"
FRONTEND_ORIGIN="${FRONTEND_ORIGIN:-http://localhost:3000}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PREFIX="DrishtiAI-${ENVIRONMENT}"

ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
export CDK_DEFAULT_ACCOUNT="$ACCOUNT_ID" CDK_DEFAULT_REGION="$AWS_REGION"
echo "Deploying ${PREFIX} to account ${ACCOUNT_ID} / ${AWS_REGION}"
read -r -p "This creates billable AWS resources. Continue? [y/N] " ok
[[ "$ok" == "y" || "$ok" == "Y" ]] || exit 1

cd "$ROOT/infrastructure/cdk"
npm ci
npx cdk bootstrap "aws://${ACCOUNT_ID}/${AWS_REGION}"
npx cdk deploy --all --require-approval broadening \
  --context env="$ENVIRONMENT" --context workerImageTag="$TAG" --context frontendOrigin="$FRONTEND_ORIGIN"

out() { # out <stack-suffix> <OutputKey>
  aws cloudformation describe-stacks --stack-name "${PREFIX}-$1" --region "$AWS_REGION" \
    --query "Stacks[0].Outputs[?OutputKey=='$2'].OutputValue" --output text
}

ENV_FILE="$ROOT/backend/.env"
[[ -f "$ENV_FILE" ]] && cp "$ENV_FILE" "$ENV_FILE.bak.$(date +%s)"
cat > "$ENV_FILE" <<ENVEOF
NODE_ENV=development
APP_ENV=${ENVIRONMENT}
PORT=4000
FRONTEND_URL=${FRONTEND_ORIGIN}
CORS_ORIGINS=${FRONTEND_ORIGIN}
LOG_LEVEL=info

AUTH_MODE=cognito
USE_MOCK_AWS=false
USE_MOCK_AI=true

AWS_REGION=${AWS_REGION}
AWS_S3_BUCKET=$(out Storage MediaBucketName)
DYNAMODB_TABLE_NAME=$(out Database DynamoTableName)
COGNITO_USER_POOL_ID=$(out Auth CognitoUserPoolId)
COGNITO_CLIENT_ID=$(out Auth CognitoClientId)
SQS_PROCESSING_QUEUE_URL=$(out Processing ProcessingQueueUrl)
SQS_DLQ_URL=$(out Processing ProcessingDlqUrl)
STEP_FUNCTIONS_STATE_MACHINE_ARN=$(out Processing StateMachineArn)

TRANSCRIBE_OUTPUT_PREFIX=transcribe-raw
POLLY_DEFAULT_VOICE=Joanna
POLLY_DEFAULT_ENGINE=neural

AI_SERVICE_URL=
AI_SERVICE_API_KEY=
INTERNAL_API_KEY=$(openssl rand -hex 24)
ENVEOF
echo "Wrote $ENV_FILE (backend uses your local AWS credentials via the default chain)."
echo "Next: npm --prefix backend run dev, then check http://localhost:4000/api/health shows aws: live"
