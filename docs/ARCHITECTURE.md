# Architecture

## Design principles

1. **One implementation, two runtimes.** All business logic lives in
   `backend/src/`. It runs unchanged behind the local dev server (JSON
   store + sequential workflow runner) and inside Lambda + Step Functions
   (DynamoDB + ASL). No "local mock" diverges from production behaviour.
2. **Local mode is labelled, never disguised.** Local responses carry
   `x-warmseat-mode: local`; the UI shows a persistent banner. A local
   success is a signal about the code, never about AWS.
3. **Hard constraints are architectural.** The solver's cost function
   cannot express an accessibility violation at any price — feasibility
   filters sit *before* scoring. The same is true of authorization, which
   sits *before* every handler (API Gateway authorizer + in-handler RBAC).
4. **Async where work is heavy.** Optimization is a job (Step Functions),
   never an open HTTP request; the frontend polls job progress.

## System overview

```mermaid
flowchart TB
    subgraph Client
        FE["Next.js 15 App Router<br/>TypeScript · Tailwind · Zustand · Zod"]
        AUTHCTX["Auth context<br/>mock (local) / Cognito PKCE (AWS)"]
    end
    subgraph AWS["AWS (SAM stack)"]
        subgraph Edge["Amplify Hosting"]
            NEXT["Next.js SSR build"]
        end
        COG["Cognito User Pool<br/>hosted UI, PKCE, roles"]
        subgraph API["API Gateway"]
            PRIV["Private REST API<br/>COGNITO_USER_POOLS authorizer"]
            PUB["Public REST API<br/>throttled 5 rps"]
        end
        L1["ApiLambda"]
        L2["RsvpLambda"]
        L3["WorkflowLambda"]
        L4["RsvpNotifierLambda"]
        SFN["Step Functions:<br/>warmseat-optimize"]
        EB["EventBridge: warmseat bus"]
        DDB[("DynamoDB single table")]
        S3["S3 exports bucket"]
        CW["CloudWatch logs · metrics · alarms<br/>X-Ray tracing"]
    end
    FE --> AUTHCTX --> PRIV
    FE -->|RSVP| PUB
    FE -->|hosted| NEXT
    COG --- PRIV
    PRIV --> L1 --> DDB
    PUB --> L2 --> DDB
    L1 -->|start_execution| SFN --> L3 --> DDB
    L2 -->|PutEvents| EB --> L4 --> DDB
    L1 -->|presigned| S3
    CW -.-> L1 & L2 & L3 & L4 & SFN
```

## Optimization workflow (Step Functions)

The ASL (`backend/statemachine/optimization.asl.json`) runs the same six
steps the local runner executes, with retries (exponential backoff),
timeouts, and a Catch path that records the failure on the job — a job
never fails silently.

```mermaid
flowchart LR
    A["LoadData<br/>(guests, tables, constraints,<br/>approved-plan anchor)"] --> B["ValidateInputs"]
    B -->|"feasibility OK"| C["Solve<br/>(greedy + annealing)"]
    B -->|infeasible| G["Persist<br/>(records the failure honestly)"]
    C --> D["ValidateSolution<br/>(independent hard-constraint re-check)"]
    D --> E["ComparePlans<br/>(stability vs approved plan)"]
    E --> G
    G --> H["Succeed"]
    A & B & C & D & E & G -.->|"States.ALL → fail_job"| X["Fail<br/>(reason recorded)"]
```

## Guest RSVP lifecycle

```mermaid
sequenceDiagram
    participant G as Guest (phone)
    participant P as Public API (throttled)
    participant R as RsvpLambda
    participant D as DynamoDB
    participant E as EventBridge
    participant N as Notifier
    participant F as Planner UI
    G->>P: GET /rsvp/WS-CODE
    P->>R: lookup invite code
    R->>D: read household + members
    G->>P: POST attendance (+idempotencyKey)
    R->>D: conditional write RSVP event (idempotent)
    R->>D: update members, create plus-one guests
    R->>E: rsvp.received
    E->>N: rule target
    N->>D: activity-feed item
    F->>D: polls activity (live ticker, 8s)
    Note over R,D: approved plan exists → needsReplan flagged<br/>planner re-runs the optimizer (stability-aware)
```

## Frontend structure

- `app/page.tsx` — landing (hero, animated SVG seating preview, features).
- `app/(app)/*` — authenticated shell: sidebar, wedding switcher, live
  activity ticker; pages for dashboard, guests, venue, constraints,
  optimizer, plans/[version], analytics, audit, settings.
- `app/rsvp/[code]` — public invitation page (mobile-first).
- `components/FloorCanvas.tsx` — the interactive SVG venue: pan/zoom,
  draggable tables, zone overlays, seated-guest chips, moved-guest
  highlighting; used by both the venue editor and the plan viewer.
- `lib/auth.tsx` — Cognito hosted-UI authorization-code flow with PKCE
  (no client secret; tokens in memory + sessionStorage); mock identity in
  local mode.

## Data model relationships

See [DATABASE_DESIGN.md](DATABASE_DESIGN.md). Entities: Wedding, Guest,
Household (with invite code), Table, Constraint, SeatingPlan (versioned),
OptimizationJob, RSVPEvent, AuditEvent, ActivityItem — all in one
DynamoDB table partitioned by wedding.

## Deployment architecture

```mermaid
flowchart LR
    DEV["Developer"] -->|"scripts/deploy_backend.sh"| SAM["AWS SAM"]
    SAM -->|CloudFormation| RES["Cognito · APIs · Lambdas · SFN<br/>DynamoDB · S3 · EventBridge · alarms"]
    DEV -->|"git push"| AMP["Amplify Hosting"]
    AMP -->|amplify.yml| WEB["frontend build"]
    WEB -.->|"NEXT_PUBLIC_* env"| APIOUT["stack outputs"]
    DEV -->|"scripts/verify_aws.py"| CHECK{"resources really<br/>exist?"}
    CHECK -->|yes| OK["✅ deployment verified"]
```

Amplify Hosting deploys the frontend only; the backend is deployed
explicitly by SAM. This separation is intentional (Amplify's backend
tooling does not own this stack).

## Error handling & recovery

| Failure | Behaviour |
|---|---|
| Step Functions task raises | Retry ×3 with backoff; Catch → `fail_job` marks the job FAILED with the reason + activity item |
| Solver finds contradictions | Job SUCCEEDED with `result.status=INFEASIBLE` + violation list; no plan created |
| DynamoDB conditional write conflict | 409 `VERSION_CONFLICT`; client reloads (optimistic concurrency) |
| Duplicate RSVP (same idempotency key) | Recorded result replayed, no duplicate writes |
| Manual edit violates hard constraint | 422 with machine-readable violation list; nothing saved |
| Export generation without plan | 409 `NO_PLAN` |
| Lambda crash | `handler_safe` returns 500 + full traceback in structured logs; CloudWatch alarm fires |

## Observability

- Structured JSON logs with correlation IDs on every request
  (`api_request` events) and workflow step (`workflow_step`).
- X-Ray active tracing on all four functions + the state machine — the
  demo shows the trace map through API Gateway → Lambda → Step Functions.
- CloudWatch alarms: Lambda errors (ApiLambda), Step Functions
  `ExecutionsFailed`.
