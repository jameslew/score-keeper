import {isValidScore, sidesOf} from '../../engine/core.js';

// Spades: a rounds game whose boxes are worked out from bids and tricks instead of typed.
// Each hand notes every player's bid (0 = nil) and the tricks each side took; the hand's
// score, the running totals and the bags follow from `scoring`. Four players are two
// partnerships (seats 1+3 and 2+4) unless the game says otherwise; two or three play
// for themselves. Nothing is checked against the rules: bids and tricks may add up to
// anything.
export const SPADES = {
  id: 'spades',
  type: 'rounds',
  name: 'Spades',
  roundLabel: 'Hand',
  minPlayers: 2,
  maxPlayers: 4,
  maxRounds: 200,
  targetPresets: [200, 300, 500],
  defaultTarget: 500,
  maxTarget: 99999,
  dealer: true,
  teams: {4: [0, 1, 0, 1]}, // default sides by player count (see sidesOf)
  tricks: {2: 13, 3: 17, 4: 13}, // tricks in a hand, by player count
  maxBid: 17,
  scoring: {
    trick: 10, // per trick bid: won if the side takes its bid, lost if it falls short
    bag: 1, // per trick over the bid
    bagLimit: 10, // every this many bags...
    bagPenalty: 100, // ...costs this (0 = no penalty)
    nil: 100, // bid 0: won if that player takes no trick, else lost
    blindNil: 200,
  },
  play: {apply: applyBidding, derive: deriveBidding, describe: describeBidding},
};

// Events, instead of 'score' (see engine/rounds.js for the shared ones):
//   {t:'bid', p, r, v}       p bids v in hand r (0 = nil; blind: true for a blind nil)
//   {t:'tricks', r, v}       tricks taken, one entry per side number (null = not yet)
//   {t:'nil', p, r, made}    whether p's nil held
//   {t:'clear', r}           empty the whole hand
function applyBidding(def, game, state, event) {
  const {t, p, r, v} = event;
  if (!Number.isInteger(r) || r < 0 || r > state.rounds || r >= def.maxRounds) throw new RangeError('Bad round');
  const whole = (x) => isValidScore(x, 0, def.maxBid);
  const add = () => ({...game, events: [...game.events, {...event}]});
  if (t === 'clear') return state.bids[r] || state.tricks[r] ? add() : game;
  if (t === 'tricks') {
    if (!Array.isArray(v) || v.length !== state.sides.length || !v.every((x) => x === null || whole(x))) throw new RangeError(`Tricks are whole numbers from 0 to ${def.maxBid}`);
    if (v.every((x, i) => x === (state.tricks[r]?.[i] ?? null))) return game;
    return {...game, events: [...game.events, {...event, v: v.slice()}]};
  }
  if (!Number.isInteger(p) || p < 0 || p >= game.players.length) throw new RangeError('Bad player');
  const bid = state.bids[r]?.[p];
  if (t === 'bid') {
    if (!whole(v) || (event.blind !== undefined && !(event.blind === true && v === 0))) throw new RangeError(`Bids are whole numbers from 0 to ${def.maxBid}`);
    return bid && bid.v === v && bid.blind === !!event.blind ? game : add();
  }
  if (t === 'nil') {
    if (bid?.v !== 0 || typeof event.made !== 'boolean') throw new RangeError('No nil bid here');
    return bid.made === event.made ? game : add();
  }
  throw new RangeError(`Unknown event ${t}`);
}

// One line for an event ("Undid: ..."); hand is how the caller names it ("hand 3").
function describeBidding(e, who, hand) {
  if (e.t === 'bid') return `${who}, ${hand}: bid ${e.v || (e.blind ? 'blind nil' : 'nil')}`;
  if (e.t === 'nil') return `${who}, ${hand}: nil ${e.made ? 'made' : 'broken'}`;
  return e.t === 'tricks' ? `tricks for ${hand}` : `cleared ${hand}`;
}

// Fold bids, tricks and nils into a score per hand. hands[r][p] is the
// score of p's side (partners have the same number), or undefined until every bid of
// that side, its tricks and the outcome of any nil are in. `state` adds to deriveRounds:
//   sides           see sidesOf
//   bids[r][p]      {v, blind, made} (made: a nil that held; undefined = not said)
//   tricks[r][id]   tricks the side took (null = not entered)
//   results[r][id]  a scored hand: {bid, took, made, bags, nil, penalty, score}, where
//                   bid = the partners' bids together, nil = points from nils
//   bags[id]        the side's bags so far, counting towards the next penalty
function deriveBidding(def, game) {
  const sc = def.scoring;
  const n = game.players.length;
  const sides = sidesOf(game);
  const bids = [], tricks = [], results = [], hands = [];
  for (const e of game.events) {
    if (e.t === 'bid') (bids[e.r] ??= Array(n).fill(undefined))[e.p] = {v: e.v, blind: !!e.blind, made: undefined};
    else if (e.t === 'nil') bids[e.r][e.p] = {...bids[e.r][e.p], made: e.made};
    else if (e.t === 'tricks') tricks[e.r] = e.v.slice();
    else if (e.t === 'clear') delete bids[e.r], delete tricks[e.r];
  }
  const bags = sides.map(() => 0);
  for (let r = 0; r < Math.max(bids.length, tricks.length); r++) {
    hands[r] = Array(n).fill(undefined);
    results[r] = sides.map(() => null);
    for (const {id, ps} of sides) {
      const mine = ps.map((p) => bids[r]?.[p]);
      const took = tricks[r]?.[id] ?? null;
      if (took === null || mine.some((b) => !b || (b.v === 0 && b.made === undefined))) continue;
      const bid = mine.reduce((a, b) => a + b.v, 0);
      const made = took >= bid;
      const over = made ? took - bid : 0;
      const nil = mine.reduce((a, b) => (b.v ? a : a + (b.made ? 1 : -1) * (b.blind ? sc.blindNil : sc.nil)), 0);
      const total = bags[id] + over;
      const penalty = Math.floor(total / sc.bagLimit) * sc.bagPenalty;
      bags[id] = total % sc.bagLimit;
      const score = (made ? bid * sc.trick + over * sc.bag : -bid * sc.trick) + nil - penalty;
      results[r][id] = {bid, took, made, bags: over, nil, penalty, score};
      for (const p of ps) hands[r][p] = score;
    }
  }
  return {hands, state: {sides, bids, tricks, results, bags}};
}

// The order players bid in hand r: from the dealer's left around to the dealer (column
// order when the dealer isn't tracked).
export function biddingOrder(st, n, r) {
  const d = st.dealerOf(r);
  return Array.from({length: n}, (_, i) => ((d ?? -1) + 1 + i) % n);
}
// Tricks after entering v for one side: with one other side left to fill (or only one
// other side at all) that side gets the rest of the hand's tricks.
export function fillTricks(def, st, n, r, id, v) {
  const out = st.sides.map((_, i) => st.tricks[r]?.[i] ?? null);
  out[id] = v;
  const others = out.flatMap((x, i) => (i === id ? [] : [i]));
  const open = others.length === 1 ? others : others.filter((i) => out[i] === null);
  if (open.length === 1) {
    const rest = def.tricks[n] - out.reduce((a, x, i) => a + (i === open[0] ? 0 : x), 0);
    if (rest >= 0) out[open[0]] = rest;
  }
  return out;
}
