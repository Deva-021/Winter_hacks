"""Domain events.

AWS:  RSVP events are published to a custom EventBridge bus; an EventBridge
      rule targets the NotifierLambda which writes the activity feed item.
Local: the activity item is written directly (no AWS dependency), producing
      the same downstream state.
"""
from __future__ import annotations

import json
import os

import db
from domain import activity_item
from util import log

BUS_NAME_ENV = "EVENT_BUS_NAME"
EVENT_SOURCE = "warmseat.app"


def publish_rsvp(wedding_id: str, household: str, attending: int,
                 total_members: int, source: str = "public-page") -> None:
    detail = {
        "type": "rsvp.received", "weddingId": wedding_id,
        "household": household, "attending": attending,
        "totalMembers": total_members, "source": source,
    }
    if os.environ.get("WARMSEAT_STORE") == "local":
        db.put(activity_item(
            wedding_id, "rsvp",
            f"{household} responded — {attending} attending "
            f"(of {total_members} invited)", {"detail": detail}))
        return
    import boto3
    bus = os.environ.get(BUS_NAME_ENV, "warmseat-events")
    try:
        response = boto3.client("events").put_events(Entries=[{
            "Source": EVENT_SOURCE,
            "DetailType": "rsvp.received",
            "Detail": json.dumps(detail),
            "EventBusName": bus,
        }])
        if response.get("FailedEntryCount"):
            raise RuntimeError(response["Entries"][0].get("ErrorCode", "PutEvents failed"))
        log("INFO", "rsvp_event_published", weddingId=wedding_id,
            household=household)
    except Exception as exc:
        # the RSVP itself is already committed — the event bus is advisory
        log("ERROR", "rsvp_event_publish_failed", error=str(exc))
        db.put(activity_item(
            wedding_id, "rsvp",
            f"{household} responded — {attending} attending "
            f"(event publish failed, see logs)"))
