import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RUMMY, YAHTZEE, newGame, apply, deriveState} from '../src/engine.js';
import {historyRow, syncHistory, nameSuggestions, reorderPlayers, exportHistory, importHistory, isValidGame} from '../src/session.js';

const play = (def, players, events, t = 1000) => {
  let g = {...newGame(def, players), startedAt: t, updatedAt: t + 10};
  for (const e of events) g = apply(def, g, e);
  return g;
};

test('syncHistory adds a finished game and removes it when reopened', () => {
  const g = play(RUMMY, ['A', 'B'], [{t: 'score', p: 0, r: 0, v: 10}, {t: 'score', p: 1, r: 0, v: 5}, {t: 'end'}]);
  const h = syncHistory([], g);
  assert.equal(h.length, 1);
  assert.deepEqual(h[0].winners, [0]);
  const reopened = {...g, events: g.events.slice(0, -1)};
  assert.equal(syncHistory(h, reopened).length, 0);
});

test('nameSuggestions: recent first, de-duplicated, minus lineup, by prefix', () => {
  const now = 100 * 864e5;
  const history = [
    {players: ['anne', 'Bob'], endedAt: now - 2 * 864e5},
    {players: ['Anne', 'Carl'], endedAt: now - 864e5},
    {players: ['Old'], endedAt: now - 40 * 864e5},
  ];
  assert.deepEqual(nameSuggestions({history, lineup: ['Carl'], now}), ['Anne', 'Bob']);
  assert.deepEqual(nameSuggestions({history, typed: 'b', now}), ['Bob']);
});

test('reorderPlayers moves scores and pins past dealers', () => {
  let g = play(RUMMY, ['A', 'B', 'C'], [{t: 'dealer', p: 0, r: 0}, {t: 'score', p: 0, r: 0, v: 7}, {t: 'score', p: 1, r: 0, v: 8}, {t: 'score', p: 2, r: 0, v: 9}]);
  g = reorderPlayers(g, [2, 0, 1]);
  const st = deriveState(RUMMY, g);
  assert.deepEqual(g.players, ['C', 'A', 'B']);
  assert.deepEqual(st.hands[0], [9, 7, 8]);
  assert.equal(g.players[st.dealerOf(0)], 'A');
  assert.ok(isValidGame(g));
});

test('history export round-trips and import merges by key', () => {
  const a = historyRow(play(YAHTZEE, ['A'], [{t: 'end'}], 1), true);
  const b = historyRow(play(RUMMY, ['A', 'B'], [{t: 'end'}], 2), true);
  const file = JSON.parse(JSON.stringify(exportHistory([a, b], 5)));
  const res = importHistory([a], file);
  assert.equal(res.added, 1);
  assert.equal(res.history.length, 2);
  assert.equal(importHistory(res.history, file).added, 0);
  const bad = {...file, history: [...file.history, {key: 'x', gameId: 'nope'}]};
  assert.equal(importHistory([], bad).skipped, 1);
  assert.throws(() => importHistory([], {foo: 1}));
});
