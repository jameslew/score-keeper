import test from 'node:test';
import assert from 'node:assert/strict';
import {YAHTZEE as Y, newGame, apply, undo, deriveState, choicesFor, thresholdProgress} from '../src/engine.js';

const cat = (id) => Y.categories.find((c) => c.id === id);

test('choices per category', () => {
  assert.deepEqual(choicesFor(cat('fours')).map((c) => c.value), [0, 4, 8, 12, 16, 20]);
  assert.deepEqual(choicesFor(cat('fullHouse')).map((c) => c.value), [0, 25]);
  const ch = choicesFor(cat('chance')).map((c) => c.value);
  assert.equal(ch.length, 27);
  assert.equal(ch[1], 5);
  assert.equal(ch.at(-1), 30);
});

test('does not enforce game rules, only sanity limits', () => {
  let g = newGame(Y, ['A', 'B']);
  g = apply(Y, g, {t: 'score', p: 0, cat: 'fours', v: 5}); // not a multiple of 4: allowed
  g = apply(Y, g, {t: 'score', p: 0, cat: 'fullHouse', v: 20}); // house rule: allowed
  g = apply(Y, g, {t: 'count', p: 0, id: 'yahtzeeBonus', d: 1}); // no Yahtzee 50 needed
  assert.equal(deriveState(Y, g).totals[0], 125);
  assert.throws(() => apply(Y, g, {t: 'score', p: 0, cat: 'ones', v: -1}));
  assert.throws(() => apply(Y, g, {t: 'score', p: 0, cat: 'ones', v: 2.5}));
  assert.throws(() => apply(Y, g, {t: 'score', p: 0, cat: 'ones', v: 1000}));
  assert.throws(() => apply(Y, g, {t: 'score', p: 0, cat: 'nope', v: 1}));
  assert.throws(() => apply(Y, g, {t: 'score', p: 2, cat: 'ones', v: 1}));
  assert.throws(() => newGame(Y, ['A', 'B', 'C', 'D', 'E']));
});

test('upper bonus at 63, totals, undo', () => {
  let g = newGame(Y, ['A']);
  for (const [id, v] of [['ones', 3], ['twos', 6], ['threes', 9], ['fours', 12], ['fives', 15]])
    g = apply(Y, g, {t: 'score', p: 0, cat: id, v});
  let s = deriveState(Y, g);
  assert.equal(s.derived[0].upperTotal, 45);
  assert.equal(s.derived[0].upperBonus, 0);
  assert.deepEqual(thresholdProgress(Y, s.scores[0], 'upperBonus'), {reached: false, need: 18, possible: true});
  g = apply(Y, g, {t: 'score', p: 0, cat: 'sixes', v: 18});
  s = deriveState(Y, g);
  assert.equal(s.derived[0].upperTotal, 63);
  assert.equal(s.derived[0].upperBonus, 35);
  assert.equal(s.totals[0], 98);
  g = undo(g);
  assert.equal(deriveState(Y, g).totals[0], 45);
});

test('bonus becomes impossible', () => {
  let g = newGame(Y, ['A']);
  g = apply(Y, g, {t: 'score', p: 0, cat: 'sixes', v: 0});
  g = apply(Y, g, {t: 'score', p: 0, cat: 'fives', v: 0});
  const s = deriveState(Y, g);
  assert.equal(thresholdProgress(Y, s.scores[0], 'upperBonus').possible, false); // max 5+10+15+20=50
});

test('correction and clear', () => {
  let g = newGame(Y, ['A']);
  g = apply(Y, g, {t: 'score', p: 0, cat: 'chance', v: 22});
  g = apply(Y, g, {t: 'score', p: 0, cat: 'chance', v: 24});
  assert.equal(deriveState(Y, g).scores[0].chance, 24);
  g = apply(Y, g, {t: 'clear', p: 0, cat: 'chance'});
  assert.equal(deriveState(Y, g).scores[0].chance, undefined);
  g = undo(g);
  assert.equal(deriveState(Y, g).scores[0].chance, 24);
  g = undo(g);
  assert.equal(deriveState(Y, g).scores[0].chance, 22);
});

