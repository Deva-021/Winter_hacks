# AWS deployment paths

Use [the direct release guide](DEPLOY_FROM_ZERO.md) for the current Amplify and CloudFormation deployment. [AWS release evidence](AWS_RELEASE.md) lists the live results.

## Historical SAM CLI alternative

The following sections refer to a separate development stack and a Git-connected Amplify branch. Do not run them against the manual production branch.

## 1. Fixing SubscriptionRequiredException / NotSignedUp

These errors mean the **account is not authorised to create that service
yet** — authentication (you are signed in) is not the same as permission to
create resources. Known causes and fixes:

| Cause | Fix |
|---|---|
| Account onboarded to AWS but payment/identity steps not completed (new-builder accounts) | Console → top-right account menu → complete any "finish setting up your account" prompts; add/verify a payment method even on free tier |
| New account still in 24-hour activation window | Wait; retry next day |
| Missing deployment permissions | Use a deployment role scoped to the target environment |
| Region mismatch (service not enabled in that region) | Use the region you actually chose in the console; ap-south-1 supports every service in this stack |
| Organization SCP blocking services | Requires the org admin; not fixable from the CLI |

Verify service readiness before deploying (all must return `true`):

```bash
for cmd in \
  "sts get-caller-identity" \
  "dynamodb list-tables" \
  "lambda list-functions" \
  "apigateway get-rest-apis" \
  "stepfunctions list-state-machines" \
  "s3 ls" \
  "events list-event-buses" \
  "cognito-idp list-user-pools --max-items 1"; do
  aws $cmd > /dev/null 2>&1 && echo "OK   aws $cmd" || echo "FAIL aws $cmd"
done
```

Any FAIL → fix it via the table above **before** deploying; a half-deployed
stack is harder to debug than a blocked one. (Free-Tier eligibility: a new
account includes $200 in credits on top of always-free services — the
Winter Hacks rules count free-tier building in full.)

## 2. Prerequisites

- AWS CLI v2 (`aws --version`) configured: `aws configure`
- AWS SAM CLI ≥ 1.97 (`sam --version`)
- Python 3.12, Node 20+, npm
- Default region: `ap-south-1` (recommended — everything in this stack is
  supported there)

## 3. Deploy the backend (the whole AWS stack)

```bash
AWS_REGION=ap-south-1 ./scripts/deploy_backend.sh
```

The script: checks your identity → `sam build` → `sam deploy` (Cognito,
both API Gateways, four Lambdas, Step Functions, DynamoDB, S3, EventBridge,
alarms, X-Ray) → prints the stack outputs you will need below.
First deploy ≈ 3–5 minutes.

## 4. Verify the deployment — for real

```bash
AWS_REGION=ap-south-1 python3 scripts/verify_aws.py
```

This queries every resource (table, 4 functions, state machine, both APIs,
user pool + hosted domain, bucket, event bus, alarms) and smoke-tests the
APIs: the public API must 404 an unknown invite code, the private API must
401/403 anonymous calls. **Only a full PASS here means the deployment
succeeded.**

After creating your planner account (section 5), go one level deeper —
this runs the *product* end to end against the cloud: Cognito sign-in →
create wedding → seed 400 guests → Step Functions optimization job →
poll → verify the persisted plan (400 seated, explanations present) →
public RSVP check:

```bash
python3 scripts/smoke_test_aws.py --help
```

## 5. Create your planner account

1. Console → Cognito → User pools → `warmseat-dev` → Users → **Create
   user** (email verified, temporary password).
2. Open the hosted UI URL (stack output `CognitoDomain`) → sign in → set
   your password.
3. Sign-in from the app redirects back with a `code` → exchanged via PKCE
   (no client secret anywhere).

## 6. Host the frontend

### Option A — AWS Amplify Hosting (recommended for the demo video)

1. Push this repo to GitHub.
2. Console → AWS Amplify → **Host web app** → connect the repo.
3. Amplify auto-detects Next.js; the repo ships `amplify.yml`. Set the
   **app root to `frontend/`**? — no: keep repo root, the build spec
   already `cd frontend`.
4. Environment variables (App settings → Environment variables):

   | Key | Value (from stack outputs / section 5) |
   |---|---|
   | `NEXT_PUBLIC_API_MODE` | `aws` |
   | `NEXT_PUBLIC_AUTH_MODE` | `cognito` |
   | `NEXT_PUBLIC_API_BASE` | output `PrivateApiBase` |
   | `NEXT_PUBLIC_PUBLIC_API_BASE` | output `PublicApiBase` |
   | `NEXT_PUBLIC_COGNITO_DOMAIN` | output `CognitoDomain` |
   | `NEXT_PUBLIC_COGNITO_CLIENT_ID` | output `CognitoClientId` |

   Amplify Hosting injects env vars at build time; set them **before**
   the first build.
5. After the first deploy, register the Amplify domain in Cognito:

   ```bash
   AMPLIFY_URL=https://main.dXXXXXXX.amplifyapp.com \
     ./scripts/update_cognito_urls.sh
   ```

> Amplify hosting provisions the **frontend only**. The backend (this SAM
> stack) is deployed explicitly in step 3 — hosting never assumes it.

### Option B — any HTTPS static/SSR host

`cd frontend && npm run build && npm start` behind HTTPS with the same
environment variables, then update Cognito callback URLs to that origin.

## 7. Smoke-test the deployed product

```bash
API=$(aws cloudformation describe-stacks --stack-name warmseat-dev \
  --query "Stacks[0].Outputs[?OutputKey=='PrivateApiBase'].OutputValue" --output text)
# must be 401 without a token:
curl -s -o /dev/null -w "%{http_code}\n" "$API/api/v1/weddings"
```

Then in the browser: sign in → New wedding → Load demo data → Optimizer →
Generate plan → open Plan v1 → approve. Open the Step Functions console and
you will see the `warmseat-optimize` execution with all six steps and its
X-Ray trace; CloudWatch Log Groups show the same structured events you
saw locally.

## 8. Updating / tearing down

```bash
./scripts/deploy_backend.sh            # idempotent re-deploy
aws cloudformation delete-stack --stack-name warmseat-dev   # removes everything
```

DynamoDB on-demand + S3 are pay-per-use: a teardown after the event costs
nothing.
