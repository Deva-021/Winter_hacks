"""Single source of truth for converting stored entities -> solver input.

Used by the Step Functions workflow steps (AWS path) AND by the local
workflow runner / benchmark / tests (local path), so the solver always sees
identical input in both environments.
"""
from __future__ import annotations

from solver import DEFAULT_TIME_LIMIT_S


def to_solver_input(wedding: dict, guests: list[dict], tables: list[dict],
                    constraints: list[dict], previous: dict | None = None,
                    locked: dict | None = None, options: dict | None = None) -> dict:
    attending = [g for g in guests if g.get("rsvpStatus") == "confirmed"]
    inactive = {g["guestId"] for g in guests if g.get("rsvpStatus") != "confirmed"}
    prev = previous or {}
    # venue-level locked tables pin their previous occupants
    locked_tables = {t["tableId"] for t in tables if t.get("locked")}
    return {
        "guests": [
            {
                "guestId": g["guestId"],
                "name": g.get("name", g["guestId"]),
                "householdId": g.get("householdId", ""),
                "ageGroup": g.get("ageGroup", "adult"),
                "wheelchair": bool(g.get("wheelchair")),
                "vip": bool(g.get("vip")),
            }
            for g in attending
        ],
        "tables": [
            {
                "tableId": t["tableId"],
                "name": t.get("name", t["tableId"]),
                "shape": t.get("shape", "round"),
                "capacity": int(t.get("capacity", 10)),
                "x": t.get("x", 0),
                "y": t.get("y", 0),
                "zone": t.get("zone", "neutral"),
                "wheelchairAccessible": bool(t.get("wheelchairAccessible")),
                "vipEligible": bool(t.get("vipEligible")),
            }
            for t in tables
        ],
        "constraints": [
            {
                "type": c["type"],
                "priority": c.get("priority", "medium"),
                "guests": [gid for gid in c.get("guests", []) if gid not in inactive],
                "params": c.get("params", {}),
            }
            for c in constraints if c.get("enabled", True)
        ],
        "locked": locked or {},
        "lockedTables": sorted(locked_tables),
        "previousAssignments": prev,
        "weights": wedding.get("solverWeights") or {},
        "entrance": (wedding.get("venue") or {}).get("entrance")
        or {"x": 100, "y": 800},
        "options": {"timeLimitSec": DEFAULT_TIME_LIMIT_S, **(options or {})},
    }
