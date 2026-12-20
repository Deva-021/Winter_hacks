"""End-to-end backend integration tests (local mode — no AWS required).

Drives the REAL router + handlers + local workflow runner + JSON store:
create wedding -> seed 400-guest demo -> optimize -> approve -> public
RSVP (late +3 Chopras) -> re-optimize (stability) -> manual edit ->
exports -> analytics -> RBAC -> idempotency -> edge cases.
"""
from __future__ import annotations

import json
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import api_handler  # noqa: E402
import db  # noqa: E402
import rsvp_handler  # noqa: E402

DEV_CLAIMS = {"cognito:username": "local-dev-planner",
              "name": "Local Dev Planner", "email": "dev@warmseat.local"}


_STORE_KEYS = ("WARMSEAT_STORE", "WARMSEAT_LOCAL_STORE",
               "WARMSEAT_LOCAL_EXPORTS")


@pytest.fixture(scope="module", autouse=True)
def fresh_store(tmp_path_factory):
    """One JSON store for this test module (shared by all its tests)."""
    tmp = tmp_path_factory.mktemp("store")
    old = {k: os.environ.get(k) for k in _STORE_KEYS}
    os.environ["WARMSEAT_STORE"] = "local"
    os.environ["WARMSEAT_LOCAL_STORE"] = str(tmp / "state.json")
    os.environ["WARMSEAT_LOCAL_EXPORTS"] = str(tmp / "exports")
    db._TABLE_SINGLETON = None
    yield
    db._TABLE_SINGLETON = None
    for k, v in old.items():
        if v is None:
            os.environ.pop(k, None)
        else:
            os.environ[k] = v


def api(method, path, body=None, headers=None, user="local-dev-planner"):
    path, _, query = path.partition("?")
    qs = None
    if query:
        qs = {}
        for part in query.split("&"):
            if "=" in part:
                k, v = part.split("=", 1)
                qs[k] = v
            elif part:
                qs[part] = "true"
    event = {
        "httpMethod": method, "path": path,
        "headers": {**(headers or {})},
        "queryStringParameters": qs,
        "body": json.dumps(body) if body is not None else None,
        "requestContext": {
            "requestId": "test-req",
            "authorizer": {"localDev": True, "claims": {
                "cognito:username": user, "name": user, "email": user}},
        },
    }
    resp = api_handler.lambda_handler(event, None)
    return resp["statusCode"], json.loads(resp["body"])


def rsvp(method, code, body=None):
    event = {"httpMethod": method, "path": f"/api/v1/public/rsvp/{code}",
             "headers": {}, "queryStringParameters": None,
             "body": json.dumps(body) if body is not None else None,
             "requestContext": {"requestId": "test-rsvp",
                                "authorizer": {}}}
    resp = rsvp_handler.lambda_handler(event, None)
    return resp["statusCode"], json.loads(resp["body"])


@pytest.fixture
def demo_wedding():
    """One 400-guest demo wedding used by the scenario tests."""
    status, body = api("POST", "/api/v1/weddings",
                      {"name": "Integration Winter Wedding",
                       "eventDate": "2026-12-28"})
    assert status == 201, body
    wid = body["weddingId"]
    status, body = api("POST", f"/api/v1/weddings/{wid}/demo-data",
                      {"confirm": True})
    assert status == 200, body
    assert body["guests"] >= 410  # 400 confirmed + pending/declined extras
    assert body["tables"] == 48
    return wid


def test_large_scale_demo_sizes():
    """The demo seeder scales: 1000 guests seeded + solved end to end."""
    status, w = api("POST", "/api/v1/weddings", {"name": "Mega Wedding"})
    wid = w["weddingId"]
    status, body = api("POST", f"/api/v1/weddings/{wid}/demo-data",
                      {"confirm": True, "size": 1000})
    assert status == 200, body
    assert body["guests"] >= 1000
    assert body["tables"] == 120  # 48 + 72 second-hall tables
    # invalid size rejected
    status, body = api("POST", f"/api/v1/weddings/{wid}/demo-data",
                      {"confirm": True, "size": 999})
    assert status == 400
    # the 1000-guest instance solves end to end through the workflow
    status, body = api("POST", f"/api/v1/weddings/{wid}/optimization/jobs",
                       {"timeLimitSec": 20})
    assert status == 200, body
    assert body["status"] == "SUCCEEDED"
    assert body["result"]["status"] == "FEASIBLE"
    assert body["result"]["metrics"]["guests"] == 1000
    assert body["result"]["metrics"]["runtimeMs"] < 30_000


