import {isValidScore, sidesOf} from '../../engine/core.js';

// Canasta, the classic 1950s game: a rounds game whose boxes are added up from what each
// side noted at the end of the hand (canastas, red threes, who went out, the cards it
// melded and the cards it was caught with). Four players are two partnerships (seats 1+3
// and 2+4) unless the game says otherwise; two or three play for themselves. Nothing is
// checked against the rules: any counts can be entered.
export const CANASTA = {
  id: 'canasta',
  type: 'rounds',
  name: 'Canasta',
  roundLabel: 'Hand',
  minPlayers: 2,
  maxPlayers: 4,
  maxScore: 9999, // most card points in one box
  maxRounds: 200,
  targetPresets: [3000, 5000, 7500], // 7500: common with three players
  defaultTarget: 5000,
  maxTarget: 99999,
  dealer: true,
  teams: {4: [0, 1, 0, 1]}, // default sides by player count (see sidesOf)
  maxCanastas: 20, // of each kind, in one hand
  scoring: {
    natural: 500, // a canasta with no wild cards
    mixed: 300, // a canasta with wild cards
    red: 100, // each red three...
    allReds: 800, // ...or this for all four; both count against a side that melded nothing
    out: 100, // going out
    concealed: 200, // going out concealed (the whole hand in one turn), instead of `out`
  },
  // Points a side's first meld of a hand needs, by its total so far (a reminder only):
  // the first entry whose `under` is above the total.
  firstMeld: [{under: 0, points: 15}, {under: 1500, points: 50}, {under: 3000, points: 90}, {points: 120}],
  cardValues: 'Jokers 50 · 2s, aces 20 · 8–K 10 · 3–7 5',
  play: {apply: applyTally, derive: deriveTallies, describe: describeTally},
};

// Events, instead of 'score' (see engine/rounds.js for the shared ones); s = side number:
//   {t:'tally', r, s, melded, left, natural, mixed, reds, out}
//        side s's hand r: points of the cards it melded and of the cards left in hand,
//        natural and mixed canastas, red threes (0-4), and out: 0 no, 1 went out,
//        2 went out concealed. Only one side goes out, so the last one said to counts.
//   {t:'clear', r, s}    empty it
export const TALLY_FIELDS = ['melded', 'left', 'natural', 'mixed', 'reds', 'out'];
export const EMPTY_TALLY = {melded: 0, left: 0, natural: 0, mixed: 0, reds: 0, out: 0};

function applyTally(def, game, state, event) {
  const {t, r, s} = event;
  if (!Number.isInteger(r) || r < 0 || r > state.rounds || r >= def.maxRounds) throw new RangeError('Bad round');
  if (!state.sides.some(({id}) => id === s)) throw new RangeError('Bad side');
  const cur = state.tallies[r]?.[s];
  if (t === 'clear') return cur ? {...game, events: [...game.events, {t, r, s}]} : game;
  if (t !== 'tally') throw new RangeError(`Unknown event ${t}`);
  const max = {melded: def.maxScore, left: def.maxScore, natural: def.maxCanastas, mixed: def.maxCanastas, reds: 4, out: 2};
  for (const k of TALLY_FIELDS) if (!isValidScore(event[k], 0, max[k])) throw new RangeError(`${k} must be a whole number from 0 to ${max[k]}`);
  if (cur && TALLY_FIELDS.every((k) => cur[k] === event[k])) return game;
  return {...game, events: [...game.events, {...event}]};
}

// One line for an event ("Undid: ..."); hand is how the caller names it ("hand 3").
function describeTally(e, who, hand, game) {
  const side = sidesOf(game).find(({id}) => id === e.s).ps.map((p) => game.players[p]).join(' & ');
  return e.t === 'clear' ? `${side}, cleared ${hand}` : `${side}, ${hand}: ${scoreTally(CANASTA, e).score}`;
}

// What a side's hand is worth: {canastas, reds, out, cards, score}, in points.
export function scoreTally(def, t) {
  const sc = def.scoring;
  const canastas = t.natural * sc.natural + t.mixed * sc.mixed;
  const opened = canastas > 0 || t.melded > 0;
  const reds = (opened ? 1 : -1) * (t.reds === 4 ? sc.allReds : t.reds * sc.red) || 0; // || 0: no -0
  const out = [0, sc.out, sc.concealed][t.out];
  const cards = t.melded - t.left;
  return {canastas, reds, out, cards, score: canastas + reds + out + cards};
}

// Points a side with this total needs for its first meld of the next hand.
export const firstMeldFor = (def, total) => def.firstMeld.find((m) => m.under === undefined || total < m.under).points;

// Fold the tallies into a score per hand. hands[r][p] is the score of p's side (partners
// have the same number). `state` adds to deriveRounds:
//   sides           see sidesOf
//   tallies[r][s]   what side s entered for hand r, or undefined
//   results[r][s]   the same in points (see scoreTally), or null
function deriveTallies(def, game) {
  const n = game.players.length;
  const sides = sidesOf(game);
  const tallies = [];
  for (const e of game.events) {
    if (e.t === 'clear') delete tallies[e.r][e.s];
    if (e.t !== 'tally') continue;
    const row = (tallies[e.r] ??= Array(n).fill(undefined));
    if (e.out) row.forEach((x, s) => x && (row[s] = {...x, out: 0}));
    row[e.s] = Object.fromEntries(TALLY_FIELDS.map((k) => [k, e[k]]));
  }
  const results = [], hands = [];
  for (let r = 0; r < tallies.length; r++) {
    hands[r] = Array(n).fill(undefined);
    results[r] = Array(n).fill(null);
    for (const {id, ps} of sides) {
      const t = tallies[r]?.[id];
      if (!t) continue;
      results[r][id] = scoreTally(def, t);
      for (const p of ps) hands[r][p] = results[r][id].score;
    }
  }
  return {hands, state: {sides, tallies, results}};
}
