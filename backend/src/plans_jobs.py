"""Seating plans, optimization jobs (Step Functions), analytics, audit,
activity feed and exports.

Optimization is ALWAYS an asynchronous job:
  POST /optimization/jobs  -> creates a job record (QUEUED) and either
     a) starts a Step Functions execution (AWS), or
     b) runs the identical workflow steps through the local runner (local
        mode) — the same step functions in the same order.
  GET /jobs/{jobId}        -> poll status/progress/result.
"""
from __future__ import annotations

import json
import os

import auth
import db
from domain import activity_item, audit_item, now, opt_int
from util import ApiError, created, idempotency_key, log, new_id, new_job_id, ok


def _wedding(event) -> dict:
    item = db.get(event["pathParameters"]["weddingId"], "META")
    if not item:
        raise ApiError(404, "NOT_FOUND", "Wedding not found")
    return item


def _public(item: dict) -> dict:
    return {k: v for k, v in item.items()
            if k not in ("PK", "SK", "entityType")}


# ---------------------------------------------------------------------------
# jobs
# ---------------------------------------------------------------------------

def submit_job(event, user):
    w = _wedding(event)
    auth.require(w, user["username"], "optimize")
    body = _body(event)
    idem = idempotency_key(event) or body.get("idempotencyKey")
    jobs, _ = db.query_prefix(w["weddingId"], "JOB#")
    if idem:
        for j in jobs:
            if j.get("idempotencyKey") == idem:
                return ok(_public(j))  # idempotent replay
    guests, _ = db.query_prefix(w["weddingId"], "GUEST#")
    tables, _ = db.query_prefix(w["weddingId"], "TABLE#")
    confirmed = sum(1 for g in guests if g.get("rsvpStatus") == "confirmed")
    if confirmed == 0:
        raise ApiError(400, "NO_GUESTS",
                       "No confirmed guests to seat yet")
    job_id = new_job_id()
    job = {
        "PK": db.pk_of(w["weddingId"]), "SK": f"JOB#{job_id}",
        "entityType": "job", "jobId": job_id, "weddingId": w["weddingId"],
        "status": "QUEUED", "progress": 0, "stage": "queued",
        "submittedBy": user["username"], "idempotencyKey": idem or "",
        "input": {
            "guestCount": confirmed, "tableCount": len(tables),
            "weights": (body.get("weights") or {})
            if isinstance(body.get("weights"), dict) else {},
            "timeLimitSec": opt_int(body, "timeLimitSec", default=12,
                                    lo=1, hi=90),
            "stabilityAnchor": _approved_plan(w["weddingId"]),
        },
        "createdAt": now(),
    }
    db.put(job, must_not_exist=True)
    db.put(audit_item(w["weddingId"], user["username"], "job.submit",
                      job_id, {"guests": confirmed}))

    if os.environ.get("WARMSEAT_STORE") == "local":
        # local mode: run the SAME workflow steps inline (sequential runner
        # that mirrors the Step Functions state machine)
        import local_workflow
        local_workflow.run(w["weddingId"], job_id, dict(job["input"]))
        job = db.get(w["weddingId"], f"JOB#{job_id}")
        return ok(_public(job))
    # AWS mode: hand off to Step Functions
    import boto3
    sfn = boto3.client("stepfunctions")
    arn = os.environ.get("STATE_MACHINE_ARN")
    if not arn:
        raise ApiError(500, "MISCONFIGURED", "STATE_MACHINE_ARN not set")
    try:
        execution = sfn.start_execution(
            stateMachineArn=arn, name=job_id.replace("_", "-")[:80],
            input=json.dumps({"weddingId": w["weddingId"], "jobId": job_id}))
    except sfn.exceptions.ExecutionAlreadyExists:
        execution = {}
    except Exception as exc:
        from steps import fail_job
        fail_job(job, reason=f"Workflow submission failed: {type(exc).__name__}")
        raise
    # The worker owns persisted progress once the execution starts.
    job["executionArn"] = execution.get("executionArn")
    _activity(w["weddingId"], "optimizer",
              f"Optimization job {job_id} submitted "
              f"({confirmed} guests)")
    return created(_public(job))


def list_jobs(event, user):
    w = _wedding(event)
    auth.require(w, user["username"], "read")
    jobs, _ = db.query_prefix(w["weddingId"], "JOB#", limit=25,
                              descending=True)
    return ok({"jobs": [_public(j) for j in jobs]})