# ---------------------------------------------------------------- scenario
def test_full_scenario(demo_wedding):
    wid = demo_wedding

    # --- guests & households ---
    status, body = api("GET", f"/api/v1/weddings/{wid}/guests?status=confirmed")
    assert status == 200 and body["total"] == 400
    status, body = api("GET", f"/api/v1/weddings/{wid}/households")
    assert status == 200 and len(body["households"]) > 70
    chopra = next(h for h in body["households"]
                  if h["householdId"] == "hh_chopra")
    assert chopra["inviteCode"].startswith("WS-")
    assert sum(1 for m in chopra["members"]
               if m["rsvpStatus"] == "confirmed") == 1

    # --- live-ops check-in toggle (arrival tracking) ---
    gid = chopra["members"][0]["guestId"]
    status, g = api("POST", f"/api/v1/weddings/{wid}/guests/{gid}/checkin",
                   {"checkIn": True})
    assert status == 200 and g["checkedInAt"] > 0
    status, g = api("POST", f"/api/v1/weddings/{wid}/guests/{gid}/checkin",
                    {"checkIn": False})
    assert status == 200 and g["checkedInAt"] == 0
    # the activity feed records the arrival
    status, feed = api("GET", f"/api/v1/weddings/{wid}/activity")
    assert status == 200 and any("checked in" in e.get("message", "")
                                 for e in feed["activity"])

    # --- constraints include the separated uncles ---
    status, body = api("GET", f"/api/v1/weddings/{wid}/constraints")
    assert status == 200
    types = {c["type"] for c in body["constraints"]}
    assert {"separate", "together", "guardian", "vip_table", "nearby"} <= types

    # --- run the optimizer (local workflow: same steps as Step Functions)
    status, body = api("POST", f"/api/v1/weddings/{wid}/optimization/jobs",
                      {"timeLimitSec": 8})
    assert status == 200, body
    assert body["status"] == "SUCCEEDED"
    assert body["result"]["status"] == "FEASIBLE"
    assert body["result"]["planVersion"] == 1
    assert body["result"]["metrics"]["guests"] == 400

    # --- plan v1: draft until approved ---
    status, p1 = api("GET", f"/api/v1/weddings/{wid}/plans/1")
    assert status == 200
    assert p1["status"] == "draft" and len(p1["assignments"]) == 400
    assert len(p1["explanations"]) == 400

    # --- approve (owner) ---
    status, body = api("POST", f"/api/v1/weddings/{wid}/plans/1/approve")
    assert status == 200 and body["status"] == "approved"

    # --- the Chopras confirm 3 extra seats via the PUBLIC RSVP page -----
    members = [m for m in chopra["members"]]
    attending = {m["guestId"]: True for m in members}
    status, body = rsvp("POST", chopra["inviteCode"], {
        "attending": attending, "plusOnes": 0,
        "idempotencyKey": "chopra-late-1"})
    assert status == 200, body
    assert body["attending"] == 4
    assert body["needsReplan"] is True  # plan covers 400, now 403

    # idempotent replay: same key -> same result, no duplicate
    status2, body2 = rsvp("POST", chopra["inviteCode"], {
        "attending": attending, "idempotencyKey": "chopra-late-1"})
    assert status2 == 200 and body2["idempotentReplay"] is True

    # --- re-optimize: stability-aware (must minimise movement) ----------
    status, reopt1 = api("POST",
                         f"/api/v1/weddings/{wid}/optimization/jobs",
                         {"timeLimitSec": 8},
                         headers={"Idempotency-Key": "reopt-1"})
    assert status == 200
    assert reopt1["result"]["status"] == "FEASIBLE"
    v2 = reopt1["result"]["planVersion"]
    moved = reopt1["result"]["movedFromPrevious"]
    assert moved <= 40, f"{moved} guests moved — stability broken"

    # idempotent job submission: same key -> same job replayed
    status, replay = api("POST",
                         f"/api/v1/weddings/{wid}/optimization/jobs",
                         {"timeLimitSec": 8},
                         headers={"Idempotency-Key": "reopt-1"})
    assert status == 200 and replay["jobId"] == reopt1["jobId"]

    # --- plan v2 covers 403 guests ---
    status, p2 = api("GET", f"/api/v1/weddings/{wid}/plans/{v2}")
    assert status == 200 and len(p2["assignments"]) == 403
    assert p2["comparison"]["moved"] == 0
    assert p2["comparison"]["added"] == 3
    assert p2["comparison"]["previousVersion"] == 1

    # --- manual edit: invalid (incomplete) is rejected --------------------
    status, guests = api("GET",
                         f"/api/v1/weddings/{wid}/guests?status=confirmed&limit=1000")
    two = {g["guestId"]: "tbl_r01"
           for g in guests["guests"][:2]}  # only 2 of 403 seated
    status, body = api("PATCH",
                       f"/api/v1/weddings/{wid}/plans/{v2}/assignments",
                       {"assignments": two})
    assert status == 422

    # --- manual edit: valid swap saved as a new draft --------------------
    status, cons = api("GET", f"/api/v1/weddings/{wid}/constraints")
    # guests that CANNOT be moved (mandatory together groups / locks)
    pinned = set()
    for c in cons["constraints"]:
        if (c["type"] == "together" and c["priority"] == "mandatory") or \
                c["type"] == "lock":
            pinned.update(c["guests"])
    status, tables = api("GET", f"/api/v1/weddings/{wid}/tables")
    by_table = {}
    for gid, tid in p2["assignments"].items():
        by_table.setdefault(tid, []).append(gid)
    # Check accessibility explicitly, then select a genuinely movable guest.
    wheelchair = {g["guestId"] for g in guests["guests"] if g["wheelchair"]}
    inaccessible = next(t for t in tables["tables"] if not t["wheelchairAccessible"])
    invalid = {**p2["assignments"], sorted(wheelchair)[0]: inaccessible["tableId"]}
    status, error = api("PATCH", f"/api/v1/weddings/{wid}/plans/{v2}/assignments",
                        {"assignments": invalid})
    assert status == 422
    assert any(v["type"] == "accessibility" for v in error["error"]["violations"])
    pinned.update(wheelchair)
    for c in cons["constraints"]:
        if c["type"] == "separate":
            pinned.update(c["guests"])
    mover, donor = None, None
    for tid, members in by_table.items():
        free_member = next((g for g in members if g not in pinned), None)
        if free_member:
            mover, donor = free_member, tid
            break
    assert mover, "expected at least one movable guest"
    target = next(t for t in tables["tables"]
                  if t["tableId"] != donor and
                  len(by_table.get(t["tableId"], [])) < t["capacity"])
    assign = dict(p2["assignments"])
    assign[mover] = target["tableId"]
    status, body = api("PATCH",
                       f"/api/v1/weddings/{wid}/plans/{v2}/assignments",
                       {"assignments": assign})
    assert status == 200, body
    assert body["status"] == "draft" and body["origin"] == "manual-edit"

    # --- exports ---------------------------------------------------------
    for kind in ("guest-assignments-csv", "table-lists-csv",
                 "accessibility-csv", "planner-report-pdf",
                 "venue-layout-json"):
        status, body = api("GET", f"/api/v1/weddings/{wid}/exports/{kind}")
        assert status == 200, (kind, body)
        assert body["storage"] == "local" and body["sizeBytes"] > 0
    # CSV formula-injection protection
    status, body = api("GET",
                       f"/api/v1/weddings/{wid}/exports/guest-assignments-csv")
    path = body["url"]
    export_dir = os.environ["WARMSEAT_LOCAL_EXPORTS"]
    fname = os.path.basename(path)
    with open(os.path.join(export_dir, fname), encoding="utf-8") as fh:
        for row in fh:
            cells = row.rstrip("\n").split(",")
            for cell in cells:
                if cell:
                    assert not cell.startswith("="), \
                        f"formula-injection cell: {cell}"

    # --- analytics reflect real data -------------------------------------
    status, body = api("GET", f"/api/v1/weddings/{wid}/analytics")
    assert status == 200
    assert body["attendance"]["confirmed"] == 403
    assert body["seating"]["seated"] == 403
    assert body["comfort"]["wheelchairSeatedAccessible"] == \
        body["comfort"]["wheelchairTotal"]
    assert len(body["history"]) >= 2
    # RSVP timeline: the Chopra response must appear as a real event
    assert any(t["household"] == "hh_chopra" for t in body["rsvpTimeline"])

    # --- audit + activity feeds exist ------------------------------------
    status, body = api("GET", f"/api/v1/weddings/{wid}/audit")
    assert status == 200 and len(body["events"]) >= 5
    status, body = api("GET", f"/api/v1/weddings/{wid}/activity")
    assert status == 200 and any(a["kind"] == "rsvp"
                                 for a in body["activity"])


