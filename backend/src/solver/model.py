"""Solver data model: problem loading, unit building, feasibility pre-checks.

The solver is pure Python (stdlib only) so the SAME code runs:
  - locally (CLI, tests, local dev server) and
  - inside the AWS Lambda worker + Step Functions workflow.
"""
from __future__ import annotations

import random
from dataclasses import dataclass, field

DEFAULT_WEIGHTS = {
    "household": 10,      # family cohesion per split table
    "relationship": 6,    # per unit of affinity strength
    "thermal": 8,         # elderly away from warm zone (x2 in draught)
    "distance": 4,        # elderly walking far from the entrance
    "vip": 5,             # VIP away from head tables
    "accessibility": 9,   # (reserved: accessibility is HARD, never traded)
    "stability": 12,      # guest moved vs previously approved plan
    "spread": 1,          # extra tables opened
}

PRIORITY_STRENGTH = {"mandatory": None, "high": 3, "medium": 2, "low": 1}


@dataclass
class TTable:
    id: str
    name: str
    capacity: int
    zone: str
    x: float
    y: float
    wheelchair_accessible: bool
    vip_eligible: bool
    shape: str = "round"


@dataclass
class TGuest:
    id: str
    name: str
    household_id: str
    age_group: str
    wheelchair: bool
    vip: bool
    prev_table: str | None = None
    requests_warmth: bool = False


@dataclass
class Unit:
    """A group of guests that must share one table (hard 'together' groups)."""
    id: int
    guests: list[TGuest] = field(default_factory=list)
    size: int = 0
    wheelchair: bool = False
    vip: bool = False
    warm_pref: bool = False          # elderly / warm_zone constraint
    vip_pref: bool = False           # vip_table constraint
    locked_table: str | None = None  # hard pin
    prev_table: str | None = None    # majority previous table (stability)
    households: set = field(default_factory=set)

    def __post_init__(self):
        self.size = len(self.guests)
        self.wheelchair = any(g.wheelchair for g in self.guests)
        self.vip = any(g.vip for g in self.guests)


@dataclass
class Problem:
    guests: dict
    tables: dict
    units: list
    unit_of_guest: dict          # guestId -> unit id
    pairs: dict                  # unitId -> list[(otherUnitId, strength, kind)]
    enemy_units: dict            # unitId -> set(unitId)  (hard separation)
    locked_tables: set           # venue-level locked tables
    weights: dict
    entrance: tuple | None
    rng: random.Random
    unassigned_reasons: dict = field(default_factory=dict)

    def hard_feasible(self, unit: Unit, table: TTable, free: int,
                      occupants) -> bool:
        """Hard feasibility of placing `unit` at `table` (occupants = set)."""
        if free < unit.size:
            return False
        if unit.wheelchair and not table.wheelchair_accessible:
            return False
        if unit.locked_table and table.id != unit.locked_table:
            return False
        for enemy in self.enemy_units.get(unit.id, ()):  # separation
            if enemy in occupants:
                return False
        return True


