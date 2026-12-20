"""ApiLambda — private API router (behind the Cognito authorizer).

One function, one route table, per-request auth context. Grouping all
authenticated CRUD in a single Lambda (instead of dozens of tiny ones)
keeps cold starts and the state machine simple; the heavy solver runs in
its own WorkflowLambda under Step Functions.
"""
from __future__ import annotations

import re

import api_handlers as api
import auth
import plans_jobs as pj
from util import handler_safe, log, ok


def _routes():
    return [
        ("POST", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/briefing$", pj.briefing),
        ("GET", r"^/api/v1/weddings$", api.list_weddings),
        ("POST", r"^/api/v1/weddings$", api.create_wedding),
        ("GET", r"^/api/v1/weddings/(?P<weddingId>[^/]+)$",
         api.get_wedding_detail),
        ("PATCH", r"^/api/v1/weddings/(?P<weddingId>[^/]+)$",
         api.update_wedding),
        ("DELETE", r"^/api/v1/weddings/(?P<weddingId>[^/]+)$",
         api.delete_wedding),
        ("GET", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/guests$",
         api.list_guests),
        ("POST", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/guests$",
         api.create_guest),
        ("POST", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/guests/bulk$",
         api.bulk_import_guests),
        ("POST",
         r"^/api/v1/weddings/(?P<weddingId>[^/]+)/guests/(?P<guestId>[^/]+)/checkin$",
         api.check_in_guest),
        ("PATCH",
         r"^/api/v1/weddings/(?P<weddingId>[^/]+)/guests/(?P<guestId>[^/]+)$",
         api.update_guest),
        ("DELETE",
         r"^/api/v1/weddings/(?P<weddingId>[^/]+)/guests/(?P<guestId>[^/]+)$",
         api.delete_guest),
        ("GET", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/households$",
         api.list_households),
        ("GET", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/tables$",
         api.list_tables),
        ("POST", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/tables$",
         api.create_table),
        ("PATCH",
         r"^/api/v1/weddings/(?P<weddingId>[^/]+)/tables/(?P<tableId>[^/]+)$",
         api.update_table),
        ("DELETE",
         r"^/api/v1/weddings/(?P<weddingId>[^/]+)/tables/(?P<tableId>[^/]+)$",
         api.delete_table),
        ("GET", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/constraints$",
         api.list_constraints),
        ("POST", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/constraints$",
         api.create_constraint),
        ("DELETE",
         r"^/api/v1/weddings/(?P<weddingId>[^/]+)/constraints/"
         r"(?P<constraintId>[^/]+)$", api.delete_constraint),
        ("GET", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/members$",
         api.list_members),
        ("POST", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/members$",
         api.add_member),
        ("POST", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/demo-data$",
         api.seed_demo_data),
        ("GET", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/plans$",
         pj.list_plans),
        ("GET",
         r"^/api/v1/weddings/(?P<weddingId>[^/]+)/plans/(?P<version>\d+)$",
         pj.get_plan),
        ("PATCH",
         r"^/api/v1/weddings/(?P<weddingId>[^/]+)/plans/(?P<version>\d+)"
         r"/assignments$", pj.manual_edit),
        ("POST",
         r"^/api/v1/weddings/(?P<weddingId>[^/]+)/plans/(?P<version>\d+)"
         r"/approve$", pj.approve_plan),
        ("POST", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/optimization/jobs$",
         pj.submit_job),
        ("GET", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/optimization/jobs$",
         pj.list_jobs),
        ("GET",
         r"^/api/v1/weddings/(?P<weddingId>[^/]+)/optimization/jobs/"
         r"(?P<jobId>[^/]+)$", pj.get_job),
        ("GET", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/analytics$",
         pj.analytics),
        ("GET", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/audit$",
         pj.audit_log),
        ("GET", r"^/api/v1/weddings/(?P<weddingId>[^/]+)/activity$",
         pj.activity_feed),
        ("GET",
         r"^/api/v1/weddings/(?P<weddingId>[^/]+)/exports/(?P<kind>[^/]+)$",
         pj.export),
    ]


@handler_safe()
def lambda_handler(event, context):
    method = event.get("httpMethod", "GET")
    path = (event.get("path") or "/").split("?")[0].rstrip("/")
    if method == "OPTIONS":
        return ok({"ok": True})
    user = auth.caller(event)  # raises 401 without Cognito claims
    for m, pattern, fn in _routes():
        if m != method:
            continue
        match = re.match(pattern, path)
        if not match:
            continue
        params = {**(event.get("pathParameters") or {}),
                  **match.groupdict()}
        event["pathParameters"] = params
        log("INFO", "api_request", method=method, path=path,
            user=user["username"], mode=user["mode"],
            correlation=(event.get("requestContext") or {})
            .get("requestId"))
        return fn(event, user)
    from util import err
    return err(404, "NO_ROUTE", f"No handler for {method} {path}")
