"""Score Keeper sync server: shared game history for every Score Keeper on the home
network (iPad app, browsers, later the e-ink device).

One SQLite table holds the newest revision of each history row, keyed like the apps
key them (game id + start time). A deleted row is kept as a tombstone (row = NULL) so
other devices learn about the delete. Every accepted change gets the next sequence
number, so a device asks for "everything after seq N".

The container also serves the built web apps from dist/ (the iPad app at /ipad/), so
the app and its API share one https address behind the NAS reverse proxy.
"""
import csv
import hmac
import json
import logging
import re
import os
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from server.events import EVENT_ID, BadEvent, clean_event, from_birthday, to_birthday
from server.gamedays import Schedule
from server.gate import Gate
from server.pictures import BadPicture, clean_picture

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = Path(os.getenv("DATABASE_PATH", str(ROOT / "data" / "score-keeper.db"))).expanduser()
DIST = Path(os.getenv("STATIC_DIR", str(ROOT / "dist")))
# Web pages on other addresses that may sync here (the GitHub Pages copy by default).
# Family birthdays (see birthdays.example.csv). Kept in the data folder, never in the repo.
BIRTHDAYS_PATH = Path(os.getenv("BIRTHDAYS_PATH", str(DB_PATH.parent / "birthdays.csv"))).expanduser()
# Birthday and game day background pictures (private photos/art), also only in the data folder:
# Media/<person>_001.jpg, <person>_002.png, ... The app shows one, faded, behind the sheet.
MEDIA_DIR = Path(os.getenv("MEDIA_DIR", str(DB_PATH.parent / "Media"))).expanduser()
MEDIA_TYPES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
MEDIA_NAME = re.compile(r"^[\w][\w .-]{0,80}$")
# Pictures added on the admin page. Their own folder, made by this server: it can always write
# there, and nothing done on the admin page can touch the files in Media/.
UPLOADS_DIR = Path(os.getenv("UPLOADS_DIR", str(DB_PATH.parent / "EventPictures"))).expanduser()
MAX_UPLOADS = 300
MAX_UPLOAD_BYTES = 400_000_000  # all of them together
UNUSED_S = 24 * 3600  # an uploaded picture nothing shows is deleted after this long
# Seahawks game days (server/gamedays.py), with pictures from Media/Seahawks_001.jpg, ...
schedule = Schedule(DB_PATH.parent / "gamedays.json")


# Achievements list (see src/achievements.json for the built-in one and its format). A copy
# in the data folder replaces the built-in list on every device that syncs here.
ACHIEVEMENTS_PATH = Path(os.getenv("ACHIEVEMENTS_PATH", str(DB_PATH.parent / "achievements.json"))).expanduser()
ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "https://jameslew.github.io").split(",") if o.strip()]
# Any game id the apps define (yahtzee, rummy, farkle, ...): short lowercase names.
GAME_ID = re.compile(r"^[a-z][a-z0-9-]{0,31}$")
MAX_CHANGES = 1000
MAX_EVENTS = 300
MAX_GAME_BYTES = 64_000  # a long game is a few KB
# A first sync sends a device's whole history (200 games of a few KB each), so a request
# is well under a megabyte in practice; anything far bigger is refused before it's read.
MAX_BODY_BYTES = int(os.getenv("MAX_BODY_BYTES", str(4_000_000)))
# Games and deletes the server keeps at most. Years of family games are a few thousand.
MAX_ROWS = int(os.getenv("MAX_ROWS", "20000"))
# A revision is the time a game ended (ms). One from far in the future would win against
# every later edit and sort above every real game, so it is refused.
MAX_CLOCK_SKEW_MS = 24 * 3600 * 1000

# Access key. When SYNC_TOKEN is set, every /api/ call except /api/health must carry
# `Authorization: Bearer <SYNC_TOKEN>` (each app asks for it once, in its Sync dialog).
# Unset, the server is open to anyone who can reach it, as before.
SYNC_TOKEN = os.getenv("SYNC_TOKEN", "").strip()
if "REPLACE_WITH" in SYNC_TOKEN:
    raise SystemExit("SYNC_TOKEN is still the placeholder from compose.yaml: set it to a long random key.")
OPEN_PATHS = {"/api/health"}
# The PIN for the admin page (/admin/), at least 6 characters. Not set: the page is off.
gate = Gate(os.getenv("ADMIN_PIN", "").strip())
ADMIN_COOKIE = "sk_admin"

