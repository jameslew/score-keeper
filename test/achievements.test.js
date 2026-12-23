import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {RUMMY, YAHTZEE, FARKLE, HEARTS, newGame, apply} from '../src/engine.js';
import {historyRow} from '../src/session.js';
import {gameAchievements, newAchievements, achievementsFrom, cleanAchievements} from '../src/achievements.js';

const file = JSON.parse(readFileSync(new URL('../src/achievements.json', import.meta.url), 'utf8'));
const {list: LIST, problems} = cleanAchievements(file);

const play = (def, players, events, t = 1000) => {
  let g = {...newGame(def, players), startedAt: t, updatedAt: t + 10};
  for (const e of events) g = apply(def, g, e);
  return g;
};
const ids = (list) => list.map((x) => `${x.id}/${x.p}`).sort();
const earned = (g) => ids(gameAchievements(LIST, g));
// Rounds rows as arrays of numbers, one per player.
const hands = (rows) => rows.flatMap((row, r) => row.map((v, p) => ({t: 'score', p, r, v})));

test('the built-in list is all valid', () => {
  assert.deepEqual(problems, []);
  assert.equal(LIST.length, file.achievements.length);
});

test('cleanAchievements drops bad entries and says why', () => {
  const {list, problems} = cleanAchievements({format: 'score-keeper-achievements', v: 1, achievements: [
    {id: 'a', game: 'rummy', name: 'A', when: [{stat: 'bestRow', min: 10}]},
    {id: 'a', game: 'rummy', name: 'dup', when: [{stat: 'bestRow'}]},
    {id: 'b', game: 'chess', name: 'B', when: [{stat: 'won'}]},
    {id: 'c', game: 'rummy', name: 'C', when: [{stat: 'nope'}]},
    {id: 'd', game: 'all', name: 'D', when: [{stat: 'bestRow'}]}, // a game stat in a career one
    {id: 'e', game: 'rummy', name: 'E', when: []},
  ]});
  assert.deepEqual(list.map((a) => a.id), ['a']);
  assert.equal(problems.length, 5);
  assert.deepEqual(cleanAchievements({nope: 1}).list, []);
});

test('Rummy: a hand over 175 shows up live, and Undo takes it back', () => {
  const g0 = play(RUMMY, ['A', 'B'], hands([[40, 10]]));
  const g1 = apply(RUMMY, g0, {t: 'score', p: 1, r: 1, v: 180});
  assert.deepEqual(ids(newAchievements(LIST, g0, g1)), ['r-175/1']);
  assert.deepEqual(newAchievements(LIST, g0, g0), []);
  assert.ok(!earned(apply(RUMMY, g0, {t: 'score', p: 1, r: 1, v: 175})).includes('r-175/1')); // "over" 175
});

test('Rummy: wire to wire, comeback and photo finish wait for the end', () => {
  const lead = hands([[50, 10], [50, 10], [50, 10]]);
  assert.ok(!earned(play(RUMMY, ['A', 'B'], lead)).includes('r-wire/0'));
  assert.ok(earned(play(RUMMY, ['A', 'B'], [...lead, {t: 'end'}])).includes('r-wire/0'));
  const got = earned(play(RUMMY, ['A', 'B'], [...hands([[0, 160], [170, 0], [5, 10]]), {t: 'end'}]));
  assert.ok(got.includes('r-comeback/0'));
  assert.ok(got.includes('r-photo/0')); // 175 to 170
  assert.ok(!got.includes('r-wire/0'));
  assert.ok(got.includes('r-goose/0') && got.includes('r-goose/1'));
});

test('Rummy: on fire is three outright top hands in a row', () => {
  const g = play(RUMMY, ['A', 'B', 'C'], hands([[30, 20, 10], [30, 20, 10], [30, 30, 10], [30, 20, 10], [30, 20, 10], [30, 20, 10]]));
  assert.deepEqual(earned(g).filter((x) => x.startsWith('r-hot')), ['r-hot/0']);
});

