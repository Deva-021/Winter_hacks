"""Private API handlers (behind Cognito auth): weddings, guests, tables,
constraints, members, analytics, audit, activity, demo data.

Every handler goes through this flow:
  caller identity -> wedding membership + role check (tenant isolation)
  -> input validation -> optimistic-concurrency write -> audit trail.
"""
from __future__ import annotations

import csv
import io
import json

import auth
import db
import demodata
from domain import (
    activity_item, audit_item, household_items, now, opt_int,
    validate_constraint, validate_guest, validate_table,
)
from util import ApiError, created, err, idempotency_key, log, new_id, ok


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def get_wedding(wedding_id: str) -> dict:
    item = db.get(wedding_id, "META")
    if not item:
        raise ApiError(404, "NOT_FOUND", "Wedding not found")
    return item


def _public_wedding(item: dict) -> dict:
    return {k: v for k, v in item.items()
            if k not in ("PK", "SK", "entityType")}


def _audit(wedding_id: str, actor: str, action: str, entity: str,
           details: dict | None = None) -> None:
    db.put(audit_item(wedding_id, actor, action, entity, details))


def _activity(wedding_id: str, kind: str, message: str,
              data: dict | None = None) -> None:
    db.put(activity_item(wedding_id, kind, message, data))


def _ensure_household(wedding: dict, household_id: str, name: str) -> None:
    if not household_id:
        return
    if db.get(wedding["weddingId"], f"HOUSEHOLD#{household_id}"):
        return
    # household_items returns the entity (wedding PK) + the invite-code
    # lookup item (INVITE#<code> PK) with correct keys already set
    for item in household_items(wedding["weddingId"], household_id,
                                name or f"Household {household_id}"):
        db.put(item, must_not_exist=False)


# ---------------------------------------------------------------------------
# weddings
# ---------------------------------------------------------------------------

def list_weddings(event, user):
    items, _ = db.query_pk(f"USER#{user['username']}", "WEDDING#")
    out = []
    for it in items:
        w = db.get(it["weddingId"], "META")
        if w:
            out.append({**_public_wedding(w),
                        "yourRole": it.get("role", "viewer")})
    return ok({"weddings": out, "mode": user["mode"]})


def create_wedding(event, user):
    body = _body(event)
    name = body.get("name", "").strip()
    if not name:
        raise ApiError(400, "VALIDATION", "'name' is required")
    wid = new_id("w")
    item = {
        "PK": f"WEDDING#{wid}", "SK": "META", "entityType": "wedding",
        "weddingId": wid, "name": name[:120],
        "eventDate": body.get("eventDate", ""),
        "venueName": body.get("venueName", "")[:120],
        "status": "planning", "guestCapacity": opt_int(body, "guestCapacity",
                                                       default=400, lo=10,
                                                       hi=5000),
        "members": [{"username": user["username"], "role": "owner",
                     "name": user["name"]}],
        "venue": body.get("venue") if isinstance(body.get("venue"), dict)
        else {"entrance": {"x": 100, "y": 800}, "stage": {"x": 1200, "y": 60}},
        "solverWeights": {}, "nextPlanVersion": 1,
        "createdAt": now(), "updatedAt": now(), "version": 1,
    }
    db.put(item, must_not_exist=True)
    db.put({
        "PK": f"USER#{user['username']}", "SK": f"WEDDING#{wid}",
        "entityType": "userindex", "weddingId": wid, "role": "owner",
    }, must_not_exist=True)
    _audit(wid, user["username"], "wedding.create", wid, {"name": name})
    _activity(wid, "wedding", f"Wedding '{name}' created")
    log("INFO", "wedding_created", weddingId=wid, actor=user["username"])
    return created(_public_wedding(item))


