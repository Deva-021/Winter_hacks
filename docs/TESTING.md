# Testing

## Suites

| Suite | Command | What it proves |
|---|---|---|
| Solver unit + scenario (22) | `python3 -m pytest backend/tests/test_solver.py -q` | every hard constraint, soft preferences, stability, explanations, independent validator |
| API integration / E2E | `python3 -m pytest backend/tests/test_api_integration.py -q` | the full product flow through the real router + local workflow runner, incl. a 1000-guest seed→solve run |
| Frontend units (24) | `cd frontend && npm test` | CSV, seating summaries, thermal counts, 3D geometry and aisle detours |
| Frontend build | `cd frontend && npm run build` | strict types + production build |
| Benchmarks | `python3 scripts/benchmark_solver.py` | measured 100–1000 guest runtimes |

See [AWS release evidence](AWS_RELEASE.md) for this build, the cloud workflow checks and browser test scope. The backend suite also includes worker and winter regression tests.

## Solver scenarios covered

- every attending guest seated exactly once; capacity never exceeded
- wheelchair guests only at accessible tables (and the infeasible case
  when there aren't enough accessible seats)
- separation pairs never share (including the contradictory
  together+separate case → INFEASIBLE with a clear reason)
- mandatory together groups stay together; a group larger than every
  table → INFEASIBLE `group_too_large`
- locks respected; venue-level locked tables keep their occupants
- elderly prefer the warm zone; VIPs prefer head tables (soft,
  verified directionally)
- stability: a re-run with the previous plan moves zero guests
- explanations exist for every seated guest
- independent validator catches bad assignments (capacity +
  accessibility probes)
- **flagship**: 400 guests — no violations, uncles separated, no elderly
  at draught tables, all wheelchair users accessible
- **late-RSVP**: Chopras +3 after approval → 403 seated, ≤10% moved
  (measured: 0)

## Integration / E2E coverage

- wedding create → demo seed (417 guests) → optimizer job → plan v1
  (draft) → approve → public RSVP (+3, idempotent replay) →
  re-optimization (0 moved, comparison vs v1) → manual edit rejection
  (422 with violations) and acceptance (new draft) → all five exports →
  analytics (real numbers) → audit/activity feeds
- RBAC: viewer read-only, coordinator write, non-member fully isolated
- optimistic concurrency: stale `expectedVersion` → 409
- oversubscription after table removal: job reports OVERSUBSCRIBED with
  reasons, **no plan created**
- RSVP edge cases: bad invite code, foreign guest ids, plus-one limits

## Browser verification (manual, scripted)

The local stack (`scripts/dev.sh` + `npm run dev`) was driven through a
real browser during development: landing → dashboard (real stats) →
guests → venue canvas → constraints → optimizer (job run) → plan view
(click-guest explanations, stability strip "400 kept · 0 moved") →
public RSVP submit → analytics — with **zero console errors**.

## Extending

- New solver rule: add to `model.py` (hard) or `costs.py` (soft), then
  a test in `test_solver.py` next to the existing ones.
- New API route: handler in `api_handlers.py`/`plans_jobs.py` + route in
  `api_handler.py` + an assertion in `test_api_integration.py`.
- Replay the planner walkthrough in [the demo guide](RELEASE_HANDOFF.md) after UI changes.
