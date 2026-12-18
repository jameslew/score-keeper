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


def test_full_game_kept():
    g = {"gameId": "rummy", "players": ["A", "B"], "events": [{"t": "score", "p": 0, "r": 0, "v": 10}], "startedAt": 7, "updatedAt": 400}
    r = sync(0, [{"key": "rummy:7", "rev": 400, "row": {**row("rummy:7", 400), "game": g}}])
    assert [c for c in r["changes"] if c["key"] == "rummy:7"][0]["row"]["game"] == g
    # A game that doesn't match its row is dropped, the summary row is kept.
    bad = {**g, "players": ["A"]}
    r = sync(0, [{"key": "rummy:8", "rev": 401, "row": {**row("rummy:8", 401), "game": bad}}])
    kept = [c for c in r["changes"] if c["key"] == "rummy:8"][0]["row"]
    assert "game" not in kept and kept["totals"] == [10, 5]


def test_delete():
    sync(0, [{"key": "rummy:50", "rev": 500, "row": row("rummy:50", 500)}])
    r = client.delete("/api/history/rummy:50")
    assert r.status_code == 200 and r.json()["row"] is None and r.json()["rev"] > 500
    assert client.delete("/api/history/rummy:404").status_code == 404
    # An older copy pushed afterwards doesn't bring it back.
    back = sync(0, [{"key": "rummy:50", "rev": 500, "row": row("rummy:50", 500)}])
    assert [c for c in back["changes"] if c["key"] == "rummy:50"][-1]["row"] is None


def test_cors_for_pages_copy():
    r = client.options("/api/history/sync", headers={"Origin": "https://jameslew.github.io", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type"})
    assert r.headers.get("access-control-allow-origin") == "https://jameslew.github.io"


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)


def test_birthdays():
    import server.app as srv
    path = Path(tempfile.mkdtemp()) / "birthdays.csv"
    old = srv.BIRTHDAYS_PATH
    srv.BIRTHDAYS_PATH = path
    try:
        assert client.get("/api/birthdays").json()["birthdays"] == []  # no file yet
        path.write_text(
            "﻿# month/day, person, theme, message\n\n"
            '2/4, "Sam", "Hollywood", "Hi, Sam!"\n'
            "10-26,Kit,astronomy\n"
            "13/1, Bad, x, y\n"
            "nonsense line\n",
            encoding="utf-8",
        )
        r = client.get("/api/birthdays")
        assert r.headers["cache-control"] == "no-store"
        assert r.json()["birthdays"] == [
            {"month": 2, "day": 4, "person": "Sam", "theme": "hollywood", "message": "Hi, Sam!"},
            {"month": 10, "day": 26, "person": "Kit", "theme": "astronomy", "message": "Happy birthday Kit!"},
        ]
    finally:
        srv.BIRTHDAYS_PATH = old


def test_birthday_backgrounds():
    import server.app as srv
    d = Path(tempfile.mkdtemp())
    (d / "Media").mkdir()
    for n in ["Mic_001.jpg", "mic_002.PNG", "Michael_001.jpg", "Star_001.webp", "notes.txt", "Mic.jpg"]:
        (d / "Media" / n).write_bytes(b"x")
    (d / "b.csv").write_text("2/4, Mic, hollywood, Hi\n3/1, Kit, party, Yo, Star\n4/1, Robin, western, Hey\n")
    old = srv.BIRTHDAYS_PATH, srv.MEDIA_DIR
    srv.BIRTHDAYS_PATH, srv.MEDIA_DIR = d / "b.csv", d / "Media"
    try:
        b = client.get("/api/birthdays").json()["birthdays"]
        assert b[0]["backgrounds"] == ["Mic_001.jpg", "mic_002.PNG"]
        assert b[1]["backgrounds"] == ["Star_001.webp"]
        assert "backgrounds" not in b[2]
        r = client.get("/api/media/Mic_001.jpg")
        assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg"
        assert client.get("/api/media/notes.txt").status_code == 404
        assert client.get("/api/media/..%2Fb.csv").status_code == 404
    finally:
        srv.BIRTHDAYS_PATH, srv.MEDIA_DIR = old


def test_achievements():
    import server.app as srv
    path = Path(tempfile.mkdtemp()) / "achievements.json"
    old = srv.ACHIEVEMENTS_PATH
    srv.ACHIEVEMENTS_PATH = path
    try:
        r = client.get("/api/achievements")
        assert r.headers["cache-control"] == "no-store"
        assert r.json()["achievements"] is None  # no file: the apps use their own list
        path.write_text('{"since": "2026-12-17", "achievements": [{"id": "x", "game": "rummy", "name": "X", "when": [{"stat": "bestRow", "min": 1}]}]}', encoding="utf-8")
        body = client.get("/api/achievements").json()
        assert body["achievements"][0]["id"] == "x" and body["since"] == "2026-12-17"
        path.write_text('{"achievements": [,]}', encoding="utf-8")
        body = client.get("/api/achievements").json()
        assert body["achievements"] is None and "line 1" in body["error"]
    finally:
        srv.ACHIEVEMENTS_PATH = old
