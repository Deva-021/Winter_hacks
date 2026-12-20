"""Constructive heuristics: stability-aware greedy + repair.

Two passes:
  A. ANCHOR — every unit that had a table in the approved plan (or a hard
     lock) returns there FIRST. This is what makes late-RSVP re-optimization
     stable: existing guests keep their seats unless something hard blocks.
  B. BEST-FIT — units without an anchor (new RSVPs, displaced overflow) go
     to the cheapest feasible table.
Then a bounded repair loop tries to seat any unit that still does not fit.
"""
from __future__ import annotations


def construct(problem, tracker):
    """Returns the pool of units that could not be placed anywhere."""
    # ---- Pass A: anchor previously-seated and locked units ----------------
    anchored = set()
    for u in sorted((x for x in problem.units
                     if x.locked_table or x.prev_table),
                    key=lambda x: (bool(x.locked_table), x.size), reverse=True):
        tid = u.locked_table or u.prev_table
        t = problem.tables.get(tid)
        if t is not None and problem.hard_feasible(
                u, t, tracker.free[tid], tracker.table_units[tid]):
            tracker.place(u, tid)
            anchored.add(u.id)
        # else: hard conflict at the old seat -> best-fit / pool below

    # ---- Pass B: best-fit for fresh and displaced units -------------------
    unplaced = [u for u in problem.units if u.id not in anchored]

    def pressure(u):
        # wheelchair users have the fewest legal tables -> place them FIRST;
        # then larger and more constraint-bound units
        return (u.wheelchair, any(g.age_group == "elderly" for g in u.guests),
                u.warm_pref and bool(tracker.w_thermal), u.size, len(problem.pairs.get(u.id, ())))

    pool = []
    for u in sorted(unplaced, key=pressure, reverse=True):
        candidates = []
        for tid, t in problem.tables.items():
            if problem.hard_feasible(u, t, tracker.free[tid],
                                     tracker.table_units[tid]):
                parts = tracker.fixed_parts(u, tid)
                pair = tracker.pair_cost_probe(u.id, tid)
                split = sum(bool(tracker.house_tables.get(h)) and
                            not tracker.house_tables[h].get(tid) for h in u.households)
                cost = (sum(parts.values()) + pair + split * tracker.w_house
                        + (0 if tid in tracker.used else tracker.w_spread))
                candidates.append((tracker.risk(u, tid), parts["stability"], cost, tid))
        if not candidates:
            pool.append(u)
            continue
        candidates.sort()
        tracker.place(u, candidates[0][-1])
    return pool


def repair(problem, tracker, pool):
    """Seat pooled units, relocating occupants when tables are crowded.

    A table is only a candidate for unit u if u is HARD-feasible there
    apart from capacity (accessibility, locks, separation) — capacity is
    then recovered by bounded eviction. u is never placed blindly.
    """
    def legal_ignoring_capacity(u, tid):
        t = problem.tables[tid]
        if u.wheelchair and not t.wheelchair_accessible:
            return False
        if u.locked_table and tid != u.locked_table:
            return False
        return not any(enemy in tracker.table_units[tid]
                       for enemy in problem.enemy_units.get(u.id, ()))

    remaining = []
    for u in sorted(pool, key=lambda x: (bool(x.locked_table), x.size), reverse=True):
        placed = False
        candidates = [tid for tid in problem.tables
                      if legal_ignoring_capacity(u, tid)]
        for tid in sorted(candidates,
                          key=lambda t: tracker.free[t], reverse=True):
            if tracker.free[tid] >= u.size:
                tracker.place(u, tid)
                placed = True
                break
            if _try_evict(problem, tracker, u, tid):
                tracker.place(u, tid)
                placed = True
                break
        if not placed:
            remaining.append(u)
    return remaining


def _try_evict(problem, tracker, unit, tid) -> bool:
    """Free (unit.size - free) seats at tid by relocating up to two of its units."""
    need = unit.size - tracker.free[tid]
    if need <= 0:
        return True
    occupants = sorted(tracker.table_units[tid], key=lambda uid: (
        sum(bool(g.prev_table) for g in problem.units[uid].guests),
        problem.units[uid].size, uid))
    # Bound work per target table, even if a venue models a very large table.
    attempts_left = 512

    def relocate(start: int, moves_left: int) -> bool:
        nonlocal attempts_left
        if tracker.free[tid] >= unit.size:
            return True
        if not moves_left:
            return False
        for index in range(start, len(occupants)):
            guest_unit = problem.units[occupants[index]]
            if guest_unit.locked_table:
                continue
            if moves_left == 1 and guest_unit.size < unit.size - tracker.free[tid]:
                continue
            for destination, table in problem.tables.items():
                if destination == tid:
                    continue
                if attempts_left == 0:
                    return False
                attempts_left -= 1
                if not problem.hard_feasible(guest_unit, table, tracker.free[destination],
                                             tracker.table_units[destination]):
                    continue
                tracker.remove(guest_unit)
                tracker.place(guest_unit, destination)
                # Keep the existing single-move path ahead of the larger repair.
                if relocate(index + 1, moves_left - 1):
                    return True
                tracker.remove(guest_unit)
                tracker.place(guest_unit, tid)
        return False

    return relocate(0, 1) or relocate(0, 2)