test('yahtzee bonus counter', () => {
  let g = newGame(Y, ['A']);
  g = apply(Y, g, {t: 'score', p: 0, cat: 'yahtzee', v: 50});
  g = apply(Y, g, {t: 'count', p: 0, id: 'yahtzeeBonus', d: 1});
  g = apply(Y, g, {t: 'count', p: 0, id: 'yahtzeeBonus', d: 1});
  const s = deriveState(Y, g);
  assert.equal(s.derived[0].yahtzeeBonus, 200);
  assert.equal(s.totals[0], 250);
  assert.throws(() => apply(Y, newGame(Y, ['A']), {t: 'count', p: 0, id: 'yahtzeeBonus', d: -1}));
});

test('turn order, rounds, completion and winner', () => {
  let g = newGame(Y, ['A', 'B']);
  let s = deriveState(Y, g);
  assert.equal(s.current, 0);
  assert.equal(s.round, 1);
  g = apply(Y, g, {t: 'score', p: 0, cat: 'chance', v: 20});
  assert.equal(deriveState(Y, g).current, 1);
  g = apply(Y, g, {t: 'score', p: 1, cat: 'chance', v: 21});
  s = deriveState(Y, g);
  assert.equal(s.current, 0);
  assert.equal(s.round, 2);
  for (const c of Y.categories.filter((c) => c.id !== 'chance'))
    for (const p of [0, 1]) g = apply(Y, g, {t: 'score', p, cat: c.id, v: 0});
  s = deriveState(Y, g);
  assert.equal(s.complete, true);
  assert.equal(s.current, -1);
  assert.deepEqual(s.winners, [1]);
});

test('best sheet with 4 bonus checks is 775 (more than 4 bonuses does not fit the sheet)', () => {
  let g = newGame(Y, ['A']);
  const max = (c) => Math.max(...choicesFor(c).map((x) => x.value));
  for (const c of Y.categories) g = apply(Y, g, {t: 'score', p: 0, cat: c.id, v: max(c)});
  for (let i = 0; i < 4; i++) g = apply(Y, g, {t: 'count', p: 0, id: 'yahtzeeBonus', d: 1});
  assert.equal(deriveState(Y, g).totals[0], 775);
  assert.throws(() => apply(Y, g, {t: 'count', p: 0, id: 'yahtzeeBonus', d: 1}));
});

import {RUMMY as R} from '../src/engine.js';

test('rummy: custom and negative hands, running totals, corrections, undo', () => {
  let g = newGame(R, ['A', 'B', 'C']);
  g = apply(R, g, {t: 'score', p: 0, r: 0, v: 35});
  g = apply(R, g, {t: 'score', p: 1, r: 0, v: -15});
  let s = deriveState(R, g);
  assert.equal(s.rounds, 1);
  assert.equal(s.round, 0); // C still empty in hand 1
  g = apply(R, g, {t: 'score', p: 2, r: 0, v: 0});
  g = apply(R, g, {t: 'score', p: 0, r: 1, v: 20});
  s = deriveState(R, g);
  assert.deepEqual(s.totals, [55, -15, 0]);
  assert.deepEqual(s.running[0], [35, -15, 0]);
  assert.equal(s.round, 1);
  assert.throws(() => apply(R, g, {t: 'score', p: 0, r: 5, v: 1})); // no gaps
  assert.throws(() => apply(R, g, {t: 'score', p: 0, r: 1, v: 1000}));
  g = apply(R, g, {t: 'score', p: 0, r: 0, v: 40}); // correction
  assert.equal(deriveState(R, g).totals[0], 60);
  g = apply(R, g, {t: 'clear', p: 0, r: 1});
  s = deriveState(R, g);
  assert.equal(s.rounds, 1); // empty trailing row disappears
  g = undo(undo(g));
  assert.equal(deriveState(R, g).totals[0], 55);
});

