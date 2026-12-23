import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PINOCHLE as N, SPADES, newGame, apply, undo, deriveState, offeredVariants} from '../src/engine.js';
import {goBack, goForward, goToPart, openHandScreen, openMeldTable, tapBidder, tapMeld, throwHandIn, typeOnScreen} from '../src/games/pinochle/flow.js';
import {addMeld, handPanel, moveOnFrom, nextStop, openHandAt, pickBidder, pickTookSide, saveHand, throwIn, typeHand, valueOf} from '../src/games/pinochle/entry.js';
import {defOf, defaultPartner, describeEvent, describeSetup, gameRecord, historyRow, isValidGame, outrightWinners, partnerChoices, reorderPlayers, rowGame, seatPartners, usualSetup} from '../src/session.js';
import {cleanAchievements, gameAchievements} from '../src/achievements.js';

const THREE = ['Ann', 'Bob', 'Cat'], FOUR = [...THREE, 'Dan'], PAIRS = [0, 1, 0, 1];
const hand = (r, p, v, melds, tricks) => [{t: 'bid', r, p, ...(p !== null && {v})}, ...melds.map((m, s) => ({t: 'meld', r, s, v: m})), {t: 'tricks', r, v: tricks}];
// Most of these are in tens, the scale of the first single-deck games ('single').
const play = (players, events, teams, variant = 'single') => events.reduce((g, e) => apply(N, g, e), {...newGame(N, players, teams, variant), startedAt: 1000, updatedAt: 2000});
const st = (g) => deriveState(N, g);

test('a made bid scores meld and tricks for everyone', () => {
  assert.deepEqual(st(play(THREE, hand(0, 0, 300, [150, 40, 0], [150, 60, 40]))).totals, [300, 100, 40]);
});
test('a set bidder loses the bid; the others keep theirs', () => {
  assert.deepEqual(st(play(THREE, hand(0, 0, 310, [150, 40, 0], [150, 60, 40]))).totals, [-310, 100, 40]);
});
test('meld needs points in tricks, unless there was no bid', () => {
  assert.deepEqual(st(play(THREE, hand(0, 0, 250, [150, 40, 20], [200, 0, 50]))).totals, [350, 0, 70]);
  assert.deepEqual(st(play(THREE, hand(0, null, 0, [150, 40, 20], [200, 0, 50]))).totals, [350, 40, 70]);
});
test('a bid thrown in: the bidder loses it, the others score their meld', () => {
  assert.deepEqual(st(play(THREE, hand(0, 0, 250, [400, 40, 20], [0, 0, 0]))).totals, [-250, 40, 20]);
});
test('a hand scores once everything is in; two players need no bid', () => {
  const all = hand(0, 1, 250, [100, 80, 20], [50, 200, 0]);
  for (let n = 0; n < all.length; n++) assert.deepEqual([st(play(THREE, all.slice(0, n))).totals, st(play(THREE, all.slice(0, n))).round], [[0, 0, 0], 0]);
  assert.deepEqual(st(play(['Ann', 'Bob'], hand(0, null, 0, [100, 80], [130, 120]).slice(1))).totals, [230, 200]);
});

test('individual and single deck unless chosen; the deck sets the target and points', () => {
  const g = newGame(N, FOUR);
  assert.deepEqual([g.teams, g.variant, g.startTarget, defOf(g).trickPoints], [[0, 1, 2, 3], 'counted', 150, 25]);
  const d = newGame(N, FOUR, PAIRS, 'double');
  assert.deepEqual([d.teams, d.variant, d.startTarget, defOf(d).trickPoints], [PAIRS, 'double', 500, 50]);
  assert.throws(() => newGame(N, FOUR, undefined, 'triple'));
  assert.equal(newGame(SPADES, FOUR).variant, undefined);
  assert.deepEqual(newGame(SPADES, FOUR).teams, PAIRS);
});

test('the bid winner goes out first when both sides pass the target', () => {
  const g = play(FOUR, [...hand(0, 0, 60, [440, 445], [20, 30]), ...hand(1, 2, 50, [30, 40], [20, 30])], PAIRS, 'double');
  assert.deepEqual([st(g).totals, st(g).complete, st(g).winners], [[510, 545, 510, 545], true, [0, 2]]);
  assert.deepEqual(outrightWinners(historyRow(g, true)), [0, 2]);
  const h = play(FOUR, hand(0, null, 0, [600, 700], [25, 25]), PAIRS, 'double');
  assert.deepEqual(st(h).winners, [1, 3]);
});

