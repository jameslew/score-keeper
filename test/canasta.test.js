import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CANASTA as C, newGame, apply, undo, deriveState} from '../src/engine.js';
import {scoreTally, firstMeldFor, EMPTY_TALLY} from '../src/games/canasta/game.js';
import {tallyPanel, setTally, typeTally, pickTallyField, saveTally, sideAlong} from '../src/games/canasta/entry.js';
import {historyRow, isValidGame, reorderPlayers, outrightWinners, rowStandings, describeEvent} from '../src/session.js';
import {cleanAchievements, gameAchievements} from '../src/achievements.js';

const FOUR = ['Ann', 'Bob', 'Cat', 'Dan'];
const tally = (r, s, more = {}) => ({t: 'tally', r, s, ...EMPTY_TALLY, ...more});
const play = (players, events, teams) => events.reduce((g, e) => apply(C, g, e), {...newGame(C, players, teams), startedAt: 1000, updatedAt: 2000});
const st = (g) => deriveState(C, g);
const score = (more) => scoreTally(C, {...EMPTY_TALLY, ...more}).score;

test('a hand adds up canastas, red threes, going out and cards', () => {
  assert.equal(score({melded: 345, left: 40}), 305);
  assert.equal(score({melded: 345, natural: 1, mixed: 2, reds: 1, out: 1}), 345 + 500 + 600 + 100 + 100);
  assert.equal(score({melded: 300, mixed: 1, out: 2}), 300 + 300 + 200);
});

test('red threes: 100 each, 800 for all four, against a side that melded nothing', () => {
  assert.equal(score({melded: 50, reds: 3}), 350);
  assert.equal(score({melded: 50, reds: 4}), 850);
  assert.equal(score({reds: 2, left: 80}), -280);
  assert.equal(score({reds: 4, left: 80}), -880);
  assert.ok(Object.is(scoreTally(C, EMPTY_TALLY).reds, 0));
});

test('the first meld needed follows the total', () => {
  assert.deepEqual([-5, 0, 1495, 1500, 2995, 3000, 6000].map((t) => firstMeldFor(C, t)), [15, 50, 50, 90, 90, 120, 120]);
});

test('partners share the score; the hand is done when both sides are in', () => {
  let g = play(FOUR, [tally(0, 0, {melded: 400, mixed: 1, out: 1})]);
  assert.deepEqual([st(g).totals, st(g).round], [[800, 0, 800, 0], 0]);
  g = apply(C, g, tally(0, 1, {melded: 200, left: 35}));
  assert.deepEqual([st(g).totals, st(g).round], [[800, 165, 800, 165], 1]);
  assert.equal(describeEvent(g.events.at(-1), g), 'Bob & Dan, hand 1: 165');
});

test('only one side goes out: the last one said to', () => {
  const g = play(FOUR, [tally(0, 0, {melded: 100, out: 1}), tally(0, 1, {melded: 100, out: 2})]);
  assert.deepEqual(st(g).totals, [100, 300, 100, 300]);
  assert.equal(apply(C, g, tally(0, 0, {melded: 100})), g);
});

test('undo, corrections, clearing and bad entries', () => {
  const g = play(FOUR, [tally(0, 0, {melded: 400}), tally(0, 1, {melded: 200})]);
  assert.equal(st(undo(g)).round, 0);
  assert.equal(st(apply(C, g, tally(0, 0, {melded: 500}))).totals[0], 500);
  assert.equal(apply(C, g, tally(0, 0, {melded: 400})), g);
  const cleared = apply(C, g, {t: 'clear', r: 0, s: 0});
  assert.deepEqual([st(cleared).totals[0], st(cleared).round], [0, 0]);
  assert.equal(apply(C, cleared, {t: 'clear', r: 0, s: 0}), cleared);
  for (const bad of [tally(2, 0), tally(0, 2), tally(1, 0, {melded: -5}), tally(1, 0, {reds: 5}), tally(1, 0, {out: 3}), {t: 'tally', r: 1, s: 0}, {t: 'score', p: 0, r: 1, v: 3}])
    assert.throws(() => apply(C, g, bad));
});

test('past 5000 the higher side wins, as one win for both partners', () => {
  const g = play(FOUR, [tally(0, 0, {melded: 5000}), tally(0, 1, {melded: 5200})]);
  assert.ok(st(g).complete && isValidGame(g));
  const row = historyRow(g, true);
  assert.deepEqual(outrightWinners(row), [1, 3]);
  assert.deepEqual(rowStandings(row).map((s) => [s.name, s.total]), [['Ann & Cat', 5000], ['Bob & Dan', 5200]]);
});

test('a new seating order keeps the scores with their sides', () => {
  const g = reorderPlayers(play(FOUR, [{t: 'dealer', p: 0, r: 0}, tally(0, 0, {melded: 400}), tally(0, 1, {melded: 200})]), [1, 2, 3, 0]);
  assert.deepEqual([g.players, st(g).totals], [['Bob', 'Cat', 'Dan', 'Ann'], [200, 400, 200, 400]]);
});

test('entry: typing, saving once, and moving between sides', () => {
  let g = newGame(C, FOUR);
  const app = {pk: tallyPanel(st(g), 0, 0), commit: (e) => (g = apply(C, g, e))};
  saveTally(app);
  assert.equal(g.events.length, 0); // nothing entered
  for (const k of ['3', '4', '5', '5', '9', 'back', 'back', '0']) typeTally(app.pk, k); // a fifth digit is ignored
  assert.equal(app.pk.draft.melded, 340);
  pickTallyField(app.pk, 'left');
  typeTally(app.pk, '5');
  setTally(app.pk, 'mixed', 1);
  saveTally(app);
  saveTally(app);
  assert.deepEqual([g.events.length, st(g).totals[0]], [1, 635]);
  const again = tallyPanel(st(g), 0, 0);
  typeTally(again, '7'); // the first digit replaces what was there
  assert.equal(again.draft.melded, 7);
  assert.deepEqual([sideAlong(st(g), 0, 1), sideAlong(st(g), 1, 1), sideAlong(st(g), 0, -1)], [1, undefined, undefined]);
});

test('achievements', () => {
  const {list, problems} = cleanAchievements(JSON.parse(readFileSync(new URL('../src/achievements.json', import.meta.url), 'utf8')));
  assert.deepEqual(problems, []);
  const got = gameAchievements(list, play(FOUR, [tally(0, 0, {melded: 600, natural: 1, mixed: 2, reds: 4, out: 2}), tally(0, 1, {left: 150, reds: 0}), tally(1, 0, {melded: 100}), tally(1, 1, {left: 20, reds: 1})])).map((x) => `${x.id}/${x.p}`);
  assert.deepEqual(got, ['cn-natural/0', 'cn-natural/2', 'cn-basket/0', 'cn-basket/2', 'cn-reds/0', 'cn-reds/2', 'cn-redface/1', 'cn-redface/3', 'cn-concealed/0', 'cn-concealed/2', 'cn-hoarder/1', 'cn-hoarder/3', 'cn-big/0', 'cn-big/2', 'cn-below/1', 'cn-below/3']);
});