def load_problem(data: dict) -> tuple[Problem | None, list[dict], str]:
    """Parse raw input. Returns (problem, violations, status).

    status is "" when a problem is returned, otherwise INFEASIBLE or
    OVERSUBSCRIBED (with violations describing exactly what is wrong).
    """
    violations = []
    weights = {**DEFAULT_WEIGHTS, **(data.get("weights") or {})}
    options = data.get("options") or {}
    seed = options.get("seed", 20261217)
    rng = random.Random(seed)

    guests_raw = data.get("guests") or []
    tables_raw = data.get("tables") or []
    constraints = data.get("constraints") or []
    prev = data.get("previousAssignments") or {}
    locked_map = dict(data.get("locked") or {})
    entrance = data.get("entrance") or None

    guests: dict[str, TGuest] = {}
    for g in guests_raw:
        gid = str(g.get("guestId"))
        if gid in guests:
            violations.append({"type": "duplicate_guest", "guestId": gid,
                               "message": f"Duplicate guest id {gid}"})
            continue
        guests[gid] = TGuest(
            id=gid, name=g.get("name", gid),
            household_id=g.get("householdId", ""),
            age_group=g.get("ageGroup", "adult"),
            wheelchair=bool(g.get("wheelchair")),
            vip=bool(g.get("vip")),
            prev_table=prev.get(gid),
        )

    tables: dict[str, TTable] = {}
    for t in tables_raw:
        tid = str(t.get("tableId"))
        if tid in tables:
            violations.append({"type": "duplicate_table", "tableId": tid,
                               "message": f"Duplicate table id {tid}"})
            continue
        tables[tid] = TTable(
            id=tid, name=t.get("name", tid),
            capacity=int(t.get("capacity", 0)),
            zone=t.get("zone", "neutral"),
            x=float(t.get("x", 0)), y=float(t.get("y", 0)),
            wheelchair_accessible=bool(t.get("wheelchairAccessible")),
            vip_eligible=bool(t.get("vipEligible")),
            shape=t.get("shape", "round"),
        )

    if not guests:
        return Problem({}, {}, [], {}, {}, {}, set(), weights,
                       _entrance(entrance), rng), [], ""

    # ---- union-find for mandatory together groups ---------------------
    parent = {gid: gid for gid in guests}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb

    soft_pairs = []   # (gidA, gidB, strength, kind)  kind: same|near
    separation = []   # (gidA, gidB)
    warm_guests, vip_pref_guests = set(), set()
    guardian_pairs = []

    for c in constraints:
        ctype = c.get("type")
        cg = [str(x) for x in (c.get("guests") or [])]
        priority = c.get("priority", "medium")
        unknown = [g for g in cg if g not in guests]
        if unknown:
            violations.append({"type": "unknown_guest", "constraint": ctype,
                               "guests": unknown,
                               "message": f"{ctype} references unknown guests"
                                          f" {unknown}"})
            continue
        if ctype == "together":
            if priority == "mandatory":
                for other in cg[1:]:
                    union(cg[0], other)
            else:
                s = PRIORITY_STRENGTH[priority] or 2
                for other in cg[1:]:
                    soft_pairs.append((cg[0], other, s, "same"))
        elif ctype == "separate":
            for i in range(len(cg)):
                for j in range(i + 1, len(cg)):
                    separation.append((cg[i], cg[j]))
        elif ctype == "nearby":
            s = {"high": 3, "medium": 2, "low": 1}.get(priority, 2)
            for other in cg[1:]:
                soft_pairs.append((cg[0], other, s, "near"))
        elif ctype == "guardian":
            if len(cg) == 2:
                guardian_pairs.append((cg[0], cg[1]))
        elif ctype == "warm_zone":
            warm_guests.update(cg)
        elif ctype == "vip_table":
            vip_pref_guests.update(cg)
        elif ctype == "lock":
            tid = (c.get("params") or {}).get("tableId")
            if tid not in tables:
                violations.append({
                    "type": "lock_unknown_table", "guests": cg, "tableId": tid,
                    "message": f"Lock for {cg} references unknown table {tid}"})
            else:
                for g in cg:
                    if g in locked_map and locked_map[g] != tid:
                        violations.append({"type": "conflicting_locks", "guestId": g,
                                           "message": f"Conflicting seat locks for {g}"})
                    locked_map[g] = tid
        # guest relationships (optional richer input)
    for r in data.get("relationships") or []:
        a, b = str(r.get("a")), str(r.get("b"))
        if a in guests and b in guests:
            s = max(-5, min(5, int(r.get("strength", 1))))
            if s < 0:
                separation.append((a, b))
            elif s > 0:
                soft_pairs.append((a, b, min(s, 3), "same"))
    for a, b in guardian_pairs:
        soft_pairs.append((a, b, 3, "same"))  # guardian+child strongly prefer same table

    # ---- build units ----------------------------------------------------
    groups: dict[str, list[TGuest]] = {}
    for gid in guests:
        groups.setdefault(find(gid), []).append(guests[gid])
    units = []
    unit_of_guest = {}
    for root, members in groups.items():
        u = Unit(id=len(units), guests=sorted(members, key=lambda g: g.id))
        u.households = {g.household_id for g in u.guests if g.household_id}
        for g in u.guests:
            g.requests_warmth = g.age_group == "elderly" or g.id in warm_guests
        u.warm_pref = any(g.requests_warmth for g in u.guests)
        u.vip_pref = any(g.id in vip_pref_guests for g in u.guests)
        # previous table = majority of members' previous assignments
        prevs = [g.prev_table for g in u.guests if g.prev_table]
        if prevs:
            u.prev_table = max(sorted(set(prevs)), key=prevs.count)
        units.append(u)
        for g in u.guests:
            unit_of_guest[g.id] = u.id

    # ---- hard pins from the lock map ------------------------------------
    locked_tables = set(t for t in (data.get("lockedTables") or [])
                        if t in tables)
    for gid, tid in locked_map.items():
        if gid not in unit_of_guest:
            continue
        u = units[unit_of_guest[gid]]
        if u.locked_table and u.locked_table != tid:
            violations.append({
                "type": "conflicting_locks", "guestId": gid,
                "message": f"Guest {gid} locked to two different tables"})
            continue
        u.locked_table = tid
    # venue-level locked tables pin everyone previously seated there
    for u in units:
        for g in u.guests:
            if g.prev_table in locked_tables:
                if u.locked_table and u.locked_table != g.prev_table:
                    violations.append({"type": "conflicting_locks", "guestId": g.id,
                                       "message": f"Locked table conflicts with another pin for {g.name}"})
                u.locked_table = g.prev_table

    # ---- separation at unit level ---------------------------------------
    enemy_units = {}
    for a, b in separation:
        ua, ub = unit_of_guest.get(a), unit_of_guest.get(b)
        if ua is None or ub is None:
            continue
        if ua == ub:
            names = [guests[a].name, guests[b].name]
            violations.append({
                "type": "contradictory_constraints", "guests": [a, b],
                "message": (f"'must sit together' and 'must not sit together' "
                            f"conflict for {names[0]} and {names[1]}")})
            continue
        enemy_units.setdefault(ua, set()).add(ub)
        enemy_units.setdefault(ub, set()).add(ua)

    # ---- capacity / accessibility feasibility ---------------------------
    total_cap = sum(t.capacity for t in tables.values())
    if sum(u.size for u in units) > total_cap:
        need, have = sum(u.size for u in units), total_cap
        violations.append({
            "type": "oversubscribed", "guests": [],
            "message": (f"{need} attending guests but only {have} seats — "
                        f"add tables or decline some RSVPs")})
    for u in units:
        if u.locked_table:
            t = tables.get(u.locked_table)
            if t and t.capacity < u.size:
                violations.append({
                    "type": "lock_capacity", "guestId": u.guests[0].id,
                    "tableId": u.locked_table,
                    "message": (f"Group of {u.size} locked to "
                                f"{t.name} (capacity {t.capacity})")})
    for u in units:
        if u.size > max((t.capacity for t in tables.values()), default=0):
            names = ", ".join(g.name for g in u.guests)
            violations.append({
                "type": "group_too_large", "guests": [g.id for g in u.guests],
                "message": (f"Must-sit-together group of {u.size} ({names}) "
                            f"exceeds every table capacity")})
    wheelchair_units = [u for u in units if u.wheelchair]
    accessible_cap = sum(t.capacity for t in tables.values()
                         if t.wheelchair_accessible)
    if sum(u.size for u in wheelchair_units) > accessible_cap:
        violations.append({
            "type": "accessibility_capacity", "guests": [],
            "message": (f"{sum(u.size for u in wheelchair_units)} seats needed by "
                        f"wheelchair users and their groups but only {accessible_cap} accessible seats")})

    hard_conflicts = [v for v in violations
                      if v["type"] != "oversubscribed"]
    if hard_conflicts:
        return None, violations, "INFEASIBLE"
    if any(v["type"] == "oversubscribed" for v in violations):
        return None, violations, "OVERSUBSCRIBED"

    # ---- affinity pairs at unit level -----------------------------------
    pairs = {}
    for a, b, s, kind in soft_pairs:
        ua, ub = unit_of_guest.get(a), unit_of_guest.get(b)
        if ua is None or ub is None or ua == ub:
            continue
        pairs.setdefault(ua, []).append((ub, s, kind))
        pairs.setdefault(ub, []).append((ua, s, kind))

    entrance_xy = _entrance(entrance)
    problem = Problem(guests=guests, tables=tables, units=units,
                      unit_of_guest=unit_of_guest, pairs=pairs,
                      enemy_units=enemy_units, locked_tables=locked_tables,
                      weights=weights, entrance=entrance_xy, rng=rng)
    return problem, [], ""


def _entrance(entrance) -> tuple | None:
    if isinstance(entrance, dict) and "x" in entrance and "y" in entrance:
        return (float(entrance["x"]), float(entrance["y"]))
    return None