test('Yahtzee: three Yahtzees, the face, and a low Chance', () => {
  const g = play(YAHTZEE, ['A', 'B'], [
    {t: 'score', p: 0, cat: 'yahtzee', v: 50, face: 1},
    {t: 'count', p: 0, id: 'yahtzeeBonus', d: 1},
    {t: 'count', p: 0, id: 'yahtzeeBonus', d: 1},
    {t: 'score', p: 1, cat: 'chance', v: 8},
    {t: 'score', p: 1, cat: 'yahtzee', v: 50},
  ]);
  assert.deepEqual(earned(g), ['y-chance-low/1', 'y-double/0', 'y-ones/0', 'y-triple/0', 'y-yahtzee/0', 'y-yahtzee/1']);
  // Clearing the Yahtzee box drops the face achievement.
  assert.ok(!earned(apply(YAHTZEE, g, {t: 'clear', p: 0, cat: 'yahtzee'})).includes('y-ones/0'));
});

test('Farkle: cold dice, snatched it, big turns', () => {
  // A reaches 10,000 first (turn 5); B, last to go, passes it.
  const got = earned(play(FARKLE, ['A', 'B'], hands([[0, 0], [0, 0], [0, 0], [9000, 4000], [1500, 7000]])));
  assert.ok(got.includes('f-cold/0') && got.includes('f-cold/1'));
  assert.ok(got.includes('f-steal/1') && !got.includes('f-steal/0'));
  assert.ok(got.includes('f-4000/0') && got.includes('f-4000/1'));
  assert.ok(got.includes('f-comeback/1')); // 5,000 behind after turn 4
});

test('Hearts: low score wins, so leads, margins and comebacks turn around', () => {
  // A leads throughout and wins 6 to 100; C is far behind.
  const wire = earned(play(HEARTS, ['A', 'B', 'C'], hands([[1, 5, 20], [0, 6, 20], [2, 4, 20], [1, 5, 20], [2, 4, 20]])));
  assert.deepEqual(wire, ['h-broken/2', 'h-gold/0', 'h-wire/0']);
  // A trails by 31, then wins by 2.
  const back = earned(play(HEARTS, ['A', 'B', 'C'], [...hands([[18, 4, 4], [20, 3, 3], [0, 13, 13], [0, 13, 13], [0, 7, 19]]), {t: 'end'}]));
  assert.ok(back.includes('h-comeback/0') && back.includes('h-photo/0') && back.includes('h-dodge/0'));
  assert.ok(!back.includes('h-wire/0'));
});

test('Hearts: the moon counts however it was entered, and 25 is one short', () => {
  const tap = play(HEARTS, ['A', 'B', 'C'], [{t: 'moon', p: 0, r: 0, v: 0, o: 26}]);
  assert.deepEqual(earned(tap), ['h-moon/0']);
  assert.deepEqual(earned(play(HEARTS, ['A', 'B', 'C'], hands([[26, 0, 26], [0, -26, 0]]))), ['h-moon/1', 'h-moon2/1']);
  assert.deepEqual(earned(play(HEARTS, ['A', 'B', 'C'], hands([[25, 1, 0]]))), ['h-25/0']);
});