def get_wedding_detail(event, user):
    w = get_wedding(event["pathParameters"]["weddingId"])
    auth.require(w, user["username"], "read")
    guests, _ = db.query_prefix(w["weddingId"], "GUEST#")
    tables, _ = db.query_prefix(w["weddingId"], "TABLE#")
    latest, approved = db.plan_heads(w["weddingId"])
    stats = {
        "total": len(guests),
        "confirmed": sum(1 for g in guests if g.get("rsvpStatus") == "confirmed"),
        "pending": sum(1 for g in guests if g.get("rsvpStatus") == "pending"),
        "declined": sum(1 for g in guests if g.get("rsvpStatus") == "declined"),
        "wheelchair": sum(1 for g in guests if g.get("wheelchair")
                           and g.get("rsvpStatus") == "confirmed"),
        "children": sum(1 for g in guests if g.get("ageGroup") == "child"
                        and g.get("rsvpStatus") == "confirmed"),
        "elderly": sum(1 for g in guests if g.get("ageGroup") == "elderly"
                       and g.get("rsvpStatus") == "confirmed"),
        "tables": len(tables),
        "seats": sum(int(t.get("capacity", 0)) for t in tables),
    }
    return ok({
        "wedding": _public_wedding(w),
        "stats": stats,
        "yourRole": auth.role_for(w, user["username"]),
        "latestPlan": ({k: latest[k] for k in
                        ("version", "status", "score", "createdAt", "jobId",
                         "metrics") if k in latest} if latest else None),
        "approvedPlanVersion": approved.get("version") if approved else None,
    })


def update_wedding(event, user):
    wid = event["pathParameters"]["weddingId"]
    w = get_wedding(wid)
    auth.require(w, user["username"], "write")
    body = _body(event)
    expected = body.get("expectedVersion")
    if expected != w.get("version"):
        raise ApiError(409, "VERSION_CONFLICT",
                       f"Expected version {expected}, current is "
                       f"{w.get('version')}.")
    for field in ("name", "eventDate", "venueName", "status"):
        if isinstance(body.get(field), str) and body[field].strip():
            w[field] = body[field].strip()[:120]
    if isinstance(body.get("venue"), dict):
        w["venue"] = body["venue"]
    if isinstance(body.get("solverWeights"), dict):
        w["solverWeights"] = {
            k: opt_int({"v": v}, "v", default=0, lo=0, hi=100)
            for k, v in body["solverWeights"].items()}
    w["version"] = w.get("version", 1) + 1
    w["updatedAt"] = now()
    db.put(w, expected_version=expected)
    _audit(wid, user["username"], "wedding.update", wid)
    return ok(_public_wedding(w))


def delete_wedding(event, user):
    wid = event["pathParameters"]["weddingId"]
    w = get_wedding(wid)
    auth.require(w, user["username"], "admin_delete")
    items, _ = db.query_pk(db.pk_of(wid))
    db.batch_write(deletes=[(wid, it["SK"]) for it in items])
    for m in w.get("members", []):
        db.delete_direct(f"USER#{m['username']}", f"WEDDING#{wid}")
    return ok({"deleted": True, "weddingId": wid})


# ---------------------------------------------------------------------------
# guests + households
# ---------------------------------------------------------------------------

def list_guests(event, user):
    w = get_wedding(event["pathParameters"]["weddingId"])
    auth.require(w, user["username"], "read")
    params = event.get("queryStringParameters") or {}
    guests, _ = db.query_prefix(w["weddingId"], "GUEST#")
    guests.sort(key=lambda g: g.get("name", ""))
    q = (params.get("q") or "").lower()
    if q:
        guests = [g for g in guests if q in g.get("name", "").lower()
                  or q in g.get("householdName", "").lower()]
    status = params.get("status")
    if status:
        guests = [g for g in guests if g.get("rsvpStatus") == status]
    limit = min(int(params.get("limit") or 500), 1000)
    cursor = params.get("cursor")
    start = 0
    if cursor:
        ids = [g["guestId"] for g in guests]
        gid = cursor.split("g:")[-1]
        if gid in ids:
            start = ids.index(gid) + 1
    page = guests[start:start + limit]
    next_cursor = None
    if start + limit < len(guests) and page:
        next_cursor = f"g:{page[-1]['guestId']}"
    return ok({"guests": page, "nextCursor": next_cursor,
               "total": len(guests)})


