import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SPADES as S, newGame, apply, undo, deriveState, sidesOf} from '../src/engine.js';
import {biddingOrder, fillTricks} from '../src/games/spades/game.js';
import {historyRow, isValidGame, rowGame, gameRecord, reorderPlayers, outrightWinners, leaderboard, rowStandings, playerRecord, defaultPartner, seatPartners, describeEvent, exportHistory, importHistory} from '../src/session.js';
import {cleanAchievements, gameAchievements, achievementsFrom} from '../src/achievements.js';

const FOUR = ['Ann', 'Bob', 'Cat', 'Dan'];
const bids = (r, list) => list.map((v, p) => (v === 'blind' ? {t: 'bid', p, r, v: 0, blind: true} : {t: 'bid', p, r, v}));
const play = (players, events, teams) => {
  let g = {...newGame(S, players, teams), startedAt: 1000, updatedAt: 2000};
  for (const e of events) g = apply(S, g, e);
  return g;
};
const hand = (r, b, tricks, nils = {}) => [...bids(r, b), {t: 'tricks', r, v: tricks}, ...Object.entries(nils).map(([p, made]) => ({t: 'nil', p: Number(p), r, made}))];
const st = (g) => deriveState(S, g);

test('partners share the bid, the tricks and the score', () => {
  const g = play(FOUR, hand(0, [4, 3, 2, 3], [7, 6]));
  assert.deepEqual(sidesOf(g).map((s) => s.ps), [[0, 2], [1, 3]]);
  assert.deepEqual(st(g).totals, [61, 60, 61, 60]); // 60 + 1 bag; 60 exactly
  assert.deepEqual(st(g).bags, [1, 0]);
  assert.equal(st(g).round, 1);
});

test('falling short loses the whole bid, with no bags', () => {
  const g = play(FOUR, hand(0, [4, 3, 3, 4], [5, 8]));
  assert.deepEqual(st(g).totals, [-70, 71, -70, 71]);
  assert.deepEqual(st(g).bags, [0, 1]);
});

test('nil and blind nil, made and broken; a hand waits for the answer', () => {
  let g = play(FOUR, [...bids(0, [4, 0, 3, 5]), {t: 'tricks', r: 0, v: [7, 6]}]);
  assert.equal(st(g).hands[0][1], undefined);
  assert.equal(st(g).round, 0);
  g = apply(S, g, {t: 'nil', p: 1, r: 0, made: true});
  assert.equal(st(g).totals[1], 100 + 50 + 1);
  assert.equal(st(play(FOUR, hand(0, [4, 0, 3, 5], [7, 6], {1: false}))).totals[1], -100 + 51);
  assert.equal(st(play(FOUR, hand(0, [4, 'blind', 3, 5], [7, 6], {1: true}))).totals[1], 200 + 51);
  assert.equal(st(play(FOUR, hand(0, [0, 4, 0, 4], [2, 11], {0: true, 2: false}))).totals[0], 2); // both nil: tricks are bags
  assert.throws(() => apply(S, g, {t: 'nil', p: 0, r: 0, made: true}));
});

test('every 10 bags cost 100, and the count carries on', () => {
  const g = play(FOUR, [...hand(0, [2, 2, 1, 2], [9, 4]), ...hand(1, [2, 2, 1, 2], [9, 4])]); // 6 + 6 bags
  assert.deepEqual([st(g).totals[0], st(g).bags[0]], [30 + 6 + 30 + 6 - 100, 2]);
  assert.equal(st(g).results[1][0].penalty, 100);
});

test('undo, corrections, clearing and bad entries', () => {
  let g = play(FOUR, hand(0, [4, 3, 2, 3], [7, 6]));
  assert.equal(st(undo(g)).totals[0], 0);
  assert.equal(st(apply(S, g, {t: 'bid', p: 0, r: 0, v: 6})).totals[0], -80);
  assert.equal(apply(S, g, {t: 'bid', p: 0, r: 0, v: 4}), g);
  assert.equal(apply(S, g, {t: 'tricks', r: 0, v: [7, 6]}), g);
  const cleared = apply(S, g, {t: 'clear', r: 0});
  assert.deepEqual([st(cleared).rounds, st(cleared).totals[0]], [0, 0]);
  assert.throws(() => apply(S, g, {t: 'bid', p: 0, r: 2, v: 4})); // no gaps
  assert.throws(() => apply(S, g, {t: 'bid', p: 0, r: 1, v: 3, blind: true}));
  assert.throws(() => apply(S, g, {t: 'score', p: 0, r: 1, v: 3}));
  assert.throws(() => apply(S, g, {t: 'tricks', r: 1, v: [3]}));
  assert.equal(describeEvent({t: 'bid', p: 1, r: 0, v: 0, blind: true}, g), 'Bob, hand 1: bid blind nil');
});