log = logging.getLogger("score-keeper")
if not SYNC_TOKEN:
    log.warning("SYNC_TOKEN is not set: anyone who can reach this server can read and change the history.")

if gate.problem:
    log.warning("ADMIN_PIN is %s: the admin page is off.", gate.problem)

app = FastAPI(title="Score Keeper sync", version="0.2.0", docs_url=None, redoc_url=None, openapi_url=None)
lock = threading.Lock()
uploads_lock = threading.Lock()


def authorized(request: Request) -> bool:
    if not SYNC_TOKEN:
        return True
    scheme, _, given = request.headers.get("authorization", "").partition(" ")
    return scheme.lower() == "bearer" and hmac.compare_digest(given.strip().encode(), SYNC_TOKEN.encode())


@app.middleware("http")
async def require_key(request: Request, call_next):
    """The access key, for every /api/ call but the health check. (CORS runs outside
    this, so a browser's preflight is answered without a key.)"""
    path = request.url.path
    if path.startswith("/api/") and path not in OPEN_PATHS and not authorized(request):
        return JSONResponse({"detail": "This server needs an access key."}, status_code=401, headers={"WWW-Authenticate": "Bearer"})
    if path.startswith("/api/admin/"):
        refused = admin_refusal(request)
        if refused:
            return JSONResponse({"detail": refused[1]}, status_code=refused[0], headers={"Cache-Control": "no-store"})
    response = await call_next(request)
    if path.startswith("/api/admin/"):
        response.headers["Cache-Control"] = "no-store"
    if path == "/admin" or path.startswith("/admin/"):
        response.headers["X-Frame-Options"] = "DENY"  # no other site can put the page in a frame
        response.headers["Cache-Control"] = "no-cache"
    return response


def admin_refusal(request: Request) -> Optional[tuple[int, str]]:
    """Why an admin call can't go ahead, or None. Everything but the status and unlocking
    needs an open session."""
    what = request.url.path.removeprefix("/api/admin/")
    if what == "status":
        return None
    if not gate.on:
        return 403, "The admin page is off."
    if not over_https(request):
        return 403, "The admin page only works over https."
    # Browsers say where a call comes from, and a page can't fake it. (Comparing the Origin
    # with our own address wouldn't work: Nginx Proxy Manager's custom locations replace the
    # Host header with the NAS's address.)
    if request.headers.get("sec-fetch-site") != "same-origin":
        return 403, "Admin calls must come from the admin page itself."
    if what != "unlock" and not gate.check(request.cookies.get(ADMIN_COOKIE, "")):
        return 401, "Enter the PIN again."
    return None


def over_https(request: Request) -> bool:
    # The scheme the browser used, as the proxy reports it (uvicorn --proxy-headers).
    return request.url.scheme == "https"