def create_guest(event, user):
    w = get_wedding(event["pathParameters"]["weddingId"])
    auth.require(w, user["username"], "write")
    body = _body(event)
    g = validate_guest(body)
    gid = new_id("g")
    _ensure_household(w, g["householdId"], g.get("householdName", ""))
    item = {
        "PK": db.pk_of(w["weddingId"]), "SK": f"GUEST#{gid}",
        "entityType": "guest", "guestId": gid, "weddingId": w["weddingId"],
        **g, "createdAt": now(), "updatedAt": now(), "version": 1,
    }
    db.put(item, must_not_exist=True)
    _audit(w["weddingId"], user["username"], "guest.create", gid,
           {"name": g["name"]})
    return created({k: v for k, v in item.items() if k not in ("PK", "SK")})


def _get_guest(wedding_id: str, gid: str) -> dict:
    item = db.get(wedding_id, f"GUEST#{gid}")
    if not item:
        raise ApiError(404, "NOT_FOUND", "Guest not found")
    return item


def update_guest(event, user):
    wid = event["pathParameters"]["weddingId"]
    w = get_wedding(wid)
    auth.require(w, user["username"], "write")
    item = _get_guest(wid, event["pathParameters"]["guestId"])
    body = _body(event)
    if body.get("expectedVersion") != item.get("version"):
        raise ApiError(409, "VERSION_CONFLICT", "Guest changed by another user")
    g = validate_guest(body, existing=item)
    item.update(g)
    item["version"] = item.get("version", 1) + 1
    item["updatedAt"] = now()
    db.put(item, expected_version=body["expectedVersion"])
    _audit(wid, user["username"], "guest.update", item["guestId"])
    return ok({k: v for k, v in item.items() if k not in ("PK", "SK")})


def delete_guest(event, user):
    wid = event["pathParameters"]["weddingId"]
    w = get_wedding(wid)
    auth.require(w, user["username"], "write")
    item = _get_guest(wid, event["pathParameters"]["guestId"])
    db.delete(wid, f"GUEST#{item['guestId']}")
    _audit(wid, user["username"], "guest.delete", item["guestId"],
           {"name": item.get("name")})
    return ok({"deleted": True})


def check_in_guest(event, user):
    """POST /guests/{gid}/checkin — live-event arrival toggle.

    Body {checkIn: true|false} (default true). Uses the same optimistic
    versioning as guest updates so concurrent taps cannot double-apply.
    """
    wid = event["pathParameters"]["weddingId"]
    w = get_wedding(wid)
    auth.require(w, user["username"], "write")
    item = _get_guest(wid, event["pathParameters"]["guestId"])
    body = _body(event)
    check_in = bool(body.get("checkIn", True))
    expected = item.get("version", 1)
    item["checkedInAt"] = now() if check_in else 0
    item["version"] = expected + 1
    item["updatedAt"] = now()
    db.put(item, expected_version=expected)
    _audit(wid, user["username"],
           "guest.checkin" if check_in else "guest.checkout",
           item["guestId"], {"name": item.get("name")})
    _activity(wid, "checkin" if check_in else "checkout",
              f"{item.get('name')} "
              + ("checked in" if check_in else "checked out"))
    return ok({k: v for k, v in item.items() if k not in ("PK", "SK")})