test('career: first win, hat trick, triple threat; names match ignoring case', () => {
  let t = 10 * 864e5;
  const finished = (def, names, events) => historyRow(play(def, names, [...events, {t: 'end'}], (t += 3600e3)), true);
  const history = [
    finished(RUMMY, ['Jim', 'Ann'], hands([[100, 10]])),
    finished(YAHTZEE, ['jim ', 'Ann'], [{t: 'score', p: 0, cat: 'chance', v: 20}]),
    finished(FARKLE, ['JIM', 'Ann'], hands([[500, 0]])),
    finished(RUMMY, ['Jim', 'Ann'], hands([[0, 10]])),
  ].reverse(); // stored newest first
  const {players, log} = achievementsFrom(LIST, history);
  const jim = players.find((p) => p.key === 'jim');
  const has = (id) => jim.awards.some((a) => a.id === id);
  assert.equal(jim.name, 'Jim');
  assert.ok(has('c-win1') && has('c-streak3') && has('c-triple') && has('c-night'));
  assert.ok(!has('c-win10'));
  assert.equal(jim.awards.find((a) => a.id === 'r-goose').count, 1);
  assert.ok(log.some((x) => x.name === 'Ann' && x.id === 'c-win1' && x.first));
  assert.ok(log[0].at >= log.at(-1).at); // newest first
});

test('unfinished games do not count, and a solo game is not a win', () => {
  const g = play(RUMMY, ['Solo'], [...hands([[200]]), {t: 'end'}]);
  const open = historyRow(play(RUMMY, ['X', 'Y'], hands([[300, 0]]), 5000), false);
  const {players} = achievementsFrom(LIST, [historyRow(g, true), open]);
  assert.deepEqual(players.map((p) => [p.name, p.awards.map((a) => a.id)]), [['Solo', ['r-175']]]);
});

test('Yahtzee face: re-picking 50 with another face is a change, not a no-op', () => {
  const g = play(YAHTZEE, ['A'], [{t: 'score', p: 0, cat: 'yahtzee', v: 50, face: 1}]);
  const g2 = apply(YAHTZEE, g, {t: 'score', p: 0, cat: 'yahtzee', v: 50, face: 6});
  assert.notEqual(g2, g);
  assert.deepEqual(earned(g2), ['y-sixes/0', 'y-yahtzee/0']);
  assert.equal(apply(YAHTZEE, g2, {t: 'score', p: 0, cat: 'yahtzee', v: 50, face: 6}), g2);
  assert.throws(() => apply(YAHTZEE, g, {t: 'score', p: 0, cat: 'yahtzee', v: 50, face: 7}));
});

test('Yahtzee face on a bonus check counts too; unchecking takes the latest off', () => {
  const g = play(YAHTZEE, ['A'], [
    {t: 'score', p: 0, cat: 'yahtzee', v: 50, face: 3},
    {t: 'count', p: 0, id: 'yahtzeeBonus', d: 1, face: 6},
    {t: 'count', p: 0, id: 'yahtzeeBonus', d: 1, face: 1},
  ]);
  assert.ok(earned(g).includes('y-ones/0') && earned(g).includes('y-sixes/0'));
  const g2 = apply(YAHTZEE, g, {t: 'count', p: 0, id: 'yahtzeeBonus', d: -1});
  assert.ok(!earned(g2).includes('y-ones/0') && earned(g2).includes('y-sixes/0'));
  assert.throws(() => apply(YAHTZEE, g, {t: 'count', p: 0, id: 'yahtzeeBonus', d: -1, face: 2}));
});

test('since: only games finished on or after that day count', () => {
  const {since} = cleanAchievements({format: 'score-keeper-achievements', since: '2026-12-17', achievements: []});
  assert.equal(since, new Date(2026, 11, 17).getTime());
  const old = historyRow(play(RUMMY, ['A', 'B'], [...hands([[200, 0]]), {t: 'end'}], since - 864e5), true);
  const recent = historyRow(play(RUMMY, ['A', 'B'], [...hands([[0, 200]]), {t: 'end'}], since + 3600e3), true);
  const {players} = achievementsFrom(LIST, [recent, old], since);
  assert.equal(players.find((p) => p.name === 'A').awards.some((a) => a.id === 'r-175'), false);
  assert.equal(players.find((p) => p.name === 'B').awards.some((a) => a.id === 'r-175'), true);
  assert.ok(cleanAchievements({format: 'score-keeper-achievements', since: 'soon', achievements: []}).problems.length === 1);
});