def get_job(event, user):
    w = _wedding(event)
    auth.require(w, user["username"], "read")
    job = db.get(w["weddingId"], f"JOB#{event['pathParameters']['jobId']}")
    if not job:
        raise ApiError(404, "NOT_FOUND", "Job not found")
    return ok(_public(job))


# ---------------------------------------------------------------------------
# plans
# ---------------------------------------------------------------------------

def _approved_plan(wedding_id: str) -> dict | None:
    _, plan = db.plan_heads(wedding_id)
    if plan:
        return {"version": plan["version"],
                "assignments": plan.get("assignments", {}),
                "score": plan.get("score")}
    return None


def list_plans(event, user):
    w = _wedding(event)
    auth.require(w, user["username"], "read")
    plans, _ = db.query_prefix(w["weddingId"], "PLAN#", limit=50,
                               descending=True)
    out = []
    for p in plans:
        out.append({k: p.get(k) for k in (
            "version", "status", "createdAt", "approvedAt", "approvedBy",
            "jobId", "origin", "score", "metrics", "comparison",
            "summary")})
        out[-1]["seated"] = len(p.get("assignments", {}))
    return ok({"plans": out})


def get_plan(event, user):
    w = _wedding(event)
    auth.require(w, user["username"], "read")
    version = event["pathParameters"]["version"]
    p = db.get(w["weddingId"], f"PLAN#{int(version):06d}")
    if not p:
        raise ApiError(404, "NOT_FOUND", "Plan version not found")
    return ok(_public(p))


def _next_version(w: dict) -> int:
    """Reserve the next plan version (optimistic-concurrency safe)."""
    for _ in range(3):
        expected = w.get("version")
        v = w.get("nextPlanVersion", 1)
        w["nextPlanVersion"] = v + 1
        w["version"] = expected + 1
        w["updatedAt"] = now()
        try:
            db.put(w, expected_version=expected)
            return v
        except Exception:
            fresh = db.get(w["weddingId"], "META")
            if not fresh:
                raise
            w = fresh
    raise ApiError(500, "VERSION_CONFLICT",
                   "Could not reserve a plan version, try again")


def _current_input(w):
    """Read the current guest list, table locks and rules before a write."""
    import solver_io
    previous = _approved_plan(w["weddingId"]) or {}
    guests, _ = db.query_prefix(w["weddingId"], "GUEST#")
    tables, _ = db.query_prefix(w["weddingId"], "TABLE#")
    constraints, _ = db.query_prefix(w["weddingId"], "CONSTRAINT#")
    return solver_io.to_solver_input(w, guests, tables, constraints,
                                     previous=previous.get("assignments")), previous


def manual_edit(event, user):
    """PATCH /plans/{v}/assignments — move guests by hand.

    The proposed assignment is validated against EVERY hard constraint
    before saving (invalid manual operations are rejected, never silently
    applied). Valid edits are saved as a new DRAFT version; approved plans
    are never overwritten.
    """
    w = _wedding(event)
    auth.require(w, user["username"], "write")
    body = _body(event)
    assignments = body.get("assignments")
    if not isinstance(assignments, dict) or not assignments:
        raise ApiError(400, "VALIDATION", "'assignments' map is required")
    from solver.validate import validate, unseated_attending
    data, previous = _current_input(w)
    hard = validate(data, assignments)
    if hard:
        return _violations_response(hard)
    unseated = unseated_attending(data, assignments)
    if unseated:
        raise ApiError(422, "GUESTS_UNSEATED",
                       f"{len(unseated)} confirmed guest(s) not seated")
    from steps import compare_plans
    comparison = compare_plans({
        "weddingId": w["weddingId"], "jobId": "manual",
        "previousVersion": previous.get("version"),
        "previous": previous.get("assignments"),
        "result": {"status": "FEASIBLE", "assignments": assignments},
    })["comparison"]
    version = _next_version(w)
    item = {
        "PK": db.pk_of(w["weddingId"]), "SK": f"PLAN#{version:06d}",
        "entityType": "plan", "weddingId": w["weddingId"],
        "version": version, "status": "draft", "origin": "manual-edit",
        "assignments": assignments, "createdAt": now(),
        "editedBy": user["username"], "comparison": comparison,
        "explanations": {}, "warnings": [],
        "summary": {"seated": len(assignments)},
    }
    db.put(item, must_not_exist=True)
    db.put(audit_item(w["weddingId"], user["username"], "plan.manualEdit",
                      version, {"seated": len(assignments)}))
    return ok(_public(item))