def bulk_import_guests(event, user):
    """CSV import: {csv: "name,household,..."} or {rows: [...]}"""
    w = get_wedding(event["pathParameters"]["weddingId"])
    auth.require(w, user["username"], "write")
    body = _body(event)
    rows = body.get("rows")
    if rows is None:
        csv_text = body.get("csv", "")
        if not csv_text.strip():
            raise ApiError(400, "VALIDATION", "'csv' or 'rows' is required")
        reader = csv.DictReader(io.StringIO(csv_text))
        rows = [{(k or "").strip(): (v or "").strip()
                 for k, v in r.items()} for r in reader]
    if not isinstance(rows, list) or not rows:
        raise ApiError(400, "VALIDATION", "no rows to import")
    if len(rows) > 2000:
        raise ApiError(400, "VALIDATION", "max 2000 rows per import")

    existing, _ = db.query_prefix(w["weddingId"], "GUEST#")
    seen_names = {(g.get("name", "").lower(), g.get("householdId", ""))
                  for g in existing}

    imported, errors = 0, []
    for i, row in enumerate(rows, start=2 if body.get("csv") else 1):
        try:
            g = validate_guest({
                "name": row.get("name") or row.get("Name"),
                "householdId": row.get("householdId")
                or row.get("Household") or "",
                "householdName": row.get("householdName", ""),
                "rsvpStatus": row.get("rsvpStatus", "pending"),
                "ageGroup": row.get("ageGroup", "adult"),
                "wheelchair": str(row.get("wheelchair", "")).lower()
                in ("1", "true", "yes", "y"),
                "vip": str(row.get("vip", "")).lower()
                in ("1", "true", "yes", "y"),
                "dietary": row.get("dietary", ""),
            })
            key = (g["name"].lower(), g["householdId"])
            if key in seen_names:
                errors.append({"row": i, "error": f"Duplicate guest "
                               f"'{g['name']}' in household "
                               f"'{g['householdId'] or '—'}'"})
                continue
            seen_names.add(key)
            gid = new_id("g")
            _ensure_household(w, g["householdId"],
                              g.get("householdName", ""))
            db.put({
                "PK": db.pk_of(w["weddingId"]), "SK": f"GUEST#{gid}",
                "entityType": "guest", "guestId": gid,
                "weddingId": w["weddingId"], **g,
                "createdAt": now(), "updatedAt": now(), "version": 1,
            }, must_not_exist=True)
            imported += 1
        except ApiError as exc:
            errors.append({"row": i, "error": exc.message})
    _audit(w["weddingId"], user["username"], "guest.bulkImport", "guests",
           {"imported": imported, "errors": len(errors)})
    _activity(w["weddingId"], "guests",
              f"CSV import: {imported} guest(s) added"
              + (f", {len(errors)} rejected" if errors else ""))
    return ok({"imported": imported, "errors": errors})


def list_households(event, user):
    w = get_wedding(event["pathParameters"]["weddingId"])
    auth.require(w, user["username"], "read")
    guests, _ = db.query_prefix(w["weddingId"], "GUEST#")
    households, _ = db.query_prefix(w["weddingId"], "HOUSEHOLD#")
    by_id = {}
    for h in households:
        by_id[h["householdId"]] = {**h, "members": []}
    for g in guests:
        hid = g.get("householdId")
        if not hid:
            continue
        entry = by_id.setdefault(hid, {
            "householdId": hid, "name": g.get("householdName", hid),
            "inviteCode": "", "members": []})
        entry["members"].append({
            k: g.get(k) for k in ("guestId", "name", "rsvpStatus",
                                  "ageGroup", "wheelchair", "vip")})
    for h in by_id.values():
        h["memberCount"] = len(h["members"])
        h.pop("PK", None), h.pop("SK", None), h.pop("entityType", None)
    return ok({"households": sorted(by_id.values(),
                                    key=lambda h: h["name"])})


# ---------------------------------------------------------------------------
# tables + constraints
# ---------------------------------------------------------------------------

def list_tables(event, user):
    w = get_wedding(event["pathParameters"]["weddingId"])
    auth.require(w, user["username"], "read")
    tables, _ = db.query_prefix(w["weddingId"], "TABLE#")
    return ok({"tables": [{k: v for k, v in t.items()
                           if k not in ("PK", "SK", "entityType")}
                          for t in tables]})


def create_table(event, user):
    w = get_wedding(event["pathParameters"]["weddingId"])
    auth.require(w, user["username"], "write")
    t = validate_table(_body(event))
    tid = new_id("t")
    item = {
        "PK": db.pk_of(w["weddingId"]), "SK": f"TABLE#{tid}",
        "entityType": "table", "tableId": tid, "weddingId": w["weddingId"],
        **t, "createdAt": now(), "version": 1,
    }
    db.put(item, must_not_exist=True)
    _audit(w["weddingId"], user["username"], "table.create", tid,
           {"name": t["name"]})
    return created({k: v for k, v in item.items() if k not in ("PK", "SK")})


def update_table(event, user):
    wid = event["pathParameters"]["weddingId"]
    w = get_wedding(wid)
    auth.require(w, user["username"], "write")
    tid = event["pathParameters"]["tableId"]
    item = db.get(wid, f"TABLE#{tid}")
    if not item:
        raise ApiError(404, "NOT_FOUND", "Table not found")
    body = _body(event)
    if body.get("expectedVersion") != item.get("version"):
        raise ApiError(409, "VERSION_CONFLICT", "Table changed by another user")
    t = validate_table(body, existing=item)
    item.update(t)
    item["version"] = item.get("version", 1) + 1
    db.put(item, expected_version=body["expectedVersion"])
    _audit(wid, user["username"], "table.update", tid)
    return ok({k: v for k, v in item.items() if k not in ("PK", "SK")})


