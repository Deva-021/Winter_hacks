"""Domain constants, validation and entity helpers.

Single source of truth for:
- entity SK conventions (the DynamoDB single-table layout)
- field validation for every write path (same rules locally and in AWS)
- invite codes, RSVP transitions, CSV sanitisation
"""
from __future__ import annotations

import re
import time
from typing import Any

import db
from util import ApiError, new_id, new_invite_code

RSVP_STATUSES = ("pending", "confirmed", "declined")
AGE_GROUPS = ("child", "adult", "elderly")
ZONES = ("warm", "neutral", "draught")
TABLE_SHAPES = ("round", "rect")
CONSTRAINT_TYPES = (
    "together",        # guests must share a table (hard when priority=mandatory)
    "separate",        # guests must never share a table (always hard)
    "nearby",          # prefer adjacent tables (soft)
    "warm_zone",       # prefer warm-zone tables (soft)
    "vip_table",       # prefer VIP/head tables (soft)
    "guardian",        # child should share a table with guardian
    "lock",            # guest is pinned to a table (hard)
)
PRIORITIES = ("mandatory", "high", "medium", "low")
ROLES = ("owner", "planner", "coordinator", "viewer")

NAME_RE = re.compile(r"^[^\n\r\t]{1,80}$")  # any printable, no control chars
WORD_RE = re.compile(r"^[A-Za-z0-9_#-]{1,64}$")

SK = {  # single-table sort-key conventions
    "meta": "META",
    "guest": "GUEST#{gid}",
    "household": "HOUSEHOLD#{hid}",
    "table": "TABLE#{tid}",
    "constraint": "CONSTRAINT#{cid}",
    "plan": "PLAN#{version:06d}",
    "job": "JOB#{jobId}",
    "audit": "AUDIT#{ts}#{rand}",
    "rsvpevent": "RSVPEVT#{key}",
    "activity": "ACTIVITY#{ts}#{rand}",
}


def now() -> int:
    return int(time.time() * 1000)


def audit_item(wedding_id: str, actor: str, action: str, entity: str,
               details: dict | None = None) -> dict:
    ts = now()
    return {
        "PK": f"WEDDING#{wedding_id}", "SK": f"AUDIT#{ts:015d}#{new_id('a')[-6:]}",
        "entityType": "audit", "weddingId": wedding_id, "actor": actor,
        "action": action, "entity": entity,
        "details": details or {}, "ts": ts,
    }


def activity_item(wedding_id: str, kind: str, message: str,
                  data: dict | None = None) -> dict:
    ts = now()
    return {
        "PK": f"WEDDING#{wedding_id}", "SK": f"ACTIVITY#{ts:015d}#{new_id('a')[-6:]}",
        "entityType": "activity", "weddingId": wedding_id, "kind": kind,
        "message": message, "data": data or {}, "ts": ts,
    }


# ---------------------------------------------------------------------------
# validation helpers
# ---------------------------------------------------------------------------

def req_str(body: dict, field: str, *, max_len: int = 200,
            pattern: re.Pattern | None = None) -> str:
    v = body.get(field)
    if not isinstance(v, str) or not v.strip():
        raise ApiError(400, "VALIDATION", f"'{field}' is required")
    v = v.strip()
    if len(v) > max_len:
        raise ApiError(400, "VALIDATION", f"'{field}' too long (max {max_len})")
    if pattern and not pattern.match(v):
        raise ApiError(400, "VALIDATION", f"'{field}' has invalid characters")
    return v


def opt_str(body: dict, field: str, *, default: str | None = None,
            max_len: int = 500, allow_empty: bool = True) -> str | None:
    v = body.get(field, default)
    if v is None:
        return None
    if not isinstance(v, str):
        raise ApiError(400, "VALIDATION", f"'{field}' must be a string")
    if not allow_empty and not v.strip():
        raise ApiError(400, "VALIDATION", f"'{field}' cannot be empty")
    if len(v) > max_len:
        raise ApiError(400, "VALIDATION", f"'{field}' too long (max {max_len})")
    return v


def opt_bool(body: dict, field: str, default: bool = False) -> bool:
    v = body.get(field, default)
    if not isinstance(v, bool):
        raise ApiError(400, "VALIDATION", f"'{field}' must be a boolean")
    return v


def opt_int(body: dict, field: str, *, default: int, lo: int, hi: int) -> int:
    v = body.get(field, default)
    if isinstance(v, bool) or not isinstance(v, int) or not (lo <= v <= hi):
        raise ApiError(400, "VALIDATION",
                       f"'{field}' must be an integer between {lo} and {hi}")
    return v


def opt_choice(body: dict, field: str, choices: tuple, default=None):
    v = body.get(field, default)
    if v not in choices:
        raise ApiError(400, "VALIDATION",
                       f"'{field}' must be one of {list(choices)}")
    return v