test('rummy target is shown, never enforced', () => {
  let g = newGame(R, ['A', 'B']);
  g = apply(R, g, {t: 'target', v: 100});
  g = apply(R, g, {t: 'score', p: 0, r: 0, v: 120});
  g = apply(R, g, {t: 'score', p: 1, r: 0, v: 40});
  g = apply(R, g, {t: 'score', p: 1, r: 1, v: 10}); // play continues past the target
  let s = deriveState(R, g);
  assert.equal(s.target, 100);
  assert.deepEqual(s.reached, [0]);
  g = apply(R, g, {t: 'target', v: 0});
  s = deriveState(R, g);
  assert.equal(s.target, null);
  assert.deepEqual(s.reached, []);
  assert.equal(deriveState(R, undo(g)).target, 100);
});

test('end game: any type, records winners, Undo reopens, corrections still allowed', () => {
  let g = newGame(R, ['A', 'B', 'C']);
  g = apply(R, g, {t: 'score', p: 0, r: 0, v: 40});
  g = apply(R, g, {t: 'score', p: 1, r: 0, v: 40});
  g = apply(R, g, {t: 'score', p: 2, r: 0, v: -5});
  assert.equal(deriveState(R, g).complete, false);
  g = apply(R, g, {t: 'end'});
  assert.equal(apply(R, g, {t: 'end'}), g); // already ended: no-op
  let st = deriveState(R, g);
  assert.deepEqual([st.ended, st.complete, st.winners], [true, true, [0, 1]]);
  g = apply(R, g, {t: 'score', p: 1, r: 0, v: 45});
  assert.deepEqual(deriveState(R, g).winners, [1]);
  assert.equal(deriveState(R, undo(undo(g))).complete, false);
  let y = newGame(Y, ['A', 'B']);
  y = apply(Y, y, {t: 'score', p: 1, cat: 'chance', v: 20});
  y = apply(Y, y, {t: 'end'});
  st = deriveState(Y, y);
  assert.deepEqual([st.complete, st.current, st.winners], [true, -1, [1]]);
});

test('rummy with a target ends when a full hand leaves someone at or past it', () => {
  let g = newGame(R, ['A', 'B']);
  g = apply(R, g, {t: 'target', v: 100});
  g = apply(R, g, {t: 'score', p: 0, r: 0, v: 105});
  assert.equal(deriveState(R, g).complete, false); // hand not finished yet
  g = apply(R, g, {t: 'score', p: 1, r: 0, v: 110});
  let st = deriveState(R, g);
  assert.deepEqual([st.complete, st.ended, st.winners], [true, false, [1]]);
  g = apply(R, g, {t: 'score', p: 1, r: 0, v: 20}); // correction below target: back in play? A still reached
  assert.deepEqual(deriveState(R, g).winners, [0]);
  assert.equal(deriveState(R, undo(undo(g))).complete, false);
  assert.equal(deriveState(R, newGame(R, ['A'])).target, 500); // default target
  const none = apply(R, newGame(R, ['A']), {t: 'target', v: 0});
  assert.equal(deriveState(R, apply(R, none, {t: 'score', p: 0, r: 0, v: 500})).complete, false); // target removed
});

test('rummy dealer rotates one seat per hand; resetting it and Undo stay consistent', () => {
  let g = newGame(R, ['A', 'B', 'C']);
  assert.equal(deriveState(R, g).dealer, null); // not tracked until set
  g = apply(R, g, {t: 'dealer', p: 2, r: 0});
  let st = deriveState(R, g);
  assert.deepEqual([st.dealer, st.dealerOf(1), st.dealerOf(2), st.dealerOf(3)], [2, 0, 1, 2]);
  for (const p of [0, 1, 2]) g = apply(R, g, {t: 'score', p, r: 0, v: 5});
  assert.equal(deriveState(R, g).dealer, 0); // hand 2: next seat
  g = apply(R, g, {t: 'dealer', p: 1, r: 1}); // correct who deals now
  st = deriveState(R, g);
  assert.deepEqual([st.dealer, st.dealerOf(0), st.dealerOf(2)], [1, 2, 2]); // hand 1 keeps its dealer
  assert.equal(deriveState(R, undo(g)).dealer, 0);
});

