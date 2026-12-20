"""Solver unit + scenario tests. Run: python -m pytest backend/tests -q"""
from __future__ import annotations

import pytest

from solver import solve
from solver.validate import validate, unseated_attending
import demodata
import solver_io


def small_problem(guests, tables, constraints, **kw):
    return {
        "guests": guests,
        "tables": tables,
        "constraints": constraints,
        "weights": {},
        "previousAssignments": kw.get("prev", {}),
        "locked": kw.get("locked", {}),
        "entrance": {"x": 0, "y": 0},
        "options": {"seed": 7, "timeLimitSec": 2, "iterations": 3000},
    }


def mkguest(gid, name=None, **kw):
    return {"guestId": gid, "name": name or gid,
            "householdId": kw.get("hh", "h1"),
            "ageGroup": kw.get("age", "adult"),
            "wheelchair": kw.get("wheelchair", False),
            "vip": kw.get("vip", False)}


def mktable(tid, cap=10, **kw):
    return {"tableId": tid, "name": tid, "capacity": cap,
            "x": kw.get("x", 500), "y": kw.get("y", 500),
            "zone": kw.get("zone", "neutral"),
            "wheelchairAccessible": kw.get("acc", False),
            "vipEligible": kw.get("vip", False)}


# ---------------------------------------------------------------- basics
def test_small_feasible_all_seated_once():
    guests = [mkguest(f"g{i}", hh=f"h{i % 3}") for i in range(18)]
    tables = [mktable("t1", 10), mktable("t2", 10)]
    res = solve(small_problem(guests, tables, []))
    assert res["status"] == "FEASIBLE"
    assert len(res["assignments"]) == 18
    counts = {}
    for gid, tid in res["assignments"].items():
        counts[tid] = counts.get(tid, 0) + 1
    assert counts["t1"] <= 10 and counts["t2"] <= 10
    assert not res["violations"]


def test_capacity_never_exceeded_under_pressure():
    guests = [mkguest(f"g{i}") for i in range(25)]
    tables = [mktable("t1", 10), mktable("t2", 10)]  # 25 > 20 seats
    res = solve(small_problem(guests, tables, []))
    assert res["status"] == "OVERSUBSCRIBED"
    assert res["assignments"] == {}  # an infeasible plan is never returned
    assert any(v["type"] == "oversubscribed" for v in res["violations"])


def test_wheelchair_guest_only_at_accessible_table():
    guests = [mkguest("g1", wheelchair=True), mkguest("g2"),
              mkguest("g3"), mkguest("g4")]
    tables = [mktable("t1", 10), mktable("t2", 10, acc=True)]
    res = solve(small_problem(guests, tables, []))
    assert res["status"] == "FEASIBLE"
    assert res["assignments"]["g1"] == "t2"
    assert validate({"guests": guests, "tables": tables},
                    res["assignments"]) == []


def test_too_many_wheelchair_users_infeasible():
    guests = [mkguest(f"g{i}", wheelchair=True) for i in range(3)]
    tables = [mktable("t1", 10), mktable("t2", 10)]  # none accessible
    res = solve(small_problem(guests, tables, []))
    assert res["status"] == "INFEASIBLE"
    assert any(v["type"] == "accessibility_capacity"
               for v in res["violations"])


def test_separated_guests_never_share_table():
    guests = [mkguest("a", hh="hA"), mkguest("b", hh="hB")] + \
             [mkguest(f"g{i}", hh=f"h{i}") for i in range(10)]
    tables = [mktable("t1", 10), mktable("t2", 10)]
    cons = [{"type": "separate", "priority": "mandatory",
             "guests": ["a", "b"], "params": {}}]
    res = solve(small_problem(guests, tables, cons))
    assert res["status"] == "FEASIBLE"
    assert res["assignments"]["a"] != res["assignments"]["b"]


def test_contradictory_together_and_separate_infeasible():
    guests = [mkguest("a"), mkguest("b")]
    tables = [mktable("t1", 10)]
    cons = [
        {"type": "together", "priority": "mandatory", "guests": ["a", "b"],
         "params": {}},
        {"type": "separate", "priority": "mandatory", "guests": ["a", "b"],
         "params": {}},
    ]
    res = solve(small_problem(guests, tables, cons))
    assert res["status"] == "INFEASIBLE"
    assert any(v["type"] == "contradictory_constraints"
               for v in res["violations"])


