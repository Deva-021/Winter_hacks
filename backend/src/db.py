"""Data access layer.

One thin wrapper used by every handler. Two interchangeable backends:

- AWS:      boto3 DynamoDB Table (production path, selected when
            WARMSEAT_TABLE_NAME is set and WARMSEAT_STORE != "local")
- Local:    LocalTable — a JSON-file backed store implementing the exact
            boto3 subset this project uses (see local_store.py). Enables
            fully offline development and tests with the SAME handler code.

The repository interface is intentionally narrow:
    get / put(condition) / delete / query(prefix, limit, cursor) / batch.
"""
from __future__ import annotations

from decimal import Decimal
import json
import os
from typing import Any


class ConditionFailed(Exception):
    """Raised when a conditional write loses a race (optimistic locking)."""


class LocalTable:
    """JSON-file backed table mirroring the boto3 subset we use."""

    def __init__(self, path: str):
        self.path = path
        self._data: dict[str, dict[str, Any]] = {}
        self._load()

    # -- persistence -----------------------------------------------------
    def _load(self) -> None:
        if os.path.exists(self.path):
            with open(self.path, "r", encoding="utf-8") as fh:
                self._data = json.load(fh)

    def _save(self) -> None:
        os.makedirs(os.path.dirname(self.path) or ".", exist_ok=True)
        tmp = self.path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(self._data, fh)
        os.replace(tmp, self.path)

    def _key(self, pk: str, sk: str) -> str:
        return json.dumps([pk, sk], ensure_ascii=False)

    # -- item API ----------------------------------------------------------
    def get_item(self, Key: dict, **_):
        k = self._key(Key["PK"], Key["SK"])
        item = self._data.get(k)
        return {"Item": dict(item)} if item else {}

    def put_item(self, Item: dict, ConditionExpression: str | None = None,
                 ExpressionAttributeValues: dict | None = None, **_):
        k = self._key(Item["PK"], Item["SK"])
        exists = k in self._data
        if ConditionExpression == "attribute_not_exists(PK)" and exists:
            raise ConditionFailed("item already exists")
        if (ConditionExpression == "attribute_exists(PK)"
                and not exists):
            raise ConditionFailed("item does not exist")
        if ConditionExpression and "version = :v" in ConditionExpression:
            expected = (ExpressionAttributeValues or {}).get(":v")
            current = self._data.get(k, {}).get("version")
            if current != expected:
                raise ConditionFailed(f"version mismatch: have {current}")
        self._data[k] = dict(Item)
        self._save()

    def delete_item(self, Key: dict, **_):
        self._data.pop(self._key(Key["PK"], Key["SK"]), None)
        self._save()

    def query(self, KeyConditionExpression: str,
              ExpressionAttributeValues: dict, ScanIndexForward: bool = True,
              Limit: int | None = None, ExclusiveStartKey: str | None = None,
              **_):
        pk = ExpressionAttributeValues[":pk"]
        # support "PK = :pk AND begins_with(SK, :sk)" or plain "PK = :pk"
        prefix = ExpressionAttributeValues.get(":sk")
        keys = []
        for k in self._data:
            pk_i, sk_i = json.loads(k)
            if pk_i == pk and (prefix is None or sk_i.startswith(prefix)):
                keys.append(sk_i)
        keys.sort(reverse=not ScanIndexForward)
        start = 0
        if ExclusiveStartKey:
            try:
                start = keys.index(ExclusiveStartKey["SK"] if isinstance(ExclusiveStartKey, dict) else ExclusiveStartKey) + 1
            except ValueError:
                start = 0
        page = keys[start:] if Limit is None else keys[start:start + Limit]
        items = [dict(self._data[self._key(pk, sk)]) for sk in page]
        out = {"Items": items}
        if Limit is not None and start + Limit < len(keys):
            out["LastEvaluatedKey"] = page[-1] if page else None
        return out

    def batch_writer(self):
        return _LocalBatch(self)


class _LocalBatch:
    def __init__(self, table: LocalTable):
        self._t = table
        self._puts: list[dict] = []
        self._dels: list[dict] = []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        for item in self._puts:
            self._t._data[self._t._key(item["PK"], item["SK"])] = dict(item)
        for key in self._dels:
            self._t._data.pop(self._t._key(key["PK"], key["SK"]), None)
        self._t._save()

    def put_item(self, Item: dict, **_):
        self._puts.append(Item)

    def delete_item(self, Key: dict, **_):
        self._dels.append(Key)


_TABLE_SINGLETON: LocalTable | None = None


def get_table() -> LocalTable:
    """Return the table client for the current mode.

    LOCAL mode  (WARMSEAT_STORE=local): JSON file under backend/.local/
    AWS  mode  (default):               boto3 resource on TABLE_NAME
    """
    global _TABLE_SINGLETON
    if os.environ.get("WARMSEAT_STORE") == "local":
        if _TABLE_SINGLETON is None:
            path = os.environ.get(
                "WARMSEAT_LOCAL_STORE",
                os.path.join(os.path.dirname(os.path.dirname(
                    os.path.abspath(__file__))), ".local", "state.json"),
            )
            _TABLE_SINGLETON = LocalTable(path)
        return _TABLE_SINGLETON

    import boto3  # deferred: local dev must not require boto3

    name = os.environ.get("WARMSEAT_TABLE_NAME")
    if not name:
        raise RuntimeError(
            "WARMSEAT_TABLE_NAME is not set — configure the deployment or "
            "set WARMSEAT_STORE=local for local development.")
    return boto3.resource("dynamodb").Table(name)