test('the deck and sides are kept in the history, undo and reordering', () => {
  const g = play(FOUR, [{t: 'dealer', p: 0, r: 0}, ...hand(0, 3, 60, [20, 30], [15, 35]), ...hand(1, null, 0, [5, 6], [25, 25])], PAIRS, 'double');
  assert.ok(isValidGame(g));
  assert.equal(gameRecord(g).variant, 'double');
  assert.deepEqual(st(rowGame(JSON.parse(JSON.stringify(historyRow(g, false))))).totals, [65, 96, 65, 96]);
  const m = reorderPlayers(g, [1, 2, 3, 0]);
  assert.deepEqual([m.players, st(m).totals, st(m).bids.map((b) => b.p)], [['Bob', 'Cat', 'Dan', 'Ann'], [96, 65, 96, 65], [2, null]]);
  assert.equal(st(undo(g)).round, 1);
});

test('clearing, repeats and bad entries', () => {
  const g = play(THREE, hand(0, 0, 300, [150, 40, 0], [150, 60, 40]));
  for (const same of [{t: 'bid', r: 0, p: 0, v: 300}, {t: 'meld', r: 0, s: 1, v: 40}, {t: 'tricks', r: 0, v: [150, 60, 40]}, {t: 'clear', r: 1}]) assert.equal(apply(N, g, same), g);
  assert.deepEqual(st(apply(N, g, {t: 'clear', r: 0})).totals, [0, 0, 0]);
  for (const bad of [{t: 'bid', r: 2, p: 0, v: 1}, {t: 'bid', r: 1, p: 3, v: 1}, {t: 'bid', r: 1, p: 0}, {t: 'bid', r: 1, v: 5}, {t: 'meld', r: 1, s: 3, v: 0}, {t: 'meld', r: 1, s: 0, v: -10}, {t: 'tricks', r: 1, v: [1, 2]}, {t: 'score', r: 1, p: 0, v: 3}])
    assert.throws(() => apply(N, g, bad), JSON.stringify(bad));
  assert.deepEqual(g.events.map((e) => describeEvent(e, g)), ['Ann, hand 1: bid 300', 'Ann, hand 1: meld 150', 'Bob, hand 1: meld 40', 'Cat, hand 1: meld 0', 'tricks for hand 1']);
});

test('setup: individual first; "same players" repeats the last game', () => {
  assert.deepEqual(partnerChoices(N, FOUR).map((c) => c.q), [null, 1, 2, 3]);
  assert.deepEqual(partnerChoices(SPADES, FOUR).map((c) => c.q), [1, 2, 3, null]);
  const seat = seatPartners(FOUR, 3);
  const last = {...newGame(N, seat.players, seat.teams, 'double')};
  const spades = newGame(SPADES, FOUR);
  assert.deepEqual(usualSetup(N, FOUR, [spades, last]), {partner: null, variant: 'counted'});
  assert.deepEqual(usualSetup(N, FOUR, [spades, last], true), {partner: 3, variant: 'double'});
  assert.deepEqual(usualSetup(N, FOUR, [spades], true), {partner: null, variant: 'counted'});
  assert.deepEqual(usualSetup(N, THREE, [last], true), {partner: undefined, variant: 'counted'});
  assert.deepEqual(usualSetup(SPADES, FOUR, [last]), {partner: defaultPartner(FOUR, [last]), variant: undefined});
  assert.equal(describeSetup(N, FOUR, 'All', {partner: 3, variant: 'double'}), 'Ann & Dan vs Bob & Cat · Double deck');
  assert.equal(describeSetup(N, FOUR, 'All', {partner: null, variant: 'counted'}), 'All, individual · Single deck');
  assert.equal(describeSetup(SPADES, FOUR, 'All', {partner: null}), 'No partners');
});

