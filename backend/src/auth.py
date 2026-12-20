"""Authentication + authorization.

Production: API Gateway validates the Cognito JWT BEFORE the Lambda is
invoked (COGNITO_USER_POOLS authorizer). The handler only reads the claims
from event.requestContext.authorizer.claims — no crypto in application code.

Local dev: the local server injects a fixed development identity. Local mode
is ONLY started explicitly (WARMSEAT_STORE=local) and every response is
marked. It can never authenticate against AWS.
"""
from __future__ import annotations

from util import ApiError

DEV_USERNAME = "local-dev-planner"
DEV_ROLE = "owner"


def caller(event: dict) -> dict:
    """Extract {username, name, mode} from an API Gateway proxy event."""
    claims = ((event.get("requestContext") or {}).get("authorizer")
              or {}).get("claims") or {}
    if claims.get("cognito:username"):
        return {
            "username": claims["cognito:username"],
            "name": claims.get("name") or claims.get("email", ""),
            "mode": "cognito",
        }
    if event.get("requestContext", {}).get("authorizer", {}).get(
            "localDev") is True:
        return {"username": DEV_USERNAME, "name": "Local Dev Planner",
                "mode": "local"}
    # Anonymous: only acceptable in local mode (local server injects identity
    # itself); a deployed API always has the Cognito authorizer attached.
    raise ApiError(401, "UNAUTHENTICATED",
                   "Sign in required (no Cognito claims on the request)")


def role_for(wedding: dict, username: str) -> str | None:
    for m in wedding.get("members", []):
        if m.get("username") == username:
            return m.get("role")
    return None


PERMISSIONS = {
    # action: roles allowed
    "read": {"owner", "planner", "coordinator", "viewer"},
    "write": {"owner", "planner", "coordinator"},
    "optimize": {"owner", "planner", "coordinator"},
    "approve": {"owner", "planner"},
    "manage_members": {"owner"},
    "admin_delete": {"owner"},
}


def require(wedding: dict, username: str, action: str) -> str:
    role = role_for(wedding, username)
    if role is None:
        raise ApiError(403, "FORBIDDEN",
                       "You are not a member of this wedding")
    if role not in PERMISSIONS[action]:
        raise ApiError(403, "FORBIDDEN",
                       f"Role '{role}' cannot perform '{action}'")
    return role
