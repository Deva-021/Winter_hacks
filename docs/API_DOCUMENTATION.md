# API Documentation

All JSON over HTTPS. Two APIs:

- **Private API** (`NEXT_PUBLIC_API_BASE`): Cognito JWT in
  `Authorization: Bearer …`. All planner routes below.
- **Public API** (`NEXT_PUBLIC_PUBLIC_API_BASE`): no auth, invite-code
  scoped, throttled (5 rps).

Error shape (consistent everywhere):
`{"error": {"code": "CODE", "message": "human text", "violations": [...]}}`
Notable codes: `401 UNAUTHENTICATED`, `403 FORBIDDEN` (not a member),
`409 VERSION_CONFLICT` (stale version), `422 CONSTRAINT_VIOLATION`
(includes `violations`), `404 NOT_FOUND`.

Pagination: list endpoints accept `?limit=&cursor=` and return `nextCursor`.

## Weddings

| Method | Path | Notes |
|---|---|---|
| GET | `/api/v1/weddings` | your weddings (user index) |
| POST | `/api/v1/weddings` | `{name, eventDate?, venueName?, guestCapacity?}` → creator = owner |
| GET | `/api/v1/weddings/{wid}` | meta + stats + latest/approved plan summary |
| PATCH | `/api/v1/weddings/{wid}` | `{…fields, expectedVersion}` |
| DELETE | `/api/v1/weddings/{wid}` | owner only; deletes all wedding data |

```bash
curl -X POST "$API/api/v1/weddings" -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Aditi & Arjun","eventDate":"2026-12-28"}'
```

## Guests & households

| Method | Path | Notes |
|---|---|---|
| GET | `…/guests` | `?q=&status=&limit=&cursor=` search/filter/sort |
| POST | `…/guests` | `{name, householdId?, rsvpStatus?, ageGroup?, wheelchair?, vip?, dietary?}` |
| PATCH | `…/guests/{gid}` | `{…fields, expectedVersion}` |
| DELETE | `…/guests/{gid}` | |
| POST | `…/guests/bulk` | `{csv: "name,householdId,…"}` or `{rows:[…]}` → `{imported, errors[]}` |
| GET | `…/households` | members + invite codes |

CSV columns: `name,householdId,householdName,rsvpStatus,ageGroup,wheelchair,vip,dietary`.
A template is downloadable from the import dialog.

## Venue & constraints

| Method | Path | Notes |
|---|---|---|
| GET/POST | `…/tables` | create: `{name, shape, capacity, x, y, zone, wheelchairAccessible, vipEligible}` |
| PATCH/DELETE | `…/tables/{tid}` | update requires `expectedVersion` |
| GET/POST | `…/constraints` | `{type, priority, guests:[…], params?}` |
| DELETE | `…/constraints/{cid}` | |

Constraint types: `together` (mandatory = hard), `separate` (always hard),
`nearby`, `warm_zone`, `vip_table`, `guardian`, `lock`
(`params.tableId`).

## Optimization jobs (async — Step Functions)

| Method | Path | Notes |
|---|---|---|
| POST | `…/optimization/jobs` | `{weights?, timeLimitSec?}`, optional `Idempotency-Key` header → 200 with job (runs async in AWS; inline in local mode) |
| GET | `…/optimization/jobs` | recent jobs |
| GET | `…/optimization/jobs/{jobId}` | status/progress/result |

Job result: `{status: FEASIBLE|INFEASIBLE|OVERSUBSCRIBED, score, metrics,
planVersion?, movedFromPrevious?, violations?, warnings?}`.

## Plans (versioned; approval workflow)

| Method | Path | Notes |
|---|---|---|
| GET | `…/plans` | version summaries |
| GET | `…/plans/{version}` | full plan: assignments, explanations, score breakdown, comparison |
| PATCH | `…/plans/{v}/assignments` | manual edit — `{assignments: {guestId: tableId}}`; validated against all hard constraints → new draft, or 422 with violations |
| POST | `…/plans/{v}/approve` | owner/planner; supersedes previous approval |

## Analytics, audit, activity, members, exports

| Method | Path | Notes |
|---|---|---|
| GET | `…/analytics` | attendance, seating, comfort, stability, history — all from real data |
| GET | `…/audit` | recent mutations (actor/action/entity/details) |
| GET | `…/activity` | activity feed (dashboard live ticker source) |
| GET/POST | `…/members` | list; add `{username, role}` (owner only) |
| GET | `…/exports/{kind}` | `guest-assignments-csv`, `table-lists-csv`, `accessibility-csv`, `planner-report-pdf`, `venue-layout-json` → `{url, storage: "s3-presigned"|"local"}` |

## Public RSVP

| Method | Path | Notes |
|---|---|---|
| GET | `/api/v1/public/rsvp/{code}` | wedding public info + household members |
| POST | `/api/v1/public/rsvp/{code}` | see below |

```json
{
  "attending":  {"guestId": true, "guestId2": false},
  "accessibility": {"guestId": "wheelchair"},
  "dietary":    {"guestId": "jain"},
  "plusOnes":   2,
  "idempotencyKey": "rsvp-WS-HSY49C-1700000000"
}
```

Response: `{attending, plusOnesAdded, needsReplan, message}`. Replaying
the same `idempotencyKey` returns the recorded result with
`idempotentReplay: true`. If an approved plan no longer covers the
confirmed headcount, `needsReplan` is true and the planner's dashboard
flags it.

## Example: the full flagship flow (scripted in tests)

```bash
WID=$(create wedding)                        # POST /weddings
POST …/demo-data {confirm:true}              # 400-guest winter wedding
JOB=$(POST …/optimization/jobs)              # → FEASIBLE, plan v1
POST …/plans/1/approve                       # approved
POST public /rsvp/WS-XXXX {+3}               # needsReplan: true
JOB2=$(POST …/optimization/jobs)             # plan v2, moved: 0
```
