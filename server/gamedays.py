"""The Seahawks' game schedule, for the iPad app's game day theme.

Read from ESPN's public schedule feed (no key, but undocumented) and kept in the data
folder, so the days are still known when the feed is down. Kickoffs move during the season
and playoff games are added as they are set, so the copy is refreshed a few times a day,
when an app asks for it. Nothing about this server or its users is sent.
"""
import json
import logging
import re
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Optional
from urllib.request import Request, urlopen

FEED = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/sea/schedule?season={season}&seasontype={kind}"
KINDS = (1, 2, 3)  # preseason, regular season, playoffs
FRESH_S = 6 * 3600
RETRY_S = 3600  # after a failure
KICKOFF = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?Z$")
OFF = {"STATUS_POSTPONED", "STATUS_CANCELED"}

log = logging.getLogger("score-keeper")


def fetch(url: str) -> dict:
    req = Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; schedule reader)", "Accept": "application/json"})
    with urlopen(req, timeout=8) as res:
        return json.loads(res.read(5_000_000))


def season_of(now: datetime) -> int:
    """A season is named for the year it starts in; its playoffs end in February."""
    return now.year if now.month >= 3 else now.year - 1


def kickoffs(data: dict) -> list[str]:
    """Kickoff times (UTC) in one feed answer. A game whose time isn't set yet is left out:
    its date is only a placeholder until the league picks the day."""
    out = []
    for e in data["events"]:
        when = e.get("date")
        status = ((e.get("competitions") or [{}])[0].get("status") or {}).get("type", {}).get("name")
        if isinstance(when, str) and KICKOFF.match(when) and e.get("timeValid") is not False and status not in OFF:
            out.append(when)
    return out


class Schedule:
    def __init__(self, path: Path, fetch: Callable[[str], dict] = fetch):
        self.path = path
        self.fetch = fetch
        self.lock = threading.Lock()
        self.tried = 0.0

    def _saved(self) -> dict:
        try:
            saved = json.loads(self.path.read_text(encoding="utf-8"))
            if isinstance(saved.get("games"), list) and isinstance(saved.get("fetched"), (int, float)):
                return saved
        except (OSError, ValueError, AttributeError):
            pass
        return {"games": None, "fetched": 0}

    def games(self, now: Optional[float] = None) -> Optional[list[str]]:
        """Kickoffs this season, oldest first; None if the feed has never been read."""
        now = time.time() if now is None else now
        with self.lock:
            saved = self._saved()
            if now - saved["fetched"] < FRESH_S or now - self.tried < RETRY_S:
                return saved["games"]
            self.tried = now
            try:
                season = season_of(datetime.fromtimestamp(now, timezone.utc))
                games = sorted({k for kind in KINDS for k in kickoffs(self.fetch(FEED.format(season=season, kind=kind)))})
                if not games:
                    raise ValueError("no games in the feed")
            except Exception as e:  # whatever goes wrong with the feed, the last copy carries on
                log.warning("Game schedule not refreshed: %s", e)
                return saved["games"]
            try:
                tmp = self.path.with_suffix(".tmp")
                tmp.write_text(json.dumps({"fetched": now, "games": games}), encoding="utf-8")
                tmp.replace(self.path)
            except OSError as e:
                log.warning("Game schedule not saved: %s", e)
            return games
