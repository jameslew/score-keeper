"""Run from the repository root: python -m pytest server/tests  (or python server/tests/test_app.py)"""
import os
import sys
import tempfile
import zlib
from contextlib import contextmanager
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


# ---- Admin page ----
def jpeg(width=20, height=10, extra=b""):
    """The smallest thing with a JPEG's structure (not a drawable picture)."""
    sof = b"\xff\xc0" + (11).to_bytes(2, "big") + b"\x08" + height.to_bytes(2, "big") + width.to_bytes(2, "big") + b"\x01\x01\x11\x00"
    return b"\xff\xd8" + extra + sof + b"\xff\xda\x00\x08\x01\x01\x00\x00\x3f\x00" + b"\x12\xff\x00\x34" + b"\xff\xd9"


def png(width=20, height=10, extra=b""):
    chunk = lambda kind, body: len(body).to_bytes(4, "big") + kind + body + zlib.crc32(kind + body).to_bytes(4, "big")  # noqa: E731
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", width.to_bytes(4, "big") + height.to_bytes(4, "big") + b"\x08\x06\0\0\0") + (chunk(b"tEXt", extra) if extra else b"") + chunk(b"IDAT", b"x") + chunk(b"IEND", b"")


@contextmanager
def admin(pin="482915", csv=None):
    """A server with its own data folder and this PIN; yields (module, browser, folder)."""
    import server.app as srv
    from server.gate import Gate
    d = Path(tempfile.mkdtemp())
    if csv:
        (d / "birthdays.csv").write_text(csv)
    names = {"DB_PATH": d / "t.db", "BIRTHDAYS_PATH": d / "birthdays.csv", "MEDIA_DIR": d / "Media", "UPLOADS_DIR": d / "EventPictures", "gate": Gate(pin)}
    old = {k: getattr(srv, k) for k in names}
    for k, v in names.items():
        setattr(srv, k, v)
    srv.init_db()
    try:
        yield srv, TestClient(app, base_url="https://testserver", headers={"Authorization": "Bearer test-key", "Sec-Fetch-Site": "same-origin"}), d
    finally:
        for k, v in old.items():
            setattr(srv, k, v)


LABOR = {"kind": "event", "name": "Labor Day", "when": {"type": "weekday", "month": 9, "weekday": 1, "nth": 1}, "before": 10, "after": 0,
         "theme": "fourth-of-july", "message": "Rest!", "priority": "holiday", "pictures": []}


def unlock(web, pin="482915"):
    return web.post("/api/admin/unlock", json={"pin": pin})


def test_admin_off_without_a_good_pin():
    for pin, problem in [("", "not set"), ("1234", "too short"), ("111111", "too easy to guess"), ("123456", "too easy to guess"), ("REPLACE_WITH_A_PIN", "still the placeholder")]:
        with admin(pin) as (srv, web, d):
            s = web.get("/api/admin/status").json()
            assert (s["on"], s["problem"], s["unlocked"]) == (False, problem, False)
            assert unlock(web, pin).status_code == 403
            assert web.post("/api/admin/events", json=LABOR).status_code == 403


def test_admin_lock():
    with admin() as (srv, web, d):
        assert web.post("/api/admin/events", json=LABOR).status_code == 401
        assert web.post("/api/admin/pictures", content=jpeg()).status_code == 401
        assert web.delete("/api/admin/events/e-1").status_code == 401
        r = unlock(web)
        cookie = r.headers["set-cookie"].lower()
        assert r.status_code == 200 and all(x in cookie for x in ("httponly", "secure", "samesite=strict", "path=/api/admin"))
        assert web.get("/api/admin/status").json()["unlocked"]
        assert web.post("/api/admin/events", json=LABOR).status_code == 200
        # Not from another site, nor without saying where from, nor without the sync key.
        for site in ("cross-site", "same-site", "none", ""):
            assert web.post("/api/admin/events", json=LABOR, headers={"Sec-Fetch-Site": site}).status_code == 403
        assert web.post("/api/admin/events", json=LABOR, headers={"Authorization": ""}).status_code == 401
        token = web.cookies[srv.ADMIN_COOKIE]
        web.post("/api/admin/lock")
        # The session itself is over, not just the browser's cookie.
        assert web.post("/api/admin/events", json=LABOR, headers={"Cookie": f"{srv.ADMIN_COOKIE}={token}"}).status_code == 401
        plain = TestClient(app, headers={"Authorization": "Bearer test-key", "Sec-Fetch-Site": "same-origin"})
        assert unlock(plain).status_code == 403  # http


def test_pin_lockout():
    from server.gate import LOCKED_S, SESSION_S, Gate
    now = [1000.0]
    g = Gate("482915", clock=lambda: now[0])
    for wrong in ("", "000000", "\ud800", "x" * 9999):
        assert g.unlock(wrong) is None
    token = g.unlock("482915")  # a right one starts the count over
    assert token and g.check(token)
    for _ in range(5):
        assert g.unlock("000000") is None
    assert g.wait() > 0 and g.unlock("482915") is None  # even the right PIN waits
    assert g.check(token)  # whoever is in stays in
    now[0] += LOCKED_S
    assert g.unlock("482915")
    now[0] += SESSION_S - LOCKED_S - 1
    assert g.check(token)  # used just in time: that keeps it open
    now[0] += SESSION_S
    assert not g.check(token)
    with admin() as (srv, web, d):
        codes = [unlock(web, "999999").status_code for _ in range(6)]
        assert codes == [403] * 4 + [429] * 2 and unlock(web).status_code == 429


