"""Real solver benchmarks at 100 / 200 / 400 / 600 / 1000 guests.

Runs the SAME solver input path as production (demodata + solver_io) and
prints measured wall-clock times. Results go to docs/benchmarks.json.

Usage: python3 scripts/benchmark_solver.py
"""
import json
import os
import statistics
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend", "src"))

import demodata
import solver_io
from solver import solve


def run(target: int, runs: int = 3) -> dict:
    times, used, status = [], [], None
    for _ in range(runs):
        data = demodata.build_wedding_data(target)
        problem = solver_io.to_solver_input(
            data["wedding"], data["guests"], data["tables"],
            data["constraints"],
            options={"timeLimitSec": 20, "seed": 20261217})
        t0 = time.perf_counter()
        res = solve(problem)
        elapsed = time.perf_counter() - t0
        times.append(elapsed)
        status = res["status"]
        used.append(res["metrics"]["tablesUsed"])
        if status != "FEASIBLE" or len(res["assignments"]) != target:
            raise RuntimeError((target, status, res["violations"]))
    return {
        "guests": target,
        "status": status,
        "runs": runs,
        "median_s": round(statistics.median(times), 2),
        "max_s": round(max(times), 2),
        "tables_used": used[0],
        "iters": res["metrics"]["iterations"],
    }


if __name__ == "__main__":
    targets = [int(x) for x in
               (sys.argv[1:] or ["100", "200", "400", "600", "1000"])]
    results = []
    print(f"{'guests':>7} {'status':>10} {'median':>8} {'max':>7} {'tables':>7}")
    for target in targets:
        r = run(target)
        results.append(r)
        print(f"{r['guests']:>7} {r['status']:>10} {r['median_s']:>7}s "
              f"{r['max_s']:>6}s {r['tables_used']:>7}")
    out = os.path.join(os.path.dirname(__file__), "..", "docs", "benchmarks.json")
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(results, fh, indent=2)
    print("\nsaved ->", os.path.abspath(out))
