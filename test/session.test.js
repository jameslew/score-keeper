import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GAMES, RUMMY, YAHTZEE, newGame, apply, deriveState} from '../src/engine.js';
import {historyRow, syncHistory, swapPrevious, previousOffer, cancelGame, hasScores, isTouched, nameSuggestions, reorderPlayers, completeOrder, exportHistory, importHistory, isValidGame, rowGame} from '../src/session.js';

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

test('history rows carry the full game; import keeps it only when it matches and replays', () => {
  const g = play(RUMMY, ['A', 'B'], [{t: 'score', p: 0, r: 0, v: 10}, {t: 'score', p: 1, r: 0, v: 5}, {t: 'end'}]);
  const row = historyRow(g, true);
  assert.equal(row.game.events.length, 3);
  assert.ok(isValidGame(rowGame(row)));
  const file = JSON.parse(JSON.stringify(exportHistory([row], 1)));
  assert.equal(importHistory([], file).history[0].game.events.length, 3);
  // A game that belongs to another row, or doesn't replay, is dropped; the summary stays.
  const wrong = {...row, key: 'rummy:999'};
  const broken = {...row, game: {...row.game, events: [{t: 'score', p: 7, r: 0, v: 1}]}};
  const res = importHistory([], {format: 'score-keeper-history', v: 1, history: [wrong, broken]});
  assert.equal(res.history.length, 2);
  assert.ok(res.history.every((h) => h.game === undefined && h.totals.length === 2));
});

test('completeOrder: one tap rotates, untapped players keep their seats', () => {
  assert.deepEqual(completeOrder([2], 4), [2, 3, 0, 1]);
  assert.deepEqual(completeOrder([0], 3), [0, 1, 2]);
  assert.deepEqual(completeOrder([3, 0], 4), [3, 0, 1, 2]);
  assert.deepEqual(completeOrder([1, 3], 4), [1, 3, 0, 2]);
  assert.deepEqual(completeOrder([2, 0, 1], 4), [2, 0, 1, 3]);
});

test('leaderboard week: calendar week Monday to Sunday, outright wins only, top 3', async () => {
  const {leaderboard} = await import('../src/session.js');
  const thu = new Date(2026, 11, 17, 20).getTime(); // Thu Dec 17 2026
  const at = (day, h = 20) => new Date(2026, 11, day, h).getTime();
  const row = (players, winners, endedAt, finished = true) => ({players, winners, endedAt, finished, totals: players.map(() => 0)});
  const history = [
    row(['Jim', 'Ann'], [0], at(14, 1)), // Monday just after midnight: counts
    row(['jim', 'Ann'], [0], at(17)),
    row(['Ann', 'Kit'], [0], at(16)),
    row(['Kit', 'Sam'], [0], at(15)),
    row(['Sam', 'Jim'], [0], at(13)), // last Sunday: no
    row(['Sam', 'Jim'], [0, 1], at(16)), // tie: no
    row(['Sam'], [0], at(16)), // solo: no
    row(['Zed', 'Jim'], [0], at(16), false), // not finished: no
  ];
  const w = leaderboard(history, 'week', thu);
  assert.equal(w.start, new Date(2026, 11, 14).getTime());
  assert.equal(w.end, new Date(2026, 11, 20).getTime());
  assert.deepEqual(w.leaders, [{name: 'jim', wins: 2}, {name: 'Ann', wins: 1}, {name: 'Kit', wins: 1}]);
});

test('leaderboard periods: month, 90 days, year and all time end today and include their first day', async () => {
  const {leaderboard, leaderPeriod} = await import('../src/session.js');
  const at = (y, m, d, h = 0) => new Date(y, m - 1, d, h).getTime();
  const now = at(2026, 12, 23, 20);
  const firsts = {month: at(2026, 11, 23), days90: at(2026, 9, 25), year: at(2025, 12, 23)};
  const win = (name, endedAt) => ({players: [name, 'Zed'], winners: [0], endedAt, finished: true, totals: [1, 0]});
  for (const [range, first] of Object.entries(firsts)) {
    const w = leaderboard([win('In', first), win('Out', first - 1), win('Today', now), win('Tomorrow', at(2026, 12, 24))], range, now);
    assert.deepEqual([w.start, w.end], [first, at(2026, 12, 23)], range);
    assert.deepEqual(w.leaders.map((l) => l.name), ['Today', 'In'], range);
  }
  const all = leaderboard([win('Old', at(2020, 2, 3, 9)), win('Old', now), win('New', now)], 'all', now);
  assert.equal(all.start, at(2020, 2, 3)); // the oldest game counted
  assert.deepEqual(all.leaders, [{name: 'Old', wins: 2}, {name: 'New', wins: 1}]);
  assert.deepEqual(leaderboard([], 'all', now), {start: null, end: at(2026, 12, 23), leaders: []});
  // Shorter months: the last day, not a spill into the next month.
  assert.equal(leaderPeriod('month', at(2026, 3, 31)).start, at(2026, 2, 28));
  assert.equal(leaderPeriod('year', at(2028, 2, 29)).start, at(2027, 2, 28));
});

