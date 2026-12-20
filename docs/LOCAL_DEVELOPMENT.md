# Local Development

Local-first is a design property of this repo: **the same code runs
locally and in AWS** — the same Lambda handler modules, the same solver,
the same workflow steps. Nothing is mocked except the store and the
identity, and both are clearly labelled.

## The three pieces

| Piece | Local mode | AWS mode | Same code? |
|---|---|---|---|
| HTTP API | `scripts/dev.sh` → `scripts/local_server.py` (:8088) — wraps the real `api_handler`/`rsvp_handler` with an API-Gateway-shaped event | API Gateway → Lambda | ✅ identical handlers |
| Data store | JSON file `backend/.local/state.json` (LocalTable implements the boto3 subset we use) | DynamoDB table | ✅ identical access layer (`db.py`) |
| Optimization workflow | `local_workflow.run()` — executes the same six steps sequentially | Step Functions state machine (same steps as Lambda targets) | ✅ identical step functions |
| Identity | fixed dev planner injected by the local server | Cognito hosted UI + PKCE | same claims shape |
| File storage | `backend/.local/exports/` served at `/local-exports/` | S3 + 15-min pre-signed URLs | ✅ identical generator |

## Run it

```bash
./scripts/dev.sh                    # terminal 1 — backend on :8088
cd frontend && npm install         # first time only
cp .env.example .env               # first time only (local mode defaults)
npm run dev                        # terminal 2 — Next.js on :3000
```

Open http://localhost:3000. The banner reads **LOCAL DEVELOPMENT MODE**,
and every backend response carries `x-warmseat-mode: local`.

## One-click demo data

Dashboard → **Load demo data** (or `POST …/demo-data {confirm:true}`):
the deterministic 400-guest winter wedding — 417 guests / 117
households / 48 tables / 70 constraints, including 8 wheelchair users,
40 elderly, 28 guardian pairs, the separated uncles, and the late-RSVP
Chopra family (`hh_chopra`, invite code in Guests → Households).

## Interfaces (per the engineering plan)

- `db` module — repository behind the two backends
- `solver_io.to_solver_input` — the single entity→solver translation
- `steps` — workflow steps (local runner + ASL targets)
- `exporter` — FileStorageService (local dir / S3)
- `events` — NotificationService (inline activity / EventBridge)

## Debugging

- Backend logs are structured JSON in the terminal (same format the
  CloudWatch logs will show in AWS).
- `scripts/debug_stability.py`, `scripts/debug_solver.py` — worked
  examples of running the solver directly.
- Reset all local data: delete `backend/.local/state.json`.
- Local store is single-writer (the dev server serializes requests with
  a lock) — matching the sandbox, not AWS's concurrency, which the
  conditional writes handle.

## Testing without AWS

```bash
python3 -m pytest backend/tests -q     # 21 tests, no AWS required
cd frontend && npm test                # CSV/validation units
python3 scripts/benchmark_solver.py    # measured solver performance
```
