# Deploy WarmSeatAI on AWS

The current [live site](https://main.d2oy1l8w463155.amplifyapp.com/) uses Stockholm, eu-north-1. Running these commands updates an existing deployment in the selected account or provisions a new one. Resources can incur AWS charges. Check the target account, plan and budget before provisioning.

## Prerequisites

Use an active AWS account, an authorised deployment role or profile, AWS CLI v2, Python 3.12, Node.js 22 and npm. The release uses AWS CLI CloudFormation packaging. The direct release does not require Docker, a connected Git branch or a separate SAM CLI installation. Keep credentials outside the project. Use an isolated account for a parallel staging copy because these helpers use fixed production stack names.

## PowerShell from the repository root

Replace both placeholders with the intended profile and independently verified account ID. Stop on any failed command. Complete each phase before starting the next.

```powershell
$env:AWS_PROFILE = '<deployment-profile>'
$env:AWS_REGION = 'eu-north-1'
$env:AWS_DEFAULT_REGION = $env:AWS_REGION
$env:PYTHONUTF8 = '1'
$env:STACK_NAME = 'warmseat-production'
$expected = '<12-digit-account-id>'
$actual = aws sts get-caller-identity --query Account --output text
if ($LASTEXITCODE -ne 0 -or $actual -ne $expected) { throw 'Check deployment profile' }
Push-Location frontend
npm.cmd ci
npm.cmd test
Pop-Location
py -3.12 -m pytest backend/tests -q
```

Install pytest in your Python environment if needed. The infrastructure checks use cfn-lint and the CDK package lock.

```powershell
uvx --python 3.12 cfn-lint infrastructure/template.yaml infrastructure/hosting.yaml
Push-Location infrastructure/cdk
npm.cmd ci
npm.cmd run synth -- --quiet
Pop-Location
```

Deploy the hosting stack first to obtain the public origin. The backend uses it for CORS and Cognito. The web release reads the deployed API and sign-in settings before building Next.js.

```powershell
aws cloudformation deploy --stack-name warmseat-hosting --template-file infrastructure/hosting.yaml --no-fail-on-empty-changeset
py -3.12 scripts/direct_release.py backend --account $expected
py -3.12 scripts/verify_aws.py
py -3.12 scripts/direct_release.py frontend --account $expected
```

The last command prints the origin and Amplify job ID after a successful job. Open the origin and check `/api/health`. That endpoint describes the frontend build. The following separate check writes a new fictional wedding, runs two real state machine jobs, tests a public RSVP and downloads the exports.

```powershell
py -3.12 scripts/check_cloud_solver.py
```

For a full organiser acceptance check, follow [the demo guide](RELEASE_HANDOFF.md) in a browser with a verified planner account. Confirm sign-in, a new wedding, approval, RSVP, replan, export and sign-out. Avoid using production guest data in test runs.

## Release recovery

- If a stack is updating, wait for completion. If it rolls back, inspect CloudFormation events before retrying. Never delete the database to repair a frontend deployment.
- To revert application code, use the last verified source archive and lockfiles. Redeploy the affected phase with the same origin and region. Check data compatibility first. Keep all wedding records, the user pool and exports.
- This branch uses manual Amplify ZIP jobs. Publishing a source ZIP alone will not create the backend. Use the two phases above. The CDK and Git workflow files are separate paths and should not compete for ownership of these stacks.
- Review CloudWatch alarms, their notification destinations, log retention, synthetic records, S3 exports and budget alerts. Keep a recovery procedure and test a restore before using sensitive guest lists.
