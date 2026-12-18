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
import json
import re
import os
import sqlite3
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = Path(os.getenv("DATABASE_PATH", str(ROOT / "data" / "score-keeper.db"))).expanduser()
DIST = Path(os.getenv("STATIC_DIR", str(ROOT / "dist")))
# Web pages on other addresses that may sync here (the GitHub Pages copy by default).
# Family birthdays (see birthdays.example.csv). Kept in the data folder, never in the repo.
BIRTHDAYS_PATH = Path(os.getenv("BIRTHDAYS_PATH", str(DB_PATH.parent / "birthdays.csv"))).expanduser()
# Birthday background pictures (private photos/art), also only in the data folder:
# Media/<person>_001.jpg, <person>_002.png, ... The app shows one, faded, behind the sheet.
MEDIA_DIR = Path(os.getenv("MEDIA_DIR", str(DB_PATH.parent / "Media"))).expanduser()
MEDIA_TYPES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
MEDIA_NAME = re.compile(r"^[\w][\w .-]{0,80}$")


# Achievements list (see src/achievements.json for the built-in one and its format). A copy
# in the data folder replaces the built-in list on every device that syncs here.
ACHIEVEMENTS_PATH = Path(os.getenv("ACHIEVEMENTS_PATH", str(DB_PATH.parent / "achievements.json"))).expanduser()
ORIGINS = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "https://jameslew.github.io").split(",") if o.strip()]
# Any game id the apps define (yahtzee, rummy, farkle, ...): short lowercase names.
GAME_ID = re.compile(r"^[a-z][a-z0-9-]{0,31}$")
MAX_CHANGES = 1000
MAX_GAME_BYTES = 64_000  # a long game is a few KB

app = FastAPI(title="Score Keeper sync", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_methods=["GET", "POST", "DELETE"], allow_headers=["Content-Type"], max_age=86400)
lock = threading.Lock()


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
    return {"app": "score-keeper-sync", "version": app.version}


@app.post("/api/history/sync")
def sync(req: SyncRequest):
    """Send local changes, get back everything newer than `since` (plus the current copy
    of every key sent). For each key the higher revision wins; ties keep the stored copy."""
    if len(req.changes) > MAX_CHANGES:
        raise HTTPException(413, f"At most {MAX_CHANGES} changes per request.")
    with lock, db() as conn:
        seq = conn.execute("SELECT COALESCE(MAX(seq), 0) FROM history").fetchone()[0]
        for c in req.changes:
            if not c.key or len(c.key) > 80:
                continue
            row = None
            if c.row is not None:
                row = clean_row(c.key, c.rev, c.row)
                if row is None:
                    continue
            old = conn.execute("SELECT rev FROM history WHERE key = ?", (c.key,)).fetchone()
            if old and old["rev"] >= c.rev:
                continue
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


def media_files() -> list[Path]:
    try:
        return sorted(p for p in MEDIA_DIR.iterdir() if p.is_file() and p.suffix.lower() in MEDIA_TYPES and MEDIA_NAME.match(p.name))
    except (FileNotFoundError, NotADirectoryError, PermissionError):
        return []


def media_for(person: str) -> list[str]:
    """Pictures named after the person: `Mic_001.jpg` (any case, any number)."""
    key = re.sub(r"\W", "", person).lower()
    return [p.name for p in media_files() if re.sub(r"\W", "", p.stem.rsplit("_", 1)[0]).lower() == key and "_" in p.stem]


@app.get("/api/birthdays")
def birthdays(response: Response):
    """The family birthday list, read fresh from the data folder each time (so edits to
    the file show up without a restart). Empty when there's no file."""
    response.headers["Cache-Control"] = "no-store"
    return {"format": "score-keeper-birthdays", "v": 1, "birthdays": read_birthdays(BIRTHDAYS_PATH)}


@app.get("/api/media/{name}")
def media(name: str):
    """One birthday background picture from the data folder's Media/ (by exact file name)."""
    match = next((p for p in media_files() if p.name == name), None)
    if match is None:
        raise HTTPException(404, "No such picture.")
    return FileResponse(match, media_type=MEDIA_TYPES[match.suffix.lower()], headers={"Cache-Control": "max-age=3600"})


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
