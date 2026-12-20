"""Workflow step functions — the exact steps the Step Functions state
machine runs, in the same order. The local runner (local_workflow.py)
executes these functions directly, so both environments behave
identically: load -> validate -> solve -> validate -> compare -> persist.

Each step takes the accumulated state dict and returns the next one.
"""
from __future__ import annotations

import db
import solver_io
from domain import activity_item, audit_item, now
from solver import solve as solver_solve
from solver.model import load_problem
from solver.validate import validate as independent_validate
from util import log


def _job(wedding_id: str, job_id: str) -> dict:
    job = db.get(wedding_id, f"JOB#{job_id}")
    if not job:
        raise RuntimeError(f"job {job_id} not found")
    return job


def _set_progress(wedding_id: str, job_id: str, pct: int, stage: str) -> None:
    job = _job(wedding_id, job_id)
    job["status"] = "RUNNING"
    job["progress"] = pct
    job["stage"] = stage
    db.put(job)


# ------------------------------------------------------------------ steps
def load_data(state: dict) -> dict:
    wid, jid = state["weddingId"], state["jobId"]
    state = {**_job(wid, jid).get("input", {}), **state}
    _set_progress(wid, jid, 10, "loading-guests-tables-constraints")
    wedding = db.get(wid, "META")
    if not wedding:
        raise RuntimeError(f"wedding {wid} not found")
    guests, _ = db.query_prefix(wid, "GUEST#")
    tables, _ = db.query_prefix(wid, "TABLE#")
    constraints, _ = db.query_prefix(wid, "CONSTRAINT#")

    # stability anchor: the approved plan captured at submit time
    anchor = state.get("stabilityAnchor") or {}
    if not anchor:
        _, approved = db.plan_heads(wid)
        if approved:
            anchor = {"version": approved["version"],
                      "assignments": approved.get("assignments", {})}
    weights = state.get("weights") or {}
    if weights:
        merged = dict(wedding.get("solverWeights") or {})
        merged.update(weights)
        weights = merged
    else:
        weights = wedding.get("solverWeights") or {}
    problem = solver_io.to_solver_input(
        wedding, guests, tables, constraints,
        previous=anchor.get("assignments") or {},
        options={"timeLimitSec": state.get("timeLimitSec", 12),
                 "seed": 20261217})
    if weights:
        problem["weights"] = weights
    log("INFO", "workflow_load", weddingId=wid, jobId=jid,
        guests=len(problem["guests"]), tables=len(problem["tables"]))
    return {**state, "wedding": wedding, "guests": guests,
            "tables": tables, "constraints": constraints,
            "previousVersion": anchor.get("version"),
            "previous": anchor.get("assignments") or {},
            "problem": problem}


def validate_inputs(state: dict) -> dict:
    wid, jid = state["weddingId"], state["jobId"]
    _set_progress(wid, jid, 25, "validating-inputs")
    _problem, violations, status = load_problem(state["problem"])
    feasibility = {"status": status or "OK", "violations": violations}
    log("INFO", "workflow_validate_inputs", weddingId=wid, jobId=jid,
        feasibility=feasibility["status"])
    return {**state, "feasibility": feasibility}


def solve(state: dict) -> dict:
    wid, jid = state["weddingId"], state["jobId"]
    if state["feasibility"]["status"] not in ("", "OK"):
        # already known infeasible — nothing to solve
        return {**state, "result": None}
    _set_progress(wid, jid, 40, "solving")
    result = solver_solve(state["problem"])
    _set_progress(wid, jid, 70, "solved")
    log("INFO", "workflow_solve", weddingId=wid, jobId=jid,
        status=result["status"], score=result["score"]["total"],
        moved=result["metrics"]["movedFromPrevious"],
        ms=result["metrics"]["runtimeMs"])
    return {**state, "result": result}


def validate_solution(state: dict) -> dict:
    wid, jid = state["weddingId"], state["jobId"]
    result = state.get("result")
    if not result or result["status"] != "FEASIBLE":
        return {**state, "solutionViolations": []}
    _set_progress(wid, jid, 80, "validating-solution")
    violations = independent_validate(state["problem"],
                                      result["assignments"])
    if violations:  # defence in depth — must never happen
        log("ERROR", "workflow_solution_invalid", weddingId=wid, jobId=jid,
            violations=violations[:5])
        result["status"] = "INFEASIBLE"
    return {**state, "solutionViolations": violations}


