# Security

## Identity & access

- **Authentication (AWS)**: Amazon Cognito hosted UI, authorization-code
  flow with **PKCE** (public client, no secret in the browser). API
  Gateway's COGNITO_USER_POOLS authorizer validates the JWT before the
  Lambda runs — the handler never does its own crypto.
- **Authorization**: role-based on every private route. Roles: `owner`,
  `planner`, `coordinator`, `viewer` (matrix in `backend/src/auth.py`).
  Approval requires planner+; member management and deletion are
  owner-only.
- **Tenant isolation**: every handler resolves the caller → checks
  wedding membership before reading or writing. A valid token for
  wedding A gets 403 on wedding B. Tested
  (`test_rbac_and_concurrency`).
- **Local dev identity** exists only when the local server injects
  `authorizer.localDev = true`; the deployed APIs (Cognito authorizer)
  reject any request without valid claims. Local mode cannot authenticate
  against AWS.

## Input handling

- Every write path is validated server-side (`domain.py`): types,
  enums, ranges, string lengths; constraint guest references must exist;
  bulk imports capped (2,000 rows) with per-row error reporting.
- Frontend mirrors the same rules (Zod) for fast feedback — the backend
  remains the authority.
- Manual seating edits are re-validated against every hard constraint
  server-side; invalid edits return 422 with a machine-readable violation
  list and nothing is saved.
- CSV exports escape formula-injection cells (leading `= + - @`), tested
  in both backend and frontend suites.

## Public surface

- The RSVP endpoints are invite-code scoped (WS-XXXXXX, 30 bits of
  entropy in an unambiguous alphabet), rate-limited at API Gateway
  (5 rps / burst 10), idempotent, and expose only the household's own
  members plus the wedding's public name/date/venue.
- No AWS keys or secrets ever appear in frontend code; the frontend holds
  only public identifiers (pool id, client id, API base URLs).
- CORS defaults to `*` for the hackathon; the `AllowedOrigin` template
  parameter locks it to your Amplify domain in one line.

## Data protection

- DynamoDB: SSE enabled, PITR enabled, no public access possible.
- S3 exports bucket: fully blocked public access; downloads are
  **pre-signed URLs expiring in 15 minutes**.
- Guest notes, accessibility and relationship data are treated as
  private wedding data and are never logged; structured logs carry ids
  and error codes, not guest details.
- No guest data is used to train any AI model; no AI decides whether a
  mandatory accessibility or separation rule can be ignored (the solver's
  hard constraints are programmatic).

## Ops security

- Least-privilege IAM per function (per-table DynamoDB, specific state
  machine, specific bucket, single event bus; no wildcards except the
  X-Ray emit actions).
- X-Ray tracing + structured logs with correlation ids; alarms on API
  errors and workflow failures.
- Log retention 30 days (configurable).
- Password policy: 8+ chars, mixed case + numbers, email auto-verified.

## Honest residual risks (see KNOWN_LIMITATIONS)

- Cognito callback list must be updated after the Amplify domain is
  known (one command, scripted).
- Public API throttling protects cost, not abuse of valid invite codes;
  codes are single-household scoped by design.
