"""Run from the repository root: python -m pytest server/tests  (or python server/tests/test_app.py)"""
import os
import sys
import tempfile
from pathlib import Path

os.environ["DATABASE_PATH"] = str(Path(tempfile.mkdtemp()) / "test.db")
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from fastapi.testclient import TestClient  # noqa: E402
from server.app import app  # noqa: E402

client = TestClient(app)


def row(key, ended, totals=(10, 5)):
    return {"key": key, "gameId": "rummy", "endedAt": ended, "players": ["A", "B"], "totals": list(totals), "winners": [0], "finished": True}


def sync(since, changes):
    r = client.post("/api/history/sync", json={"since": since, "changes": changes})
    assert r.status_code == 200, r.text
    return r.json()


def test_health():
    assert client.get("/api/health").json()["app"] == "score-keeper-sync"


def test_sync_rules():
    a = sync(0, [{"key": "rummy:1", "rev": 100, "row": row("rummy:1", 100)}])
    assert a["cursor"] == 1 and len(a["changes"]) == 1
    # Older revision is ignored; the answer still carries the stored copy of that key.
    b = sync(a["cursor"], [{"key": "rummy:1", "rev": 50, "row": row("rummy:1", 50, (0, 0))}])
    assert b["cursor"] == 1 and b["changes"][0]["row"]["totals"] == [10, 5]
    # Tombstone with a newer revision deletes.
    c = sync(1, [{"key": "rummy:1", "rev": 200, "row": None}])
    assert c["changes"] == [{"key": "rummy:1", "rev": 200, "row": None, "seq": 2}]
    # Junk rows are dropped.
    d = sync(2, [{"key": "x:1", "rev": 1, "row": {"gameId": "Not A Game!", "players": ["A"], "totals": [1]}}])
    assert d["changes"] == []
    # New game types (Farkle) need no server change.
    e = sync(2, [{"key": "farkle:1", "rev": 300, "row": {**row("farkle:1", 300), "gameId": "farkle"}}])
    assert e["changes"][0]["row"]["gameId"] == "farkle"
    assert client.get("/api/history?since=0").json()["cursor"] == 3


def test_cors_for_pages_copy():
    r = client.options("/api/history/sync", headers={"Origin": "https://jameslew.github.io", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type"})
    assert r.headers.get("access-control-allow-origin") == "https://jameslew.github.io"


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