def compare_plans(state: dict) -> dict:
    wid, jid = state["weddingId"], state["jobId"]
    result = state.get("result")
    previous = state.get("previous") or {}
    comparison = {"moved": 0, "kept": 0, "tablesAffected": 0,
                 "previousVersion": state.get("previousVersion"),
                 "scoreDelta": None}
    if result and result["status"] == "FEASIBLE" and previous:
        assignments = result["assignments"]
        moved = [g for g, t in previous.items()
                 if g in assignments and assignments[g] != t]
        kept = sum(1 for g, t in previous.items() if assignments.get(g) == t)
        affected = {previous[g] for g in moved} | \
                   {assignments[g] for g in moved if g in assignments}
        comparison = {
            "moved": len(moved), "kept": kept,
            "added": len(assignments.keys() - previous.keys()),
            "departed": len(previous.keys() - assignments.keys()),
            "movedGuests": moved[:200],
            "tablesAffected": len(affected),
            "stabilityRatio": round(kept / max(1, kept + len(moved)), 3),
            "previousVersion": state.get("previousVersion"),
            "scoreDelta": None,
        }
    return {**state, "comparison": comparison}


def persist(state: dict) -> dict:
    """Save the outcome: a new DRAFT plan when feasible, the failure
    details when not. Approved plans are NEVER overwritten."""
    wid, jid = state["weddingId"], state["jobId"]
    job = _job(wid, jid)
    result = state.get("result")
    feasibility = state.get("feasibility", {})
    violations = (feasibility.get("violations")
                  or state.get("solutionViolations") or [])

    if not result or result["status"] not in ("FEASIBLE",):
        # infeasible or oversubscribed — record the failure honestly
        job["status"] = "SUCCEEDED"  # the workflow ran; the finding:
        job["result"] = {
            "status": (result or {}).get("status") or feasibility.get(
                "status") or "INFEASIBLE",
            "violations": violations[:50],
            "unassigned": (result or {}).get("unassigned", [])[:100],
        }
        job["progress"] = 100
        job["stage"] = "completed-infeasible"
        job["completedAt"] = now()
        db.put(job)
        db.put(activity_item(
            wid, "optimizer",
            f"Optimization finished without a valid plan: "
            f"{(violations[0].get('message') if violations else 'no feasible arrangement')}"))
        db.put(audit_item(wid, "system", "job.completed", jid,
                          {"result": "infeasible"}))
        return {**state, "planVersion": None}

    # feasible -> versioned DRAFT plan
    from plans_jobs import _next_version
    wedding = state["wedding"]
    version = _next_version(wedding)
    plan = {
        "PK": db.pk_of(wid), "SK": f"PLAN#{version:06d}",
        "entityType": "plan", "weddingId": wid, "version": version,
        "status": "draft", "origin": "optimizer", "jobId": jid,
        "assignments": result["assignments"],
        "explanations": result.get("explanations", {}),
        "score": result["score"],
        "metrics": result["metrics"],
        "warnings": result.get("warnings", []),
        "comparison": state.get("comparison", {}),
        "createdAt": now(),
        "summary": {
            "seated": len(result["assignments"]),
            "unassigned": len(result.get("unassigned", [])),
            "tablesUsed": result["metrics"]["tablesUsed"],
            "movedFromPrevious":
                result["metrics"]["movedFromPrevious"],
        },
    }
    db.put(plan, must_not_exist=True)
    job["status"] = "SUCCEEDED"
    job["progress"] = 100
    job["stage"] = "completed"
    job["completedAt"] = now()
    job["result"] = {
        "status": "FEASIBLE",
        "score": result["score"]["total"],
        "breakdown": result["score"]["breakdown"],
        "metrics": result["metrics"],
        "planVersion": version,
        "movedFromPrevious":
            result["metrics"]["movedFromPrevious"],
        "warnings": result.get("warnings", []),
    }
    db.put(job)
    moved = result["metrics"]["movedFromPrevious"]
    db.put(activity_item(
        wid, "optimizer",
        f"Plan v{version} generated — {result['status']}, "
        f"{len(result['assignments'])} seated, "
        + (f"{moved} moved from previous plan" if state.get("previous")
           else "first plan")))
    db.put(audit_item(wid, "system", "job.completed", jid,
                      {"planVersion": version,
                       "score": result["score"]["total"]}))
    return {**state, "planVersion": version}


def fail_job(state: dict, reason: str | None = None) -> dict:
    """Catch-path: mark the job FAILED with the reason (never silent).

    `reason` may arrive as an argument (local runner) or via
    state['failure'] (ASL Catch with ResultPath $.failure).
    """
    wid, jid = state.get("weddingId"), state.get("jobId")
    why = reason or state.get("failure") or "unknown error"
    if not wid or not jid:
        return state
    try:
        job = _job(wid, jid)
        job["status"] = "FAILED"
        job["failureReason"] = str(why)[:1000]
        job["progress"] = 100
        job["stage"] = "failed"
        job["completedAt"] = now()
        db.put(job)
        db.put(activity_item(wid, "optimizer",
                             f"Optimization job failed: {str(why)[:160]}"))
        db.put(audit_item(wid, "system", "job.failed", jid,
                          {"reason": str(why)[:500]}))
        log("ERROR", "workflow_failed", weddingId=wid, jobId=jid,
            reason=str(why)[:300])
    except Exception as exc:  # never mask the original failure
        log("ERROR", "workflow_fail_marker_failed", error=str(exc))
    return state
