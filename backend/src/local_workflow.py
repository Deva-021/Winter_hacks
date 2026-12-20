"""Local workflow runner — mirrors the Step Functions state machine.

Executes the SAME step functions from steps.py in the SAME order with the
SAME retry semantics, entirely offline. Used by:
  - the local dev server (POST /optimization/jobs runs this inline)
  - integration tests
In AWS the state machine definition (statemachine/optimization.asl.json)
drives the identical functions through the WorkflowLambda.

This is why "local success" is a meaningful signal for the cloud deploy:
there is one implementation, not two.
"""
from __future__ import annotations

import time

import steps
from util import log


def run(wedding_id: str, job_id: str, job_input: dict) -> dict:
    state = {"weddingId": wedding_id, "jobId": job_id, **job_input}
    pipeline = [
        ("load_data", steps.load_data),
        ("validate_inputs", steps.validate_inputs),
        ("solve", steps.solve),
        ("validate_solution", steps.validate_solution),
        ("compare_plans", steps.compare_plans),
        ("persist", steps.persist),
    ]
    started = time.time()
    try:
        for name, fn in pipeline:
            state = fn(state)
    except Exception as exc:  # mirrors the ASL Catch -> Fail path
        state["failure"] = f"{type(exc).__name__}: {exc}"
        steps.fail_job(state)
        state["workflowStatus"] = "FAILED"
        log("ERROR", "local_workflow_failed", weddingId=wedding_id,
            jobId=job_id, error=str(exc))
        return state
    state["workflowStatus"] = "SUCCEEDED"
    state["workflowMs"] = round((time.time() - started) * 1000, 1)
    log("INFO", "local_workflow_done", weddingId=wedding_id, jobId=job_id,
        ms=state["workflowMs"], plan=state.get("planVersion"))
    return state
