"""Birthdays, calendar events, and changes to the built-in holidays and game days, as edited
on the admin page. This file is the shape of one entry; server/app.py stores them.

{
  "id": "e-1f2e3d...",          # holiday-<theme id> for a change to a built-in holiday,
                                # gameday for the game day pictures, else made up here
  "kind": "birthday" | "event" | "holiday" | "gameday",
  "name": "Groundhog Day",      # a birthday's is the person's name
  "when": {"type": "yearly", "month": 2, "day": 2}
        | {"type": "weekday", "month": 5, "weekday": 0-6 (Sunday = 0), "nth": 1-5 (5 = last)}
        | {"type": "once", "date": "2027-04-04"},
  "before": 0, "after": 0,      # days it also shows before and after the day itself
  "theme": "emerald-city",      # a theme id; the apps know which exist
  "message": "...",             # banner on the day itself; may be empty
  "priority": "all" | "gameday" | "holiday" | "season" | "default",   # see src/events.js
  "pictures": ["event-....jpg"],
  "off": false                  # holidays only: don't show it
}
"""
import re
from datetime import date

KINDS = ("birthday", "event", "holiday", "gameday")
THEME = re.compile(r"^[a-z0-9][a-z0-9-]{0,30}$")
EVENT_ID = re.compile(r"^(e-[0-9a-f]{16}|holiday-[a-z0-9][a-z0-9-]{0,30}|gameday)$")
MONTH_DAYS = (31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)
MAX_AROUND = 60
MAX_PICTURES = 20


class BadEvent(ValueError):
    """The message is shown to the person editing."""


def _int(v, lo: int, hi: int, what: str) -> int:
    if not isinstance(v, int) or isinstance(v, bool) or not lo <= v <= hi:
        raise BadEvent(f"{what} must be {lo} to {hi}.")
    return v


def _text(v, most: int, what: str) -> str:
    if not isinstance(v, str):
        raise BadEvent(f"{what} must be text.")
    v = " ".join(v.split())
    if len(v) > most:
        raise BadEvent(f"{what} can be at most {most} characters.")
    return v


def clean_when(w) -> dict:
    if not isinstance(w, dict):
        raise BadEvent("Pick a date.")
    kind = w.get("type")
    if kind == "yearly":
        month = _int(w.get("month"), 1, 12, "The month")
        return {"type": kind, "month": month, "day": _int(w.get("day"), 1, MONTH_DAYS[month - 1], "The day")}
    if kind == "weekday":
        return {
            "type": kind,
            "month": _int(w.get("month"), 1, 12, "The month"),
            "weekday": _int(w.get("weekday"), 0, 6, "The weekday"),
            "nth": _int(w.get("nth"), 1, 5, "The week"),
        }
    if kind == "once":
        try:
            day = date.fromisoformat(str(w.get("date")))
        except ValueError:
            raise BadEvent("Pick a date.") from None
        if not 2000 <= day.year <= 2199:
            raise BadEvent("Pick a date.")
        return {"type": kind, "date": day.isoformat()}
    raise BadEvent("Pick a date.")


def clean_event(e, event_id: str, pictures: set[str]) -> dict:
    """The entry as it will be stored, or BadEvent. `pictures`: the file names that exist."""
    if not isinstance(e, dict) or e.get("kind") not in KINDS:
        raise BadEvent("That isn't a birthday or an event.")
    kind = e["kind"]
    if (kind == "holiday") != event_id.startswith("holiday-") or (kind == "gameday") != (event_id == "gameday"):
        raise BadEvent("That entry can't change its kind.")
    names = e.get("pictures", [])
    if not isinstance(names, list) or len(names) > MAX_PICTURES:
        raise BadEvent(f"At most {MAX_PICTURES} pictures each.")
    if not all(isinstance(n, str) and n in pictures for n in names):
        raise BadEvent("One of the pictures is no longer on the server. Remove it and add it again.")
    out = {"id": event_id, "kind": kind, "pictures": list(dict.fromkeys(names))}
    if kind == "gameday":
        return out
    name = _text(e.get("name", ""), 40, "The name")
    if not name:
        raise BadEvent("Give it a name.")
    theme = e.get("theme", "")
    if not isinstance(theme, str) or not THEME.match(theme):
        raise BadEvent("Pick the colors.")
    allowed = ("all", "gameday", "holiday", "season" if kind == "holiday" else "default")
    if e.get("priority") not in allowed:
        raise BadEvent("Pick what wins when something else is on.")
    out |= {
        "name": name,
        "when": clean_when(e.get("when")),
        "before": 0 if kind == "birthday" else _int(e.get("before", 0), 0, MAX_AROUND, "Days before"),
        "after": 0 if kind == "birthday" else _int(e.get("after", 0), 0, MAX_AROUND, "Days after"),
        "theme": theme,
        "message": _text(e.get("message", ""), 80, "The message"),
        "priority": e["priority"],
    }
    if kind == "holiday":
        out["off"] = e.get("off") is True
    return out


def from_birthday(b: dict, event_id: str) -> dict:
    """An entry from one line of birthdays.csv (as read_birthdays gives it)."""
    pack = b["theme"] if THEME.match("birthday-" + b["theme"]) else "party"
    return {
        "id": event_id, "kind": "birthday", "name": b["person"],
        "when": {"type": "yearly", "month": b["month"], "day": min(b["day"], MONTH_DAYS[b["month"] - 1])},
        "before": 0, "after": 0, "theme": "birthday-" + (pack or "party"), "message": b["message"], "priority": "all",
        "pictures": b.get("backgrounds", [])[:MAX_PICTURES],
    }


def to_birthday(e: dict) -> dict:
    """The older shape, for app copies from before events existed (GET /api/birthdays)."""
    theme = e["theme"]
    out = {
        "month": e["when"]["month"], "day": e["when"]["day"], "person": e["name"],
        "theme": theme[len("birthday-"):] if theme.startswith("birthday-") else "party",
        "message": e["message"] or f"Happy birthday {e['name']}!",
    }
    if e["pictures"]:
        out["backgrounds"] = e["pictures"]
    return out
