import {fillRest, isValidScore, sidesOf} from '../../engine/core.js';

// Pinochle: a rounds game whose boxes are worked out from the bid, what each side melded
// and the points it took in tricks. Everyone plays for themselves unless the game says
// otherwise (`teams`, four players); the deck, chosen at the start, sets the values.
// Nothing is checked against the rules: any whole numbers can be entered.
const SINGLE_DECK = {
  variantName: 'Single deck',
  targetPresets: [100, 120, 150],
  defaultTarget: 150,
  trickPoints: 25, // in a hand: 1 for each ace, ten and king, and 1 for the last trick
  minBid: 25, // where the bid starts when entering it; never enforced
  // What a meld is worth, once, twice...: shown as buttons that add to the meld.
  melds: [
    {name: 'Run', values: [15, 150]},
    {name: 'Royal marriage', values: [4, 8]},
    {name: 'Marriage', values: [2, 4]},
    {name: 'Pinochle', values: [4, 30]},
    {name: 'Aces around', values: [10, 100]},
    {name: 'Kings around', values: [8, 80]},
    {name: 'Queens around', values: [6, 60]},
    {name: 'Jacks around', values: [4, 40]},
    {name: 'Nine of trump', values: [1, 2]},
  ],
};
// The single deck as first released, with everything ten times as much. Only for the games
// started then: new ones count cards.
const tens = (list) => list.map((v) => v * 10);
const SINGLE_DECK_TENS = {
  variantName: 'Single deck, in tens',
  replacedBy: 'counted',
  targetPresets: tens(SINGLE_DECK.targetPresets),
  defaultTarget: 1500,
  trickPoints: 250,
  minBid: 250,
  melds: SINGLE_DECK.melds.map(({name, values}) => ({name, values: tens(values)})),
};
const DOUBLE_DECK = {
  variantName: 'Double deck',
  targetPresets: [300, 500, 1000],
  defaultTarget: 500,
  trickPoints: 50, // 48 counters at 1, and 2 for the last trick
  minBid: 50,
  melds: [
    {name: 'Run', values: [15, 150, 225, 300]},
    {name: 'Royal marriage', values: [4, 8, 12, 16]},
    {name: 'Marriage', values: [2, 4, 6, 8]},
    {name: 'Pinochle', values: [4, 30, 60, 90]},
    {name: 'Aces around', values: [10, 100, 150, 200]},
    {name: 'Kings around', values: [8, 80, 120, 160]},
    {name: 'Queens around', values: [6, 60, 90, 120]},
    {name: 'Jacks around', values: [4, 40, 60, 80]},
  ],
};
export const PINOCHLE = {
  id: 'pinochle',
  type: 'rounds',
  name: 'Pinochle',
  roundLabel: 'Hand',
  minPlayers: 2,
  maxPlayers: 4,
  maxScore: 9999, // largest bid, meld or trick points
  maxRounds: 200,
  maxTarget: 99999,
  dealer: true,
  teams: {4: [0, 1, 0, 1]}, // the sides when four players choose partners (see sidesOf)
  soloFirst: true, // ...but playing individually is the usual way
  biddingFrom: 3, // with fewer players a hand needs no bid (one can still be entered)
  variantLabel: 'Deck',
  // The ids are in saved games: 'single' stays the one in tens.
  variants: {counted: SINGLE_DECK, double: DOUBLE_DECK, single: SINGLE_DECK_TENS},
  ...SINGLE_DECK,
  play: {apply: applyPinochle, derive: derivePinochle, describe: describePinochle, winners: pinochleWinners},
};

// Events, instead of 'score' (see engine/rounds.js for the shared ones); s = side number:
//   {t:'bid', r, p, v}     p won the bidding in hand r at v; p: null (and no v) = no bid
//   {t:'meld', r, s, v}    what side s melded
//   {t:'tricks', r, v}     points taken in tricks, one entry per side number (null = not
//                          yet). All 0 = the bid was thrown in and the hand not played.
//   {t:'clear', r}         empty the whole hand
function applyPinochle(def, game, state, event) {
  const {t, r, p, s, v} = event;
  if (!Number.isInteger(r) || r < 0 || r > state.rounds || r >= def.maxRounds) throw new RangeError('Bad round');
  const points = (x) => isValidScore(x, 0, def.maxScore);
  const bad = () => new RangeError(`Points are whole numbers from 0 to ${def.maxScore}`);
  const add = (e) => ({...game, events: [...game.events, e]});
  if (t === 'clear') return state.bids[r] || state.melds[r] || state.tricks[r] ? add({t, r}) : game;
  if (t === 'bid') {
    if (p !== null && !(Number.isInteger(p) && p >= 0 && p < game.players.length)) throw new RangeError('Bad player');
    if (p !== null && !points(v)) throw bad();
    const cur = state.bids[r];
    if (cur && cur.p === p && (p === null || cur.v === v)) return game;
    return add(p === null ? {t, r, p} : {t, r, p, v});
  }
  if (t === 'meld') {
    if (!state.sides.some(({id}) => id === s)) throw new RangeError('Bad side');
    if (!points(v)) throw bad();
    return state.melds[r]?.[s] === v ? game : add({t, r, s, v});
  }
  if (t === 'tricks') {
    if (!Array.isArray(v) || v.length !== state.tookSlots || !v.every((x) => x === null || points(x))) throw bad();
    if (v.every((x, i) => x === (state.tricks[r]?.[i] ?? null))) return game;
    return add({t, r, v: v.slice()});
  }
  throw new RangeError(`Unknown event ${t}`);
}

