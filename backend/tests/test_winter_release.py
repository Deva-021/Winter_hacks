from itertools import combinations

import db
from demodata import build_wedding_data
from solver.model import load_problem
from solver_io import to_solver_input


def test_supported_demos_have_consistent_hard_rules():
    for size in (100, 200, 400, 600, 1000):
        demo = build_wedding_data(size)
        problem = to_solver_input(demo["wedding"], demo["guests"], demo["tables"], demo["constraints"])
        _, violations, status = load_problem(problem)
        assert not violations and status in (None, "OK", ""), (size, violations)


def test_demo_footprints_clear_each_other_and_stage():
    for size in (400, 600, 1000):
        demo = build_wedding_data(size)
        # Match venue3d tableCenters at 0.012 metres per drawing unit.
        def extent(t):
            if t["shape"] == "round":
                return 1.55, 1.55
            return (1.1 + t["capacity"] / 2 * .62) / 2 + .42, 1.1

        for a, b in combinations(demo["tables"], 2):
            ax, ay = extent(a)
            bx, by = extent(b)
            assert a["y"] * .012 - ay > 3.35
            assert (abs(a["x"] - b["x"]) * .012 > ax + bx or
                    abs(a["y"] - b["y"]) * .012 > ay + by), (a, b)


def test_replan_preserves_old_approval_across_pages(tmp_path, monkeypatch):
    store = db.LocalTable(str(tmp_path / "history.json"))
    monkeypatch.setattr(db, "get_table", lambda: store)
    for version in range(1, 59):
        store.put_item(Item={"PK": db.pk_of("winter"), "SK": f"PLAN#{version:06d}",
                             "version": version, "status": "approved" if version == 1 else "draft"})
    latest, approved = db.plan_heads("winter")
    assert (latest["version"], approved["version"]) == (58, 1)
    assert db.plan_heads("winter", before=1)[1] is None
