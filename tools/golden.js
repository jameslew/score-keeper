// Writes test/golden/<game>.json: sample games with the scores they should give.
//   node tools/golden.js            every game
//   node tools/golden.js spades     just one (after adding a game, for example)
//
// test/golden.test.js replays them. They are plain data on purpose, so a port of the
// engine (the ESP32 firmware) can be checked against the same games and answers.
// Rewriting an existing file changes what "correct" means: only do it when a scoring
// change is intended, and read the diff.
//
// Each file is {game, cases: [{name, players, teams?, variant?, startTarget?, events, expect}]}.
// Replay the events in order from a new game; `expect` is the state after the last one.
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {GAMES, newGame, apply, deriveState, withVariant} from '../src/engine.js';
import {SAMPLES} from '../src/sample.js';

const NAMES = ['Ann', 'Bob', 'Cat', 'Dan'];

// Small seeded random numbers, so the same games come out every time.
function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

// What a replay should end with. JSON turns empty boxes (undefined) into null.
export function outcome(def, game) {
  const st = deriveState(def, game);
  const out = {totals: st.totals, winners: st.winners, complete: st.complete};
  if (def.type === 'sheet') Object.assign(out, {derived: st.derived, counters: st.counters, current: st.current});
  else Object.assign(out, {hands: st.hands, running: st.running, round: st.round, target: st.target, dealer: st.dealer, reached: st.reached, final: st.final, onBoard: st.onBoard});
  if (st.bags) out.bags = st.bags;
  if (st.results) out.results = st.results;
  return JSON.parse(JSON.stringify(out));
}