class BodyLimit:
    """Refuses a request body over MAX_BODY_BYTES: up front when it says its length;
    otherwise (chunked) it is read here, never past the limit, and handed on whole."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        too_large = JSONResponse({"detail": "Request too large."}, status_code=413)
        length = dict(scope["headers"]).get(b"content-length")
        if length is not None:
            if not length.isdigit() or int(length) > MAX_BODY_BYTES:
                return await too_large(scope, receive, send)
            return await self.app(scope, receive, send)
        if scope["method"] in ("GET", "HEAD", "OPTIONS", "DELETE"):
            return await self.app(scope, receive, send)
        body = b""
        while True:
            message = await receive()
            if message["type"] != "http.request":
                return  # the client went away
            body += message.get("body", b"")
            if len(body) > MAX_BODY_BYTES:
                return await too_large(scope, receive, send)
            if not message.get("more_body"):
                break
        replayed = False

        async def replay():
            nonlocal replayed
            if not replayed:
                replayed = True
                return {"type": "http.request", "body": body, "more_body": False}
            return await receive()

        await self.app(scope, replay, send)


app.add_middleware(BodyLimit)
# Added last, so it is outermost: preflights and error answers get CORS headers too.
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_methods=["GET", "POST", "DELETE"], allow_headers=["Content-Type", "Authorization"], max_age=86400)


@contextmanager
def db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db():
    with db() as conn:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute(
            """CREATE TABLE IF NOT EXISTS history (
                key TEXT PRIMARY KEY,
                rev INTEGER NOT NULL,
                row TEXT,
                seq INTEGER NOT NULL
            )"""
        )
        conn.execute("CREATE INDEX IF NOT EXISTS history_seq ON history(seq)")
        # Birthdays and events (server/events.py). In this database so its backup covers them.
        conn.execute("CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, data TEXT NOT NULL)")
        conn.execute("CREATE TABLE IF NOT EXISTS flags (name TEXT PRIMARY KEY)")


init_db()


class Change(BaseModel):
    key: str
    rev: int
    row: Optional[dict] = None


class SyncRequest(BaseModel):
    since: int = 0
    changes: list[Change] = []


def clean_row(key: str, rev: int, r: dict) -> Optional[dict]:
    """A history row as the apps write it, or None if it does not look like one."""
    try:
        players = r["players"]
        totals = r["totals"]
        winners = r.get("winners", [])
        ok = (
            isinstance(r.get("gameId"), str) and GAME_ID.match(r["gameId"])
            and isinstance(players, list) and 1 <= len(players) <= 8 and all(isinstance(n, str) and len(n) <= 40 for n in players)
            and isinstance(totals, list) and len(totals) == len(players) and all(isinstance(t, (int, float)) and not isinstance(t, bool) for t in totals)
            and isinstance(winners, list) and all(isinstance(p, int) and 0 <= p < len(players) for p in winners)
        )
    except (KeyError, TypeError):
        return None
    if not ok:
        return None
    out = {"key": key, "gameId": r["gameId"], "endedAt": rev, "players": players, "totals": totals, "winners": winners, "finished": bool(r.get("finished"))}
    game = clean_game(r["gameId"], len(players), r.get("game"))
    if game is not None:
        out["game"] = game
    return out


def clean_game(game_id: str, n_players: int, g) -> Optional[dict]:
    """The full game kept with a row (players + event log). The apps replay and check it
    before showing it; here it only has to be the right shape and a sensible size."""
    if not isinstance(g, dict) or g.get("gameId") != game_id:
        return None
    if not isinstance(g.get("players"), list) or len(g["players"]) != n_players or not isinstance(g.get("events"), list):
        return None
    if not all(isinstance(e, dict) for e in g["events"]) or len(json.dumps(g)) > MAX_GAME_BYTES:
        return None
    return g


def as_change(rec) -> dict:
    return {"key": rec["key"], "rev": rec["rev"], "row": json.loads(rec["row"]) if rec["row"] else None, "seq": rec["seq"]}


@app.get("/api/health")
def health():
    # `key`: whether the other calls need the access key (so an app can ask for it).
    return {"app": "score-keeper-sync", "version": app.version, "key": bool(SYNC_TOKEN)}


@app.post("/api/history/sync")
def sync(req: SyncRequest):
    """Send local changes, get back everything newer than `since` (plus the current copy
    of every key sent). For each key the higher revision wins; ties keep the stored copy."""
    if len(req.changes) > MAX_CHANGES:
        raise HTTPException(413, f"At most {MAX_CHANGES} changes per request.")
    latest = int(time.time() * 1000) + MAX_CLOCK_SKEW_MS
    with lock, db() as conn:
        seq = conn.execute("SELECT COALESCE(MAX(seq), 0) FROM history").fetchone()[0]
        rows = conn.execute("SELECT COUNT(*) FROM history").fetchone()[0]
        for c in req.changes:
            if not c.key or len(c.key) > 80 or not 0 <= c.rev <= latest:
                continue
            row = None
            if c.row is not None:
                row = clean_row(c.key, c.rev, c.row)
                if row is None:
                    continue
            old = conn.execute("SELECT rev FROM history WHERE key = ?", (c.key,)).fetchone()
            if old and old["rev"] >= c.rev:
                continue
            if not old:
                # A delete of a game the server never had changes nothing; a new game
                # needs room.
                if row is None or rows >= MAX_ROWS:
                    continue
                rows += 1
            seq += 1
            conn.execute(
                "INSERT INTO history(key, rev, row, seq) VALUES (?, ?, ?, ?) "
                "ON CONFLICT(key) DO UPDATE SET rev = excluded.rev, row = excluded.row, seq = excluded.seq",
                (c.key, c.rev, json.dumps(row) if row else None, seq),
            )
        recs = conn.execute("SELECT * FROM history WHERE seq > ? ORDER BY seq", (req.since,)).fetchall()
        sent = {c.key for c in req.changes}
        seen = {r["key"] for r in recs}
        extra = [k for k in sent - seen]
        if extra:
            marks = ",".join("?" * len(extra))
            recs = list(conn.execute(f"SELECT * FROM history WHERE key IN ({marks})", extra).fetchall()) + list(recs)
    return {"format": "score-keeper-sync", "v": 1, "cursor": seq, "changes": [as_change(r) for r in recs]}


@app.get("/api/history")
def history(since: int = 0):
    """Read-only view: changes after `since`, oldest first (for simple clients)."""
    with db() as conn:
        seq = conn.execute("SELECT COALESCE(MAX(seq), 0) FROM history").fetchone()[0]
        recs = conn.execute("SELECT * FROM history WHERE seq > ? ORDER BY seq", (since,)).fetchall()
    return {"format": "score-keeper-sync", "v": 1, "cursor": seq, "changes": [as_change(r) for r in recs]}


@app.delete("/api/history/{key}")
def delete_game(key: str):
    """Delete one game everywhere: store a tombstone newer than any copy of it, so every
    device drops the row at its next sync. (The apps do the same through /sync.)"""
    with lock, db() as conn:
        old = conn.execute("SELECT rev FROM history WHERE key = ?", (key,)).fetchone()
        if not old:
            raise HTTPException(404, "No game with that key.")
        seq = conn.execute("SELECT COALESCE(MAX(seq), 0) FROM history").fetchone()[0] + 1
        rev = max(int(time.time() * 1000), old["rev"] + 1)
        conn.execute("UPDATE history SET rev = ?, row = NULL, seq = ? WHERE key = ?", (rev, seq, key))
    return {"key": key, "rev": rev, "row": None, "seq": seq}


DATE = re.compile(r"^\s*(\d{1,2})\s*[/-]\s*(\d{1,2})\s*$")


def read_birthdays(path: Path) -> list[dict]:
    """birthdays.csv: one line per person, `month/day, person, theme, message[, pictures]`.
    pictures (optional) is the file-name prefix in Media/ when it isn't the person's name.
    Blank lines and lines starting with # are skipped; quotes are optional unless a
    field has a comma in it. Lines that don't parse are skipped, not fatal."""
    try:
        text = path.read_text(encoding="utf-8-sig")
    except (FileNotFoundError, IsADirectoryError, PermissionError, UnicodeDecodeError):
        return []
    out = []
    lines = [ln for ln in text.splitlines() if ln.strip() and not ln.lstrip().startswith("#")]
    for fields in csv.reader(lines, skipinitialspace=True):
        fields = [f.strip() for f in fields]
        if len(fields) < 2:
            continue
        m = DATE.match(fields[0])
        if not m:
            continue
        month, day = int(m.group(1)), int(m.group(2))
        person = fields[1][:40]
        if not (1 <= month <= 12 and 1 <= day <= 31) or not person:
            continue
        theme = (fields[2] if len(fields) > 2 else "").lower()[:30]
        message = (fields[3] if len(fields) > 3 else "")[:80] or f"Happy birthday {person}!"
        entry = {"month": month, "day": day, "person": person, "theme": theme, "message": message}
        pictures = media_for(fields[4] if len(fields) > 4 and fields[4] else person)
        if pictures:
            entry["backgrounds"] = pictures
        out.append(entry)
    return out


