# WarmSeatAI · Shaadi Seating Solver

**Four hundred guests. Three heated tables. A family calls after the plan is approved.**

WarmSeatAI helps wedding planners seat guests, explain the choices and handle late replies without losing the approved chart. A family replies through a private household link. The planner sees who needs a seat, who would move and which rules apply.

[Live planner](https://main.d2oy1l8w463155.amplifyapp.com/) · [Narrated demo · 2:14](docs/WarmSeatAI-demo.mp4) · [Four-page submission PDF](docs/WarmSeatAI.pdf) · [Short writeup](docs/SUBMISSION.md)

![Gulmarg wedding workspace with the seating plan](docs/screenshots/release-home.jpg)

## Try the difficult case

1. Sign in and choose **Gulmarg palace**. With an existing wedding, expand **Create a separate winter demo**. For a blank event choose **Create wedding** or **New wedding** instead.
2. In **Command center**, open **Thermal** and check how many warm seats are still open for a party of three. Select a route from the entrance to an accessible table. The geometry is an estimate. Verify clearances at the venue.
3. Search **Rajesh Malhotra** and **Suresh Malhotra**. Inspect each table and the guest explanations. Select **Review seating plan** and approve the first draft.
4. Select **Share RSVP link**. Search for Chopra and choose the four-person household with three pending replies. Copy the private link, open it in a new tab and confirm everyone. The same picker is under **Guests → Households**. Draft email opens the planner’s email app.
5. Run **Create plan** again. Review the new draft alongside the approved plan. Approve the desired version before exporting. Try dragging a guest onto another table under **Floor map → Manual editor**. The server checks the proposed assignments.

| Measured Gulmarg run on AWS | Outcome |
| --- | --- |
| First draft | 400 assignments, 400 explanations, 48 tables |
| Winter comfort | 0 of 40 elders in the draught |
| Access and separation | 8 of 8 at accessible tables, two uncles apart |
| After three more confirmations | 403 seated, 400 kept their tables, 0 moved |
| Approval | The original plan remained approved during review |

The test uses fictional guests. Empty seats, locks and family rules determine whether the next event can achieve zero moves.

![Estimated entrance route with a turning circle and thermal zones](docs/screenshots/release-route.jpg)

## How AWS runs the wedding

```mermaid
flowchart TD
  H[Amplify Hosting] --> UI[Next.js and Three.js in browser]
  UI --> C[Cognito sign-in]
  C -->|ID token| UI
  UI --> P[Planner API Gateway]
  P --> A[Planner Lambda]
  A --> D[(DynamoDB)]
  A --> S[Step Functions]
  S --> W[Workflow Lambda]
  W --> D
  W --> B[(Private S3 snapshots and exports)]
  A --> B
  UI --> R[Household RSVP API Gateway]
  R --> L[RSVP Lambda]
  L --> D
  L --> E[EventBridge]
  E --> N[Notifier Lambda]
  N --> D
```

The planner API checks identity and wedding membership. The RSVP API scopes access to a household. Treat each link as private. EventBridge activity appears on the next dashboard refresh. A planner initiates replanning and approves the result. CloudWatch tracks logs and alarms. The SAM template configures X-Ray tracing. The Python solver makes the seating decisions.

## Run locally

Use Python 3.12, Node.js 22 or 24 and npm. From the project root run the backend in one terminal.

```sh
python scripts/local_server.py
```

In a second terminal run the frontend.

```sh
cd frontend
npm ci
npm run dev
```

Open [localhost:3000/dashboard](http://localhost:3000/dashboard). Default development mode uses a local identity, local JSON storage and the same Python handlers. Leave AWS environment variables unset for local use. To reproduce the algorithm example without a browser, run `python scripts/winter_demo.py`.

## Find the implementation

| Area | Source | Guide |
| --- | --- | --- |
| Dashboard, households and RSVP | [Pages](frontend/src/app), [invitation picker](frontend/src/components/Invitations.tsx) | [Walkthrough](docs/RELEASE_HANDOFF.md) |
| Three.js hall, SVG floor, route preview | [Components](frontend/src/components), [aisle search](frontend/src/lib/aisle.ts) | [Venue scope](docs/VENUE_REVIEW.md) |
| Construction, repair, scoring and checks | [Solver](backend/src/solver), [workflow](backend/statemachine/optimization.asl.json) | [Algorithm comparisons](docs/ALGORITHMS.md) |
| Planner, household and activity APIs | [Python handlers](backend/src) | [API](docs/API_DOCUMENTATION.md) · [Data model](docs/DATABASE_DESIGN.md) |
| Infrastructure and release | [SAM](infrastructure/template.yaml), [hosting](infrastructure/hosting.yaml), [release scripts](scripts) | [Deploy from zero](docs/DEPLOY_FROM_ZERO.md) |

## Reproduce the checks

Install pytest in a Python 3.12 environment. Run `python -m pytest backend/tests -q`. In frontend run `npm test` and `npm run build`. In infrastructure/cdk run `npm ci` and `npm run synth -- --quiet`. Lint both YAML templates with cfn-lint. Run `python scripts/package_release.py` to create a checked source ZIP under dist.

The Stockholm release uses the SAM and hosting stacks. The CDK option is an alternative. See [AWS results](docs/AWS_RELEASE.md), [project report](docs/PROJECT_REPORT.md) and [limitations](docs/KNOWN_LIMITATIONS.md). The resource check reads the deployed services. The cloud scenario creates synthetic data and exports in the selected environment.