def delete_table(event, user):
    wid = event["pathParameters"]["weddingId"]
    w = get_wedding(wid)
    auth.require(w, user["username"], "write")
    tid = event["pathParameters"]["tableId"]
    item = db.get(wid, f"TABLE#{tid}")
    if not item:
        raise ApiError(404, "NOT_FOUND", "Table not found")
    db.delete(wid, f"TABLE#{tid}")
    _audit(wid, user["username"], "table.delete", tid,
           {"name": item.get("name")})
    _activity(wid, "venue", f"Table {item.get('name')} removed — "
              "run the optimizer again if a plan used it")
    return ok({"deleted": True})


def list_constraints(event, user):
    w = get_wedding(event["pathParameters"]["weddingId"])
    auth.require(w, user["username"], "read")
    items, _ = db.query_prefix(w["weddingId"], "CONSTRAINT#")
    return ok({"constraints": [{k: v for k, v in c.items()
                                if k not in ("PK", "SK", "entityType")}
                               for c in items]})


def create_constraint(event, user):
    w = get_wedding(event["pathParameters"]["weddingId"])
    auth.require(w, user["username"], "write")
    c = validate_constraint(_body(event))
    # every referenced guest must exist in this wedding
    guests, _ = db.query_prefix(w["weddingId"], "GUEST#")
    known = {g["guestId"] for g in guests}
    unknown = [g for g in c["guests"] if g not in known]
    if unknown:
        raise ApiError(400, "VALIDATION",
                       f"Unknown guest ids: {unknown[:5]}")
    cid = new_id("c")
    item = {
        "PK": db.pk_of(w["weddingId"]), "SK": f"CONSTRAINT#{cid}",
        "entityType": "constraint", "constraintId": cid,
        "weddingId": w["weddingId"], **c, "enabled": True,
        "createdAt": now(),
    }
    db.put(item, must_not_exist=True)
    _audit(w["weddingId"], user["username"], "constraint.create", cid,
           {"type": c["type"]})
    return created({k: v for k, v in item.items() if k not in ("PK", "SK")})


def delete_constraint(event, user):
    wid = event["pathParameters"]["weddingId"]
    w = get_wedding(wid)
    auth.require(w, user["username"], "write")
    cid = event["pathParameters"]["constraintId"]
    item = db.get(wid, f"CONSTRAINT#{cid}")
    if not item:
        raise ApiError(404, "NOT_FOUND", "Constraint not found")
    db.delete(wid, f"CONSTRAINT#{cid}")
    _audit(wid, user["username"], "constraint.delete", cid,
           {"type": item.get("type")})
    return ok({"deleted": True})


# ---------------------------------------------------------------------------
# members, audit, activity
# ---------------------------------------------------------------------------

def list_members(event, user):
    w = get_wedding(event["pathParameters"]["weddingId"])
    auth.require(w, user["username"], "read")
    return ok({"members": w.get("members", []),
               "yourRole": auth.role_for(w, user["username"])})


def add_member(event, user):
    wid = event["pathParameters"]["weddingId"]
    w = get_wedding(wid)
    auth.require(w, user["username"], "manage_members")
    body = _body(event)
    username = (body.get("username") or "").strip().lower()
    role = body.get("role", "viewer")
    if not username or role not in auth.PERMISSIONS["read"]:
        raise ApiError(400, "VALIDATION",
                       "'username' and a valid 'role' are required")
    members = w.get("members", [])
    if any(m["username"] == username for m in members):
        raise ApiError(409, "ALREADY_MEMBER",
                       f"{username} is already a member")
    w["members"] = members + [{"username": username, "role": role,
                               "name": body.get("name", username)}]
    w["version"] = w.get("version", 1) + 1
    w["updatedAt"] = now()
    db.put(w, expected_version=body.get("expectedVersion")
           or w["version"] - 1)
    db.put({
        "PK": f"USER#{username}", "SK": f"WEDDING#{wid}",
        "entityType": "userindex", "weddingId": wid, "role": role,
    }, must_not_exist=False)
    _audit(wid, user["username"], "member.add", username, {"role": role})
    return ok({"members": w["members"]})


