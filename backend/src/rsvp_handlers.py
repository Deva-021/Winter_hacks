"""Public RSVP endpoints (no login — invite-code protected).

GET  /public/rsvp/{code}  -> household + members (safe fields only)
POST /public/rsvp/{code}  -> submit attendance (+ idempotency, +plus-ones,
                            accessibility updates) and flag whether the
                            approved plan needs re-optimization.
"""
from __future__ import annotations

import db
import events
from domain import activity_item, audit_item, now
from util import ApiError, body_of, log, new_id, ok

MAX_PLUS_ONES = 6


def _lookup(code: str) -> dict:
    invite = db.get_table().get_item(Key={"PK": f"INVITE#{code.upper()}",
                                          "SK": "HOUSEHOLD"}).get("Item")
    if not invite:
        raise ApiError(404, "INVALID_CODE",
                       "Invite code not found — check your invitation")
    return invite


def get_rsvp(event, _context=None):
    code = event["pathParameters"]["code"].strip()
    invite = _lookup(code)
    wid, hid = invite["weddingId"], invite["householdId"]
    wedding = db.get(wid, "META")
    if not wedding:
        raise ApiError(404, "NOT_FOUND", "Wedding not found")
    guests, _ = db.query_prefix(wid, "GUEST#")
    members = [g for g in guests if g.get("householdId") == hid]
    return ok({
        "wedding": {
            "name": wedding.get("name", ""),
            "eventDate": wedding.get("eventDate", ""),
            "venueName": wedding.get("venueName", ""),
        },
        "household": {"householdId": hid,
                      "name": (db.get(wid, f"HOUSEHOLD#{hid}") or {})
                      .get("name", "")},
        "members": [{
            "guestId": g["guestId"], "name": g.get("name", ""),
            "ageGroup": g.get("ageGroup", "adult"),
            "rsvpStatus": g.get("rsvpStatus", "pending"),
            "wheelchair": bool(g.get("wheelchair")),
            "dietary": g.get("dietary", ""),
        } for g in members],
    })


def submit_rsvp(event, _context=None):
    code = event["pathParameters"]["code"].strip()
    invite = _lookup(code)
    wid, hid = invite["weddingId"], invite["householdId"]
    body = body_of(event)
    attending = body.get("attending") or {}
    accessibility = body.get("accessibility") or {}
    dietary = body.get("dietary") or {}
    plus_ones = body.get("plusOnes", 0)
    idem = body.get("idempotencyKey") or ""
    if not isinstance(attending, dict) or not attending:
        raise ApiError(400, "VALIDATION",
                       "'attending' map of {guestId: bool} is required")
    if not isinstance(plus_ones, int) or plus_ones < 0 or plus_ones > \
            MAX_PLUS_ONES:
        raise ApiError(400, "VALIDATION",
                       f"'plusOnes' must be 0..{MAX_PLUS_ONES}")

    # ---- idempotency: the same key replays the recorded result ----------
    if idem:
        prev = db.get(wid, f"RSVPEVT#{idem[:128]}")
        if prev:
            return ok({**prev.get("result", {}), "idempotentReplay": True})

    guests, _ = db.query_prefix(wid, "GUEST#")
    members = {g["guestId"]: g for g in guests
               if g.get("householdId") == hid}
    unknown = [g for g in attending if g not in members]
    if unknown:
        raise ApiError(400, "VALIDATION",
                       "Members do not belong to this household")

    if not isinstance(accessibility, dict) or not isinstance(dietary, dict):
        raise ApiError(400, "VALIDATION", "Access and dietary requests must be member maps")
    for gid, wants in attending.items():
        if not isinstance(wants, bool):
            raise ApiError(400, "VALIDATION",
                           f"attending['{gid}'] must be true/false")
    confirmed = 0
    for gid, wants in attending.items():
        g = members[gid]
        g["rsvpStatus"] = "confirmed" if wants else "declined"
        g["updatedAt"] = now()
        if wants:
            confirmed += 1
        if gid in accessibility:
            g["wheelchair"] = accessibility[gid] in ("wheelchair", True,
                                                     "true")
        if gid in dietary and isinstance(dietary[gid], str):
            g["dietary"] = dietary[gid][:120]
        db.put(g)

    # ---- plus-ones become real guest records (they need seats too) ------
    new_guests = []
    if plus_ones:
        anchor = next((g for g in members.values()
                       if g["rsvpStatus"] == "confirmed"), None)
        anchor_name = anchor.get("name", "household") if anchor else \
            (db.get(wid, f"HOUSEHOLD#{hid}") or {}).get("name", "Guest")
        for i in range(plus_ones):
            gid = new_id("g")
            item = {
                "PK": db.pk_of(wid), "SK": f"GUEST#{gid}",
                "entityType": "guest", "guestId": gid, "weddingId": wid,
                "name": f"Plus one of {anchor_name}"
                        + (f" ({i + 1})" if plus_ones > 1 else ""),
                "householdId": hid,
                "householdName": (db.get(wid, f"HOUSEHOLD#{hid}") or {})
                .get("name", ""),
                "rsvpStatus": "confirmed", "ageGroup": "adult",
                "wheelchair": False, "vip": False, "dietary": "",
                "language": "", "notes": "",
                "plusOneOf": anchor["guestId"] if anchor else "",
                "createdAt": now(), "updatedAt": now(), "version": 1,
            }
            db.put(item, must_not_exist=True)
            new_guests.append(item)
        confirmed += plus_ones

    # ---- does the approved plan need a re-run? ---------------------------
    _, approved = db.plan_heads(wid)
    needs_replan = False
    if approved:
        attendees = {g["guestId"] for g in guests + new_guests if g["rsvpStatus"] == "confirmed"}
        all_confirmed = len(attendees)
        seats = approved.get("assignments", {})
        needs_replan = attendees != seats.keys()
        if not needs_replan and accessibility:
            tables, _ = db.query_prefix(wid, "TABLE#")
            accessible = {t["tableId"] for t in tables if t.get("wheelchairAccessible")}
            needs_replan = any(g["guestId"] in attendees and g.get("wheelchair")
                               and seats[g["guestId"]] not in accessible for g in members.values())
        if needs_replan:
            db.put(activity_item(
                wid, "rsvp",
                f"Approved plan needs re-optimization: "
                f"{all_confirmed} confirmed vs "
                f"{len(approved.get('assignments', {}))} seated"))

    hh_name = (db.get(wid, f"HOUSEHOLD#{hid}") or {}).get("name", hid)
    result = {
        "household": hh_name,
        "attending": confirmed,
        "plusOnesAdded": len(new_guests),
        "needsReplan": needs_replan,
        "message": "Thank you! Your response has been recorded."
                   + (" Our planner will adjust the seating plan." if
                      needs_replan else ""),
    }
    if idem:
        db.put({
            "PK": db.pk_of(wid), "SK": f"RSVPEVT#{idem[:128]}",
            "entityType": "rsvpevent", "weddingId": wid,
            "householdId": hid, "idempotencyKey": idem[:128],
            "payload": {"attending": attending, "plusOnes": plus_ones},
            "result": result, "ts": now(),
        }, must_not_exist=True)
    db.put(audit_item(wid, hh_name, "rsvp.submit", hid,
                      {"attending": confirmed, "plusOnes": plus_ones}))
    events.publish_rsvp(wid, hh_name, confirmed, len(members) + plus_ones)
    log("INFO", "rsvp_submitted", weddingId=wid, household=hid,
        attending=confirmed, plusOnes=plus_ones)
    return ok(result)
