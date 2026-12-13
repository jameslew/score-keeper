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

test('perfect game is 1575', () => {
  let g = newGame(Y, ['A']);
  const max = (c) => Math.max(...choicesFor(c).map((x) => x.value));
  for (const c of Y.categories) g = apply(Y, g, {t: 'score', p: 0, cat: c.id, v: max(c)});
  for (let i = 0; i < 12; i++) g = apply(Y, g, {t: 'count', p: 0, id: 'yahtzeeBonus', d: 1});
  assert.equal(deriveState(Y, g).totals[0], 1575);
});