# ---------------------------------------------------------------------------
# Repository helpers (the access patterns every handler goes through)
# ---------------------------------------------------------------------------

def pk_of(wedding_id: str) -> str:
    return f"WEDDING#{wedding_id}"


def _stored(item, table):
    if isinstance(table, LocalTable):
        return item
    return json.loads(json.dumps(item, allow_nan=False), parse_float=Decimal)


def _decoded(item):
    if isinstance(item, Decimal):
        return int(item) if item == item.to_integral_value() else float(item)
    if isinstance(item, list):
        return [_decoded(value) for value in item]
    if isinstance(item, dict):
        return {key: _decoded(value) for key, value in item.items()}
    return item


def get(wedding_id: str, sk: str) -> dict | None:
    t = get_table()
    kwargs = {} if isinstance(t, LocalTable) else {"ConsistentRead": True}
    res = t.get_item(Key={"PK": pk_of(wedding_id), "SK": sk}, **kwargs)
    return _decoded(res.get("Item"))


def put(item: dict, *, must_not_exist: bool = False, must_exist: bool = False,
        expected_version: int | None = None) -> None:
    t = get_table()
    cond = None
    vals = None
    if must_not_exist:
        cond = "attribute_not_exists(PK)"
    elif must_exist:
        cond = "attribute_exists(PK)"
    elif expected_version is not None:
        cond = "version = :v"
        vals = {":v": expected_version}
    try:
        kwargs = {"ConditionExpression": cond} if cond else {}
        if expected_version is not None and not isinstance(t, LocalTable) and vals:
            kwargs.update(ConditionExpression="#version = :v",
                          ExpressionAttributeNames={"#version": "version"})
        if vals:
            kwargs["ExpressionAttributeValues"] = vals
        t.put_item(Item=_stored(item, t), **kwargs)
    except Exception as exc:  # boto3 ClientError or shim ConditionFailed
        code = getattr(exc, "response", {}).get("Error", {}).get("Code", "")
        if isinstance(exc, ConditionFailed) or code in (
                "ConditionalCheckFailedException",):
            raise ConditionFailed(str(exc)) from exc
        raise


def delete(wedding_id: str, sk: str) -> None:
    get_table().delete_item(Key={"PK": pk_of(wedding_id), "SK": sk})


def delete_direct(pk: str, sk: str) -> None:
    """Delete an item outside the WEDDING# partition (e.g. user index)."""
    get_table().delete_item(Key={"PK": pk, "SK": sk})


def query_pk(pk: str, sk_prefix: str | None = None, *, limit: int | None = None,
             cursor: str | None = None, descending: bool = False):
    """Generic partition-key query (sk_prefix None = whole partition)."""
    t = get_table()
    if sk_prefix is None:
        kwargs = {
            "KeyConditionExpression": "PK = :pk",
            "ExpressionAttributeValues": {":pk": pk},
            "ScanIndexForward": not descending,
        }
    else:
        kwargs = {
            "KeyConditionExpression": "PK = :pk and begins_with(SK, :sk)",
            "ExpressionAttributeValues": {":pk": pk, ":sk": sk_prefix},
            "ScanIndexForward": not descending,
        }
    if limit:
        kwargs["Limit"] = limit
    if cursor:
        kwargs["ExclusiveStartKey"] = {"PK": pk, "SK": cursor}
    if not isinstance(t, LocalTable):
        kwargs["ConsistentRead"] = True
    res = t.query(**kwargs)
    items = res.get("Items", [])
    while limit is None and res.get("LastEvaluatedKey"):
        kwargs["ExclusiveStartKey"] = res["LastEvaluatedKey"]
        res = t.query(**kwargs)
        items.extend(res.get("Items", []))
    next_cursor = None
    lek = res.get("LastEvaluatedKey")
    if lek:
        next_cursor = lek["SK"] if isinstance(lek, dict) else lek
    return (items if isinstance(t, LocalTable) else _decoded(items)), next_cursor


def query_prefix(wedding_id: str, sk_prefix: str, *, limit: int | None = None,
                 cursor: str | None = None, descending: bool = False):
    """Query all items of a wedding under an SK prefix."""
    return query_pk(pk_of(wedding_id), sk_prefix, limit=limit, cursor=cursor,
                    descending=descending)


def plan_heads(wedding_id: str, *, before: int | None = None):
    """Read newest draft or approval and find the live approval across pages."""
    latest = cursor = None
    while True:
        page, cursor = query_prefix(wedding_id, "PLAN#", limit=5,
                                    cursor=cursor, descending=True)
        for plan in page:
            if latest is None:
                latest = plan
            if plan["status"] == "approved" and plan["version"] != before:
                return latest, plan
        if not cursor:
            return latest, None


def batch_write(puts: list[dict] | None = None,
                deletes: list[tuple[str, str]] | None = None) -> None:
    """deletes: list of (wedding_id, sk)."""
    t = get_table()
    with t.batch_writer() as w:
        for item in puts or []:
            w.put_item(Item=_stored(item, t))
        for wedding_id, sk in deletes or []:
            w.delete_item(Key={"PK": pk_of(wedding_id), "SK": sk})