test('playerRecord: wins, ties and losses by name, 2+ player finished games only', async () => {
  const {playerRecord} = await import('../src/session.js');
  const row = (gameId, players, winners, finished = true) => ({gameId, players, winners, finished, endedAt: 1, totals: players.map(() => 0)});
  const history = [
    row('rummy', ['Jim', 'Ann'], [0]),
    row('rummy', ['jim ', 'Ann'], [1]),
    row('yahtzee', ['Ann', 'JIM'], [0, 1]),
    row('farkle', ['Jim'], [0]), // solo
    row('farkle', ['Jim', 'Ann'], [0], false), // unfinished
  ];
  const r = playerRecord(history, 'jim');
  assert.deepEqual({games: r.games, wins: r.wins, ties: r.ties, losses: r.losses}, {games: 3, wins: 1, ties: 1, losses: 1});
  assert.deepEqual(r.byGame.rummy, {games: 2, wins: 1, ties: 0, losses: 1});
  assert.equal(r.byGame.farkle, undefined);
});

test('swapPrevious trades games without losing the current one', () => {
  const a = play(RUMMY, ['A', 'B'], [{t: 'score', p: 0, r: 0, v: 10}], 1000);
  const b = play(RUMMY, ['A', 'B'], [{t: 'score', p: 0, r: 0, v: 20}], 2000);
  const once = swapPrevious({history: [], game: b, prevGame: a}, 9000);
  assert.equal(once.game, a);
  assert.deepEqual(once.prevGame, {...b, updatedAt: 9000});
  assert.deepEqual(once.history.map((h) => [h.endedAt, h.finished]), [[9000, false]]);
  assert.deepEqual(swapPrevious(once, 9500).game.events, b.events); // and back again
  // A finished game keeps its own date.
  const done = play(RUMMY, ['A', 'B'], [{t: 'score', p: 0, r: 0, v: 20}, {t: 'end'}], 3000);
  const fin = swapPrevious({history: [], game: done, prevGame: a}, 9000);
  assert.equal(fin.prevGame, done);
  assert.equal(fin.history[0].finished, true);
  // An untouched new game is dropped, a deleted one was already gone.
  assert.equal(swapPrevious({history: [], game: play(RUMMY, ['A', 'B'], []), prevGame: a}, 9000).prevGame, null);
  assert.equal(swapPrevious({history: [], game: null, prevGame: a}, 9000).game, a);
});

test('previousOffer: only once no game is in progress', () => {
  const open = play(RUMMY, ['A', 'B'], [{t: 'score', p: 0, r: 0, v: 10}]);
  const done = play(RUMMY, ['A', 'B'], [{t: 'score', p: 0, r: 0, v: 10}, {t: 'end'}]);
  assert.equal(previousOffer(open, null), null);
  assert.equal(previousOffer(open, open), null);
  assert.equal(previousOffer(done, open), 'resume');
  assert.equal(previousOffer(open, done), null);
  assert.equal(previousOffer(done, done), 'reopen');
  assert.equal(previousOffer(null, done), 'reopen');
  assert.equal(previousOffer(null, open), 'resume');
});

test('a game that ends with no scores is not kept, in any game', () => {
  for (const def of Object.values(GAMES)) {
    let g = {...newGame(def, ['A', 'B']), startedAt: 5, updatedAt: 9};
    if (def.type === 'rounds') g = apply(def, g, {t: 'target', v: def.targetPresets[0] + 1});
    if (def.dealer) g = apply(def, g, {t: 'dealer', p: 1, r: 0});
    assert.equal(isTouched(g), false, def.id);
    assert.deepEqual(syncHistory([], apply(def, g, {t: 'end'})), [], def.id);
  }
});

test('hasScores: a 0 is a score; an emptied box and bids alone are not', () => {
  const y = GAMES.yahtzee;
  const zero = apply(y, newGame(y, ['A', 'B']), {t: 'score', p: 0, cat: 'chance', v: 0});
  assert.equal(hasScores(zero), true);
  assert.equal(hasScores(apply(y, zero, {t: 'clear', p: 0, cat: 'chance'})), false);
  assert.equal(hasScores(apply(y, newGame(y, ['A', 'B']), {t: 'count', p: 0, id: 'yahtzeeBonus', d: 1})), true);
  const bid = apply(GAMES.spades, newGame(GAMES.spades, ['A', 'B', 'C', 'D']), {t: 'bid', p: 0, r: 0, v: 3});
  assert.deepEqual([isTouched(bid), hasScores(bid)], [true, false]);
});

test('cancelGame drops the game and puts the one before it back', () => {
  const f = GAMES.farkle;
  const mk = (at) => ({...apply(f, newGame(f, ['A', 'B']), {t: 'score', p: 0, r: 0, v: 500}), startedAt: at, updatedAt: at + 1});
  const before = mk(1), now = mk(10);
  // The game before was set aside unfinished: its history row goes when it is current again.
  const aside = [historyRow(before, false)];
  assert.deepEqual(cancelGame({history: aside, game: now, prevGame: before}), {history: [], game: before, prevGame: null});
  // It was finished: its row stays.
  const done = apply(f, before, {t: 'end'});
  const kept = syncHistory([], done);
  assert.deepEqual(cancelGame({history: kept, game: now, prevGame: done}), {history: kept, game: done, prevGame: null});
  assert.deepEqual(cancelGame({history: [], game: now, prevGame: null}), {history: [], game: null, prevGame: null});
});