def _violations_response(hard: list, message="Manual edit violates hard constraints") -> dict:
    """422 with the machine-readable violation list (rejected manual edit)."""
    return {
        "statusCode": 422,
        "headers": {"Content-Type": "application/json",
                    "Access-Control-Allow-Origin": "*"},
        "body": json.dumps({"error": {"code": "CONSTRAINT_VIOLATION",
                                      "message": message,
                                      "violations": hard}}),
    }


def approve_plan(event, user):
    w = _wedding(event)
    auth.require(w, user["username"], "approve")
    version = event["pathParameters"]["version"]
    p = db.get(w["weddingId"], f"PLAN#{int(version):06d}")
    if not p:
        raise ApiError(404, "NOT_FOUND", "Plan version not found")
    if p.get("status") == "approved":
        return ok(_public(p))
    from solver.validate import validate
    data, _ = _current_input(w)
    hard = validate(data, p.get("assignments", {}))
    if hard:
        return _violations_response(hard, "This draft no longer fits the wedding. Generate a new plan.")
    p["status"] = "approved"
    p["approvedAt"] = now()
    p["approvedBy"] = user["username"]
    db.put(p)
    # supersede previous approvals (versioned plans, one live approval)
    _, other = db.plan_heads(w["weddingId"], before=p["version"])
    if other:
        other["status"] = "superseded"
        db.put(other)
    db.put(audit_item(w["weddingId"], user["username"], "plan.approve",
                      p["version"]))
    db.put(activity_item(w["weddingId"], "plan",
                         f"Plan v{p['version']} approved "
                         f"({len(p.get('assignments', {}))} guests seated)"))
    return ok(_public(p))


# ---------------------------------------------------------------------------
# analytics, audit, activity
# ---------------------------------------------------------------------------

def analytics(event, user):
    w = _wedding(event)
    auth.require(w, user["username"], "read")
    guests, _ = db.query_prefix(w["weddingId"], "GUEST#")
    tables, _ = db.query_prefix(w["weddingId"], "TABLE#")
    latest, approved = db.plan_heads(w["weddingId"])
    jobs, _ = db.query_prefix(w["weddingId"], "JOB#", limit=10,
                              descending=True)
    confirmed = [g for g in guests if g.get("rsvpStatus") == "confirmed"]
    # the dashboard reflects the LATEST plan (current proposal); the
    # approved version is reported separately (stability anchor)
    plan = latest
    by_table: dict[str, list] = {}
    comfort = {"elderlyTotal": 0, "elderlyAtWarm": 0, "elderlyAtDraught": 0,
               "wheelchairTotal": 0, "wheelchairSeatedAccessible": 0}
    utilization = []
    attending_ids = {g["guestId"] for g in confirmed}
    table_ids = {t["tableId"] for t in tables}
    active_assignments = {g: t for g, t in ((plan or {}).get("assignments") or {}).items()
                          if g in attending_ids and t in table_ids}
    comfort["elderlyTotal"] = sum(g.get("ageGroup") == "elderly" for g in confirmed)
    comfort["wheelchairTotal"] = sum(bool(g.get("wheelchair")) for g in confirmed)
    if plan:
        table_by_id = {t["tableId"]: t for t in tables}
        for gid, tid in active_assignments.items():
            by_table.setdefault(tid, []).append(gid)
        seated_guests = {g["guestId"]: g for g in confirmed}
        for tid, t in table_by_id.items():
            members = by_table.get(tid, [])
            utilization.append({
                "tableId": tid, "name": t.get("name", tid),
                "capacity": t.get("capacity", 0), "seated": len(members),
                "zone": t.get("zone"), "fill": round(
                    len(members) / max(1, t.get("capacity", 1)) * 100),
            })
            for gid in members:
                g = seated_guests.get(gid)
                if not g:
                    continue
                if g.get("ageGroup") == "elderly":
                    if t.get("zone") == "warm":
                        comfort["elderlyAtWarm"] += 1
                    elif t.get("zone") == "draught":
                        comfort["elderlyAtDraught"] += 1
                if g.get("wheelchair"):
                    if t.get("wheelchairAccessible"):
                        comfort["wheelchairSeatedAccessible"] += 1
    # RSVP timeline from audit events (real responses, oldest first)
    audit, _ = db.query_prefix(w["weddingId"], "AUDIT#", limit=100,
                               descending=True)
    rsvp_timeline = [
        {"ts": e.get("ts"), "household": e.get("entity"),
         "attending": (e.get("details") or {}).get("attending", 0),
         "plusOnes": (e.get("details") or {}).get("plusOnes", 0)}
        for e in reversed(audit) if e.get("action") == "rsvp.submit"
    ]
    return ok({
        "attendance": {
            "total": len(guests),
            "confirmed": len(confirmed),
            "pending": sum(1 for g in guests
                           if g.get("rsvpStatus") == "pending"),
            "declined": sum(1 for g in guests
                            if g.get("rsvpStatus") == "declined"),
        },
        "rsvpTimeline": rsvp_timeline,
        "seating": {
            "planVersion": plan.get("version") if plan else None,
            "planStatus": plan.get("status") if plan else None,
            "approvedVersion": approved.get("version") if approved else None,
            "seated": len(active_assignments),
            "unseated": len(confirmed) - len(active_assignments),
            "tablesUsed": len(by_table),
            "totalSeats": sum(int(t.get("capacity", 0)) for t in tables),
            "avgOccupancy": round(
                sum(u["seated"] for u in utilization) /
                max(1, len(utilization)), 1),
            "utilization": sorted(utilization,
                                  key=lambda u: -u["fill"]),
        },
        "comfort": comfort,
        "stability": (plan.get("comparison") or {}) if plan else {},
        "history": [
            {"jobId": j["jobId"], "status": j.get("status"),
             "score": (j.get("result") or {}).get("score"),
             "moved": ((j.get("result") or {}).get("metrics") or {})
             .get("movedFromPrevious"),
             "runtimeMs": ((j.get("result") or {}).get("metrics") or {})
             .get("runtimeMs"),
             "createdAt": j.get("createdAt")}
            for j in jobs],
    })