def sanitize_csv_cell(value: Any) -> str:
    """CSV formula-injection protection for exports."""
    s = "" if value is None else str(value)
    if s.startswith(("=", "+", "-", "@", "\t", "\r")):
        return "'" + s
    return s


# ---------------------------------------------------------------------------
# entity builders (server-side defaults, never trusted from the client)
# ---------------------------------------------------------------------------

def validate_guest(body: dict, existing: dict | None = None) -> dict:
    src = body if existing is None else {**existing, **{
        k: v for k, v in body.items() if k not in ("guestId", "version")}}
    name = req_str(src, "name", max_len=100)
    rsvp = opt_choice(src, "rsvpStatus", RSVP_STATUSES, "pending")
    age = opt_choice(src, "ageGroup", AGE_GROUPS, "adult")
    guest = {
        "name": name,
        "householdId": opt_str(src, "householdId", default="", max_len=64) or "",
        "householdName": opt_str(src, "householdName", default="",
                                 max_len=100) or "",
        "rsvpStatus": rsvp,
        "ageGroup": age,
        "wheelchair": opt_bool(src, "wheelchair"),
        "vip": opt_bool(src, "vip"),
        "dietary": opt_str(src, "dietary", default="", max_len=120) or "",
        "language": opt_str(src, "language", default="", max_len=40) or "",
        "notes": opt_str(src, "notes", default="", max_len=500) or "",
        "plusOneOf": opt_str(src, "plusOneOf", default="", max_len=64) or "",
        "checkedInAt": opt_int(src, "checkedInAt", default=0, lo=0, hi=10**13),
    }
    return guest


def validate_table(body: dict, existing: dict | None = None) -> dict:
    src = body if existing is None else {**existing, **{
        k: v for k, v in body.items() if k not in ("tableId", "version")}}
    return {
        "name": req_str(src, "name", max_len=60),
        "shape": opt_choice(src, "shape", TABLE_SHAPES, "round"),
        "capacity": opt_int(src, "capacity", default=10, lo=1, hi=24),
        "x": opt_int(src, "x", default=0, lo=0, hi=5000),
        "y": opt_int(src, "y", default=0, lo=0, hi=5000),
        "zone": opt_choice(src, "zone", ZONES, "neutral"),
        "wheelchairAccessible": opt_bool(src, "wheelchairAccessible"),
        "locked": opt_bool(src, "locked"),
        "vipEligible": opt_bool(src, "vipEligible"),
    }


def validate_constraint(body: dict) -> dict:
    ctype = opt_choice(body, "type", CONSTRAINT_TYPES)
    guests = body.get("guests")
    if not isinstance(guests, list) or not all(
            isinstance(g, str) and g for g in guests):
        raise ApiError(400, "VALIDATION", "'guests' must be a list of guest ids")
    if ctype in ("together", "separate", "nearby", "warm_zone", "vip_table"):
        if len(guests) < 2:
            raise ApiError(400, "VALIDATION",
                           f"'{ctype}' needs at least 2 guests")
        if len(guests) > 12:
            raise ApiError(400, "VALIDATION", "constraint group too large (max 12)")
    if ctype == "guardian":
        if len(guests) != 2:
            raise ApiError(400, "VALIDATION",
                           "'guardian' takes exactly [guardianId, childId]")
    if ctype == "lock":
        params = body.get("params")
        if not isinstance(params, dict) or not params.get("tableId"):
            raise ApiError(400, "VALIDATION",
                           "'lock' requires params.tableId")
    return {
        "type": ctype,
        "priority": opt_choice(body, "priority", PRIORITIES, "medium"),
        "guests": guests,
        "params": body.get("params") if isinstance(body.get("params"), dict) else {},
    }


def household_items(wedding_id: str, household_id: str,
                   name: str) -> list[dict]:
    """Household entity + its invite-code lookup item (2 items)."""
    code = new_invite_code()
    hh = {
        "PK": f"WEDDING#{wedding_id}", "SK": f"HOUSEHOLD#{household_id}",
        "entityType": "household", "weddingId": wedding_id,
        "householdId": household_id, "name": name,
        "inviteCode": code, "ts": now(),
    }
    invite = {
        "PK": f"INVITE#{code}", "SK": "HOUSEHOLD", "entityType": "invite",
        "weddingId": wedding_id, "householdId": household_id, "code": code,
    }
    return [hh, invite]


def regenerate_invite(wedding_id: str, household_id: str,
                      current: dict) -> str:
    """New invite code for a household: rewrite both items."""
    code = new_invite_code()
    current["inviteCode"] = code
    db.put(current)
    db.put({
        "PK": f"INVITE#{code}", "SK": "HOUSEHOLD", "entityType": "invite",
        "weddingId": wedding_id, "householdId": household_id, "code": code,
    })
    return code
