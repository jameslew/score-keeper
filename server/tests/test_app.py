"""Run from the repository root: python -m pytest server/tests  (or python server/tests/test_app.py)"""
import os
import sys
import tempfile
from pathlib import Path

os.environ["DATABASE_PATH"] = str(Path(tempfile.mkdtemp()) / "test.db")
os.environ["SYNC_TOKEN"] = "test-key"
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from fastapi.testclient import TestClient  # noqa: E402
from server.app import app  # noqa: E402

client = TestClient(app, headers={"Authorization": "Bearer test-key"})
stranger = TestClient(app)  # no access key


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


def test_access_key():
    assert stranger.get("/api/health").json()["key"] is True  # open, says a key is needed
    for method, url in [("get", "/api/history"), ("get", "/api/birthdays"), ("get", "/api/achievements"), ("get", "/api/media/x.jpg"), ("delete", "/api/history/rummy:1")]:
        assert getattr(stranger, method)(url).status_code == 401, url
    r = stranger.post("/api/history/sync", json={"since": 0, "changes": [{"key": "rummy:9", "rev": 9, "row": None}]})
    assert r.status_code == 401
    wrong = stranger.get("/api/history", headers={"Authorization": "Bearer nope"})
    assert wrong.status_code == 401
    assert client.get("/api/history").status_code == 200
    # A browser's preflight carries no key; it must still be answered (and allow the header).
    pre = stranger.options("/api/history/sync", headers={"Origin": "https://jameslew.github.io", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization,content-type"})
    assert pre.status_code == 200 and "authorization" in pre.headers["access-control-allow-headers"].lower()
    # The API description pages are off.
    assert stranger.get("/docs").status_code == 404 and stranger.get("/openapi.json").status_code == 404


def test_revision_bounds():
    import time
    far = int(time.time() * 1000) + 3 * 24 * 3600 * 1000
    r = sync(0, [
        {"key": "rummy:600", "rev": far, "row": row("rummy:600", far)},
        {"key": "rummy:601", "rev": 2**70, "row": None},
        {"key": "rummy:602", "rev": -5, "row": row("rummy:602", -5)},
    ])
    assert not [c for c in r["changes"] if c["key"] in ("rummy:600", "rummy:601", "rummy:602")]


def test_unknown_tombstone_ignored():
    r = sync(0, [{"key": "rummy:never", "rev": 700, "row": None}])
    assert not [c for c in r["changes"] if c["key"] == "rummy:never"]


def test_row_cap():
    import server.app as srv
    old = srv.MAX_ROWS
    with srv.db() as conn:
        srv.MAX_ROWS = conn.execute("SELECT COUNT(*) FROM history").fetchone()[0] + 1
    try:
        r = sync(0, [{"key": "rummy:801", "rev": 801, "row": row("rummy:801", 801)}, {"key": "rummy:802", "rev": 802, "row": row("rummy:802", 802)}])
        keys = {c["key"] for c in r["changes"]}
        assert "rummy:801" in keys and "rummy:802" not in keys
        # An existing game can still be updated when full.
        r = sync(0, [{"key": "rummy:801", "rev": 803, "row": row("rummy:801", 803)}])
        assert [c for c in r["changes"] if c["key"] == "rummy:801"][-1]["rev"] == 803
    finally:
        srv.MAX_ROWS = old


def test_body_limit():
    import server.app as srv
    big = b'{"since": 0, "changes": []' + b" " * (srv.MAX_BODY_BYTES + 10) + b"}"
    r = client.post("/api/history/sync", content=big, headers={"Content-Type": "application/json"})
    assert r.status_code == 413

    def chunks():  # no Content-Length: counted as it arrives
        yield b'{"since": 0, "changes": []'
        for _ in range(srv.MAX_BODY_BYTES // 100_000 + 2):
            yield b" " * 100_000
        yield b"}"

    r = client.post("/api/history/sync", content=chunks(), headers={"Content-Type": "application/json"})
    assert r.status_code == 413


def test_game_schedule():
    from server.gamedays import RETRY_S, Schedule, season_of
    from datetime import datetime
    now = datetime(2027, 1, 12).timestamp()
    asked = []
    feeds = {
        1: {"events": [{"date": "2026-08-16T00:00Z", "timeValid": True}]},
        2: {"events": [
            {"date": "2026-12-26T01:15Z", "timeValid": True, "competitions": [{"status": {"type": {"name": "STATUS_SCHEDULED"}}}]},
            {"date": "2026-10-04T20:25Z", "competitions": [{"status": {"type": {"name": "STATUS_POSTPONED"}}}]},
            {"date": "2027-01-10T05:00Z", "timeValid": False},
        ]},
        3: {"events": [{"date": "2027-01-17T21:30Z", "timeValid": True}]},
    }

    def fetch(url):
        asked.append(url)
        if not feeds:
            raise OSError("down")
        return feeds[int(url[-1])]

    path = Path(tempfile.mkdtemp()) / "gamedays.json"
    want = ["2026-08-16T00:00Z", "2026-12-26T01:15Z", "2027-01-17T21:30Z"]
    s = Schedule(path, fetch)
    assert s.games(now) == want
    assert all("season=2026" in u for u in asked) and len(asked) == 3
    assert s.games(now + 3600) == want and len(asked) == 3  # fresh: not asked again
    feeds.clear()
    later = now + 7 * 3600
    assert s.games(later) == want and len(asked) == 4  # down: the last copy carries on
    assert s.games(later + 60) == want and len(asked) == 4  # and it isn't asked right away
    s.games(later + RETRY_S)
    assert len(asked) == 5
    assert Schedule(path, fetch).games(later) == want  # kept across a restart
    assert Schedule(path.with_name("none.json"), fetch).games(now) is None
    assert season_of(datetime(2027, 2, 14)) == 2026 and season_of(datetime(2027, 8, 1)) == 2027


def test_gamedays_api():
    import server.app as srv
    d = Path(tempfile.mkdtemp())
    (d / "Seahawks_001.png").write_bytes(b"x")
    old = srv.schedule.fetch, srv.MEDIA_DIR
    srv.schedule.fetch, srv.MEDIA_DIR = (lambda url: {"events": [{"date": "2026-12-26T01:15Z"}]}), d
    try:
        assert stranger.get("/api/gamedays").status_code == 401
        r = client.get("/api/gamedays").json()
        assert r["games"] == ["2026-12-26T01:15Z"] and r["backgrounds"] == ["Seahawks_001.png"]
    finally:
        srv.schedule.fetch, srv.MEDIA_DIR = old


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