def audit_log(event, user):
    w = _wedding(event)
    auth.require(w, user["username"], "read")
    items, _ = db.query_prefix(w["weddingId"], "AUDIT#", limit=50,
                               descending=True)
    return ok({"events": [_public(i) for i in items]})


def activity_feed(event, user):
    w = _wedding(event)
    auth.require(w, user["username"], "read")
    items, _ = db.query_prefix(w["weddingId"], "ACTIVITY#", limit=30,
                               descending=True)
    return ok({"activity": _public_list(items)})


def _public_list(items):
    return [{k: v for k, v in i.items()
             if k not in ("PK", "SK", "entityType")} for i in items]


def _activity(wedding_id, kind, message, data=None):
    db.put(activity_item(wedding_id, kind, message, data))


def export(event, user):
    """GET /exports/{kind} — generate + store a report."""
    w = _wedding(event)
    auth.require(w, user["username"], "read")
    import exporter
    return ok(exporter.export_and_store(
        event["pathParameters"]["kind"], w))


def _body(event):
    from util import body_of
    return body_of(event)


def briefing(event, user):
    """Use the authorized analytics tool, exposing only aggregate counts to Bedrock."""
    report = json.loads(analytics(event, user)["body"])
    seating = report["seating"]
    counts = {"confirmed": report["attendance"]["confirmed"],
              "seatedInLatestPlan": seating["seated"],
              "totalSeats": seating["totalSeats"]}
    text = (f"{counts['confirmed']} guests confirmed. The latest plan seats "
            f"{counts['seatedInLatestPlan']} across a venue with "
            f"{counts['totalSeats']} places.")
    source = "Planner counts"
    model = os.environ.get("BRIEFING_MODEL_ID")
    if model:
        try:
            import boto3
            from botocore.config import Config
            runtime = boto3.client("bedrock-runtime", config=Config(
                connect_timeout=2, read_timeout=8, retries={"total_max_attempts": 1}))
            response = runtime.converse(modelId=model, messages=[{
                "role": "user", "content": [{"text":
                    "Write two short sentences for a wedding planner using only "
                    "these counts. Do not infer safety or change seats. "
                    + json.dumps(counts)}]}], inferenceConfig={"maxTokens": 120})
            text = response["output"]["message"]["content"][0]["text"]
            source = "Amazon Bedrock"
        except Exception as exc:
            log("WARN", "briefing_fallback", errorType=type(exc).__name__)
    return ok({"source": source, "text": text, "counts": counts})