def pictures_in(folder: Path) -> list[Path]:
    try:
        return sorted(p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in MEDIA_TYPES and MEDIA_NAME.match(p.name))
    except (FileNotFoundError, NotADirectoryError, PermissionError):
        return []


def media_files() -> list[Path]:
    return pictures_in(MEDIA_DIR)


def media_for(person: str) -> list[str]:
    """Pictures named after the person: `Mic_001.jpg` (any case, any number)."""
    key = re.sub(r"\W", "", person).lower()
    return [p.name for p in media_files() if re.sub(r"\W", "", p.stem.rsplit("_", 1)[0]).lower() == key and "_" in p.stem]


def stored_events() -> list[dict]:
    """Every birthday, event and change to a built-in day.

    Until the admin page is in use (a PIN is set), birthdays.csv is the list, read fresh each
    time. The first read with a PIN set copies it into the database, and from then on the
    admin page is the one place to edit; the file stays as it was but isn't read again."""
    with lock, db() as conn:
        moved = conn.execute("SELECT 1 FROM flags WHERE name = 'birthdays-imported'").fetchone()
        if not moved:
            from_file = [from_birthday(b, f"e-{n:016x}") for n, b in enumerate(read_birthdays(BIRTHDAYS_PATH), 1)]
            if not gate.on:
                return from_file
            if from_file:  # an empty or unreadable file is tried again next time
                conn.executemany("INSERT OR IGNORE INTO events(id, data) VALUES (?, ?)", [(e["id"], json.dumps(e)) for e in from_file])
                conn.execute("INSERT INTO flags(name) VALUES ('birthdays-imported')")
                log.info("Copied %d birthdays from birthdays.csv; edit them on the admin page now.", len(from_file))
        return [json.loads(r["data"]) for r in conn.execute("SELECT data FROM events ORDER BY id")]


