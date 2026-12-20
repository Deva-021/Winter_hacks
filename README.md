# WarmSeatAI | Shaadi Seating Solver

[Live site](https://main.d2oy1l8w463155.amplifyapp.com/) | [Demo walkthrough](docs/RELEASE_HANDOFF.md) | [Project report](docs/PROJECT_REPORT.md) | [AWS checks](docs/AWS_RELEASE.md)

A winter wedding planner for 400 confirmed guests. Keep families together where required, find accessible tables and protect elders from the draught. Compare two weddings with different heating constraints. A public family RSVP in the cloud test increased attendance to 403 while keeping all 400 original table assignments.

![Kashmir entrance](docs/screenshots/gulmarg-entrance.jpg)

**Release gates** | 35 backend tests, 22 frontend tests, a production export, CDK synthesis, template lint and 17 AWS checks. See the release report for live browser coverage and remaining acceptance tests.

## ✨ The feature tour

### 1 · A real constraint engine (the differentiator)

Hard constraints — **capacity, wheelchair-accessible tables, separated
guests, must-sit-together groups, manual locks** — are binary feasibility
filters: no soft score can ever buy an accessibility violation. Soft
preferences — household cohesion, **winter thermal comfort**, elderly
walking distance, VIP tables, relationships, table fill — are optimised on
top by greedy construction + simulated annealing with exact incremental
cost accounting. Statuses are honest: `FEASIBLE / INFEASIBLE /
OVERSUBSCRIBED / TIMED_OUT` — it never claims optimality it can't prove.
When something is impossible it says **why**, in planner language:

> "Must-sit-together group of 12 exceeds every table capacity"
> "6 wheelchair guests but only 4 accessible seats"
> "'must sit together' and 'must not sit together' conflict for Rajesh and Suresh"

### 2 · Explained decisions

Every single seat comes with plain-language reasons — click any guest
chip on the plan:

> **Why this seat?**
> • Must-sit-together group: Vikram Joshi, Nikhil Joshi, Amit Joshi
> • With 3 household member(s)
> • Warm-zone seat (winter comfort)

### 3 · Stability-aware re-optimization

A late RSVP anchors to the approved plan: previously seated guests
return to their tables first, new guests fill the gaps. Measured on the
flagship dataset: **the Chopras confirm +3 → plan v2 seats 403 guests
with 0 of 400 existing guests moved** (0.7 s), stability ratio 100%.

![Seating plan](docs/screenshots/plan.png)

### 4 · Advanced visualization, everywhere

All hand-rolled SVG — zero chart dependencies, fully interactive:

- **Interactive floor plan** — drag tables, pan/zoom, warm/draught zone
  bands, **comfort heatmap layer**, per-table **occupancy rings**,
  layer toggles, moved-guest highlighting, guest search-spotlight
- **Guest relationship network** — force-directed graph (custom physics
  engine): households as colour clusters, constraint edges
  (never-together pairs draw as dashed red), wheelchair/elderly/VIP
  badges, drag nodes, spotlight a guest to light up their edges
- **Insights hub** — five tabs: overview (attendance donut, seating
  progress ring, venue mix), winter comfort & accessibility, the
  **RSVP timeline** (cumulative attending per household response),
  solver score/performance charts, the relationship graph

![Insights](docs/screenshots/analytics-overview.png)
![Relationship graph](docs/screenshots/relationship-graph.png)

### 5 · The complete planner workflow

Guest CRM with CSV import (client + server validation, duplicate &
formula-injection protection) → visual venue editor → constraint builder
(together / apart / nearby / VIP / warm-zone / guardian / lock) →
**async optimizer** (job progress live from Step Functions) → plan
versioning with **approval workflow** → manual seat moves (validated
against every hard constraint server-side, rejected with the exact
violation) → exports (CSV ×3, zero-dependency **PDF report**, JSON
layout) → public invite-link RSVP page → audit log + RBAC team roles.

### 6 · Event-day: agents, live ops, and a built-in guide

- **Agent Control Center** — a live hub-and-spoke map of the eight agents
  (Guest Intelligence, Seating Optimization, Relationship, Venue,
  Accessibility, Live Operations, Analytics, Communication). Honest
  multi-agent design: each agent is a real deterministic module; the page
  shows their true statuses and metrics, the human-approval queue, the
  Step Functions workflow trace, and the activity feed — never a chat
  simulation.
- **Live Event Operations** — arrival check-in (search or household QR
  invitations rendered as real QR codes), VIP and accessibility arrival
  rings, one-tap cancellations, and stability-aware re-optimization when
  the guest list changes after the plan was approved.
- **Guide** — a built-in user manual: the five-step flow with every
  option explained in plain language, so anyone can drive the product.

![Agent Control Center](docs/screenshots/agent-center.png)
![Live Event Operations](docs/screenshots/live-ops.png)

![Gulmarg thermal view](docs/screenshots/gulmarg-thermal.jpg)

## Local performance

Measured over three runs per standard demo using Python 3.12. These times exclude network, workflow orchestration and rendering. See [raw results](docs/benchmarks.json).

| Guests | Solver result | Median | Max | Tables used |
|---:|---|---:|---:|---:|
| 100 | FEASIBLE | 0.21 s | 1.5 s | 17 |
| 200 | FEASIBLE | 0.48 s | 0.53 s | 34 |
| 400 | FEASIBLE | 0.99 s | 1.06 s | 39 |
| 600 | FEASIBLE | 1.49 s | 1.54 s | 59 |
| 1000 | FEASIBLE | 1.81 s | 1.81 s | 100 |

## Start or deploy

Follow [the walkthrough](docs/RELEASE_HANDOFF.md) for the public and local planner. For repeatable releases use [the Stockholm deployment guide](docs/DEPLOY_FROM_ZERO.md). The hosted branch receives a static Next.js export. A separate CloudFormation stack runs the APIs and solver.

## 🏗️ Architecture

```mermaid
flowchart LR
    U["Browser"] --> CF["AWS Amplify Hosting<br/>(Next.js)"]
    U --> AGW["API Gateway (2 APIs)<br/>private: Cognito JWT · public: throttled"]
    AGW --> L1["Lambda · ApiLambda"]
    AGW --> L2["Lambda · RsvpLambda"]
    L1 -->|"start_execution"| SFN["Step Functions<br/>load→validate→solve→<br/>validate→compare→persist"]
    SFN --> L3["Lambda · WorkflowLambda<br/>(same solver code)"]
    L1 --> DDB[("DynamoDB<br/>single table")]
    L2 --> DDB
    L3 --> DDB
    L2 --> EB["EventBridge"] --> L4["Lambda · Notifier"] --> DDB
    L3 --> S3
    L1 --> S3["S3 snapshots and exports<br/>(pre-signed)"]
    COG["Cognito Hosted UI"] --> U
    CW["CloudWatch + X-Ray"] -.-> L1 & L2 & L3 & L4
```

**Local-first with ONE implementation**: the exact same Python handlers,
solver, and workflow steps run (a) in `pytest`, (b) behind the local dev
server, and (c) inside Lambda + Step Functions. Local mode is labelled
everywhere (`x-warmseat-mode: local` header + UI banner) — local success
is never confused with cloud deployment.

## 📁 Repository layout

```
warmseat-ai/
├── backend/
│   ├── src/
│   │   ├── solver/            # ← the constraint engine (model, costs,
│   │   │                      #    construct, anneal, validate, explain)
│   │   ├── api_handlers.py    # weddings/guests/tables/constraints/demo
│   │   ├── plans_jobs.py      # plans, optimization jobs, analytics
│   │   ├── rsvp_handlers.py   # public RSVP (idempotent, plus-ones)
│   │   ├── steps.py           # Step Functions steps (ASL targets)
│   │   ├── local_workflow.py  # the local mirror of the ASL
│   │   ├── db.py              # DynamoDB access (boto3 or local JSON)
│   │   ├── exporter.py        # CSV/PDF/JSON exports (S3 or local)
│   │   └── demodata.py        # deterministic 100–1000 guest dataset
│   ├── statemachine/          # optimization.asl.json
│   └── tests/                 # 35 tests incl. 1000-guest E2E
├── frontend/                  # Next.js 15 + TS strict + Tailwind
│   └── src/
│       ├── app/               # routes (landing → guide)
│       └── components/        # FloorCanvas, RelationshipGraph, charts
├── infrastructure/template.yaml   # backend stack (cfn-lint clean)
├── scripts/                   # dev · deploy · verify · smoke · benchmark
├── .github/workflows/ci.yml   # CI: tests + build + cfn-lint
├── amplify.yml                # frontend hosting (backend is explicit)
└── docs/                      # technical reports + hackathon kit + screenshots
```

## ✅ Testing & quality

```bash
python3 -m pytest backend/tests -q     # 35 tests — solver, API, E2E
(cd frontend && npm test)             # 22 frontend tests
(cd frontend && npm run build)           # strict TS production build
python3 scripts/benchmark_solver.py    # real measurements
```

Check `.github/workflows/ci.yml` for the CI jobs.

## 📚 Documentation

| Doc | What's inside |
|---|---|
| [ARCHITECTURE](docs/ARCHITECTURE.md) | System, data-flow, workflow + 6 diagrams |
| [DEPLOY_FROM_ZERO](docs/DEPLOY_FROM_ZERO.md) | PowerShell deployment — Amplify and SAM |
| [DATABASE_DESIGN](docs/DATABASE_DESIGN.md) | Single-table layout, access patterns, isolation |
| [OPTIMIZATION_METHODOLOGY](docs/OPTIMIZATION_METHODOLOGY.md) | The math model, algorithms, benchmarks |
| [AWS_DEPLOYMENT](docs/AWS_DEPLOYMENT.md) | Release routes and development alternatives |
| [SECURITY](docs/SECURITY.md) | AuthN/AuthZ, tenant isolation, hardening |
| [API_DOCUMENTATION](docs/API_DOCUMENTATION.md) | Every endpoint with examples |
| [LOCAL_DEVELOPMENT](docs/LOCAL_DEVELOPMENT.md) | Local-first workflow |
| [TESTING](docs/TESTING.md) | Suites, coverage philosophy |
| [COST_ESTIMATION](docs/COST_ESTIMATION.md) | Illustrative estimates only |
| [KNOWN_LIMITATIONS](docs/KNOWN_LIMITATIONS.md) | Honest boundaries |
| [HACKATHON_KIT](docs/HACKATHON_KIT.md) | 3-min demo script + writeup template |

## 🎯 Winter Hacks compliance

WarmSeatAI uses AWS Amplify, Step Functions and Lambda for the Winter Hacks 2026 seating challenge. Cloud usage can incur charges.

## Team

**Attack on WIFI** — Devendra Reddy Kalthireddy (leader), Muzzammil
Shaik, Vivek Bammidi (+ fourth seat as registered). Built with Next.js,
TypeScript, Tailwind CSS, Python, AWS SAM — and a custom constraint
engine.

## More information

[Seating studio, solver and architecture](docs/SEATING_STUDIO.md) | [How the planner works](docs/PROJECT_REPORT.md) | [Release checks](docs/AWS_RELEASE.md)