import {FARKLE as F, GAMES, maxDigits} from '../src/engine.js';

test('farkle: turn scores in the thousands, farkles as 0, target 10000 ends after a full turn', () => {
  assert.equal(GAMES.farkle, F);
  assert.equal(maxDigits(F), 4);
  assert.equal(maxDigits(R), 3);
  let g = newGame(F, ['A', 'B']);
  let s = deriveState(F, g);
  assert.equal(s.target, 10000);
  assert.equal(s.dealer, null); // no dealer in Farkle
  g = apply(F, g, {t: 'score', p: 0, r: 0, v: 9500});
  g = apply(F, g, {t: 'score', p: 1, r: 0, v: 0}); // farkle
  g = apply(F, g, {t: 'score', p: 0, r: 1, v: 600});
  s = deriveState(F, g);
  assert.deepEqual(s.reached, [0]);
  assert.equal(s.complete, false); // B still gets the turn
  g = apply(F, g, {t: 'score', p: 1, r: 1, v: 1350}); // odd values allowed: no rule enforced
  s = deriveState(F, g);
  assert.equal(s.complete, true);
  assert.deepEqual(s.totals, [10100, 1350]);
  assert.deepEqual(s.winners, [0]);
  assert.throws(() => apply(F, g, {t: 'score', p: 1, r: 1, v: 10000}));
  g = apply(F, g, {t: 'score', p: 1, r: 1, v: -500}); // penalty variants
  assert.equal(deriveState(F, g).totals[1], -500);
});

test('farkle final round: everyone else gets one more turn, then it is over', () => {
  // 3 players; B (seat 1) reaches 10000 in turn 2. C finishes turn 2, A gets turn 3.
  let g = newGame(F, ['A', 'B', 'C']);
  const put = (r, vals) => vals.forEach((v, p) => v !== null && (g = apply(F, g, {t: 'score', p, r, v})));
  put(0, [500, 9000, 600]);
  put(1, [400, 1000, null]);
  let s = deriveState(F, g);
  assert.deepEqual(s.final, {r: 1, p: 1});
  assert.deepEqual(s.lastTurn, {r: 2, p: 0});
  assert.equal(s.complete, false);
  put(1, [null, null, 0]);
  assert.equal(deriveState(F, g).complete, false); // A still to go
  put(2, [9500, null, null]);
  s = deriveState(F, g);
  assert.equal(s.complete, true);
  assert.equal(s.lastTurn, null);
  assert.deepEqual(s.winners, [0]); // A overtook B on the last turn
  g = undo(g);
  assert.equal(deriveState(F, g).complete, false);
});

test('farkle: first seat reaching the target ends once the row is done', () => {
  let g = newGame(F, ['A', 'B']);
  g = apply(F, g, {t: 'score', p: 0, r: 0, v: 9999});
  g = apply(F, g, {t: 'score', p: 0, r: 1, v: 50});
  assert.deepEqual(deriveState(F, g).lastTurn, {r: 1, p: 1});
  g = apply(F, g, {t: 'score', p: 1, r: 0, v: 0});
  g = apply(F, g, {t: 'score', p: 1, r: 1, v: 0});
  assert.equal(deriveState(F, g).complete, true);
});

test('farkle: on the board after a 500+ turn (display only)', () => {
  let g = newGame(F, ['A', 'B']);
  assert.deepEqual(deriveState(F, g).onBoard, [false, false]);
  g = apply(F, g, {t: 'score', p: 0, r: 0, v: 350}); // allowed: rules are not enforced
  g = apply(F, g, {t: 'score', p: 1, r: 0, v: 500});
  assert.deepEqual(deriveState(F, g).onBoard, [false, true]);
  assert.equal(deriveState(R, newGame(R, ['A'])).onBoard, null);
});

