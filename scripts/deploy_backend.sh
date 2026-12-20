#!/usr/bin/env bash
#
# WarmSeatAI — backend deploy (Stage C of the deployment plan).
#
# Deploys the SAM stack: Cognito, API Gateway (private + public), Lambdas,
# Step Functions, DynamoDB, S3, EventBridge, CloudWatch alarms, X-Ray.
#
#   ./scripts/deploy_backend.sh                    (uses default region)
#   AWS_REGION=ap-south-1 ./scripts/deploy_backend.sh
#   STACK_NAME=warmseat-dev-2 ALLOWED_ORIGIN="'https://main.dxxxx.amplifyapp.com'" \
#     ./scripts/deploy_backend.sh
#
# Prerequisites: AWS CLI v2 configured, AWS SAM CLI >= 1.97, account where
# the SubscriptionRequiredException errors are resolved (see
# docs/AWS_DEPLOYMENT.md section 1 FIRST if you still see them).

set -euo pipefail
cd "$(dirname "$0")/.."

STACK_NAME="${STACK_NAME:-warmseat-dev}"
REGION="${AWS_REGION:-${AWS_DEFAULT_REGION:-$(aws configure get region 2>/dev/null || echo '')}}"
ENVIRONMENT="${ENVIRONMENT:-dev}"

if [[ -z "$REGION" ]]; then
  echo "ERROR: no AWS region configured. Set AWS_REGION or 'aws configure'." >&2
  exit 1
fi

echo "==> Pre-flight checks (identity & permissions — never deploy blind)"
aws sts get-caller-identity --query "Arn" --output text || {
  echo "ERROR: no AWS credentials. Run 'aws configure' (or SSO login)." >&2
  exit 1
}
ACCOUNT_ID=$(aws sts get-caller-identity --query "Account" --output text)
echo "    account: $ACCOUNT_ID  region: $REGION  stack: $STACK_NAME"

echo "==> sam build"
sam build --template infrastructure/template.yaml

echo "==> sam deploy"
sam deploy \
  --resolve-s3 \
  --stack-name "$STACK_NAME" \
  --region "$REGION" \
  --capabilities CAPABILITY_NAMED_IAM \
  --no-confirm-changeset \
  --no-fail-on-empty-changeset \
  --parameter-overrides \
      Environment="$ENVIRONMENT" \
      ${ALLOWED_ORIGIN:+AllowedOrigin="$ALLOWED_ORIGIN"}

echo "==> Outputs (these configure the frontend — Amplify env vars)"
aws cloudformation describe-stacks --stack-name "$STACK_NAME" --region "$REGION" \
  --query "Stacks[0].Outputs[].[OutputKey,OutputValue]" --output table

cat <<'DONE'

  NEXT STEPS
  1. Verify every resource really exists:      python3 scripts/verify_aws.py
  2. Create a planner user (Cognito console -> User pools ->
     warmseat-<env> -> Users -> Create user; the hosted UI sign-in page
     sets the password on first login).
  3. Host the frontend (Amplify or any static target) and set the
     NEXT_PUBLIC_* variables from the outputs above — see
     docs/AWS_DEPLOYMENT.md sections 5-6.

DONE
