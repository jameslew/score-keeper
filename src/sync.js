// History sync with an optional Score Keeper server (for example a container on a home
// NAS). Pure functions over plain data, like session.js: no fetch, no storage, no clock.
//
// Every history row has a key (game id + start time) and a revision, its endedAt. A
// row that disappears from the local history (Undo reopened that game) is sent as a
// tombstone, {key, rev: now, row: null}, so other devices drop it too. For each key the
// newest revision wins, on the server and on every device.
//
// The client keeps `known`: the revision of each local row as last agreed with the
// server. Anything that differs from `known` is a local change to send.
import {HISTORY_MAX} from './session.js';

export const SYNC_FORMAT = 'score-keeper-sync';

// What to send: rows that are new or changed since the last sync, plus tombstones for
// rows that went away. A row that only fell off the end of a full history (the 200 cap)
// is not a deletion, so it is forgotten instead of being deleted everywhere.
export function localChanges(history, known, now) {
  const changes = [];
  const here = new Set();
  for (const row of history) {
    here.add(row.key);
    if (known[row.key] !== row.endedAt) changes.push({key: row.key, rev: row.endedAt, row});
  }
  const full = history.length >= HISTORY_MAX;
  const oldest = full ? Math.min(...history.map((h) => h.endedAt)) : -Infinity;
  for (const [key, rev] of Object.entries(known)) {
    if (here.has(key) || (full && rev <= oldest)) continue;
    changes.push({key, rev: Math.max(now, rev + 1), row: null});
  }
  return changes;
}

// Apply the server's answer to a sync (in server order) to the local history. The
// answer holds every change since our cursor plus the current copy of each key we sent. Returns the new
// history and the new `known` map. Only rows that are kept locally are remembered.
export function applyRemote(history, known, remote) {
  const byKey = new Map(history.map((h) => [h.key, h]));
  const agreed = {...known};
  for (const c of remote) {
    const mine = byKey.get(c.key);
    if (c.row) {
      if (!mine || c.rev >= mine.endedAt) byKey.set(c.key, {...c.row, key: c.key, endedAt: c.rev});
    } else if (mine && mine.endedAt <= c.rev) byKey.delete(c.key);
    if (c.row) agreed[c.key] = c.rev;
    else delete agreed[c.key];
  }
  const next = [...byKey.values()].sort((a, b) => b.endedAt - a.endedAt).slice(0, HISTORY_MAX);
  const kept = new Set(next.map((h) => h.key));
  for (const k of Object.keys(agreed)) if (!kept.has(k)) delete agreed[k];
  // A key we still hold but the server has an older (or no) copy of stays out of `known`
  // at its local revision, so it is sent again next time.
  for (const h of next) if (agreed[h.key] !== undefined && agreed[h.key] !== h.endedAt) delete agreed[h.key];
  return {history: next, known: agreed};
}

// The server address as typed ("scores.example.org", "https://nas.local:8443/") to a
// clean origin-like base without a trailing slash. Plain http is only allowed when the
// page itself is http (a browser blocks http calls from an https page).
export function normalizeServer(input, pageProtocol = 'https:') {
  let s = String(input || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = `${pageProtocol === 'http:' ? 'http' : 'https'}://${s}`;
  const u = new URL(s);
  if (u.protocol === 'http:' && pageProtocol === 'https:') throw new Error('This page is https, so the server must be https too.');
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
}

// Request headers that carry the server's access key (see server/app.py, SYNC_TOKEN), if
// one was entered. A server without a key ignores them.
export function authHeaders(key) {
  const k = String(key ?? '').trim();
  return k ? {Authorization: `Bearer ${k}`} : {};
}

// What to tell the person when the server refuses a sync.
export function syncErrorMessage(status) {
  if (status === 401) return 'The server needs its access key. Open Sync and enter it.';
  if (status === 413) return 'The server refused the upload as too large.';
  return `The server answered ${status}.`;
}

// Setup link: the server's own copy of the app with the access key in the address
// fragment (#key=...). A fragment never leaves the device, so the key isn't sent to the
// server or written to proxy logs. Opening the link saves the key on that device.
export function setupLink(server, key, path = '/ipad/') {
  return `${server}${path}#key=${encodeURIComponent(String(key).trim())}`;
}
export function keyFromHash(hash) {
  const m = /^#key=([^&]+)/.exec(String(hash || ''));
  if (!m) return '';
  try {
    return decodeURIComponent(m[1]).trim();
  } catch {
    return '';
  }
}
