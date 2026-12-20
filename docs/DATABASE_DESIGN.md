# Database Design

## Choice: DynamoDB single table

One table (`warmseat-<env>`), partitioned by wedding. A single-table
design gives us free tenant isolation (every query is scoped to
`WEDDING#<id>`), one access-pattern surface, and zero cross-partition
scans. The local dev store (`backend/.local/state.json`) implements the
exact same key layout, so handler behaviour is identical in both modes.

```
PK (HASH)          SK (RANGE)                      entity
WEDDING#wid        META                            Wedding
WEDDING#wid        GUEST#gid                       Guest
WEDDING#wid        HOUSEHOLD#hid                   Household (+ inviteCode)
INVITE#CODE        HOUSEHOLD                       invite-code → household lookup
WEDDING#wid        TABLE#tid                       VenueTable
WEDDING#wid        CONSTRAINT#cid                  Constraint
WEDDING#wid        PLAN#00000N                     SeatingPlan (versioned)
WEDDING#wid        JOB#job_<ts>_<rand>             OptimizationJob (time-ordered)
WEDDING#wid        AUDIT#<ts>#<rand>               AuditEvent
WEDDING#wid        RSVPEVT#<idempotencyKey>        RSVPEvent (idempotency record)
WEDDING#wid        ACTIVITY#<ts>#<rand>            Activity feed item
USER#username      WEDDING#wid                     user → weddings index
```

## Access patterns (all satisfied by PK queries)

| Pattern | Query |
|---|---|
| Wedding detail + stats | `GetItem(PK=WEDDING#wid, SK=META)` + prefix queries |
| Guests by wedding (filter/sort/search) | `Query PK=WEDDING#wid, SK begins_with GUEST#` (≤2k rows/wedding → filter in handler, documented & bounded) |
| Household members | same guest query, filtered by `householdId` |
| Invite code → household (public RSVP) | `GetItem(PK=INVITE#CODE, SK=HOUSEHOLD)` — no GSI needed |
| Plan versions (newest first) | `Query begins_with PLAN#`, descending |
| Jobs by wedding (recent first) | `Query begins_with JOB#`, descending (job ids are time-prefixed) |
| Audit / activity (recent) | `Query begins_with AUDIT#/ACTIVITY#`, descending |
| My weddings (per user) | `Query PK=USER#username, SK begins_with WEDDING#` |
| Wedding → members | read Wedding item (`members` list) |

## Consistency & concurrency

- **Optimistic concurrency control**: guests, tables, weddings carry
  `version`; mutations require `expectedVersion`; a mismatch → conditional
  write fails → `409 VERSION_CONFLICT`. Two planners cannot silently
  overwrite each other.
- **Plan versioning**: `nextPlanVersion` on the wedding meta is reserved
  via the same conditional write before a plan is written. Approved plans
  are never mutated — a new approval supersedes the previous one.
- **RSVP idempotency**: the public submit writes `RSVPEVT#<key>` with a
  conditional put; a replayed key returns the recorded result without
  duplicating guest updates.
- **Must-not-exist** guards on all id-generated entities.

## Isolation & privacy

- Every private handler resolves the caller (Cognito claims) and checks
  wedding membership *before touching data*; non-members get 403 even
  with a valid token (tenant isolation).
- The public RSVP endpoint exposes only the invited household's members
  and the wedding's public name/date/venue — never guest notes, roles, or
  other households.
- Accessibility needs and relationship data are treated as private
  wedding data and never logged.

## Scale notes

A 1,000-guest wedding ≈ 1,200 items / ~1.5 MB — a single-digit number of
 DynamoDB read units per screen. Plan items (400 assignments + 400
explanations) ≈ 150 KB, well inside the 400 KB item limit; larger weddings
store explanations trimmed to the latest plans. TTL is intentionally NOT
enabled on guest data (weddings are short-lived by nature; teardown is a
stack delete).
