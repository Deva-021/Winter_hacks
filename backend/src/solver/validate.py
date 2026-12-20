"""Independent hard-constraint validator.

Deliberately shares NO state with the solver: it re-checks a finished
assignment against the raw guest/table/constraint data. Used both by the
solver (final self-check) and by the Step Functions `ValidateSolution`
state — defence in depth before any plan is persisted.
"""
from __future__ import annotations


def validate(problem_data: dict, assignments: dict) -> list[dict]:
    """Returns a list of hard-constraint violations ([] = valid plan)."""
    guests = {str(g["guestId"]): g for g in problem_data.get("guests", [])}
    tables = {str(t["tableId"]): t for t in problem_data.get("tables", [])}
    violations = []

    # 1. every attending guest seated exactly once
    for gid in guests:
        if gid not in assignments:
            violations.append({"type": "unassigned", "guestId": gid,
                               "message": f"Guest {gid} has no seat"})
        elif assignments[gid] not in tables:
            violations.append({
                "type": "unknown_table", "guestId": gid,
                "message": f"{guests[gid].get('name', gid)} assigned to "
                           f"unknown table {assignments[gid]}"})
    for gid in assignments.keys() - guests.keys():
        violations.append({"type": "unknown_guest", "guestId": gid,
                           "message": f"Unknown guest {gid} in assignments"})
    seated = {g: t for g, t in assignments.items() if g in guests and t in tables}
    counts: dict[str, int] = {}
    for gid, tid in seated.items():
        counts[tid] = counts.get(tid, 0) + 1
    # 2. capacity
    for tid, n in counts.items():
        cap = int(tables[tid].get("capacity", 0))
        if n > cap:
            violations.append({
                "type": "capacity", "tableId": tid,
                "message": f"{tables[tid].get('name', tid)} has {n} guests "
                           f"but capacity {cap}"})
    # 3. wheelchair accessibility
    for gid, tid in seated.items():
        if guests[gid].get("wheelchair") and not \
                tables[tid].get("wheelchairAccessible"):
            violations.append({
                "type": "accessibility", "guestId": gid, "tableId": tid,
                "message": f"{guests[gid].get('name', gid)} (wheelchair) "
                           f"seated at non-accessible "
                           f"{tables[tid].get('name', tid)}"})
    # 4. separation + together + locks from raw constraints
    for c in problem_data.get("constraints", []):
        ctype = c.get("type")
        cg = [str(x) for x in (c.get("guests") or [])]
        if ctype == "separate":
            for i in range(len(cg)):
                for j in range(i + 1, len(cg)):
                    a, b = cg[i], cg[j]
                    if seated.get(a) is not None and \
                            seated.get(a) == seated.get(b):
                        violations.append({
                            "type": "separation", "guests": [a, b],
                            "tableId": seated[a],
                            "message": (f"{guests[a].get('name', a)} and "
                                        f"{guests[b].get('name', b)} share "
                                        f"table {tables[seated[a]].get('name')}")})
        elif ctype == "together" and c.get("priority") == "mandatory":
            tids = {seated.get(g) for g in cg if g in guests}
            if None in tids:
                tids.discard(None)
            if len(tids) > 1:
                names = [guests[g].get("name", g) for g in cg]
                violations.append({
                    "type": "together", "guests": cg,
                    "message": f"Must-sit-together group split: {names}"})
        elif ctype == "lock":
            tid = (c.get("params") or {}).get("tableId")
            for g in cg:
                if g in guests and g in assignments and assignments[g] != tid:
                    violations.append({
                        "type": "lock", "guestId": g,
                        "message": f"{guests[g].get('name', g)} was locked to "
                                   f"{tid} but seated at {assignments[g]}"})
    # 5. venue-level locked tables must keep their previous occupants
    pins = dict(problem_data.get("locked") or {})
    frozen = set(problem_data.get("lockedTables") or [])
    for gid, old in (problem_data.get("previousAssignments") or {}).items():
        if gid in seated and old in frozen and seated[gid] != old:
            violations.append({"type": "locked_table", "guestId": gid,
                               "message": f"{guests[gid].get('name', gid)} must stay at {old}"})
    for gid, tid in pins.items():
        if gid in seated and seated[gid] != tid:
            violations.append({"type": "lock", "guestId": gid,
                               "message": f"{guests[gid].get('name', gid)} is pinned to {tid}"})
    return violations


def unseated_attending(problem_data: dict, assignments: dict) -> list[str]:
    guests = {str(g["guestId"]) for g in problem_data.get("guests", [])}
    return [g for g in guests if g not in assignments]
