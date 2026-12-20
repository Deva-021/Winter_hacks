#!/usr/bin/env python3
"""WarmSeatAI local development server (NO AWS required).

Runs the REAL backend — the exact Lambda handler modules — over the
JSON-file local store instead of DynamoDB, and the local workflow runner
instead of Step Functions. Every response includes "x-warmseat-mode: local"
so local success is never confused with an AWS deployment.

Start:      python3 scripts/local_server.py            (port 8088)
Frontend:   cd frontend && npm run dev                (proxies /api/v1/*)

Endpoints:  http://127.0.0.1:8088/api/v1/...
Health:     http://127.0.0.1:8088/health
Exports:    http://127.0.0.1:8088/local-exports/<file>
"""
from __future__ import annotations

import json
import os
import re
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "backend", "src"))
os.environ.setdefault("WARMSEAT_STORE", "local")
os.environ.setdefault("WARMSEAT_LOCAL_STORE",
                      os.path.join(ROOT, "backend", ".local", "state.json"))
os.environ.setdefault("WARMSEAT_LOCAL_EXPORTS",
                      os.path.join(ROOT, "backend", ".local", "exports"))

import api_handler  # noqa: E402
import rsvp_handler  # noqa: E402
from util import log  # noqa: E402

DEV_USER = "local-dev-planner"
LOCK = threading.Lock()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    # ---------------- helpers -------------------------------------------
    def _send(self, status: int, body: bytes, ctype: str,
              mode_local: bool = False) -> None:
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods",
                         "GET,POST,PATCH,DELETE,OPTIONS")
        self.send_header("Access-Control-Allow-Headers",
                         "Content-Type,Authorization,Idempotency-Key")
        if mode_local:
            self.send_header("x-warmseat-mode", "local")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _lambda_event(self, body: bytes) -> dict:
        return {
            "httpMethod": self.command,
            "path": self.path.split("?")[0],
            "headers": {k.lower(): v for k, v in self.headers.items()},
            "queryStringParameters": self._query(),
            "body": body.decode("utf-8") if body else None,
            "requestContext": {
                "requestId": f"local-{id(self):x}",
                # local dev identity — ONLY exists in this server; the
                # deployed APIs always require real Cognito claims
                "authorizer": {"localDev": True,
                               "claims": {"cognito:username": DEV_USER,
                                          "name": "Local Dev Planner",
                                          "email": "dev@warmseat.local"}},
            },
        }

    def _query(self) -> dict:
        if "?" not in self.path:
            return {}
        out = {}
        for part in self.path.split("?", 1)[1].split("&"):
            if "=" in part:
                k, v = part.split("=", 1)
                out[k] = v
        return out

    # ---------------- routing -------------------------------------------
    def _dispatch(self, body: bytes) -> None:
        path = self.path.split("?")[0]
        if path == "/health":
            payload = json.dumps({
                "ok": True, "mode": "local",
                "service": "warmseat-local", "store": "json-file"}).encode()
            self._send(200, payload, "application/json", mode_local=True)
            return
        m = re.match(r"^/local-exports/(.+)$", path)
        if m:
            self._serve_export(m.group(1))
            return
        if not path.startswith("/api/v1"):
            self._send(404, b'{"error": "not found"}', "application/json")
            return
        event = self._lambda_event(body)
        try:
            with LOCK:  # single JSON store — serialize requests
                if path.startswith("/api/v1/public/"):
                    resp = rsvp_handler.lambda_handler(event, None)
                else:
                    resp = api_handler.lambda_handler(event, None)
        except Exception as exc:  # pragma: no cover — handler_safe covers
            log("ERROR", "local_server_crash", error=str(exc))
            resp = {"statusCode": 500, "headers": {}, "body":
                    json.dumps({"error": {"code": "CRASH",
                                          "message": str(exc)}})}
        status = resp.get("statusCode", 200)
        headers = resp.get("headers") or {}
        body_out = resp.get("body") or "{}"
        if isinstance(body_out, (dict, list)):
            body_out = json.dumps(body_out)
        self.send_response(status)
        for k, v in headers.items():
            self.send_header(k, v)
        self.send_header("x-warmseat-mode", "local")
        self.send_header("Content-Length", str(len(body_out.encode())))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body_out.encode())

    def _serve_export(self, name: str) -> None:
        safe = os.path.basename(name)  # no traversal
        base = os.environ["WARMSEAT_LOCAL_EXPORTS"]
        full = os.path.join(base, safe)
        if not os.path.exists(full):
            self._send(404, b"not found", "text/plain")
            return
        with open(full, "rb") as fh:
            data = fh.read()
        ctype = ("application/pdf" if safe.endswith(".pdf")
                 else "text/csv" if safe.endswith(".csv")
                 else "application/json")
        self._send(200, data, ctype, mode_local=True)

    # ---------------- HTTP verbs ----------------------------------------
    def do_GET(self):
        self._dispatch(b"")

    def do_HEAD(self):
        self._dispatch(b"")

    def do_POST(self):
        self._dispatch(self._read_body())

    def do_PATCH(self):
        self._dispatch(self._read_body())

    def do_DELETE(self):
        self._dispatch(b"")

    def do_OPTIONS(self):
        self._send(204, b"", "text/plain")

    def _read_body(self) -> bytes:
        length = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(length) if length else b""

    def log_message(self, fmt, *args):  # quieter logs, structured instead
        pass


def main():
    port = int(os.environ.get("PORT", "8088"))
    os.makedirs(os.path.dirname(os.environ["WARMSEAT_LOCAL_STORE"]),
                exist_ok=True)
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"WarmSeatAI LOCAL backend  (mode=local, JSON store)")
    print(f"  API     http://127.0.0.1:{port}/api/v1/")
    print(f"  Health  http://127.0.0.1:{port}/health")
    print(f"  Store   {os.environ['WARMSEAT_LOCAL_STORE']}")
    print("  NOTE: this is NOT an AWS deployment — responses carry "
          "x-warmseat-mode: local")
    log("INFO", "local_server_started", port=port)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nbye")


if __name__ == "__main__":
    main()