# ---------------------------------------------------------------------------
# demo data seeding (one click -> the full 400-guest winter wedding)
# ---------------------------------------------------------------------------

def seed_demo_data(event, user):
    wid = event["pathParameters"]["weddingId"]
    w = get_wedding(wid)
    auth.require(w, user["username"], "write")
    body = _body(event)
    if body.get("confirm") is not True:
        raise ApiError(400, "CONFIRM_REQUIRED",
                       "Send {confirm: true} to seed the demo dataset")
    size = body.get("size", 400)
    if size not in (100, 200, 400, 600, 1000):
        raise ApiError(400, "VALIDATION",
                       "'size' must be one of 100, 200, 400, 600, 1000")
    scene = body.get("scene", "classic")
    if scene not in ("classic", "gulmarg"):
        raise ApiError(400, "VALIDATION", "Unknown wedding scene")
    if any(db.query_prefix(wid, p, limit=1)[0] for p in
           ("GUEST#", "TABLE#", "PLAN#", "CONSTRAINT#")):
        raise ApiError(409, "NOT_EMPTY", "Create a separate wedding for demo data.")
    data = demodata.build_wedding_data(size)
    if scene == "gulmarg":
        # Only the head tables and the heated accessible round have heaters.
        for table in data["tables"]:
            if table["zone"] == "warm" and not table["wheelchairAccessible"]:
                table["zone"] = "neutral"
        w["venueName"] = "Chinar Palace, Gulmarg"
        w["demoScene"] = scene
    w["guestCapacity"] = sum(t["capacity"] for t in data["tables"])
    guests, tables, constraints = data["guests"], data["tables"], \
        data["constraints"]
    # wedding meta update
    w["name"] = w.get("name") or data["wedding"]["name"]
    w["eventDate"] = w.get("eventDate") or data["wedding"]["eventDate"]
    w["venueName"] = w.get("venueName") or data["wedding"]["venueName"]
    w["guestCapacity"] = w.get("guestCapacity") or data["wedding"].get(
        "guestCapacity", 460)
    w["venue"] = data["wedding"]["venue"]
    w["updatedAt"] = now()
    db.put(w)

    puts = []
    hh_ids = set()
    for g in guests:
        valid = validate_guest(g)
        if g["householdId"] and g["householdId"] not in hh_ids:
            hh_ids.add(g["householdId"])
            for item in household_items(wid, g["householdId"],
                                        g.get("householdName", "")):
                item["name"] = g.get("householdName") or item["name"]
                puts.append(item)
        puts.append({
            "PK": db.pk_of(wid), "SK": f"GUEST#{g['guestId']}",
            "entityType": "guest", "guestId": g["guestId"],
            "weddingId": wid, **valid,
            "createdAt": now(), "updatedAt": now(), "version": 1,
        })
    for t in tables:
        valid = validate_table(t)
        puts.append({
            "PK": db.pk_of(wid), "SK": f"TABLE#{t['tableId']}",
            "entityType": "table", "tableId": t["tableId"],
            "weddingId": wid, **valid, "createdAt": now(), "version": 1,
        })
    for c in constraints:
        valid = validate_constraint(c)
        cid = new_id("c")
        puts.append({
            "PK": db.pk_of(wid), "SK": f"CONSTRAINT#{cid}",
            "entityType": "constraint",
            "constraintId": cid, "weddingId": wid, **valid,
            "enabled": True, "createdAt": now(),
        })
    for start in range(0, len(puts), 100):
        db.batch_write(puts=puts[start:start + 100])
    _audit(wid, user["username"], "demo.seed", wid,
           {"guests": len(guests), "tables": len(tables),
            "constraints": len(constraints)})
    _activity(wid, "guests",
              f"Demo dataset loaded: {len(guests)} guests, {len(tables)} "
              f"tables, {len(constraints)} constraints")
    return ok({"seeded": True, "guests": len(guests),
               "households": len(hh_ids), "tables": len(tables),
               "constraints": len(constraints)})


def _body(event) -> dict:
    from util import body_of
    return body_of(event)
