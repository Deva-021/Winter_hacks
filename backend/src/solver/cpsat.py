"""Use CP-SAT to repair an incomplete plan or improve a small contested zone."""
from .costs import CostTracker


def refine(problem, baseline, missing, seconds):
    from ortools.sat.python import cp_model

    # With a valid incumbent, limit search to the busiest warm/neutral tables.
    # A repair needs the whole room because locked groups can cause displacement.
    if missing:
        tables = list(problem.tables.values())
    else:
        ranked = sorted(problem.tables.values(), key=lambda t: baseline.free[t.id])
        tables = [t for zone in ("warm", "neutral", "draught")
                  for t in [x for x in ranked if x.zone == zone][:3]]
    tids = {t.id for t in tables}
    units = [u for u in problem.units if missing or baseline.unit_table.get(u.id) in tids]
    if not units:
        return baseline
    model = cp_model.CpModel()
    choices = {}
    by_table = {t.id: [] for t in tables}
    penalties = []
    risks, moves = [], []
    cost_bound = 0
    for unit in units:
        row = []
        largest = 0
        for table in tables:
            if not problem.hard_feasible(unit, table, table.capacity, ()):
                continue
            x = model.new_bool_var(f"u{unit.id}_{table.id}")
            choices[unit.id, table.id] = x
            row.append(x)
            by_table[table.id].append(unit.size * x)
            parts = baseline.fixed_parts(unit, table.id)
            cost = int(round(sum(parts.values()) * 100))
            largest = max(largest, abs(cost))
            if cost:
                penalties.append(cost * x)
            risk = baseline.risk(unit, table.id)
            if risk:
                risks.append(risk * x)
            moved = sum(bool(g.prev_table and g.prev_table != table.id) for g in unit.guests)
            if baseline.w_stab and moved:
                moves.append(moved * x)
            model.add_hint(x, int(baseline.unit_table.get(unit.id) == table.id))
        cost_bound += largest
        model.add_exactly_one(row)
    for t in tables:
        model.add(sum(by_table[t.id]) <= t.capacity)
    for (uid, tid), variable in choices.items():
        for other in problem.enemy_units.get(uid, ()):
            if other > uid and (other, tid) in choices:
                model.add(variable + choices[other, tid] <= 1)
    # Each tier outweighs all possible gains at the lower tiers.
    stride = 2 * cost_bound + 1
    model.minimize(sum(penalties) + stride * (sum(moves) +
                   (len(problem.guests) + 1) * sum(risks)))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = seconds
    solver.parameters.num_search_workers = 1
    status = solver.solve(model)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return baseline
    candidate = CostTracker(problem)
    mapping = dict(baseline.unit_table)
    for (uid, tid), variable in choices.items():
        if solver.value(variable):
            mapping[uid] = tid
    for unit in problem.units:
        candidate.place(unit, mapping[unit.id])
    return candidate if missing or candidate.rank() < baseline.rank() else baseline
