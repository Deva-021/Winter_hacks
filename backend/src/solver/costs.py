"""Soft-constraint cost model.

Design: place()/remove() maintain an EXACT incremental total (and its
breakdown). The local search applies a candidate move, reads the new total,
and reverts if it rejects the move — no approximate delta math anywhere, so
scores can never drift from the reported breakdown.

All penalties are non-negative. Hard constraints are NEVER part of this cost:
they are binary feasibility filters (model.Problem.hard_feasible). A soft
preference can therefore never trade against an accessibility or separation
requirement.
"""
from __future__ import annotations

import math

NEAR_DISTANCE = 420.0          # tables closer than this count as "nearby"
ELDERLY_NEAR_ENTRANCE = 520.0  # elderly prefer within this radius


def _nonzero(counts: dict) -> int:
    return sum(1 for v in counts.values() if v > 0)


def _members_by_household(unit) -> dict:
    out = {}
    for g in unit.guests:
        if g.household_id:
            out[g.household_id] = out.get(g.household_id, 0) + 1
    return out


class CostTracker:
    BREAKDOWN_KEYS = ("household", "relationship", "thermal", "distance",
                      "vip", "stability", "spread")

    def __init__(self, problem):
        self.p = problem
        w = problem.weights
        self.w_house = w["household"]
        self.w_rel = w["relationship"]
        self.w_thermal = w["thermal"]
        self.w_dist = w["distance"]
        self.w_vip = w["vip"]
        self.w_stab = w["stability"]
        self.w_spread = w["spread"]

        self.unit_table: dict[int, str] = {}
        self.table_units: dict[str, set[int]] = {
            t.id: set() for t in problem.tables.values()}
        self.free: dict[str, int] = {
            t.id: t.capacity for t in problem.tables.values()}
        self.house_tables: dict[str, dict[str, int]] = {}
        self.used: set[str] = set()

        self.total = 0.0
        self.cold_elders = 0
        self.bd = {k: 0.0 for k in self.BREAKDOWN_KEYS}

    # ------------------------------------------------------------------ geometry
    def _pair_contribution(self, strength, kind, table_id, other_table):
        """Score this edge, including multiple preferences for the same pair."""
        if table_id == other_table:
            return 0.0, {}
        if kind != "same":
            a, b = self.p.tables[table_id], self.p.tables[other_table]
            if math.hypot(a.x - b.x, a.y - b.y) <= NEAR_DISTANCE:
                return 0.0, {}
        cost = self.w_rel * strength
        return cost, {"relationship": cost}

    # ------------------------------------------------------------------ fixed parts
    def fixed_parts(self, unit, table_id: str) -> dict:
        """Per-unit, per-table penalty breakdown (thermal/distance/vip/stability)."""
        t = self.p.tables[table_id]
        out = {"thermal": 0.0, "distance": 0.0, "vip": 0.0, "stability": 0.0}
        for g in unit.guests:
            if t.zone == "draught":
                out["thermal"] += (2 if g.requests_warmth else 0.5) * self.w_thermal
            elif g.requests_warmth and t.zone != "warm":
                out["thermal"] += self.w_thermal
            if g.prev_table and g.prev_table != table_id:
                out["stability"] += self.w_stab
        if (unit.vip_pref or unit.vip) and not t.vip_eligible:
            out["vip"] += self.w_vip
        if self.p.entrance and not t.wheelchair_accessible:
            if any(g.age_group == "elderly" for g in unit.guests):
                d = math.hypot(t.x - self.p.entrance[0],
                               t.y - self.p.entrance[1])
                if d > ELDERLY_NEAR_ENTRANCE:
                    # long walk for elderly: real but CAPPED — winter thermal
                    # comfort (warm/draught) must always dominate distance
                    out["distance"] += min(
                        self.w_dist * (d - ELDERLY_NEAR_ENTRANCE) / 250.0,
                        1.5 * self.w_dist)
        return out

    # ------------------------------------------------------------------ place/remove
    def risk(self, unit, table_id):
        if self.w_thermal and self.p.tables[table_id].zone == "draught":
            return sum(g.age_group == "elderly" for g in unit.guests)
        return 0

    def rank(self):
        # For a given run the stability weight is constant per returning guest.
        return self.cold_elders, self.bd["stability"], round(self.total, 7)

    def place(self, unit, table_id: str) -> None:
        self.cold_elders += self.risk(unit, table_id)
        assert table_id in self.table_units, f"unknown table {table_id}"
        # pair costs: accounted when BOTH units are seated (i.e. by the
        # unit placed second) and reversed on removal — counted exactly once
        for other, _s, _kind in self.p.pairs.get(unit.id, ()):
            ot = self.unit_table.get(other)
            if ot is not None:
                c, bd = self._pair_contribution(_s, _kind, table_id, ot)
                self.total += c
                self._add_bd(bd)
        # fixed parts
        parts = self.fixed_parts(unit, table_id)
        self.total += sum(parts.values())
        self._add_bd(parts)
        # household splits — one count update per distinct household in unit
        for hid, n in _members_by_household(unit).items():
            ht = self.house_tables.setdefault(hid, {})
            before = max(0, _nonzero(ht) - 1)
            ht[table_id] = ht.get(table_id, 0) + n
            after = max(0, _nonzero(ht) - 1)
            if after != before:
                d = self.w_house * (after - before)
                self.total += d
                self.bd["household"] += d
        # spread
        if not self.table_units[table_id]:
            self.used.add(table_id)
            self.total += self.w_spread
            self.bd["spread"] += self.w_spread
        # structural
        self.unit_table[unit.id] = table_id
        self.table_units[table_id].add(unit.id)
        self.free[table_id] -= unit.size

    def remove(self, unit) -> str:
        table_id = self.unit_table.pop(unit.id)
        self.cold_elders -= self.risk(unit, table_id)
        # structural first (household code reads counts via dicts, not sets)
        self.table_units[table_id].discard(unit.id)
        self.free[table_id] += unit.size
        # spread
        if not self.table_units[table_id]:
            self.used.discard(table_id)
            self.total -= self.w_spread
            self.bd["spread"] -= self.w_spread
        # households (exact reverse of place)
        for hid, n in _members_by_household(unit).items():
            ht = self.house_tables[hid]
            before = max(0, _nonzero(ht) - 1)
            ht[table_id] -= n
            after = max(0, _nonzero(ht) - 1)
            if after != before:
                d = self.w_house * (after - before)
                self.total += d
                self.bd["household"] += d
        # fixed parts
        parts = self.fixed_parts(unit, table_id)
        self.total -= sum(parts.values())
        self._sub_bd(parts)
        # pair costs
        for other, _s, _kind in self.p.pairs.get(unit.id, ()):
            ot = self.unit_table.get(other)
            if ot is not None:  # pair was accounted when this unit was placed
                c, bd = self._pair_contribution(_s, _kind, table_id, ot)
                self.total -= c
                self._sub_bd(bd)
        return table_id

    def pair_cost_probe(self, unit_id: int, table_id: str) -> float:
        """Pair penalty if unit were placed at table_id, given current state."""
        c = 0.0
        for other, _s, _kind in self.p.pairs.get(unit_id, ()):
            ot = self.unit_table.get(other)
            if ot is not None:
                c += self._pair_contribution(_s, _kind, table_id, ot)[0]
        return c

    # ------------------------------------------------------------------ helpers
    def _add_bd(self, parts: dict) -> None:
        for k, v in parts.items():
            self.bd[k] += v

    def _sub_bd(self, parts: dict) -> None:
        for k, v in parts.items():
            self.bd[k] -= v

    def snapshot(self) -> dict:
        """Cheap copy of the mutable assignment state (for best-so-far)."""
        return {
            "unit_table": dict(self.unit_table),
            "free": dict(self.free),
            "table_units": {k: set(v) for k, v in self.table_units.items()},
            "house_tables": {h: dict(t) for h, t in self.house_tables.items()},
            "used": set(self.used),
            "total": self.total, "cold_elders": self.cold_elders,
            "bd": dict(self.bd),
        }

    def restore(self, snap: dict) -> None:
        self.unit_table = dict(snap["unit_table"])
        self.free = dict(snap["free"])
        self.table_units = {k: set(v) for k, v in snap["table_units"].items()}
        self.house_tables = {h: dict(t)
                             for h, t in snap["house_tables"].items()}
        self.used = set(snap["used"])
        self.total = snap["total"]
        self.cold_elders = snap["cold_elders"]
        self.bd = dict(snap["bd"])