// A stand-in for what the apps give a game's actions.
function table(players, teams, variant = 'single') {
  let g = newGame(N, players, teams, variant);
  const app = {said: '', get def() { return defOf(g); }, get game() { return g; }, state: () => st(g), commit: (e) => (g = apply(N, g, e)), say: (m) => (app.said = m)};
  app.next = () => moveOnFrom(app, (pk) => (app.pk = pk), () => (app.pk = null));
  app.type = (keys) => [...keys].forEach((k) => typeHand(app.def, app.state(), app.pk, k === '<' ? 'back' : k));
  app.open = (r, s = 0) => (app.pk = openHandAt(app.def, app.state(), r, s));
  return app;
}
test('entry goes bid, melds, then stops until the hand is played', () => {
  const app = table(THREE);
  app.open(0);
  app.next();
  assert.match(app.said, /who won the bid/);
  pickBidder(app.pk, 1);
  app.type('300');
  app.next();
  assert.deepEqual([app.pk.step, app.pk.s], ['meld', 0]);
  app.next(); // untouched: no meld
  for (const v of [150, 40, 100]) addMeld(app.def, app.pk, v);
  app.type('<');
  assert.equal(valueOf(app.pk), 190);
  app.next();
  assert.equal(nextStop(app.def, app.state(), app.pk), undefined);
  app.type('60');
  app.next();
  assert.equal(app.pk, null);
  assert.deepEqual(app.state().melds[0], [0, 190, 60]);
  app.open(0, 2);
  assert.deepEqual([app.pk.step, app.pk.s], ['tricks', 0]);
  app.type('50');
  assert.deepEqual(app.pk.row, [50, null, null]);
  pickTookSide(app.pk, 1);
  app.type('110'); // the last side follows every digit
  assert.deepEqual(app.pk.row, [50, 110, 90]);
  app.next();
  assert.deepEqual(app.state().totals, [50, 300, 150]);
  app.open(0, 2);
  assert.deepEqual([app.pk.step, app.pk.s, valueOf(app.pk)], ['meld', 2, 60]);
});
test('with two sides the other always gets the rest', () => {
  const app = table(FOUR, PAIRS, 'double');
  for (const e of hand(0, 0, 50, [20, 10], [0, 0]).slice(0, 3)) app.commit(e);
  app.open(0);
  app.type('31');
  assert.deepEqual(app.pk.row, [31, 19]);
  app.type('9'); // more than there is
  assert.deepEqual(app.pk.row, [319, null]);
  app.type('<<<');
  assert.deepEqual(app.pk.row, [0, 50]);
  app.type('30');
  saveHand(app);
  assert.deepEqual(app.state().totals, [50, 30, 50, 30]);
  throwIn({...app, pk: handPanel(app.def, app.state(), 0, {step: 'tricks'})});
  assert.deepEqual(app.state().totals, [-50, 10, -50, 10]);
});

test('achievements', () => {
  const {list, problems} = cleanAchievements(JSON.parse(readFileSync(new URL('../src/achievements.json', import.meta.url), 'utf8')));
  assert.deepEqual(problems, []);
  const ids = (g) => gameAchievements(list, g).map((x) => `${x.id}/${x.p}`);
  assert.deepEqual(ids(play(THREE, [...hand(0, 0, 250, [0, 40, 20], [250, 0, 0]), ...hand(1, 1, 250, [0, 260, 20], [90, 80, 80]), ...hand(2, 2, 250, [0, 0, 20], [0, 0, 0])])), ['p-exact/0', 'p-cover/1', 'p-bare/0', 'p-sweep/0', 'p-lost/1', 'p-lost/2', 'p-throw/2']);
  assert.deepEqual(ids(play(['Ann', 'Bob'], hand(0, 0, 250, [1400, 1500], [100, 150]))), ['p-cover/0', 'p-out/0']);
});