# ---------------------------------------------------------------- RBAC etc.
def test_rbac_and_concurrency():
    status, w = api("POST", "/api/v1/weddings", {"name": "RBAC"})
    wid = w["weddingId"]
    # add a viewer + a planner
    status, body = api("POST", f"/api/v1/weddings/{wid}/members",
                       {"username": "aunt-maya", "role": "viewer"})
    assert status == 200
    status, body = api("POST", f"/api/v1/weddings/{wid}/members",
                       {"username": "cousin-dev", "role": "coordinator"})
    assert status == 200

    # viewer cannot write
    status, body = api("POST", f"/api/v1/weddings/{wid}/guests",
                       {"name": "Test Guest"}, user="aunt-maya")
    assert status == 403
    # viewer CAN read
    status, body = api("GET", f"/api/v1/weddings/{wid}/guests",
                      user="aunt-maya")
    assert status == 200
    # non-member is fully isolated (tenant isolation)
    status, body = api("GET", f"/api/v1/weddings/{wid}/guests",
                       user="stranger")
    assert status == 403

    # optimistic concurrency: stale version rejected
    status, g = api("POST", f"/api/v1/weddings/{wid}/guests",
                    {"name": "Versioned Guest", "householdId": "hh_v"})
    assert status == 201
    gid = g["guestId"]
    status, body = api("PATCH", f"/api/v1/weddings/{wid}/guests/{gid}",
                       {"name": "Rename 1", "expectedVersion": 1})
    assert status == 200 and body["version"] == 2
    status, body = api("PATCH", f"/api/v1/weddings/{wid}/guests/{gid}",
                       {"name": "Stale Write", "expectedVersion": 1})
    assert status == 409

    # wedding listing is per-user
    status, body = api("GET", "/api/v1/weddings", user="aunt-maya")
    assert status == 200
    assert any(x["weddingId"] == wid for x in body["weddings"])
    status, body = api("GET", "/api/v1/weddings", user="stranger")
    assert all(x["weddingId"] != wid for x in body["weddings"])


