"""RsvpLambda — public API router (invite-code protected, throttled).

No Cognito: guests open their invitation link and respond. Abuse control:
per-method throttling on the API Gateway method + idempotency keys +
input validation. No private wedding data is exposed beyond the invited
household's own members.
"""
from __future__ import annotations

import re

import rsvp_handlers
from util import err, handler_safe, log, ok


@handler_safe()
def lambda_handler(event, context):
    method = event.get("httpMethod", "GET")
    path = (event.get("path") or "/").rstrip("/")
    if method == "OPTIONS":
        return ok({"ok": True})
    match = re.match(r"^/api/v1/public/rsvp/(?P<code>[^/]+)$", path)
    if not match:
        return err(404, "NO_ROUTE", f"No handler for {method} {path}")
    event["pathParameters"] = {**(event.get("pathParameters") or {}),
                               **match.groupdict()}
    log("INFO", "rsvp_request", method=method, path=path,
        correlation=(event.get("requestContext") or {}).get("requestId"))
    if method == "GET":
        return rsvp_handlers.get_rsvp(event)
    if method == "POST":
        return rsvp_handlers.submit_rsvp(event)
    return err(405, "METHOD", f"{method} not supported")
