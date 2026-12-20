# AWS deployment and verification | 20 December 2026

**[Live website](https://main.d2oy1l8w463155.amplifyapp.com/)** · [Frontend health](https://main.d2oy1l8w463155.amplifyapp.com/api/health) · [Demo instructions](RELEASE_HANDOFF.md) · [Deploy again](DEPLOY_FROM_ZERO.md)

## Release record

Stockholm (`eu-north-1`) hosts two CloudFormation stacks. The hosting stack `warmseat-hosting` reported `StackStatus=UPDATE_COMPLETE`. Amplify branch `main` reported `jobId=6` and `status=SUCCEED`. The backend stack `warmseat-production` reported `StackStatus=UPDATE_COMPLETE`. The DynamoDB table reported `TableStatus=ACTIVE` with `BillingMode=PAY_PER_REQUEST`. Scope is this release in this region.

The deployment uses a manual Amplify ZIP built from Next.js output. It contains compiled web assets. The downloadable WarmSeatAI source ZIP is separate and includes the frontend, backend, tests, infrastructure and handoff. The deployed backend uses the SAM CloudFormation transform with Python Lambda functions. CDK was synthesised as an alternative. This deployment did not execute the Git-based workflow.

## How the services connect

```mermaid
flowchart LR
  Web[Amplify Hosting] --> UI[Browser]
  UI --> Login[Cognito hosted sign-in]
  Login --> UI
  UI --> Private[Planner API Gateway]
  Private --> API[API Lambda]
  UI --> Public[Public invitation API Gateway]
  Public --> RSVP[RSVP Lambda]
  API --> DB[(DynamoDB)]
  API --> SF[Step Functions]
  SF --> Worker[Workflow Lambda]
  Worker --> DB
  Worker --> S3[(Private S3)]
  API --> S3
  RSVP --> DB
  RSVP --> Events[EventBridge]
  Events --> Notice[Notifier Lambda]
  Notice --> DB
```

- Cognito uses the authorisation code flow with PKCE for planners. The planner API checks authorisation. The application enforces wedding membership and role checks. Public invitations use a separate API. Invitation links give access to household information and must be treated as private.
- Step Functions coordinates loading, input validation, solving, independent validation, comparison and persistence. Lambda passes compact references between steps. S3 holds intermediate snapshots with a two-day lifecycle rule. DynamoDB stores the wedding records, jobs, approvals, activity and version history. The template enables point-in-time recovery.
- The RSVP Lambda publishes an event. The notifier writes activity for the dashboard to retrieve on its next poll. A planner starts the replan and reviews the resulting draft. No email or SMS delivery is implied.
- Private S3 downloads use time-limited, region-specific signed URLs. A release test caught an HTTP 400 download failure. The export client now specifies regional addressing and Signature V4. Both download tests passed after deployment.
- CloudWatch receives service logs. The verification script found the API error and workflow failure alarms. X-Ray tracing is configured in the template. Alert delivery and end-to-end trace completeness were not exercised.
- The deployed solver uses Python construction, bounded repair and simulated annealing. The optional native OR-Tools refinement and Bedrock model are disabled for this deployment. The briefing uses aggregate counts.

## Tests and observed outcomes

| Test | Result |
|---|---|
| Python 3.12 and pytest | 37 passed, including 58-version history, venue spacing and rule consistency across the demo sizes |
| Frontend | npm ci, 24 passing Vitest tests, Next.js 15.5.31 production build and static export |
| Infrastructure | CDK synthesis succeeded, cfn-lint passed on the backend and hosting templates |
| AWS verification | 17 checks passed in Stockholm, including both APIs, four Lambda functions, DynamoDB, Cognito, the workflow, S3, EventBridge and two alarms |
| Hosted browser | Homepage HTTP 200, WebGL canvas visible, entrance completed, planner opened Cognito, mobile reduced motion passed |
| Route checks | A direct plan URL required sign-in. An unknown invite displayed a helpful error. A callback without a code prompted a new login. Frontend health returned HTTP 200 with `ok=true` and `mode=aws` |
| Negative API tests | Anonymous planner request returned HTTP 401. Unknown invitation returned HTTP 404 |
| Local planner browser | Created Gulmarg from the dashboard, waited for 400 placements, opened Thermal and approved the draft, submitted a family reply and inspected the 403-person plan. A drop on a full table returned HTTP 422 |

### Cloud wedding scenario

The operator check invokes the deployed planner Lambda via an IAM-authorised test event with a synthetic planner identity. It uses the deployed Step Functions state machine, DynamoDB, the actual public RSVP API Gateway, EventBridge and private S3 downloads. This isolates the application workflow from the email-verified browser login.

| Stage | Evidence |
|---|---|
| Seed | 417 invitees, 117 households, 48 tables, 70 constraints and three warm tables |
| First draft | 400 confirmed and seated, 400 explanations, capacity respected, all eight wheelchair guests at accessible tables, 0 of 40 elders in the draught, Rajesh and Suresh at separate tables |
| After approval | Chopra household confirmation returned `needsReplan=true` |
| Second draft | 403 seated. Comparison returned `previousVersion=1`, `added=3`, `departed=0`, `kept=400`, `moved=0` and `stabilityRatio=1`. Version 1 remained approved |
| Side effects | EventBridge activity observed. CSV and PDF downloaded and matched the byte counts reported by the export API |

### Additional release checks

The operator script also sent a post-approval plus-one. The public endpoint returned five attending and requested a replan. A replay with the same key left exactly five members. The family then declined all five places. The endpoint returned zero attending and the earlier approval remained intact. These final synthetic responses are separate from the 403-seat comparison above.

In local Chromium, the planner opened every camera preset, selected a table route, searched for a guest, copied a household link, opened the invitation, created a separate blank wedding, refreshed and switched back on a mobile viewport. These checks used a disposable JSON store. The demo video uses local screenshots and a synthesised voice. A second local browser pass submitted a full household decline and received HTTP 200 with zero attendees. The hosted dashboard, RSVP and plan JavaScript files were compared byte for byte with the job 6 export. The live browser reached the Cognito sign-in page and the unknown-invitation error screen.

### Scale measurements

The benchmark uses the same demo generator as the app. All three runs for each size produced a feasible plan. Local solver medians were 0.21 s at 100 people, 0.48 s at 200, 0.99 s at 400, 1.49 s at 600 and 1.81 s at 1,000. These measurements exclude AWS latency and the browser. See [the raw timings](benchmarks.json).

## What still needs acceptance

The live browser reached Cognito sign-in and registration. No personal account was registered and no email verification was performed. An organiser should complete the [planner walkthrough](RELEASE_HANDOFF.md) to verify the signed-in browser path. The smoke tests leave synthetic wedding records and export objects in the deployed environment. Review their retention before using real guest data.

Cloud deployment alone does not establish production load capacity, concurrent approval safety, recovery readiness or cost limits. Verify these before relying on the service for a real event. See [known limitations](KNOWN_LIMITATIONS.md).
