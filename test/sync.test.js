import {test} from 'node:test';
import assert from 'node:assert/strict';
import {HISTORY_MAX} from '../src/session.js';
import {localChanges, applyRemote, normalizeServer, authHeaders, syncErrorMessage, setupLink, keyFromHash} from '../src/sync.js';

// A stand-in for server/app.py: newest revision per key wins, every accepted change gets
// the next sequence number, the answer has changes after `since` plus each key sent.
function fakeServer() {
  const rows = new Map();
  let seq = 0;
  return {
    rows,
    sync({since, changes}) {
      for (const c of changes) {
        const old = rows.get(c.key);
        if (old && old.rev >= c.rev) continue;
        rows.set(c.key, {key: c.key, rev: c.rev, row: c.row, seq: ++seq});
      }
      const out = [...rows.values()].filter((r) => r.seq > since).sort((a, b) => a.seq - b.seq);
      const extra = changes.filter((c) => !out.some((r) => r.key === c.key)).map((c) => rows.get(c.key));
      return {cursor: seq, changes: [...extra, ...out]};
    },
  };
}
function device() {
  return {history: [], known: {}, cursor: 0};
}
function run(dev, server, now) {
  const res = server.sync({since: dev.cursor, changes: localChanges(dev.history, dev.known, now)});
  const m = applyRemote(dev.history, dev.known, res.changes);
  dev.history = m.history;
  dev.known = m.known;
  dev.cursor = res.cursor;
}
const row = (key, endedAt, extra = {}) => ({key, gameId: 'rummy', endedAt, players: ['A', 'B'], totals: [10, 5], winners: [0], finished: true, ...extra});

test('two devices end up with the same history', () => {
  const s = fakeServer();
  const a = device();
  const b = device();
  a.history = [row('rummy:1', 100)];
  b.history = [row('rummy:2', 200)];
  run(a, s, 1000);
  run(b, s, 1001);
  run(a, s, 1002);
  assert.deepEqual(a.history.map((h) => h.key), ['rummy:2', 'rummy:1']);
  assert.deepEqual(b.history, a.history);
  // Nothing left to send after a clean sync.
  assert.deepEqual(localChanges(a.history, a.known, 2000), []);
  assert.deepEqual(localChanges(b.history, b.known, 2000), []);
});

test('a reopened game (row removed) is removed on other devices too', () => {
  const s = fakeServer();
  const a = device();
  const b = device();
  a.history = [row('rummy:1', 100)];
  run(a, s, 1000);
  run(b, s, 1001);
  assert.equal(b.history.length, 1);
  a.history = []; // Undo reopened the game on A
  const sent = localChanges(a.history, a.known, 1500);
  assert.deepEqual(sent, [{key: 'rummy:1', rev: 1500, row: null}]);
  run(a, s, 1500);
  run(b, s, 1600);
  assert.equal(b.history.length, 0);
  assert.deepEqual(b.known, {});
  // Finishing it again later brings it back everywhere.
  a.history = [row('rummy:1', 2000, {totals: [30, 5]})];
  run(a, s, 2000);
  run(b, s, 2001);
  assert.deepEqual(b.history[0].totals, [30, 5]);
});

test('a newer copy wins over an older one', () => {
  const s = fakeServer();
  const a = device();
  const b = device();
  a.history = [row('rummy:1', 100)];
  run(a, s, 1000);
  run(b, s, 1001);
  b.history = [row('rummy:1', 300, {totals: [99, 1]})];
  run(b, s, 1002);
  run(a, s, 1003);
  assert.deepEqual(a.history[0].totals, [99, 1]);
  // A stale device can't overwrite it: the server keeps the newer revision.
  const c = device();
  c.history = [row('rummy:1', 150, {totals: [0, 0]})];
  run(c, s, 1004);
  assert.deepEqual(c.history[0].totals, [99, 1]);
  assert.deepEqual(localChanges(c.history, c.known, 1005), []);
});

test('a row that only fell off a full history is not deleted elsewhere', () => {
  const full = Array.from({length: HISTORY_MAX}, (_, i) => row(`rummy:${i + 10}`, 1000 + i));
  const known = Object.fromEntries([...full.map((h) => [h.key, h.endedAt]), ['rummy:old', 5]]);
  assert.deepEqual(localChanges(full, known, 9999), []);
});

test('an import is sent as new rows', () => {
  const a = device();
  a.history = [row('yahtzee:5', 50, {gameId: 'yahtzee'})];
  assert.equal(localChanges(a.history, a.known, 1)[0].row.key, 'yahtzee:5');
});

test('normalizeServer', () => {
  assert.equal(normalizeServer('scores.example.org'), 'https://scores.example.org');
  assert.equal(normalizeServer(' https://scores.example.org/ '), 'https://scores.example.org');
  assert.equal(normalizeServer('nas.local:8001', 'http:'), 'http://nas.local:8001');
  assert.equal(normalizeServer(''), '');
  assert.throws(() => normalizeServer('http://nas.local:8001', 'https:'), /must be https/);
});

test('a deleted game is gone everywhere, including the copy kept as the current game', async () => {
  const {deleteGame, forgetGames, historyRow, syncHistory} = await import('../src/session.js');
  const {RUMMY, newGame, apply} = await import('../src/engine.js');
  let g = {...newGame(RUMMY, ['A', 'B']), startedAt: 10, updatedAt: 10};
  for (const e of [{t: 'score', p: 0, r: 0, v: 5}, {t: 'score', p: 1, r: 0, v: 3}, {t: 'end'}]) g = apply(RUMMY, g, e);
  g = {...g, updatedAt: 100};
  const s = fakeServer();
  const a = device();
  const b = device();
  a.history = syncHistory([], g);
  run(a, s, 200);
  run(b, s, 201);
  assert.equal(b.history.length, 1);
  // B deletes it.
  ({history: b.history} = deleteGame({history: b.history, game: null, prevGame: null}, a.history[0].key));
  run(b, s, 300);
  // A syncs: row gone, and its current game (the same finished game) is dropped too,
  // so the history doesn't put the row back.
  const before = s.sync({since: a.cursor, changes: []}).changes.filter((c) => !c.row);
  run(a, s, 301);
  assert.equal(a.history.length, 0);
  const left = forgetGames({history: a.history, game: g, prevGame: null}, before);
  assert.equal(left.game, null);
  assert.equal(syncHistory(a.history, left.game).length, 0);
  // A game changed after the delete is kept.
  const newer = {...g, updatedAt: 999};
  assert.equal(forgetGames({history: [], game: newer, prevGame: null}, before).game, newer);
  // Deleting the current game locally drops it as well.
  assert.equal(deleteGame({history: syncHistory([], g), game: g, prevGame: null}, historyRow(g, true).key).game, null);
});

test('access key header only when a key was entered', () => {
  assert.deepEqual(authHeaders(''), {});
  assert.deepEqual(authHeaders(undefined), {});
  assert.deepEqual(authHeaders('  abc123 '), {Authorization: 'Bearer abc123'});
  assert.match(syncErrorMessage(401), /access key/);
  assert.equal(syncErrorMessage(500), 'The server answered 500.');
});

test('setup link carries the key in the fragment and reads back', () => {
  const link = setupLink('https://scores.example.org', ' a b&c ');
  assert.equal(link, 'https://scores.example.org/ipad/#key=a%20b%26c');
  assert.equal(keyFromHash(new URL(link).hash), 'a b&c');
  assert.equal(keyFromHash(''), '');
  assert.equal(keyFromHash('#other=1'), '');
  assert.equal(keyFromHash('#key=%E0%A4%A'), '');
});