test('reaching the target ends the game with both partners as the one winning side', () => {
  let g = play(FOUR, [{t: 'target', v: 100}, ...hand(0, [5, 1, 5, 1], [10, 3])]);
  assert.ok(st(g).complete);
  const row = historyRow(g, true);
  assert.deepEqual([row.winners, outrightWinners(row)], [[0, 2], [0, 2]]);
  assert.deepEqual(rowStandings(row).map((s) => [s.name, s.total, s.won]), [['Ann & Cat', 100, true], ['Bob & Dan', 21, false]]);
  assert.equal(playerRecord([row], 'cat').wins, 1);
  assert.deepEqual(leaderboard([row], 'all', 3000).leaders.map((l) => l.name).sort(), ['Ann', 'Cat']);
  assert.equal(playerRecord([row], 'bob').losses, 1);
  // Sides level: a tie for all four, a win for nobody.
  const tie = historyRow(play(FOUR, [...hand(0, [3, 3, 3, 3], [6, 6]), {t: 'end'}]), true);
  assert.deepEqual([tie.winners.length, outrightWinners(tie)], [4, []]);
  assert.equal(playerRecord([tie], 'ann').ties, 1);
});

test('a saved game replays, and keeps its sides through export and import', () => {
  const g = play(FOUR, hand(0, [4, 3, 2, 3], [7, 6]), [0, 0, 1, 1]);
  assert.ok(isValidGame(g));
  assert.deepEqual(gameRecord(g).teams, [0, 0, 1, 1]);
  assert.equal(isValidGame({...g, teams: [0, 0, 0, 0]}), false);
  const row = historyRow(apply(S, g, {t: 'end'}), true);
  const back = importHistory([], JSON.parse(JSON.stringify(exportHistory([row], 1)))).history[0];
  assert.deepEqual(rowGame(back), rowGame(row));
  assert.deepEqual(rowStandings(back), rowStandings(row));
});

test('reordering the columns keeps partners, scores and past dealers', () => {
  const g = play(FOUR, [{t: 'dealer', p: 0, r: 0}, ...hand(0, [4, 0, 2, 3], [7, 6], {1: true})]);
  const h = reorderPlayers(g, [1, 2, 3, 0]);
  assert.deepEqual(h.players, ['Bob', 'Cat', 'Dan', 'Ann']);
  assert.deepEqual(h.teams, [1, 0, 1, 0]);
  assert.deepEqual(st(h).totals, [1, 2, 3, 0].map((p) => st(g).totals[p]));
  assert.equal(st(h).dealerOf(0), 3);
});

test('two or three players play for themselves', () => {
  const g = play(['A', 'B', 'C'], hand(0, [5, 6, 4], [5, 7, 5]));
  assert.deepEqual(st(g).totals, [50, 61, 41]);
  assert.deepEqual(play(FOUR, [], [0, 1, 2, 3]).teams, [0, 1, 2, 3]);
});

test('bidding starts left of the dealer; the last side gets the rest of the tricks', () => {
  const s = st(play(FOUR, [{t: 'dealer', p: 1, r: 0}]));
  assert.deepEqual(biddingOrder(s, 4, 0), [2, 3, 0, 1]);
  assert.deepEqual(biddingOrder(s, 4, 1), [3, 0, 1, 2]);
  assert.deepEqual(fillTricks(S, s, 4, 0, 0, 8), [8, 5]);
  const three = st(play(['A', 'B', 'C'], []));
  assert.deepEqual(fillTricks(S, three, 3, 0, 0, 8), [8, null, null]);
  assert.deepEqual(fillTricks(S, st(play(['A', 'B', 'C'], [{t: 'tricks', r: 0, v: [8, null, null]}])), 3, 0, 1, 4), [8, 4, 5]);
});

test('partners: seated across, and remembered from the last game', () => {
  assert.deepEqual(seatPartners(FOUR, 1), {players: ['Ann', 'Cat', 'Bob', 'Dan'], teams: [0, 1, 0, 1]});
  assert.deepEqual(seatPartners(FOUR, null).teams, [0, 1, 2, 3]);
  const g = play(['Ann', 'Cat', 'Bob', 'Dan'], []);
  assert.equal(defaultPartner(['dan', 'Ann', 'Bob', 'Cat'], [null, g]), 3);
  assert.equal(defaultPartner(FOUR, []), 2);
});

test('achievements: own bids, side results, and team wins for both partners', () => {
  const {list, problems} = cleanAchievements(JSON.parse(readFileSync(new URL('../src/achievements.json', import.meta.url))));
  assert.deepEqual(problems, []);
  const g = play(FOUR, [{t: 'target', v: 100}, ...hand(0, [0, 6, 4, 6], [4, 9], {0: true})]);
  const got = gameAchievements(list, g).map((x) => `${x.id}/${x.p}`);
  assert.deepEqual(got, ['s-nil/0']); // Bob and Dan bid 12 but fell short, so no Perfect Ten
  const {players} = achievementsFrom(list, [historyRow(g, true)]);
  assert.deepEqual(players.filter((p) => p.awards.some((a) => a.id === 'c-win1')).map((p) => p.name).sort(), ['Ann', 'Cat']);
});
