"""Shared utilities: responses, CORS, structured logging, ids, errors."""
from __future__ import annotations

import json
import os
import secrets
import string
import sys
import time
import traceback

LOG_LEVEL = os.environ.get("LOG_LEVEL", "INFO").upper()


def log(level: str, event: str, **fields) -> None:
    """Structured single-line JSON logging (CloudWatch Logs Insights friendly)."""
    if {"DEBUG": 0, "INFO": 1, "WARN": 2, "ERROR": 3}.get(level, 1) >= {
        "DEBUG": 0,
        "INFO": 1,
        "WARN": 2,
        "ERROR": 3,
    }.get(LOG_LEVEL, 1):
        rec = {"ts": round(time.time(), 3), "level": level, "event": event}
        rec.update(fields)
        print(json.dumps(rec, default=str), file=sys.stdout, flush=True)


def new_id(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(6)}"


def new_job_id() -> str:
    return f"job_{int(time.time() * 1000)}_{secrets.token_hex(3)}"


ALPHABET32 = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"  # unambiguous Crockford-ish


def new_invite_code() -> str:
    return "WS-" + "".join(secrets.choice(ALPHABET32) for _ in range(6))


def ok(body: dict, status: int = 200, origin: str = "*") -> dict:
    return _resp(status, body, origin)


def created(body: dict, origin: str = "*") -> dict:
    return _resp(201, body, origin)


def err(status: int, code: str, message: str, origin: str = "*") -> dict:
    return _resp(status, {"error": {"code": code, "message": message}}, origin)


class ApiError(Exception):
    """Raise anywhere in handlers; converted to a JSON error response."""

    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


def _resp(status: int, body: dict, origin: str) -> dict:
    return {
        "statusCode": status,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type,Authorization,Idempotency-Key",
            "Cache-Control": "no-store",
        },
        "body": json.dumps(body, default=str),
    }


def handler_safe(origin_env="ALLOWED_ORIGIN"):
    """Decorator factory: uniform error handling + logging for handlers."""
    import db as dbm

    def decorate(handler):
        def wrapped(event, context):
            origin = os.environ.get(origin_env, "*").strip("'")
            try:
                response = handler(event, context)
                response.setdefault("headers", {})["Access-Control-Allow-Origin"] = origin
                return response
            except ApiError as exc:
                log("WARN", "api_error", code=exc.code, message=exc.message)
                return err(exc.status, exc.code, exc.message, origin)
            except dbm.ConditionFailed:
                return err(409, "VERSION_CONFLICT",
                           "Resource changed by another user. Reload and "
                           "retry.", origin)
            except Exception:
                log("ERROR", "unhandled", trace=traceback.format_exc()[-2000:])
                return err(500, "INTERNAL", "Internal server error", origin)
        return wrapped
    return decorate


def body_of(event: dict) -> dict:
    raw = event.get("body") or "{}"
    if isinstance(raw, (bytes, bytearray)):
        raw = raw.decode("utf-8")
    try:
        data = json.loads(raw or "{}")
    except json.JSONDecodeError:
        raise ApiError(400, "BAD_JSON", "Request body must be valid JSON")
    if not isinstance(data, dict):
        raise ApiError(400, "BAD_BODY", "Request body must be a JSON object")
    return data


def query_params(event: dict) -> dict:
    return {k: v for k, v in (event.get("queryStringParameters") or {}).items()}


def idempotency_key(event: dict) -> str | None:
    headers = event.get("headers") or {}
    for k, v in headers.items():
        if k.lower() == "idempotency-key" and v:
            return v[:128]
    return None
