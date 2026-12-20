import io
import sys
from types import SimpleNamespace

import workflow_handler


def test_cloud_worker_snapshots_large_results(monkeypatch):
    stored = {}
    class Storage:
        def put_object(self, Bucket, Key, Body, ContentType):
            stored[Key] = Body

        def get_object(self, Bucket, Key):
            return {"Body": io.BytesIO(stored[Key])}

    monkeypatch.setenv("WORKFLOW_BUCKET", "example")
    monkeypatch.setitem(sys.modules, "boto3", SimpleNamespace(client=lambda name: Storage()))
    monkeypatch.setitem(workflow_handler.COMMANDS, "load_data",
                        lambda state: {**state, "large": "x" * 300000})
    def validate(state):
        assert len(state["large"]) == 300000
        return {**state, "feasibility": {"status": "OK"}}
    monkeypatch.setitem(workflow_handler.COMMANDS, "validate_inputs", validate)
    reply = workflow_handler.lambda_handler({
        "command": "load_data", "state": {"weddingId": "w", "jobId": "j"}}, None)
    assert len(str(reply)) < 256
    result = workflow_handler.lambda_handler({"command": "validate_inputs", "state": reply}, None)
    assert result["feasibility"] == {"status": "OK"}
    assert "large" not in result


def test_eventbridge_delivery_replay(monkeypatch):
    import notifier_handler
    rows = {}
    monkeypatch.setattr(notifier_handler.db, "put", lambda item: rows.update({item["SK"]: item}))
    event = {"id": "event-1", "time": "2026-12-18T12:00:00Z", "source": "warmseat.app",
             "detail": {"weddingId": "w1", "household": "Chopra", "attending": 4}}
    for _ in range(2):
        notifier_handler.lambda_handler(event, None)
    assert len(rows) == 1
    assert "4 attending" in next(iter(rows.values()))["message"]