def test_mandatory_together_group_larger_than_tables_infeasible():
    guests = [mkguest(f"g{i}") for i in range(7)]
    tables = [mktable("t1", 6), mktable("t2", 6)]
    cons = [{"type": "together", "priority": "mandatory",
             "guests": [g["guestId"] for g in guests], "params": {}}]
    res = solve(small_problem(guests, tables, cons))
    assert res["status"] == "INFEASIBLE"
    assert any(v["type"] == "group_too_large" for v in res["violations"])


def test_mandatory_together_group_stays_together():
    guests = [mkguest(f"g{i}", hh="hX") for i in range(6)] + \
             [mkguest(f"o{i}", hh=f"h{i}") for i in range(8)]
    tables = [mktable("t1", 10), mktable("t2", 10)]
    cons = [{"type": "together", "priority": "mandatory",
             "guests": [f"g{i}" for i in range(6)], "params": {}}]
    res = solve(small_problem(guests, tables, cons))
    assert res["status"] == "FEASIBLE"
    tids = {res["assignments"][f"g{i}"] for i in range(6)}
    assert len(tids) == 1


def test_locked_guest_stays_locked():
    guests = [mkguest(f"g{i}", hh="hA") for i in range(12)]
    tables = [mktable("t1", 10), mktable("t2", 10)]
    cons = [{"type": "lock", "priority": "mandatory", "guests": ["g3"],
             "params": {"tableId": "t2"}}]
    res = solve(small_problem(guests, tables, cons))
    assert res["status"] == "FEASIBLE"
    assert res["assignments"]["g3"] == "t2"


# ---------------------------------------------------------------- soft side
def test_elderly_prefer_warm_zone():
    guests = [mkguest(f"g{i}", age="elderly", hh=f"he{i}")
              for i in range(6)] + \
             [mkguest(f"a{i}", hh=f"ha{i}") for i in range(8)]
    tables = [mktable("warm1", 10, zone="warm", x=2000),
             mktable("cold1", 10, zone="draught", x=100)]
    res = solve(small_problem(guests, tables, []))
    assert res["status"] == "FEASIBLE"
    at_warm = sum(1 for g, t in res["assignments"].items()
                  if g.startswith("g") and t == "warm1")
    assert at_warm >= 5, f"only {at_warm}/6 elderly at the warm table"


def test_vip_prefers_head_table():
    guests = [mkguest("vip1", vip=True)] + \
             [mkguest(f"g{i}", hh=f"h{i}") for i in range(9)]
    tables = [mktable("head", 10, vip=True, x=1200, y=100),
              mktable("back", 10)]
    res = solve(small_problem(guests, tables, []))
    assert res["status"] == "FEASIBLE"
    assert res["assignments"]["vip1"] == "head"


def test_stability_minimises_movement():
    guests = [mkguest(f"g{i}", hh=f"h{i}") for i in range(20)]
    tables = [mktable("t1", 10), mktable("t2", 10)]
    r1 = solve(small_problem(guests, tables, []))
    assert r1["status"] == "FEASIBLE"
    prev = r1["assignments"]
    # re-run with the previous plan — nobody should need to move
    r2 = solve(small_problem(guests, tables, [], prev=prev))
    assert r2["status"] == "FEASIBLE"
    assert r2["metrics"]["movedFromPrevious"] == 0


def test_explanations_exist_for_every_guest():
    guests = [mkguest(f"g{i}", hh=f"h{i%4}") for i in range(16)]
    tables = [mktable("t1", 10), mktable("t2", 10)]
    res = solve(small_problem(guests, tables, []))
    assert set(res["explanations"].keys()) == set(res["assignments"].keys())
    for reasons in res["explanations"].values():
        assert reasons and all(isinstance(r, str) for r in reasons)


# ---------------------------------------------------------------- validator
def test_independent_validator_catches_bad_assignment():
    guests = [mkguest("a", wheelchair=True), mkguest("b")]
    tables = [mktable("t1", 1, acc=False)]
    bad = {"a": "t1", "b": "t1"}  # over capacity + wheelchair violation
    v = validate({"guests": guests, "tables": tables}, bad)
    types = {x["type"] for x in v}
    assert "capacity" in types
    assert "accessibility" in types
    assert set(unseated_attending({"guests": guests}, {})) == {"a", "b"}