// One line for an event ("Undid: ..."); hand is how the caller names it ("hand 3").
function describePinochle(e, who, hand, game) {
  if (e.t === 'bid') return e.p === null ? `${hand}: no bid` : `${who}, ${hand}: bid ${e.v}`;
  if (e.t === 'meld') return `${sidesOf(game).find(({id}) => id === e.s).ps.map((p) => game.players[p]).join(' & ')}, ${hand}: meld ${e.v}`;
  return e.t === 'tricks' ? `tricks for ${hand}` : `cleared ${hand}`;
}

// A hand's scores, one entry per side number, or null until the bid, every meld and every
// trick count is in. {bid, meld, took, lost, made, thrown, score}:
//   bid      what the side has to reach, or null if it didn't win the bidding
//   made     meld + tricks reach the bid: scores both. If not (set), it loses the bid.
//   lost     took nothing in tricks, so its meld doesn't count (only in a hand with a bid
//            that was played out)
//   thrown   the bid was thrown in: the bidder loses it, the others score their meld
export function scoreHand(sides, bid, melds, tricks) {
  if (!bid || !sides.every(({id}) => melds?.[id] !== undefined && (tricks?.[id] ?? null) !== null)) return null;
  const thrown = bid.p !== null && sides.every(({id}) => tricks[id] === 0);
  const out = [];
  for (const {id, ps} of sides) {
    const meld = melds[id], took = tricks[id];
    const mine = ps.includes(bid.p) ? bid.v : null;
    const lost = bid.p !== null && !thrown && !took && meld > 0;
    const points = (lost ? 0 : meld) + took;
    const made = mine === null || (!thrown && points >= mine);
    out[id] = {bid: mine, meld, took, lost, made, thrown, score: made ? points : -mine || 0}; // || 0: no -0
  }
  return out;
}

// The bid for hand r, or {p: null} when nobody has to bid; undefined = not entered yet.
export const bidFor = (def, st, r) => st.bids[r] ?? (st.totals.length < def.biddingFrom ? {p: null} : undefined);

// Fold bids, melds and tricks into a score per hand; hands[r][p] is the score of p's side.
// `state` adds to deriveRounds:
//   sides           see sidesOf
//   tookSlots       how many entries a 'tricks' event has
//   bids[r]         {p, v} (p: null = no bid), as entered
//   melds[r][s]     what side s melded; undefined = not entered
//   tricks[r][s]    points it took in tricks; null = not entered
//   results[r]      see scoreHand
function derivePinochle(def, game) {
  const n = game.players.length;
  const sides = sidesOf(game);
  const bids = [], melds = [], tricks = [], results = [], hands = [];
  for (const e of game.events) {
    if (e.t === 'bid') bids[e.r] = {p: e.p, v: e.v};
    else if (e.t === 'meld') (melds[e.r] ??= [])[e.s] = e.v;
    else if (e.t === 'tricks') tricks[e.r] = e.v.slice();
    else if (e.t === 'clear') for (const list of [bids, melds, tricks]) delete list[e.r];
  }
  for (let r = 0; r < Math.max(bids.length, melds.length, tricks.length); r++) {
    results[r] = scoreHand(sides, bidFor(def, {bids, totals: game.players}, r), melds[r], tricks[r]);
    hands[r] = Array(n).fill(undefined);
    for (const {id, ps} of sides) for (const p of ps) hands[r][p] = results[r]?.[id].score;
  }
  return {hands, state: {sides, tookSlots: 1 + Math.max(...sides.map(({id}) => id)), bids, melds, tricks, results}};
}

// When several sides are past the target after the same hand, the one that won that
// hand's bid wins ("bidder goes out"). undefined = the usual way, highest total.
function pinochleWinners({reached, hands, sides, bids}) {
  const bidder = bids[hands.length - 1]?.p ?? null;
  return bidder !== null && reached.includes(bidder) ? sides.find(({ps}) => ps.includes(bidder)).ps : undefined;
}

// Tricks after entering v for side s. The hand's points add up to def.trickPoints, so one
// side can be worked out: the other of two, else the only one not in `typed` (side numbers
// entered by hand). The rest stays empty when more than there is was entered.
export function fillTook(def, sides, row, s, v, typed) {
  const ids = sides.map(({id}) => id);
  const open = ids.length === 2 ? ids.filter((id) => id !== s) : ids.filter((id) => id !== s && !typed.includes(id));
  const out = row.slice();
  out[s] = v;
  return open.length === 1 ? fillRest(out, open[0], def.trickPoints) : out;
}
