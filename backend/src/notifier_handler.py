"""NotifierLambda — EventBridge target for warmseat.app domain events.

Receives rsvp.received events (put on the custom bus by the RSVP lambda)
and turns them into the wedding's activity feed items. This is the AWS
path of events.py; locally the same activity item is written directly.
"""
from __future__ import annotations

import json

import db
from domain import activity_item
from util import log, ok
from datetime import datetime


def lambda_handler(event, context):
    records = event.get("Records", [event])
    processed = 0
    for entry in records:
        try:
            detail = entry.get("detail") or {}
            if isinstance(detail, str):
                detail = json.loads(detail)
        except json.JSONDecodeError:
            continue
        wid = detail.get("weddingId")
        if not wid:
            continue
        household = detail.get("household", "A household")
        attending = detail.get("attending", 0)
        item = activity_item(
            wid, "rsvp",
            f"{household} responded — {attending} attending",
            {"source": entry.get("source", "")})
        if entry.get("id") and entry.get("time"):
            ts = int(datetime.fromisoformat(entry["time"].replace("Z", "+00:00")).timestamp() * 1000)
            item.update(ts=ts, SK=f"ACTIVITY#{ts:015d}#{entry['id']}")
        db.put(item)
        processed += 1
        log("INFO", "notifier_activity_written", weddingId=wid,
            household=household)
    return ok({"processed": processed})
