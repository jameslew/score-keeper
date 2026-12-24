"""The admin page's lock: one PIN, set as ADMIN_PIN in the server's own configuration (never
in this public repo). Without a good PIN the admin page is off.

Wrong tries are counted for everyone together, not per address: behind the reverse proxy the
devices at home can share one address, and an address header can be made up.
"""
import hmac
import logging
import secrets
import threading
import time
from typing import Callable, Optional

MIN_PIN = 6
TRIES = 5
LOCKED_S = 15 * 60
SESSION_S = 30 * 60  # since last use
MAX_SESSIONS = 20

log = logging.getLogger("score-keeper")


def pin_problem(pin: str) -> Optional[str]:
    """Why this PIN can't be used, or None."""
    if not pin:
        return "not set"
    if "REPLACE_WITH" in pin:
        return "still the placeholder"
    if len(pin) < MIN_PIN:
        return "too short"
    steps = {ord(b) - ord(a) for a, b in zip(pin, pin[1:])}
    if steps in ({0}, {1}, {-1}):
        return "too easy to guess"
    return None


class Gate:
    def __init__(self, pin: str, clock: Callable[[], float] = time.monotonic):
        self.problem = pin_problem(pin)
        self._pin = b"" if self.problem else pin.encode()
        self._clock = clock
        self._lock = threading.Lock()
        self._wrong = 0
        self._locked_until: Optional[float] = None
        self._sessions: dict[str, float] = {}  # token -> when it runs out

    @property
    def on(self) -> bool:
        return self.problem is None

    def wait(self) -> int:
        """Seconds until the PIN can be tried again; 0 when it can be now."""
        until = self._locked_until
        return max(0, int(until - self._clock()) + 1) if until is not None and self._clock() < until else 0

    def unlock(self, pin: str) -> Optional[str]:
        """A session token, or None for a wrong PIN or while locked."""
        with self._lock:
            if not self.on or self.wait():
                return None
            if not hmac.compare_digest(pin.encode("utf-8", "replace"), self._pin):
                self._wrong += 1
                if self._wrong >= TRIES:
                    self._wrong = 0
                    self._locked_until = self._clock() + LOCKED_S
                    log.warning("Admin page: %d wrong PINs, locked for %d minutes.", TRIES, LOCKED_S // 60)
                return None
            self._wrong = 0
            now = self._clock()
            live = {t: end for t, end in self._sessions.items() if end > now}
            while len(live) >= MAX_SESSIONS:
                del live[min(live, key=live.get)]
            token = secrets.token_urlsafe(32)
            self._sessions = {**live, token: now + SESSION_S}
            return token

    def check(self, token: str) -> bool:
        """Whether this session is open; using it keeps it open."""
        with self._lock:
            now = self._clock()
            if not self.on or self._sessions.get(token, 0) <= now:
                return False
            self._sessions[token] = now + SESSION_S
            return True

    def close(self, token: str):
        with self._lock:
            self._sessions.pop(token, None)