// The iPad panel: one question per screen.
function ipadTable(...args) {
  const app = table(...args);
  app.openPanel = (pk) => (app.pk = pk);
  app.closePanel = () => (app.pk = null);
  app.type = (keys) => [...keys].forEach((k) => typeOnScreen(app.def, app.state(), app.pk, k === '<' ? 'back' : k));
  app.open = (r, s = 0) => app.openPanel(openHandScreen(app.def, app.state(), r, s));
  app.at = () => app.pk && [app.pk.step, app.pk.step === 'bid' ? app.pk.ask : app.pk.s];
  return app;
}
test('iPad: a hand goes bidder, bid, each meld, a pause to play, tricks, summary', () => {
  const app = ipadTable(THREE);
  app.open(0);
  app.type('9'); // nothing to type here
  goForward(app);
  assert.match(app.said, /who won the bid/);
  tapBidder(app, 1);
  assert.deepEqual(app.at(), ['bid', 'amount']);
  assert.equal(app.state().bids[0], undefined); // not saved until the amount is in
  app.type('300');
  goForward(app);
  assert.deepEqual(app.state().bids[0], {p: 1, v: 300});
  goForward(app); // untouched: no meld
  assert.deepEqual(app.at(), ['meld', 1]);
  openMeldTable(app.pk);
  tapMeld(app.def, app.pk, 0, 0);
  tapMeld(app.def, app.pk, 3, 0);
  tapMeld(app.def, app.pk, 4, 0);
  app.type('5<'); // digits do nothing over the table; back takes off the last meld
  assert.deepEqual([valueOf(app.pk), app.pk.taps.map((t) => t.name)], [190, ['Run', 'Pinochle']]);
  goForward(app);
  app.type('60');
  goForward(app);
  assert.equal(app.pk, null);
  assert.match(app.said, /tap it to enter the tricks/);
  app.open(0, 2);
  app.type('50');
  goForward(app); // on to the next side, nothing saved yet
  assert.deepEqual([app.at(), app.state().tricks[0]], [['tricks', 1], undefined]);
  app.type('110');
  goForward(app);
  assert.equal(app.pk.step, 'summary');
  assert.deepEqual(app.state().totals, [50, 300, 150]);
  goForward(app);
  assert.equal(app.pk, null);
});
test('iPad: a finished hand can be corrected from its summary', () => {
  const app = ipadTable(THREE);
  for (const e of hand(0, 1, 300, [0, 190, 60], [50, 110, 90])) app.commit(e);
  app.open(0, 2);
  assert.equal(app.pk.step, 'summary');
  goToPart(app, 'bid');
  tapBidder(app, 0);
  app.type('250');
  goForward(app);
  assert.deepEqual(app.at(), ['meld', 0]);
  app.type('200');
  goBack(app); // keeps what was typed
  assert.deepEqual([app.at(), app.pk.v, app.state().melds[0][0]], [['bid', 'amount'], 250, 200]);
  for (let i = 0; i < 5; i++) goForward(app); // bid, three melds, tricks
  assert.equal(app.pk.step, 'summary');
  assert.deepEqual(app.state().totals, [250, 300, 150]);
});
test('iPad: two players start at the meld, and a throw-in asks for missing melds', () => {
  const two = ipadTable(THREE.slice(0, 2));
  two.open(0);
  assert.deepEqual(two.at(), ['meld', 0]);
  goBack(two);
  assert.deepEqual(two.at(), ['bid', 'who']);
  const app = ipadTable(THREE);
  app.commit({t: 'bid', r: 0, p: 0, v: 300});
  app.open(0);
  goToPart(app, 'tricks');
  throwHandIn(app);
  assert.deepEqual(app.at(), ['meld', 0]);
  for (const v of ['0', '40', '20']) {
    app.type(v);
    goForward(app);
  }
  assert.deepEqual([app.pk.step, app.state().totals], ['tricks', [-300, 40, 20]]);
  goForward(app);
  assert.equal(app.pk.step, 'summary');
});

test('single deck counts cards; games started in tens keep their scale', () => {
  assert.deepEqual(offeredVariants(N).map(([v, x]) => [v, x.variantName]), [['counted', 'Single deck'], ['double', 'Double deck']]);
  assert.deepEqual(offeredVariants(SPADES), []);
  const melds = (v) => N.variants[v].melds.map((m) => m.values);
  assert.deepEqual(melds('single'), melds('counted').map((list) => list.map((v) => v * 10)));
  assert.deepEqual(melds('single')[0], [150, 1500]);
  // An old game, finished or not: same target and tricks, still valid, and undo works.
  const old = play(THREE, [...hand(0, 0, 300, [150, 40, 0], [150, 60, 40]), ...hand(1, 0, 300, [900, 40, 0], [200, 30, 20])]);
  assert.ok(isValidGame(old));
  assert.deepEqual([st(old).target, st(old).totals, st(old).complete, defOf(old).trickPoints], [1500, [1400, 170, 60], false, 250]);
  assert.equal(st(undo(old)).totals[0], 300);
  const row = rowGame(JSON.parse(JSON.stringify(historyRow(old, false))));
  assert.deepEqual([row.variant, st(row).totals], ['single', [1400, 170, 60]]);
  // Playing again after one starts a game that counts cards.
  assert.equal(usualSetup(N, THREE, [old], true).variant, 'counted');
  const app = table(THREE, undefined, 'counted');
  app.open(0);
  assert.equal(app.pk.v, 25);
  for (const e of hand(0, 0, 30, [15, 4, 0], [15, 0, 0]).slice(0, 4)) app.commit(e);
  app.open(0);
  app.type('15');
  pickTookSide(app.pk, 1);
  app.type('6');
  assert.deepEqual(app.pk.row, [15, 6, 4]);
  saveHand(app);
  assert.deepEqual(app.state().totals, [30, 10, 4]);
});
