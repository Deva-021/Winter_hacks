"""Human-readable explanations: WHY was each guest assigned to this table?"""
from __future__ import annotations


def explain(problem, tracker, assignments: dict) -> dict[str, list[str]]:
    """Returns guestId -> list of reason strings (top 3-4, deterministic)."""
    out = {}
    # lookup: which guests sit at each table (for household narratives)
    table_guests: dict[str, list[str]] = {}
    for gid, tid in assignments.items():
        table_guests.setdefault(tid, []).append(gid)

    for u in problem.units:
        for g in u.guests:
            tid = tracker.unit_table.get(u.id)
            if tid is None:
                out[g.id] = ["Could not be seated — see unassigned list"]
                continue
            t = problem.tables[tid]
            reasons = []
            if u.locked_table:
                reasons.append(f"Manually locked to {t.name}")
            if g.wheelchair:
                reasons.append("Table marked wheelchair accessible")
            if u.size > 1:
                mates = [x.name for x in u.guests if x.id != g.id][:4]
                more = "" if u.size <= 5 else f" (+{u.size - 5} more)"
                reasons.append(f"Must-sit-together group: "
                               f"{', '.join(mates)}{more}")
            # household
            if g.household_id:
                same = sum(1 for gid in table_guests.get(tid, [])
                           if problem.guests[gid].household_id == g.household_id
                           and gid != g.id)
                hh_tables = tracker.house_tables.get(g.household_id, {})
                n_tables = len([1 for v in hh_tables.values() if v > 0])
                if same:
                    reasons.append(f"With {same} household member(s)")
                elif n_tables > 1:
                    reasons.append(
                        f"Household split across {n_tables} tables "
                        f"(capacity pressure)")
            # comfort
            elderly = g.requests_warmth
            if elderly and t.zone == "warm":
                reasons.append("Warm-zone seat (winter comfort)")
            if elderly and t.zone == "draught":
                reasons.append("⚠ Draught-zone seat — review heater placement")
            if (g.vip or u.vip_pref) and t.vip_eligible:
                reasons.append("VIP / head-table seating")
            # stability
            if g.prev_table == tid:
                reasons.append("Unchanged from the approved plan (stability)")
            elif g.prev_table:
                reasons.append(f"Moved from {g.prev_table} — rebalancing")
            if not reasons:
                reasons.append("Balanced capacity and relationship fit")
            out[g.id] = reasons[:4]
    return out
