"""Simulated annealing local search over hard-feasible moves.

Uses apply -> measure -> (accept | revert) with the exact CostTracker, so
the accepted state's score always equals the reported breakdown. Hard
constraints are checked before applying a move; they can never be traded
for a better soft score.
"""
from __future__ import annotations

import math
import time


def protect_elders(problem, tracker, deadline):
    """Try open seats and one-for-one group swaps for cold elders."""
    if not tracker.cold_elders:
        return
    for u in problem.units:
        source = tracker.unit_table[u.id]
        if u.locked_table or not tracker.risk(u, source):
            continue
        best, best_rank = None, tracker.rank()
        for tid, table in problem.tables.items():
            if table.zone == "draught":
                continue
            for uid in [None, *sorted(tracker.table_units[tid])]:
                if time.monotonic() >= deadline:
                    if best:
                        tracker.restore(best)
                    return
                v = problem.units[uid] if uid is not None else None
                if v and (v.locked_table or tracker.risk(v, source)):
                    continue
                if not problem.hard_feasible(u, table, tracker.free[tid] + (v.size if v else 0),
                                             tracker.table_units[tid] - {uid}):
                    continue
                if v and not problem.hard_feasible(v, problem.tables[source],
                        tracker.free[source] + u.size, tracker.table_units[source] - {u.id}):
                    continue
                tracker.remove(u)
                if v:
                    tracker.remove(v)
                    tracker.place(v, source)
                tracker.place(u, tid)
                if tracker.rank() < best_rank:
                    best, best_rank = tracker.snapshot(), tracker.rank()
                tracker.remove(u)
                if v:
                    tracker.remove(v)
                    tracker.place(v, tid)
                tracker.place(u, source)
        if best:
            tracker.restore(best)


def anneal(problem, tracker, *, time_limit_s: float, max_iters: int,
           progress_cb=None) -> dict:
    """Leaves the tracker at the best state found. Returns run metrics."""
    rng = problem.rng
    start = time.time()
    movable = [u for u in problem.units if u.locked_table is None]
    if not movable:
        return {"iterations": 0, "accepted": 0, "elapsedMs": 0.0,
                "reason": "no-movable-units"}

    protect_elders(problem, tracker, time.monotonic() + time_limit_s * 0.25)
    table_ids = list(problem.tables)
    best = tracker.snapshot()
    best_rank = tracker.rank()
    it = accepted = 0

    T0 = max(12.0, 0.03 * max(tracker.total, 1.0))
    T1 = 0.25
    inv_t0 = math.log(T0)

    while it < max_iters:
        if (it & 255) == 0:
            elapsed = time.time() - start
            if elapsed > time_limit_s:
                break
            if progress_cb and max_iters:
                progress_cb(min(0.99, it / max_iters))
        it += 1
        frac = it / max_iters
        T = T0 * math.exp(-frac * inv_t0) if frac < 1 else T1
        if T < T1:
            T = T1

        u = movable[rng.randrange(len(movable))]
        from_tid = tracker.unit_table.get(u.id)
        kind = rng.random()

        if kind < 0.55:  # --- relocate u to another table -------------------
            to_tid = table_ids[rng.randrange(len(table_ids))]
            if to_tid == from_tid:
                continue
            t_to = problem.tables[to_tid]
            if not problem.hard_feasible(u, t_to, tracker.free[to_tid],
                                         tracker.table_units[to_tid]):
                continue
            before_total = tracker.total
            tracker.remove(u)
            tracker.place(u, to_tid)
            delta = tracker.total - before_total
            if delta < 0 or rng.random() < math.exp(-delta / max(T, 1e-9)):
                accepted += 1
                if tracker.rank() < best_rank:
                    best = tracker.snapshot()
                    best_rank = tracker.rank()
            else:
                tracker.remove(u)
                tracker.place(u, from_tid)

        else:  # --- swap u with a unit at another table ---------------------
            to_tid = table_ids[rng.randrange(len(table_ids))]
            if to_tid == from_tid:
                continue
            others = [uid for uid in tracker.table_units[to_tid]
                      if problem.units[uid].locked_table is None]
            if not others:
                continue
            v = problem.units[others[rng.randrange(len(others))]]
            t_to, t_from = problem.tables[to_tid], problem.tables[from_tid]
            # hard feasibility of the swapped positions
            if not (problem.hard_feasible(
                    u, t_to, tracker.free[to_tid] + v.size,
                    tracker.table_units[to_tid] - {v.id})
                    and problem.hard_feasible(
                        v, t_from, tracker.free[from_tid] + u.size,
                        tracker.table_units[from_tid] - {u.id})):
                continue
            before_total = tracker.total
            tracker.remove(u)
            tracker.remove(v)
            tracker.place(u, to_tid)
            tracker.place(v, from_tid)
            delta = tracker.total - before_total
            if delta < 0 or rng.random() < math.exp(-delta / max(T, 1e-9)):
                accepted += 1
                if tracker.rank() < best_rank:
                    best = tracker.snapshot()
                    best_rank = tracker.rank()
            else:
                tracker.remove(u)
                tracker.remove(v)
                tracker.place(u, from_tid)
                tracker.place(v, to_tid)

    if progress_cb:
        progress_cb(1.0)
    tracker.restore(best)
    return {
        "iterations": it,
        "accepted": accepted,
        "elapsedMs": round((time.time() - start) * 1000, 1),
        "reason": "completed" if it >= max_iters else "time-limit",
    }
