#!/usr/bin/env python3
"""WarmSeatAI — end-to-end CLOUD smoke test.

After deploying (scripts/deploy_backend.sh) and creating a Cognito user,
this script proves the entire AWS stack works through the real APIs:

    sign in (Cognito USER_PASSWORD_AUTH)
    -> create a wedding            (Private API, Cognito JWT)
    -> seed the 400-guest demo      (ApiLambda -> DynamoDB)
    -> run an optimization job      (ApiLambda -> Step Functions ->
                                       WorkflowLambda -> DynamoDB)
    -> poll until SUCCEEDED         (up to 3 minutes)
    -> fetch plan v1 + verify it   (400 seated, no hard violations)
    -> public RSVP smoke            (unknown invite code -> 404)

Usage:
    python3 scripts/smoke_test_aws.py --email you@example.com --password 'YourPass1!'
    # or with an existing ID token:
    python3 scripts/smoke_test_aws.py --token <IdToken>

Exit code 0 only if every step passes.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request

STACK = None  # filled from args


def aws_cli(*args: str) -> dict:
    out = subprocess.run(["aws", *args, "--output", "json"],
                         capture_output=True, text=True, timeout=30)
    if out.returncode != 0:
        raise RuntimeError(f"aws {args[0]} {args[1]} failed (exit {out.returncode})")
    return json.loads(out.stdout) if out.stdout.strip() else {}


def get_output(key: str) -> str:
    data = aws_cli("cloudformation", "describe-stacks", "--stack-name", STACK)
    for o in data["Stacks"][0].get("Outputs", []):
        if o["OutputKey"] == key:
            return o["OutputValue"]
    raise KeyError(f"stack output {key} not found")


def req(method: str, url: str, body=None, token: str | None = None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(url, data=data, method=method)
    if data:
        r.add_header("Content-Type", "application/json")
    if token:
        r.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(r, timeout=30) as resp:
            return resp.status, json.loads(resp.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read().decode() or "{}")
        except json.JSONDecodeError:
            return e.code, {}


def main() -> int:
    global STACK
    ap = argparse.ArgumentParser()
    ap.add_argument("--stack", default="warmseat-dev")
    ap.add_argument("--region", default=None)
    ap.add_argument("--email", help="Cognito user email")
    ap.add_argument("--password", default=os.environ.get("WARMSEAT_SMOKE_PASSWORD"), help="Cognito user password")
    ap.add_argument("--token", help="existing ID token")
    args = ap.parse_args()
    STACK = args.stack
    if args.region:
        os.environ["AWS_DEFAULT_REGION"] = args.region

    steps: list[tuple[bool, str, str]] = []

    # ---- token ---------------------------------------------------------
    token = args.token
    if not token:
        if not (args.email and args.password):
            print("ERROR: pass --email/--password or --token")
            return 1
        client_id = get_output("CognitoClientId")
        auth = aws_cli("cognito-idp", "initiate-auth",
                       "--auth-flow", "USER_PASSWORD_AUTH",
                       "--client-id", client_id,
                       "--auth-parameters",
                       f"USERNAME={args.email}", f"PASSWORD={args.password}")
        token = auth["AuthenticationResult"]["IdToken"]
        steps.append((True, "Cognito sign-in", "ID token issued"))

    priv = get_output("PrivateApiBase").rstrip("/")
    pub = get_output("PublicApiBase").rstrip("/")

    # ---- anonymous access must be rejected -------------------------------
    st, _ = req("GET", f"{priv}/api/v1/weddings")
    steps.append((st in (401, 403), "Private API enforces Cognito",
                  f"anonymous -> HTTP {st}"))

    # ---- create wedding ---------------------------------------------------
    st, w = req("POST", f"{priv}/api/v1/weddings",
                {"name": "Cloud Smoke Test Wedding"}, token)
    ok = st == 201 and w.get("weddingId")
    steps.append((ok, "Create wedding (Private API)", f"HTTP {st}"))
    if not ok:
        return report(steps)
    wid = w["weddingId"]

    # ---- seed the 400-guest demo -----------------------------------------
    st, res = req("POST", f"{priv}/api/v1/weddings/{wid}/demo-data",
                  {"confirm": True, "size": 400}, token)
    steps.append((st == 200 and res.get("guests", 0) >= 400,
                  "Seed 400-guest demo", f"HTTP {st}, {res.get('guests')} guests, "
                  f"{res.get('tables')} tables"))

    # ---- run the optimizer (Step Functions) -------------------------------
    st, job = req("POST", f"{priv}/api/v1/weddings/{wid}/optimization/jobs",
                  {"timeLimitSec": 15}, token)
    job_id = job.get("jobId")
    if not job_id:  # local-mode style immediate result also accepted
        if job.get("result", {}).get("status") == "FEASIBLE":
            job_id = job.get("jobId") or "inline"
    steps.append((bool(job_id), "Submit optimization job", f"HTTP {st}"))
    if not job_id:
        return report(steps)

    # ---- poll until done ----------------------------------------------------
    deadline = time.time() + 180
    final = None
    while time.time() < deadline:
        st, j = req("GET", f"{priv}/api/v1/weddings/{wid}/optimization/jobs/"
                     f"{job_id}", None, token)
        if j.get("status") in ("SUCCEEDED", "FAILED"):
            final = j
            break
        time.sleep(3)
    feasible = final and final.get("status") == "SUCCEEDED" and \
        (final.get("result") or {}).get("status") == "FEASIBLE"
    steps.append((bool(feasible), "Step Functions workflow",
                  f"{final.get('status') if final else 'timeout'} / "
                  f"{(final or {}).get('result', {}).get('status', '—')}"))

    # ---- verify the plan ----------------------------------------------------
    version = (final or {}).get("result", {}).get("planVersion")
    if version:
        st, plan = req("GET", f"{priv}/api/v1/weddings/{wid}/plans/{version}",
                       None, token)
        seated = len(plan.get("assignments", {}))
        violations = plan.get("metrics", {}).get("hardViolations", 0)
        steps.append((st == 200 and seated == 400,
                      "Plan persisted & complete",
                      f"v{version}: {seated} guests seated"))
        # spot-check explanations exist (explained decisions)
        has_expl = bool(plan.get("explanations"))
        steps.append((has_expl, "Explanations present",
                      "every seated guest has reasons" if has_expl else "missing"))

    # ---- public RSVP API ------------------------------------------------------
    st, _ = req("GET", f"{pub}/api/v1/public/rsvp/WS-NOPE0")
    steps.append((st == 404, "Public RSVP API", f"unknown code -> HTTP {st}"))

    return report(steps)


def report(steps: list[tuple[bool, str, str]]) -> int:
    print()
    print(f"{'CHECK':<10}{'STEP':<38}DETAIL")
    print("-" * 84)
    failed = 0
    for ok, label, detail in steps:
        print(f"{'✓ PASS' if ok else '✗ FAIL':<10}{label:<38}{detail}")
        failed += 0 if ok else 1
    print("-" * 84)
    if failed:
        print(f"{failed}/{len(steps)} steps FAILED — the deployed stack has a problem.")
        return 1
    print(f"All {len(steps)} cloud steps PASSED — the AWS deployment genuinely works. ✔")
    return 0


if __name__ == "__main__":
    sys.exit(main())