function cases(def) {
  const list = [];
  // Pinochle's first cases are from before the single deck counted cards.
  const first = def.id === 'pinochle' ? 'single' : undefined;
  const add = (name, n, seed, {teams, variant = first, target, events: given, extra = () => []} = {}) => {
    const start = newGame(def, NAMES.slice(0, n), teams, variant);
    let game = start;
    for (const e of given ?? SAMPLES[def.id](def, n, random(seed), target, {teams, variant})) game = apply(def, game, e);
    for (const e of extra(game)) game = apply(def, game, e);
    const {players, teams: sides, variant: kind, startTarget, events} = game;
    list.push({name, players, ...(sides && {teams: sides}), ...(kind && {variant: kind}), ...(startTarget !== undefined && {startTarget}), events, expect: outcome(def, game)});
  };
  for (let n = def.minPlayers; n <= def.maxPlayers; n++) add(`${n} player${n > 1 ? 's' : ''}`, n, 100 + n);
  add('another full game', def.maxPlayers, 7);
  add('called off early', 2, 8, {extra: () => [{t: 'end'}]});
  if (def.type === 'sheet') {
    const [a, b] = def.categories;
    add('corrected afterwards', 2, 9, {extra: () => [{t: 'score', p: 0, cat: a.id, v: 3}, {t: 'clear', p: 1, cat: b.id}, {t: 'count', p: 1, id: def.counters[0].id, d: 1}, {t: 'count', p: 0, id: def.counters[0].id, d: 1}, {t: 'count', p: 0, id: def.counters[0].id, d: -1}]});
    return list;
  }
  add('another target', 3, 10, {target: withVariant(def, first).targetPresets[0]});
  if (def.id === 'spades') {
    const hand = (r, bids, tricks) => [...bids.map((v, p) => ({t: 'bid', p, r, v})), ...bids.flatMap((v, p) => (v ? [] : [{t: 'nil', p, r, made: tricks[p] === 0}])), {t: 'tricks', r, v: tricks}];
    add('four players, no partners', 4, 0, {teams: [0, 1, 2, 3], events: [{t: 'dealer', p: 1, r: 0}, ...hand(0, [3, 0, 4, 2], [3, 0, 7, 3]), ...hand(1, [1, 5, 0, 3], [6, 4, 1, 2]), ...hand(2, [2, 3, 1, 4], [2, 3, 8, 0])]});
    add('corrected afterwards', 4, 12, {extra: () => [{t: 'clear', r: 1}, {t: 'bid', p: 0, r: 0, v: 0, blind: true}, {t: 'nil', p: 0, r: 0, made: true}, {t: 'tricks', r: 0, v: [6, 7]}, {t: 'dealer', p: 2, r: 1}]});
  } else if (def.id === 'canasta') {
    const tally = (r, s, melded, left, more) => ({t: 'tally', r, s, melded, left, natural: 0, mixed: 0, reds: 0, out: 0, ...more});
    add('four players, no partners', 4, 0, {teams: [0, 1, 2, 3], events: [{t: 'dealer', p: 1, r: 0}, tally(0, 0, 385, 0, {mixed: 1, reds: 1, out: 1}), tally(0, 1, 0, 95, {reds: 2}), tally(0, 2, 210, 45), tally(0, 3, 520, 20, {natural: 1, reds: 1})]});
    add('all four red threes, melded and not', 2, 0, {events: [tally(0, 0, 240, 30, {mixed: 1, reds: 4}), tally(0, 1, 300, 0, {natural: 1, out: 2}), tally(1, 0, 0, 120, {reds: 4}), tally(1, 1, 410, 0, {mixed: 2, out: 1})]});
    add('corrected afterwards', 4, 12, {extra: () => [tally(0, 0, 505, 10, {natural: 2, out: 2}), {t: 'clear', r: 1, s: 1}, {t: 'target', v: 0}, {t: 'dealer', p: 2, r: 1}]});
  } else if (def.id === 'pinochle') {
    const hand = (r, p, v, melds, tricks) => [{t: 'bid', r, p, ...(p !== null && {v})}, ...melds.map((m, s) => ({t: 'meld', r, s, v: m})), {t: 'tricks', r, v: tricks}];
    const pairs = [0, 1, 0, 1];
    add('partners', 4, 20, {teams: pairs});
    add('double deck', 4, 21, {variant: 'double'});
    add('double deck, partners', 4, 22, {variant: 'double', teams: pairs});
    add('set, thrown in, and meld lost for want of a trick', 3, 0, {events: [{t: 'dealer', p: 2, r: 0}, ...hand(0, 0, 300, [150, 40, 0], [140, 60, 50]), ...hand(1, 1, 250, [60, 100, 20], [0, 0, 0]), ...hand(2, 2, 260, [80, 20, 190], [0, 70, 180])]});
    add('both sides past the target: the bidder wins', 4, 0, {teams: pairs, events: [...hand(0, 0, 300, [1300, 1400], [100, 150]), ...hand(1, 2, 250, [150, 100], [150, 100])]});
    add('corrected afterwards', 3, 12, {extra: () => [{t: 'clear', r: 1}, {t: 'bid', r: 0, p: 1, v: 9000}, {t: 'meld', r: 0, s: 2, v: 330}, {t: 'tricks', r: 0, v: [100, 100, 50]}, {t: 'target', v: 0}, {t: 'dealer', p: 2, r: 1}]});
    for (let n = 2; n <= 4; n++) add(`counting cards, ${n} players`, n, 30 + n, {variant: 'counted'});
    add('counting cards, partners', 4, 35, {variant: 'counted', teams: pairs});
  } else add('corrected afterwards', 3, 12, {extra: () => [{t: 'clear', p: 1, r: 1}, {t: 'score', p: 0, r: 0, v: 5}, {t: 'target', v: 0}, {t: 'dealer', p: 2, r: 1}]});
  return list;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  for (const id of process.argv[2] ? [process.argv[2]] : Object.keys(GAMES)) {
    const body = cases(GAMES[id]).map((c) => {
      // One event per line: compact, and a change shows up as a readable diff.
      const {events, expect, ...head} = c;
      return `{${JSON.stringify(head).slice(1, -1)},\n"events": [\n${events.map((e) => JSON.stringify(e)).join(',\n')}],\n"expect": ${JSON.stringify(expect)}}`;
    });
    writeFileSync(new URL(`../test/golden/${id}.json`, import.meta.url), `{"game": ${JSON.stringify(id)}, "cases": [\n${body.join(',\n')}\n]}\n`);
    console.log(`${id}: ${body.length} games`);
  }
