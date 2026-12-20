"""WarmSeatAI constraint seating solver — pipeline entry point.

solve(problem_dict) -> result_dict with:
  status            FEASIBLE | INFEASIBLE | OVERSUBSCRIBED | TIMED_OUT
  assignments       guestId -> tableId (empty unless a seating was produced)
  unassigned        [{guestId, reason}]
  violations        hard-constraint violations (empty when FEASIBLE)
  score             {total, breakdown{...}}  (soft cost — lower is better)
  metrics           runtime, iterations, units, tables used, utilization
  explanations      guestId -> [reasons]
  warnings          advisory notes (never hidden hard failures)

The same solve() runs locally (tests, CLI, local server) and inside the
AWS Lambda workflow worker. Pure Python stdlib; deterministic given seed.
"""
from __future__ import annotations

import time

from . import construct, explain as _explain
from .anneal import anneal
from .costs import CostTracker
from .model import load_problem
from .validate import validate

DEFAULT_TIME_LIMIT_S = 12.0


def solve(data: dict) -> dict:
    started = time.time()
    options = data.get("options") or {}
    time_limit = float(options.get("timeLimitSec", DEFAULT_TIME_LIMIT_S))
    max_iters = int(options.get("iterations", 0)) or _default_iters(data)

    problem, violations, status = load_problem(data)
    if status in ("INFEASIBLE", "OVERSUBSCRIBED"):
        return _result(status, started, violations=violations,
                        problem=problem, data=data)
    if problem is None:
        return _result(status or "INFEASIBLE", started,
                        violations=violations, problem=None, data=data)

    tracker = CostTracker(problem)
    pool = construct.construct(problem, tracker)
    pool = construct.repair(problem, tracker, pool)
    from importlib.util import find_spec
    used_cp = find_spec("ortools") is not None
    if used_cp:
        from .cpsat import refine
        tracker = refine(problem, tracker, pool, min(2.0, time_limit * .25))
        pool = [u for u in pool if u.id not in tracker.unit_table]
    if pool:
        # still unplaceable — report precisely who could not be seated & why
        unassigned = []
        for u in pool:
            reason = ("No wheelchair-accessible table with enough capacity "
                      "was free" if u.wheelchair else
                      "No hard-feasible table had enough room")
            unassigned.extend({"guestId": g.id, "reason": reason}
                              for g in u.guests)
        violations.append({
            "type": "unassigned", "guests": [x["guestId"] for x in unassigned],
            "message": f"{len(unassigned)} attending guest(s) could not be "
                       f"seated — not enough feasible seats"})
        return _result("OVERSUBSCRIBED", started, violations=violations,
                        problem=problem, data=data, tracker=tracker,
                        unassigned=unassigned)

    metrics = anneal(problem, tracker, time_limit_s=max(.05, time_limit - (time.time() - started)),
                     max_iters=max_iters)

    metrics["engine"] = "CP-SAT + annealing" if used_cp else "Construct + annealing"
    assignments = {gid: tracker.unit_table[problem.unit_of_guest[gid]]
                   for gid in problem.guests}
    # independent self-check (defence in depth)
    hard = validate(data, assignments)
    if hard:
        return _result("INFEASIBLE", started, violations=hard,
                       problem=problem, data=data, tracker=tracker,
                       assignments=assignments)

    total, breakdown = tracker.total, tracker.bd
    explanations = _explain.explain(problem, tracker, assignments)
    moved = sum(1 for gid, tid in assignments.items()
                if problem.guests[gid].prev_table and
                problem.guests[gid].prev_table != tid)
    warnings = []
    for gid, tid in assignments.items():
        g = problem.guests[gid]
        t = problem.tables[tid]
        if g.age_group == "elderly" and t.zone == "draught":
            warnings.append(f"{g.name} (elderly) seated at draught table "
                            f"{t.name}")
            break  # one example is enough; full list is in explanations

    return _result("FEASIBLE", started, violations=[], problem=problem,
                    data=data, tracker=tracker, assignments=assignments,
                    metrics=metrics, breakdown=breakdown,
                    explanations=explanations, moved=moved, warnings=warnings)


def _default_iters(data: dict) -> int:
    n = len(data.get("guests") or [])
    return min(60_000, max(6_000, n * 90))


def _result(status, started, *, violations, problem, data, tracker=None,
            assignments=None, metrics=None, breakdown=None,
            explanations=None, unassigned=None, moved=0,
            warnings=None) -> dict:
    res = {
        "status": status,
        "assignments": assignments or {},
        "unassigned": unassigned or [],
        "violations": violations,
        "score": {
            "total": round(tracker.total, 2) if tracker else None,
            "breakdown": {k: round(v, 2) for k, v in (breakdown or {}).items()},
        },
        "metrics": {
            "engine": (metrics or {}).get("engine", "Feasibility checks"),
            "runtimeMs": round((time.time() - started) * 1000, 1),
            "solverRuntimeMs": (metrics or {}).get("elapsedMs"),
            "iterations": (metrics or {}).get("iterations", 0),
            "accepted": (metrics or {}).get("accepted", 0),
            "guests": len(data.get("guests") or []),
            "units": len(problem.units) if problem else 0,
            "tablesUsed": len(tracker.used) if tracker else 0,
            "movedFromPrevious": moved,
        },
        "explanations": explanations or {},
        "warnings": warnings or [],
    }
    return res


# ---------------------------------------------------------------------------
# CLI: python -m solver --input problem.json --output result.json
# ---------------------------------------------------------------------------
if __name__ == "__main__":  # pragma: no cover
    import argparse
    import json as _json

    ap = argparse.ArgumentParser(description="WarmSeatAI seating solver")
    ap.add_argument("--input", required=True)
    ap.add_argument("--output", required=True)
    args = ap.parse_args()
    with open(args.input, encoding="utf-8") as fh:
        payload = _json.load(fh)
    result = solve(payload)
    with open(args.output, "w", encoding="utf-8") as fh:
        _json.dump(result, fh, indent=2)
    m = result["metrics"]
    print(f"status={result['status']} guests={m['guests']} "
          f"runtime={m['runtimeMs']}ms moved={m['movedFromPrevious']}")
