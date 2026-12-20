#!/usr/bin/env python3
"""WarmSeatAI — Stage B/C verification: do the AWS resources REALLY exist?

Success is NEVER claimed from a deploy command alone — this script queries
the actual services and prints one line per resource. Exit code 0 only when
everything checks out.

Usage:
    python3 scripts/verify_aws.py
    STACK_NAME=warmseat-dev python3 scripts/verify_aws.py
    AWS_REGION=ap-south-1 python3 scripts/verify_aws.py
"""
from __future__ import annotations

import json
import os
import subprocess
import sys

STACK = os.environ.get("STACK_NAME", "warmseat-dev")
REGION = os.environ.get("AWS_REGION") or os.environ.get("AWS_DEFAULT_REGION") or ""


def aws(service, *args, hide_errors=True):
    cmd = ["aws", service, *args, "--no-cli-pager",
           *(["--region", REGION] if REGION else []),
           "--output", "json"]
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=30)
        if out.returncode != 0:
            if hide_errors:
                return None
            raise RuntimeError(out.stderr.strip()[:200])
        return json.loads(out.stdout) if out.stdout.strip() else {}
    except (subprocess.TimeoutExpired, json.JSONDecodeError, FileNotFoundError):
        return None


def outputs() -> dict:
    data = aws("cloudformation", "describe-stacks", "--stack-name", STACK,
               hide_errors=False)
    try:
        return {o["OutputKey"]: o["OutputValue"]
                for o in data["Stacks"][0]["Outputs"]}
    except Exception as exc:
        print(f"✗ stack {STACK} not found or no outputs — did "
              f"deploy_backend.sh run? ({exc})")
        sys.exit(1)


def main() -> int:
    if not REGION:
        print("✗ set AWS_REGION (or your CLI default region)")
        return 1
    print(f"Verifying WarmSeatAI resources — stack '{STACK}' in {REGION}\n")
    out = outputs()
    status_data = aws("cloudformation", "describe-stacks", "--stack-name", STACK, hide_errors=False)["Stacks"][0]
    stage = next(p["ParameterValue"] for p in status_data["Parameters"] if p["ParameterKey"] == "Environment")
    results: list[tuple[bool, str, str]] = []

    # stack status
    s = status_data["StackStatus"]
    results.append((s in ("CREATE_COMPLETE", "UPDATE_COMPLETE"),
                    "CloudFormation stack", s))

    # DynamoDB
    table = out.get("TableName", "warmseat-dev")
    d = aws("dynamodb", "describe-table", "--table-name", table)
    ok = bool(d and d.get("Table", {}).get("TableStatus") == "ACTIVE")
    if ok:
        t = d["Table"]
        results.append((ok, "DynamoDB table",
                        f"{table} ACTIVE, "
                        f"billing={t.get('BillingModeSummary', {}).get('BillingMode', '?')}"))
    else:
        results.append((False, "DynamoDB table", f"{table} missing"))

    # Lambdas
    for fn, label in (("warmseat-api-dev", "ApiLambda"),
                      ("warmseat-rsvp-dev", "RsvpLambda"),
                      ("warmseat-workflow-dev", "WorkflowLambda"),
                      ("warmseat-notifier-dev", "RsvpNotifierLambda")):
        fn = fn.removesuffix("dev") + stage
        f = aws("lambda", "get-function-configuration", "--function-name", fn)
        results.append((bool(f), f"Lambda {label}", fn))

    # Step Functions
    sfn_arn = out.get("StateMachineArn", "")
    sf = aws("stepfunctions", "describe-state-machine",
             "--state-machine-arn", sfn_arn)
    results.append((bool(sf), "Step Functions state machine",
                    sf.get("name", "?") if sf else sfn_arn))

    # API Gateway (both)
    for key, label in (("PrivateApiBase", "Private API (Cognito auth)"),
                       ("PublicApiBase", "Public RSVP API (throttled)")):
        url = out.get(key, "")
        api_id = url.split("//")[1].split(".")[0] if "//" in url else ""
        api = aws("apigateway", "get-rest-api", "--rest-api-id", api_id, hide_errors=False)
        found = api.get("id") == api_id and not api.get("disableExecuteApiEndpoint")
        results.append((found, label, api_id or url))

    # Cognito
    pool_id = out.get("CognitoUserPoolId", "")
    pool = aws("cognito-idp", "describe-user-pool", "--user-pool-id", pool_id)
    results.append((bool(pool), "Cognito user pool", pool_id))
    domain = (out.get("CognitoDomain", "") or "")
    domain_ok = domain and aws("cognito-idp", "describe-user-pool-domain",
                               "--domain", domain.split("//")[1].split(".")[0])
    results.append((bool(domain_ok), "Cognito hosted UI domain", domain))

    # S3 (head-bucket: empty output {} = success, None = failure)
    bucket = out.get("ExportsBucketName", "")
    b = aws("s3api", "head-bucket", "--bucket", bucket)
    results.append((b is not None, "S3 exports bucket", bucket))

    # EventBridge
    bus = out.get("EventBusName", "")
    eb = aws("events", "describe-event-bus", "--name", bus)
    results.append((bool(eb), "EventBridge bus", bus))

    # CloudWatch alarms
    for alarm in ("warmseat-api-errors-dev", "warmseat-sfn-failures-dev"):
        alarm = alarm.removesuffix("dev") + stage
        a = aws("cloudwatch", "describe-alarms", "--alarm-names", alarm)
        found = any(x["AlarmName"] == alarm
                    for x in (a or {}).get("MetricAlarms", []))
        results.append((found, "CloudWatch alarm", alarm))

    # smoke test: public API reachable (unknown invite code -> 404 JSON)
    pub = out.get("PublicApiBase", "")
    try:
        import urllib.request, urllib.error
        req = urllib.request.Request(f"{pub}/api/v1/public/rsvp/WS-NOPE1")
        with urllib.request.urlopen(req, timeout=10) as resp:
            results.append((False, "Public API smoke test", f"unexpected {resp.status}"))
    except urllib.error.HTTPError as e:
        results.append((e.code == 404, "Public API smoke test",
                        f"HTTP {e.code} (expected 404 for unknown code)"))
    except Exception as e:
        results.append((False, "Public API smoke test", str(e)[:80]))
    # private API must reject anonymous calls (401)
    priv = out.get("PrivateApiBase", "")
    try:
        req = urllib.request.Request(f"{priv}/api/v1/weddings")
        with urllib.request.urlopen(req, timeout=10) as resp:
            results.append((False, "Private API auth enforced",
                             f"unexpected {resp.status}"))
    except urllib.error.HTTPError as e:
        results.append((e.code in (401, 403), "Private API auth enforced",
                        f"HTTP {e.code} (expected 401/403)"))
    except Exception as e:
        results.append((False, "Private API auth enforced", str(e)[:80]))

    print(f"{'CHECK':<10} {'RESOURCE':<34} DETAIL")
    print("-" * 80)
    failed = 0
    for ok, label, detail in results:
        mark = "✓ PASS" if ok else "✗ FAIL"
        print(f"{mark:<10} {label:<34} {detail}")
        failed += 0 if ok else 1
    print("-" * 80)
    total = len(results)
    if failed:
        print(f"{failed}/{total} checks FAILED — deployment is NOT healthy.")
        return 1
    print(f"All {total} checks PASSED — AWS deployment verified for real. ✔")
    return 0


if __name__ == "__main__":
    sys.exit(main())