def test_events():
    with admin(csv="2/29, Sam, astronomy, Hi Sam\n6/2, Robin, nonsense pack!, Yo\n") as (srv, web, d):
        (d / "Media").mkdir()
        (d / "Media" / "Sam_001.jpg").write_bytes(b"x")
        first = web.get("/api/events").json()["events"]
        assert [(e["name"], e["theme"], e["pictures"]) for e in first] == [("Sam", "birthday-astronomy", ["Sam_001.jpg"]), ("Robin", "birthday-party", [])]
        (d / "birthdays.csv").write_text("1/1, Someone Else, party, x\n")  # copied over once: not read again
        assert [e["name"] for e in web.get("/api/events").json()["events"]] == ["Sam", "Robin"]
        unlock(web)
        saved = web.post("/api/admin/events", json=LABOR).json()
        assert saved["id"].startswith("e-") and {**saved, **LABOR} == saved
        assert web.post("/api/admin/events", json={**saved, "before": 14}).json()["id"] == saved["id"]
        assert [e["before"] for e in web.get("/api/events").json()["events"] if e["name"] == "Labor Day"] == [14]
        # Older app copies get the birthdays alone, in their own shape.
        assert web.get("/api/birthdays").json()["birthdays"] == [
            {"month": 2, "day": 29, "person": "Sam", "theme": "astronomy", "message": "Hi Sam", "backgrounds": ["Sam_001.jpg"]},
            {"month": 6, "day": 2, "person": "Robin", "theme": "party", "message": "Yo"},
        ]
        bad = [
            {"name": " "}, {"name": "x" * 41}, {"kind": "nope"}, {"theme": "<b>"}, {"priority": "season"}, {"before": 61}, {"before": True}, {"message": "x" * 81}, {"message": 5},
            {"when": {"type": "yearly", "month": 2, "day": 30}}, {"when": {"type": "once", "date": "2027-02-30"}}, {"when": {"type": "weekday", "month": 9, "weekday": 7, "nth": 1}}, {"when": None},
            {"pictures": ["../t.db"]}, {"pictures": ["gone.jpg"]}, {"pictures": "Sam_001.jpg"}, {"id": "holiday-christmas"}, {"id": "gameday"}, {"id": "../x"}, {"id": 7},
        ]
        for change in bad:
            assert web.post("/api/admin/events", json={**LABOR, **change}).status_code == 400, change
        assert web.post("/api/admin/events", json={**LABOR, "id": "e-0123456789abcdef"}).status_code == 404
        # A built-in holiday: changed, then back to the original.
        xmas = {**LABOR, "id": "holiday-christmas", "kind": "holiday", "name": "Christmas", "priority": "season", "off": True}
        assert web.post("/api/admin/events", json=xmas).json()["off"] is True
        assert web.delete("/api/admin/events/holiday-christmas").status_code == 200
        web.delete(f"/api/admin/events/{saved['id']}")
        assert len(web.get("/api/events").json()["events"]) == 2


def test_csv_until_the_page_is_on():
    with admin(pin="", csv="1/15, Sam, party, Hi\n") as (srv, web, d):
        assert [e["name"] for e in web.get("/api/events").json()["events"]] == ["Sam"]
        (d / "birthdays.csv").write_text("1/15, Sam, party, Hi\n3/3, Kit, party, Yo\n")
        assert [e["name"] for e in web.get("/api/events").json()["events"]] == ["Sam", "Kit"]


def test_pictures():
    from server.pictures import MAX_SIDE, BadPicture, clean_picture
    exif = b"\xff\xe1\x00\x0dExif\0\0GPS!!"
    comment = b"\xff\xfe\x00\x08secret"
    assert clean_picture(jpeg(extra=exif + comment) + b"<script>") == (jpeg(), ".jpg")
    assert clean_picture(png(extra=b"where\0home") + b"tail") == (png(), ".png")
    for bad in (b"", b"<svg xmlns='x'/>", b"GIF89a....", jpeg()[:-6], jpeg()[:9], png()[:-3], png()[:20], jpeg(MAX_SIDE + 1), png(0), png(MAX_SIDE + 1),
                b"\xff\xd8\xff\xd9", png().replace(b"IDAT", b"IDAX")):
        try:
            clean_picture(bad)
        except BadPicture:
            continue
        raise AssertionError(bad)
    with admin() as (srv, web, d):
        unlock(web)
        assert web.post("/api/admin/pictures", content=b"<svg/>").status_code == 400
        assert web.post("/api/admin/pictures", content=b"\xff\xd8" + b"0" * srv.MAX_BODY_BYTES).status_code == 413
        name, other = (web.post("/api/admin/pictures", content=jpeg(extra=exif)).json()["name"] for _ in range(2))
        assert name != other and (d / "EventPictures" / name).read_bytes() == jpeg()
        web.post("/api/admin/events", json={**LABOR, "pictures": [name]})
        web.post("/api/admin/events", json={"id": "gameday", "kind": "gameday", "pictures": [name]})
        old_fetch, srv.schedule.fetch = srv.schedule.fetch, lambda url: {"events": []}
        assert web.get("/api/gamedays").json()["backgrounds"] == [name]
        srv.schedule.fetch = old_fetch
        r = web.get(f"/api/media/{name}")
        assert r.content == jpeg() and r.headers["content-type"] == "image/jpeg" and r.headers["x-content-type-options"] == "nosniff"
        # After a day, the one nothing uses goes and the one in use stays.
        for n in (name, other):
            os.utime(d / "EventPictures" / n, (1, 1))
        web.post("/api/admin/events", json=LABOR)
        assert [p.name for p in (d / "EventPictures").iterdir()] == [name]
        srv.MAX_UPLOADS, most = 1, srv.MAX_UPLOADS
        assert web.post("/api/admin/pictures", content=jpeg()).status_code == 400
        srv.MAX_UPLOADS = most


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