def shown_events() -> list[dict]:
    """stored_events without pictures whose file has gone."""
    there = {p.name for p in media_files() + pictures_in(UPLOADS_DIR)}
    return [{**e, "pictures": [n for n in e["pictures"] if n in there]} for e in stored_events()]


@app.get("/api/events")
def events(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return {"format": "score-keeper-events", "v": 1, "events": shown_events()}


@app.get("/api/birthdays")
def birthdays(response: Response):
    """The birthdays alone, in the shape app copies from before events existed ask for."""
    response.headers["Cache-Control"] = "no-store"
    return {"format": "score-keeper-birthdays", "v": 1, "birthdays": [to_birthday(e) for e in shown_events() if e["kind"] == "birthday" and e["when"]["type"] == "yearly"]}


@app.get("/api/gamedays")
def gamedays(response: Response):
    """Kickoff times of this season's Seahawks games, playoffs included once they're set.
    `games` is null when the schedule has never been read (apps use their built-in list).
    The pictures are the admin page's, or Media/Seahawks_001.jpg, ... until it has some."""
    response.headers["Cache-Control"] = "no-store"
    chosen = next((e["pictures"] for e in shown_events() if e["kind"] == "gameday"), [])
    return {"format": "score-keeper-gamedays", "v": 1, "games": schedule.games(), "backgrounds": chosen or media_for("Seahawks")}


# ---- Admin page (dist/admin/). Every call here has passed admin_refusal above. ----
class Pin(BaseModel):
    pin: str


@app.get("/api/admin/status")
def admin_status(request: Request):
    """What the page should show first: off, the PIN pad, or the list."""
    return {
        "on": gate.on, "problem": gate.problem, "https": over_https(request), "wait": gate.wait(),
        "unlocked": over_https(request) and gate.check(request.cookies.get(ADMIN_COOKIE, "")),
    }


@app.post("/api/admin/unlock")
def admin_unlock(given: Pin, response: Response):
    token = gate.unlock(given.pin.strip())
    if token is None:
        wait = gate.wait()
        if wait:
            minutes = -(-wait // 60)
            raise HTTPException(429, f"Too many wrong PINs. Try again in {minutes} minute{'' if minutes == 1 else 's'}.")
        raise HTTPException(403, "That's not the PIN.")
    # Out of reach of scripts, https only, and never sent along from another site.
    response.set_cookie(ADMIN_COOKIE, token, path="/api/admin", httponly=True, secure=True, samesite="strict")
    return {"unlocked": True}


@app.post("/api/admin/lock")
def admin_lock(request: Request, response: Response):
    gate.close(request.cookies.get(ADMIN_COOKIE, ""))
    response.delete_cookie(ADMIN_COOKIE, path="/api/admin", httponly=True, secure=True, samesite="strict")
    return {"unlocked": False}


@app.post("/api/admin/events")
def save_event(e: dict):
    """Add an entry (no id), or replace the one with that id."""
    stored = stored_events()  # also moves birthdays.csv over before the first change
    event_id = e.get("id") or f"e-{secrets.token_hex(8)}"
    if not isinstance(event_id, str) or not EVENT_ID.match(event_id):
        raise HTTPException(400, "That entry doesn't exist.")
    known = {x["id"] for x in stored}
    if event_id not in known and event_id.startswith("e-") and e.get("id"):
        raise HTTPException(404, "That entry was deleted on another device.")
    if event_id not in known and len(known) >= MAX_EVENTS:
        raise HTTPException(400, f"The list is full ({MAX_EVENTS}). Delete something first.")
    try:
        clean = clean_event(e, event_id, {p.name for p in media_files() + pictures_in(UPLOADS_DIR)})
    except BadEvent as err:
        raise HTTPException(400, str(err)) from None
    with lock, db() as conn:
        conn.execute("INSERT INTO events(id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data", (event_id, json.dumps(clean)))
    drop_unused_pictures()
    return clean


@app.delete("/api/admin/events/{event_id}")
def delete_event(event_id: str):
    """Delete an entry. For a built-in holiday or the game day pictures: back to the original."""
    stored_events()
    with lock, db() as conn:
        conn.execute("DELETE FROM events WHERE id = ?", (event_id,))
    drop_unused_pictures()
    return {"deleted": event_id}


@app.post("/api/admin/pictures")
async def add_picture(request: Request):
    """Store one picture (the request body is the file). An entry then refers to it by the
    name returned. The name is made up here and never reused, so devices that keep pictures
    by name can't show an old one."""
    return await run_in_threadpool(store_picture, await request.body())


def store_picture(data: bytes) -> dict:
    try:
        clean, ext = clean_picture(data)
    except BadPicture as err:
        raise HTTPException(400, str(err)) from None
    drop_unused_pictures()
    with uploads_lock:
        there = pictures_in(UPLOADS_DIR)
        if len(there) >= MAX_UPLOADS or sum(p.stat().st_size for p in there) + len(clean) > MAX_UPLOAD_BYTES:
            raise HTTPException(400, "The server's picture space is full. Remove some pictures first.")
        # No underscore: Media/<person>_001.jpg is how pictures are matched to a name.
        path = UPLOADS_DIR / f"event-{secrets.token_hex(8)}{ext}"
        try:
            UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix(".tmp")
            tmp.write_bytes(clean)
            tmp.replace(path)
        except OSError as err:
            log.warning("Picture not saved: %s", err)
            raise HTTPException(500, "The server couldn't save the picture.") from None
    return {"name": path.name}


def drop_unused_pictures():
    """Delete uploaded pictures that no entry has used for a day (replaced ones, or added
    and never saved)."""
    used = {n for e in stored_events() for n in e["pictures"]}
    with uploads_lock:
        for p in pictures_in(UPLOADS_DIR):
            try:
                if p.name in used:
                    os.utime(p)  # the day starts when it stops being used
                elif time.time() - p.stat().st_mtime > UNUSED_S:
                    p.unlink()
            except OSError as err:
                log.warning("Unused picture not deleted: %s", err)


@app.get("/api/media/{name}")
def media(name: str):
    """One background picture, from Media/ or the admin page's uploads (by exact file name)."""
    match = next((p for p in media_files() + pictures_in(UPLOADS_DIR) if p.name == name), None)
    if match is None:
        raise HTTPException(404, "No such picture.")
    return FileResponse(match, media_type=MEDIA_TYPES[match.suffix.lower()], headers={"Cache-Control": "max-age=3600", "X-Content-Type-Options": "nosniff"})


@app.get("/api/achievements")
def achievements(response: Response):
    """The house achievements list, read fresh from the data folder each time, so an edit
    shows up on the next app refresh. `achievements` is null when there's no file (the
    apps then use their built-in list). The apps check each entry; here the file only has
    to be a JSON list in the right wrapper. A file that doesn't parse is reported back so
    the app can say so, and the apps keep using what they had."""
    response.headers["Cache-Control"] = "no-store"
    out = {"format": "score-keeper-achievements", "v": 1, "achievements": None}
    try:
        text = ACHIEVEMENTS_PATH.read_text(encoding="utf-8-sig")
    except (FileNotFoundError, IsADirectoryError, PermissionError, UnicodeDecodeError):
        return out
    try:
        data = json.loads(text)
    except json.JSONDecodeError as e:
        return {**out, "error": f"achievements.json line {e.lineno}: {e.msg}"}
    items = data.get("achievements") if isinstance(data, dict) else data
    if not isinstance(items, list):
        return {**out, "error": 'achievements.json needs an "achievements" list'}
    out = {**out, "achievements": items[:500]}
    if isinstance(data, dict) and isinstance(data.get("since"), str):
        out["since"] = data["since"][:10]
    return out


@app.get("/")
def root():
    return RedirectResponse("/ipad/")


if DIST.is_dir():
    app.mount("/", StaticFiles(directory=DIST, html=True), name="apps")
