"""Run the hackathon example in memory. No API calls or saved plans."""
import json
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend" / "src"))

import demodata
import solver_io
from solver import solve
from solver.validate import validate


def run():
    wedding = demodata.build_wedding_data()
    previous = {}
    for expected in (400, 403):
        if previous:
            for guest in wedding["guests"]:
                if guest["householdId"] == "hh_chopra":
                    guest["rsvpStatus"] = "confirmed"
        problem = solver_io.to_solver_input(
            wedding["wedding"], wedding["guests"], wedding["tables"],
            wedding["constraints"], previous=previous)
        result = solve(problem)
        seats = result["assignments"]
        errors = validate(problem, seats)
        if result["status"] != "FEASIBLE" or errors or len(seats) != expected:
            raise RuntimeError((result["status"], result["violations"], errors[:3]))
        tables = {t["tableId"]: t for t in problem["tables"]}
        people = [(g, tables[seats[g["guestId"]]]) for g in problem["guests"]]
        print(json.dumps({
            "seated": len(seats),
            "elderZones": Counter(t["zone"] for g, t in people if g["ageGroup"] == "elderly"),
            "wheelchairsAtAccessibleTables": sum(g["wheelchair"] and t["wheelchairAccessible"]
                                                 for g, t in people),
            "uncles": {g["name"]: t["name"] for g, t in people
                       if g["name"] in {"Rajesh Malhotra", "Suresh Malhotra"}},
            "existingGuestsMoved": sum(seats[g] != old for g, old in previous.items()),
            "hardViolations": len(errors),
            "engine": result["metrics"]["engine"],
        }, indent=2))
        previous = seats


if __name__ == "__main__":
    run()