def test_oversubscribed_after_table_removal():
    status, w = api("POST", "/api/v1/weddings", {"name": "Too Small"})
    wid = w["weddingId"]
    api("POST", f"/api/v1/weddings/{wid}/demo-data", {"confirm": True})
    # remove 20 tables -> fewer seats than the 400 confirmed guests
    status, tables = api("GET", f"/api/v1/weddings/{wid}/tables")
    for t in tables["tables"][:20]:
        api("DELETE", f"/api/v1/weddings/{wid}/tables/{t['tableId']}")
    status, body = api("POST", f"/api/v1/weddings/{wid}/optimization/jobs",
                       {"timeLimitSec": 5})
    assert status == 200
    assert body["status"] == "SUCCEEDED"  # workflow ran...
    assert body["result"]["status"] in ("OVERSUBSCRIBED", "INFEASIBLE")
    assert body["result"]["violations"]  # ...and reported the problem
    # no plan was created for an infeasible result
    status, plans = api("GET", f"/api/v1/weddings/{wid}/plans")
    assert status == 200 and plans["plans"] == []


def test_wheelchair_infeasibility_reported():
    status, w = api("POST", "/api/v1/weddings", {"name": "No Access"})
    wid = w["weddingId"]
    for i in range(4):
        api("POST", f"/api/v1/weddings/{wid}/tables",
            {"name": f"T{i + 1}", "capacity": 8, "zone": "neutral"})
    ids = []
    for i in range(3):  # 3 wheelchair guests, ZERO accessible tables
        status, g = api("POST", f"/api/v1/weddings/{wid}/guests",
                        {"name": f"Wheel Guest {i}", "wheelchair": True,
                         "rsvpStatus": "confirmed"})
        ids.append(g["guestId"])
    status, body = api("POST", f"/api/v1/weddings/{wid}/optimization/jobs",
                      {"timeLimitSec": 5})
    assert status == 200
    assert body["result"]["status"] == "INFEASIBLE"
    assert any(v["type"] == "accessibility_capacity"
               for v in body["result"]["violations"])