# ---------------------------------------------------------------- flagship
FLAG = None


def _flagship():
    global FLAG
    if FLAG is None:
        data = demodata.build_wedding_data()
        FLAG = solver_io.to_solver_input(
            data["wedding"], data["guests"], data["tables"],
            data["constraints"], options={"timeLimitSec": 10})
    return FLAG


def test_flagship_400_guests_scenario():
    data = demodata.build_wedding_data()
    confirmed = [g for g in data["guests"] if g["rsvpStatus"] == "confirmed"]
    assert len(confirmed) == 400
    # sanity of the demo venue
    seats = sum(t["capacity"] for t in data["tables"])
    assert seats >= 440
    wheelchair = [g for g in confirmed if g["wheelchair"]]
    assert len(wheelchair) == 8

    res = solve(_flagship())
    assert res["status"] == "FEASIBLE", res["violations"][:3]
    assert len(res["assignments"]) == 400
    assert not res["violations"]

    # hard rules re-checked independently
    data2 = _flagship()
    assert validate(data2, res["assignments"]) == []
    assert unseated_attending(data2, res["assignments"]) == []

    # the separated uncles
    names = {g["guestId"]: g["name"] for g in data2["guests"]}
    by_name = {v: k for k, v in names.items()}
    raj = by_name.get("Rajesh Malhotra")
    suresh = by_name.get("Suresh Malhotra")
    assert raj and suresh
    assert res["assignments"][raj] != res["assignments"][suresh]

    # wheelchair users all at accessible tables
    acc = {t["tableId"] for t in data2["tables"] if t["wheelchairAccessible"]}
    for gid, tid in res["assignments"].items():
        g = next(x for x in data2["guests"] if x["guestId"] == gid)
        if g["wheelchair"]:
            assert tid in acc

    # elderly kept out of the draught corridor (soft — with 76 spare seats
    # the annealer must find draught-free placements for all elderly)
    draught = {t["tableId"] for t in data2["tables"] if t["zone"] == "draught"}
    for gid, tid in res["assignments"].items():
        g = next(x for x in data2["guests"] if x["guestId"] == gid)
        if g["ageGroup"] == "elderly":
            assert tid not in draught, \
                f"elderly {g['name']} seated at draught table {tid}"

    # explanations for everyone
    assert len(res["explanations"]) == 400

    # score + metrics reported honestly
    assert res["score"]["total"] > 0 or res["metrics"]["tablesUsed"] > 0
    assert res["metrics"]["runtimeMs"] < 30_000


def test_flagship_late_rsvp_stability():
    """The Chopras confirm 3 extra seats AFTER the plan was approved."""
    res1 = solve(_flagship())
    assert res1["status"] == "FEASIBLE"
    prev = dict(res1["assignments"])

    data = demodata.build_wedding_data()
    # the late family confirms its three pending members
    for g in data["guests"]:
        if g["householdId"] == "hh_chopra":
            g["rsvpStatus"] = "confirmed"
    problem2 = solver_io.to_solver_input(
        data["wedding"], data["guests"], data["tables"], data["constraints"],
        previous=prev, options={"timeLimitSec": 10})
    res2 = solve(problem2)
    assert res2["status"] == "FEASIBLE", res2["violations"][:3]
    assert len(res2["assignments"]) == 403

    moved = [g for g in res2["assignments"]
             if g in prev and res2["assignments"][g] != prev[g]]
    # stability-aware: at most 10% of the wedding should move
    assert len(moved) <= 40, f"{len(moved)} guests moved"
    # and the Chopra family must all be seated
    assert len(res2["assignments"]) >= len(prev) + 3


def test_elder_in_draught_gets_safe_swap_even_with_high_stability():
    data = small_problem([mkguest("elder", age="elderly"), mkguest("adult")],
                         [mktable("cold", 1, zone="draught"), mktable("warm", 1, zone="warm")],
                         [], prev={"elder": "cold", "adult": "warm"})
    data["weights"] = {"stability": 100}
    data["options"]["iterations"] = 1
    result = solve(data)
    assert result["assignments"] == {"elder": "warm", "adult": "cold"}
    assert not validate(data, result["assignments"])


