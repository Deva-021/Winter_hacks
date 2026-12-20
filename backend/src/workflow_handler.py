"""Pass compact references between Step Functions tasks and snapshot state in S3."""
from __future__ import annotations

import json
import os

import steps

COMMANDS = {fn.__name__: fn for fn in (
    steps.load_data, steps.validate_inputs, steps.solve, steps.validate_solution,
    steps.compare_plans, steps.persist, steps.fail_job,
)}


def lambda_handler(event, context):
    command = event["command"]
    envelope = event["state"]
    identifiers = {key: envelope[key] for key in ("weddingId", "jobId")}
    if command == "fail_job":
        steps.fail_job(envelope)
        return identifiers

    import boto3
    storage = boto3.client("s3")
    bucket = os.environ["WORKFLOW_BUCKET"]
    state = envelope
    if "snapshot" in envelope:
        obj = storage.get_object(Bucket=bucket, Key=envelope["snapshot"])
        state = json.loads(obj["Body"].read())
    result = COMMANDS[command](state)
    if command == "persist":
        return {**identifiers, "planVersion": result.get("planVersion")}

    key = f"workflow/{identifiers['weddingId']}/{identifiers['jobId']}/{command}.json"
    storage.put_object(Bucket=bucket, Key=key, Body=json.dumps(result).encode(),
                       ContentType="application/json")
    reply = {**identifiers, "snapshot": key}
    if command == "validate_inputs":
        reply["feasibility"] = {"status": result["feasibility"]["status"]}
    return reply