import {HEARTS as H, passFor, rowLeft, quickPicksFor} from '../src/engine.js';

test('hearts: lowest total wins once a full hand leaves someone at 100', () => {
  let g = newGame(H, ['A', 'B', 'C', 'D']);
  const put = (r, vals) => vals.forEach((v, p) => (g = apply(H, g, {t: 'score', p, r, v})));
  assert.equal(deriveState(H, g).target, 100);
  put(0, [80, 10, 20, 30]); // any number goes in
  assert.equal(deriveState(H, g).complete, false);
  put(1, [20, 6, 0, 0]);
  const s = deriveState(H, g);
  assert.deepEqual([s.complete, s.reached, s.totals, s.winners], [true, [0], [100, 16, 20, 30], [1]]);
  assert.equal(deriveState(H, undo(g)).complete, false);
});

test('hearts: ties for lowest share the win', () => {
  let g = newGame(H, ['A', 'B', 'C']);
  [100, 7, 7].forEach((v, p) => (g = apply(H, g, {t: 'score', p, r: 0, v})));
  assert.deepEqual(deriveState(H, g).winners, [1, 2]);
});

test('hearts: shooting the moon fills the hand as one event', () => {
  let g = newGame(H, ['A', 'B', 'C']);
  const moon = {t: 'moon', p: 1, r: 0, v: 0, o: 26};
  g = apply(H, g, {t: 'score', p: 0, r: 0, v: 5});
  const g2 = apply(H, g, moon);
  assert.deepEqual(deriveState(H, g2).hands, [[26, 0, 26]]);
  assert.equal(apply(H, g2, moon), g2); // no-op
  assert.deepEqual(deriveState(H, undo(g2)).hands, [[5, undefined, undefined]]);
  // Kept values: the other house rule (26 off the shooter) is just other numbers.
  assert.deepEqual(deriveState(H, apply(H, g, {...moon, v: -26, o: 0})).hands, [[0, -26, 0]]);
  assert.throws(() => apply(H, g, {...moon, r: 3}));
  assert.throws(() => apply(H, g, {...moon, o: 5000}));
  assert.throws(() => apply(H, g, {t: 'moon', p: 1, r: 0}));
});

test('hearts: points left and the last player\'s one-tap rest', () => {
  let g = newGame(H, ['A', 'B', 'C']);
  const picks = (p) => quickPicksFor(H, deriveState(H, g), 0, p).map((q) => (q.moon ? 'moon' : q.value));
  assert.equal(rowLeft(H, deriveState(H, g), 0, 0), null);
  assert.deepEqual(picks(0), [0, 'moon']);
  g = apply(H, g, {t: 'score', p: 0, r: 0, v: 13});
  assert.equal(rowLeft(H, deriveState(H, g), 0, 1), 13);
  assert.deepEqual(picks(1), [0, 'moon']); // C is still to come
  g = apply(H, g, {t: 'score', p: 1, r: 0, v: 4});
  assert.deepEqual(picks(2), [0, 9, 'moon']);
  g = apply(H, g, {t: 'score', p: 1, r: 0, v: 13});
  assert.deepEqual(picks(2), [0, 'moon']); // nothing left: the 0 button covers it
  g = apply(H, g, {t: 'score', p: 1, r: 0, v: 20});
  assert.equal(rowLeft(H, deriveState(H, g), 0, 2), null); // over 26: no hint, no complaint
  assert.equal(rowLeft(R, deriveState(R, newGame(R, ['A', 'B'])), 0, 0), null);
});

test('hearts: pass reminder rotates by hand and player count', () => {
  const ways = (n, k) => Array.from({length: k}, (_, r) => passFor(H, n, r));
  assert.deepEqual(ways(4, 5), ['Pass left', 'Pass right', 'Pass across', 'No passing', 'Pass left']);
  assert.deepEqual(ways(3, 4), ['Pass left', 'Pass right', 'No passing', 'Pass left']);
  assert.equal(passFor(H, 2, 0), null);
  assert.equal(passFor(R, 4, 0), null);
});