def test_public_rsvp_validation_and_plus_ones():
    status, w = api("POST", "/api/v1/weddings", {"name": "RSVP Flow"})
    wid = w["weddingId"]
    status, g1 = api("POST", f"/api/v1/weddings/{wid}/guests",
                     {"name": "Meera Iyer", "householdId": "hh_iyer",
                      "rsvpStatus": "pending"})
    status, g2 = api("POST", f"/api/v1/weddings/{wid}/guests",
                     {"name": "Vikram Iyer", "householdId": "hh_iyer",
                      "rsvpStatus": "pending"})
    status, hh = api("GET", f"/api/v1/weddings/{wid}/households")
    code = next(h for h in hh["households"]
                if h["householdId"] == "hh_iyer")["inviteCode"]

    # bad code
    status, body = rsvp("GET", "WS-XXXXXX")
    assert status == 404
    # read household
    status, body = rsvp("GET", code)
    assert status == 200 and len(body["members"]) == 2
    assert body["wedding"]["name"] == "RSVP Flow"
    # submit with a foreign guest id -> rejected (household isolation)
    status, body = rsvp("POST", code,
                        {"attending": {"g_foreign": True}})
    assert status == 400
    # valid submit with one plus-one
    status, body = rsvp("POST", code, {
        "attending": {g1["guestId"]: True, g2["guestId"]: True},
        "plusOnes": 1, "idempotencyKey": "iyer-1"})
    assert status == 200 and body["attending"] == 3
    # the plus-one became a real guest who needs a seat
    status, body = api("GET",
                       f"/api/v1/weddings/{wid}/guests?status=confirmed")
    assert body["total"] == 3
    # invalid plus-ones count
    status, body = rsvp("POST", code,
                       {"attending": {g1["guestId"]: True}, "plusOnes": 9})
    assert status == 400


def test_briefing_survives_model_outage(demo_wedding, monkeypatch):
    from types import SimpleNamespace
    def unavailable(*args, **kwargs):
        raise RuntimeError("unavailable")
    monkeypatch.setenv("BRIEFING_MODEL_ID", "test-model")
    monkeypatch.setitem(sys.modules, "boto3", SimpleNamespace(client=unavailable))
    path = f"/api/v1/weddings/{demo_wedding}/briefing"
    status, report = api("POST", path)
    assert status == 200 and report["source"] == "Planner counts"
    assert report["counts"]["confirmed"] >= 400
    assert api("POST", path, user="outsider")[0] == 403


def test_draft_approval_rechecks_current_rsvps(demo_wedding):
    base = f"/api/v1/weddings/{demo_wedding}"
    status, job = api("POST", base + "/optimization/jobs", {"timeLimitSec": 3})
    assert status == 200
    version = job["result"]["planVersion"]
    _, groups = api("GET", base + "/households")
    family = next(h for h in groups["households"] if h["householdId"] == "hh_chopra")
    status, _ = rsvp("POST", family["inviteCode"], {
        "attending": {m["guestId"]: True for m in family["members"]}, "idempotencyKey": "late-test"})
    assert status == 200
    status, body = api("POST", f"{base}/plans/{version}/approve")
    assert status == 422
    assert any(v["type"] == "unassigned" for v in body["error"]["violations"])
    assert api("GET", f"{base}/plans/{version}")[1]["status"] == "draft"


def test_plus_one_after_approval_and_full_decline(demo_wedding):
    base = f"/api/v1/weddings/{demo_wedding}"
    _, job = api("POST", base + "/optimization/jobs", {"timeLimitSec": 3})
    plan = base + "/plans/" + str(job["result"]["planVersion"])
    assert api("POST", plan + "/approve")[0] == 200
    groups = api("GET", base + "/households")[1]["households"]
    family = next(h for h in groups if h["householdId"] == "hh_chopra")
    code = family["inviteCode"]
    data = {"attending": {m["guestId"]: m["rsvpStatus"] == "confirmed"
                          for m in family["members"]},
            "plusOnes": 1, "idempotencyKey": "plus-after-approval"}
    status, result = rsvp("POST", code, data)
    assert status == 200 and result["needsReplan"] and result["attending"] == 2
    assert rsvp("POST", code, data)[1]["idempotentReplay"]
    members = rsvp("GET", code)[1]["members"]
    assert len(members) == len(family["members"]) + 1
    status, result = rsvp("POST", code, {"attending": {m["guestId"]: False for m in members}})
    assert status == 200 and result["attending"] == 0 and result["needsReplan"]
    assert api("GET", plan)[1]["status"] == "approved"