def test_late_family_preserves_access_and_counts_individual_moves():
    data = small_problem([mkguest("a", wheelchair=True), mkguest("b"), mkguest("c"),
                          mkguest("late", age="elderly")],
                         [mktable("accessible", 3, acc=True, zone="warm"), mktable("other", 2)],
                         [{"type": "together", "priority": "mandatory", "guests": ["a", "b", "late"]}],
                         prev={"a": "accessible", "b": "other", "c": "other"})
    result = solve(data)
    assert result["metrics"]["movedFromPrevious"] == 1
    assert result["score"]["breakdown"]["stability"] == 12
    assert not validate(data, result["assignments"])
    assert any("Moved" in reason for reason in result["explanations"]["b"])
    assert not any("Unchanged" in reason for reason in result["explanations"]["late"])


def test_frozen_occupant_overrides_majority_and_validator_checks_pins():
    data = small_problem([mkguest(g) for g in "abc"], [mktable("x"), mktable("y")],
                         [{"type": "together", "priority": "mandatory", "guests": list("abc")}],
                         prev={"a": "x", "b": "y", "c": "y"})
    data["lockedTables"] = ["x"]
    assert solve(data)["assignments"] == dict.fromkeys("abc", "x")
    assert validate(data, dict.fromkeys("abc", "y"))[0]["type"] == "locked_table"
    data["locked"] = {"b": "y"}
    assert solve(data)["status"] == "INFEASIBLE"


def test_pending_guest_rule_becomes_active_on_confirmation():
    people = [{**mkguest(g), "rsvpStatus": "confirmed" if g == "a" else "pending"} for g in "ab"]
    tables = [mktable("x", 2)]
    rules = [{"type": "separate", "guests": ["a", "b"]}]
    assert solve(solver_io.to_solver_input({}, people, tables, rules))["assignments"] == {"a": "x"}
    people[1]["rsvpStatus"] = "confirmed"
    assert solve(solver_io.to_solver_input({}, people, tables, rules))["status"] != "FEASIBLE"


def test_cancellations_and_new_arrivals_are_not_moves():
    from steps import compare_plans
    result = compare_plans({"weddingId": "w", "jobId": "j", "previous": {"a": "t", "b": "t"},
                            "result": {"status": "FEASIBLE", "assignments": {"b": "t", "c": "t"}}})
    comp = result["comparison"]
    assert (comp["added"], comp["departed"], comp["moved"], comp["stabilityRatio"]) == (1, 1, 0, 1)


def test_multiple_preferences_on_same_pair_have_distinct_penalties():
    # Nearby is satisfied at adjacent tables. Only the high together preference costs 3 * 6.
    data = small_problem([mkguest("a"), mkguest("b")], [mktable("x", 1), mktable("y", 1)],
                         [{"type": "nearby", "guests": ["a", "b"], "priority": "low"},
                          {"type": "together", "guests": ["a", "b"], "priority": "high"}])
    assert solve(data)["score"]["breakdown"]["relationship"] == 18



def test_repair_can_make_room_by_relocating_two_units():
    guests = [mkguest("a"), mkguest("b"), mkguest("c"), mkguest("d")]
    tables = [mktable("accessible", 2, acc=True), mktable("overflow", 2)]
    guests[2]["wheelchair"] = True
    data = small_problem(guests, tables, [
        {"type": "together", "priority": "mandatory", "guests": ["c", "d"]},
    ])
    from solver.construct import repair
    from solver.costs import CostTracker
    from solver.model import load_problem
    problem, _, _ = load_problem(data)
    tracker = CostTracker(problem)
    for guest in ("a", "b"):
        tracker.place(problem.units[problem.unit_of_guest[guest]], "accessible")
    pending = problem.units[problem.unit_of_guest["c"]]
    assert repair(problem, tracker, [pending]) == []
    assignments = {guest: tracker.unit_table[unit]
                   for guest, unit in problem.unit_of_guest.items()}
    assert assignments == {"a": "overflow", "b": "overflow",
                           "c": "accessible", "d": "accessible"}
    assert validate(data, assignments) == []
