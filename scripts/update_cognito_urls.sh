#!/usr/bin/env bash
#
# After Amplify Hosting gives you the frontend domain (…amplifyapp.com),
# register it in Cognito so sign-in/out can redirect there.
#
#   AMPLIFY_URL=https://main.d1abcdefg.amplifyapp.com \
#     ./scripts/update_cognito_urls.sh

set -euo pipefail

STACK_NAME="${STACK_NAME:-warmseat-dev}"
REGION="${AWS_REGION:-${AWS_DEFAULT_REGION:-$(aws configure get region)}}"
AMPLIFY_URL="${AMPLIFY_URL:?Set AMPLIFY_URL=https://main.xxxx.amplifyapp.com}"

CLIENT_ID=$(aws cloudformation describe-stacks --stack-name "$STACK_NAME" \
  --region "$REGION" --query "Stacks[0].Outputs[?OutputKey=='CognitoClientId'].OutputValue" \
  --output text)
POOL_ID=$(aws cloudformation describe-stacks --stack-name "$STACK_NAME" \
  --region "$REGION" --query "Stacks[0].Outputs[?OutputKey=='CognitoUserPoolId'].OutputValue" \
  --output text)

echo "Updating app client $CLIENT_ID with ${AMPLIFY_URL} ..."
aws cognito-idp update-user-pool-client \
  --region "$REGION" \
  --user-pool-id "$POOL_ID" \
  --client-id "$CLIENT_ID" \
  --callback-urls \
    "http://localhost:3000/auth/callback" \
    "${AMPLIFY_URL}/auth/callback" \
  --logout-urls \
    "http://localhost:3000" \
    "${AMPLIFY_URL}" \
  --allowed-o-auth-flows code \
  --allowed-o-auth-scopes openid email profile \
  --allowed-o-auth-flows-user-pool-client \
  --supported-identity-providers COGNITO \
  --explicit-auth-flows ALLOW_USER_PASSWORD_AUTH ALLOW_REFRESH_TOKEN_AUTH ALLOW_USER_SRP_AUTH \
  --generate-secret false

echo "Done. Sign-in will now work from ${AMPLIFY_URL}"
