// Scoring engine: pure functions, no DOM, no storage, no clock.
// Design principle: like a paper sheet, the engine does not enforce game rules. Any
// whole number 0..MAX_SCORE can go in any box; it only provides the slots and does
// the arithmetic (totals, threshold bonuses, counters). Choices are suggestions.
// A game is a data definition; a game in progress is {def, players, events}.
// State is always derived by folding the event log, so undo = drop the last event,
// and the log is the only thing that needs persisting (small enough for ESP32 NVS/flash).

// ---- Game definitions -----------------------------------------------------------

export const MAX_SCORE = 999;

// Suggested values offered as one-tap shortcuts (any value can still be typed).
// Choice kinds (each also suggests 0 = scratch):
//   {kind:'multiples', face}   0, 1×face … 5×face   (upper section)
//   {kind:'range', min, max}   any total in min..max (sum of dice)
//   {kind:'fixed', value}      value or 0
// `keypad: false` shows only the shortcuts (no free entry) in the picker. That is a
// UI choice, not a rule: the engine still accepts any value.
// Game types:
//   'sheet'   fixed boxes per player (Yahtzee): categories, counters, derived rows
//   'rounds'  open-ended rows of per-player numbers with running totals (Rummy, Farkle...)
export const YAHTZEE = {
  id: 'yahtzee',
  type: 'sheet',
  name: 'Yahtzee',
  minPlayers: 1,
  maxPlayers: 4,
  categories: [
    {id: 'ones', label: 'Ones', hint: 'sum of 1s', section: 'upper', choice: {kind: 'multiples', face: 1}, keypad: false},
    {id: 'twos', label: 'Twos', hint: 'sum of 2s', section: 'upper', choice: {kind: 'multiples', face: 2}, keypad: false},
    {id: 'threes', label: 'Threes', hint: 'sum of 3s', section: 'upper', choice: {kind: 'multiples', face: 3}, keypad: false},
    {id: 'fours', label: 'Fours', hint: 'sum of 4s', section: 'upper', choice: {kind: 'multiples', face: 4}, keypad: false},
    {id: 'fives', label: 'Fives', hint: 'sum of 5s', section: 'upper', choice: {kind: 'multiples', face: 5}, keypad: false},
    {id: 'sixes', label: 'Sixes', hint: 'sum of 6s', section: 'upper', choice: {kind: 'multiples', face: 6}, keypad: false},
    {id: 'threeKind', label: '3 of a kind', hint: 'sum all', section: 'lower', choice: {kind: 'range', min: 5, max: 30}},
    {id: 'fourKind', label: '4 of a kind', hint: 'sum all', section: 'lower', choice: {kind: 'range', min: 5, max: 30}},
    {id: 'fullHouse', label: 'Full house', hint: '25', section: 'lower', choice: {kind: 'fixed', value: 25}, keypad: false},
    {id: 'smStraight', label: 'Sm straight', hint: '30', section: 'lower', choice: {kind: 'fixed', value: 30}, keypad: false},
    {id: 'lgStraight', label: 'Lg straight', hint: '40', section: 'lower', choice: {kind: 'fixed', value: 40}, keypad: false},
    {id: 'yahtzee', label: 'YAHTZEE', hint: '50', section: 'lower', choice: {kind: 'fixed', value: 50}, keypad: false},
    {id: 'chance', label: 'Chance', hint: 'sum all', section: 'lower', choice: {kind: 'range', min: 5, max: 30}},
  ],
  // Bonus counters: tallies a player increments, each worth `per` points.
  counters: [
    {id: 'yahtzeeBonus', label: 'Yahtzee bonus', hint: '100 each', per: 100, max: 4, boxes: true}, // checkboxes on the sheet
  ],
  // Derived rows, evaluated in order. `sum` adds categories of a section (or listed
  // ids, which may name earlier derived rows or counters); `threshold` awards
  // `award` when `of` reaches `min`.
  derived: [
    {id: 'upperTotal', label: 'Upper total', hint: '63 = bonus', sum: {section: 'upper'}},
    {id: 'upperBonus', label: 'Upper bonus', hint: '35', threshold: {of: 'upperTotal', min: 63, award: 35}},
    {id: 'lowerTotal', label: 'Lower total', sum: {section: 'lower'}},
    {id: 'total', label: 'TOTAL', sum: {ids: ['upperTotal', 'upperBonus', 'lowerTotal', 'yahtzeeBonus']}},
  ],
  totalId: 'total',
  // Rows of the printed score sheet, top to bottom (category, derived or counter ids).
  sheet: ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes', 'upperTotal', 'upperBonus',
    'threeKind', 'fourKind', 'fullHouse', 'smStraight', 'lgStraight', 'yahtzee', 'chance',
    'yahtzeeBonus', 'total'],
};

// Rummy: every hand is a custom number per player (negative allowed for variants that
// subtract cards left in hand), summed into running totals. No target or winner rules.
export const RUMMY = {
  id: 'rummy',
  type: 'rounds',
  name: 'Rummy',
  roundLabel: 'Hand',
  minPlayers: 1,
  maxPlayers: 4,
  minScore: -MAX_SCORE,
  maxScore: MAX_SCORE,
  maxRounds: 200,
  // Optional target score: shown and flagged when reached, never enforced.
  targetPresets: [100, 250, 500, 1000],
  dealer: true, // track who deals (display only): rotates to the next player each hand
  defaultTarget: 500, // new games start with this target; "None" removes it
  maxTarget: 99999,
};

// Farkle: one row per turn, each player's banked points (0 = farkled). Players keep a
// fixed turn order (no dealer), so setup only asks who goes first and the columns
// follow it. Turn scores run to four digits; negatives allowed for penalty variants.
export const FARKLE = {
  id: 'farkle',
  type: 'rounds',
  name: 'Farkle',
  roundLabel: 'Turn',
  minPlayers: 1,
  maxPlayers: 4,
  minScore: -9999,
  maxScore: 9999,
  maxRounds: 200,
  targetPresets: [2500, 5000, 10000],
  defaultTarget: 10000,
  maxTarget: 99999,
  turnOrder: true, // ask the turn order at setup; columns follow it (display only)
  // Jim's house rules (2026-12-14), all display only:
  entryMin: 500, // "on the board" once a single turn banks this much; marked until then
  finalRound: true, // reaching the target gives everyone else one last turn, then it's over
  // One-tap entries on the keypad: a value, or keys appended to what is typed.
  quickPicks: [
    {value: 0, text: 'Farkle', small: '0'},
    {append: '00', text: '00'},
    {append: '50', text: '50'},
  ],
};

// Hearts: one row per hand, each player's points taken; the lowest total wins once someone
// reaches the target. A normal hand hands out 26 points (13 hearts and the queen of
// spades), which only drives the "points left" hint: any number can be entered, so
// variants (jack of diamonds -10, for example) work too.
export const HEARTS = {
  id: 'hearts',
  type: 'rounds',
  name: 'Hearts',
  roundLabel: 'Hand',
  minPlayers: 1,
  maxPlayers: 4,
  minScore: -MAX_SCORE,
  maxScore: MAX_SCORE,
  maxRounds: 200,
  targetPresets: [50, 75, 100],
  defaultTarget: 100,
  maxTarget: 99999,
  dealer: true,
  lowWins: true,
  // Which way to pass cards each hand, by number of players; repeats. Display only:
  // remove this (or a player count) and the reminder is gone.
  passes: {3: ['left', 'right', 'none'], 4: ['left', 'right', 'across', 'none']},
  rowTotal: 26, // points in a normal hand (a hint, never checked)
  quickPicks: [
    {value: 0, text: '0', small: 'no points'},
    {rest: true, small: 'the rest'}, // offered to the last player: what is left of rowTotal
    // Shooting the moon fills the whole row at once: v for the shooter, o for each other player.
    {moon: {v: 0, o: 26}, text: 'Shot the moon', short: 'Moon', small: 'others +26'},
  ],
};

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
  bidding: true,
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
};

export const GAMES = {yahtzee: YAHTZEE, rummy: RUMMY, farkle: FARKLE, hearts: HEARTS, spades: SPADES};

// ---- Sides (partnerships) ---------------------------------------------------------
// A game may carry teams: one side number per player, in column order ([0, 1, 0, 1] =
// first and third against second and fourth). The number stays with the player when the
// columns are reordered. Without teams everyone plays for themselves. Partners share
// one score: both have it in totals, and both are in winners.
export const sideOf = (game, p) => game?.teams?.[p] ?? p;
// [{id, ps: [player indexes]}], in the order the sides first appear in the columns.
export function sidesOf(game) {
  const by = new Map();
  game.players.forEach((_, p) => {
    const id = sideOf(game, p);
    if (!by.has(id)) by.set(id, {id, ps: []});
    by.get(id).ps.push(p);
  });
  return [...by.values()];
}
// Side numbers for n players: a whole number each, 0..n-1, at least two sides.
const validTeams = (teams, n) =>
  Array.isArray(teams) && teams.length === n && teams.every((t) => Number.isInteger(t) && t >= 0 && t < n) && new Set(teams).size > 1;

// Longest number (digits, no sign) the keypad accepts for a rounds game's boxes.
export const maxDigits = (def) => String(Math.max(Math.abs(def.minScore ?? 0), def.maxScore ?? MAX_SCORE)).length;

// The pass reminder for hand r ('Pass left', 'No passing'), or null when there is none.
export function passFor(def, n, r) {
  const turns = def.passes?.[n];
  if (!turns) return null;
  const way = turns[r % turns.length];
  return way === 'none' ? 'No passing' : `Pass ${way}`;
}

// Games with a usual row total (Hearts): the points not yet given to the other players in
// row r, or null when that says nothing (nobody else entered, or a moon or variant row).
export function rowLeft(def, st, r, p) {
  if (!def.rowTotal) return null;
  const others = (st.hands[r] ?? []).filter((v, q) => q !== p && v !== undefined);
  const left = def.rowTotal - others.reduce((a, v) => a + v, 0);
  return others.length && left >= 0 && left <= def.rowTotal ? left : null;
}

// The one-tap entries to show for player p in row r. `rest` becomes a plain value, and
// only when p is the only one left to enter.
export function quickPicksFor(def, st, r, p) {
  const row = st.hands[r] ?? [];
  const n = st.totals.length;
  return (def.quickPicks ?? []).flatMap((q) => {
    if (q.moon) return n > 1 ? [q] : [];
    if (!q.rest) return [q];
    const left = rowLeft(def, st, r, p);
    const last = Array.from({length: n}, (_, i) => i).every((i) => i === p || row[i] !== undefined);
    return last && left ? [{value: left, text: `Rest: ${left}`, short: String(left), small: q.small}] : [];
  });
}

// ---- Choices --------------------------------------------------------------------

// Suggested values for a category, as [{value, label}], scratch (0) first.
export function choicesFor(category) {
  const c = category.choice;
  const out = [{value: 0, label: 'Scratch 0'}];
  if (c.kind === 'multiples')
    for (let n = 1; n <= 5; n++) out.push({value: n * c.face, label: `${n}×${c.face} = ${n * c.face}`});
  else if (c.kind === 'range') for (let v = c.min; v <= c.max; v++) out.push({value: v, label: String(v)});
  else if (c.kind === 'fixed') out.push({value: c.value, label: String(c.value)});
  return out;
}

// Only sanity limits: a whole number that fits the box. No game rules.
export function isValidScore(value, min = 0, max = MAX_SCORE) {
  return Number.isInteger(value) && value >= min && value <= max;
}

// ---- Game lifecycle -------------------------------------------------------------

// teams: sides for a game that has them (def.teams); left out = the usual ones.
export function newGame(def, players, teams) {
  if (players.length < def.minPlayers || players.length > def.maxPlayers)
    throw new RangeError(`${def.name} takes ${def.minPlayers}-${def.maxPlayers} players`);
  const game = {gameId: def.id, players: players.slice(), events: []};
  // Rounds games start with the default target; games saved before it existed have none.
  if (def.defaultTarget) game.startTarget = def.defaultTarget;
  if (def.teams) {
    game.teams = (teams ?? def.teams[players.length] ?? players.map((_, p) => p)).slice();
    if (!validTeams(game.teams, players.length)) throw new RangeError('Bad teams');
  }
  return game;
}

// Events:
//   {t:'score', p, cat, v}   set (or correct) a category; optional face: 1-6 (the dice
//                            a Yahtzee was made of; display and achievements only)
//   {t:'clear', p, cat}      empty a category (correction)
//   {t:'count', p, id, d}    change a counter by d (+1/-1); a +1 may carry face (1-6),
//                            like a score (the dice of a bonus Yahtzee)
//   {t:'end'}                players call the game over (any game type; Undo reopens it).
//                            Scores can still be corrected after it.
// apply() validates and returns a new game, or throws. Games are never mutated.
// Rounds games use {t:'score', p, r, v} and {t:'clear', p, r} (r = 0-based round), and
// {t:'dealer', p, r} (p deals hand r; the deal then rotates one seat per hand). Hearts adds
// {t:'moon', p, r, v, o}: p shot the moon in hand r, so p gets v and everyone else o (one
// event, so one Undo; the values are kept so a later house rule never rewrites old games).
// Bidding games (Spades) use these instead of 'score':
//   {t:'bid', p, r, v}       p bids v in hand r (0 = nil; blind: true for a blind nil)
//   {t:'tricks', r, v}       tricks taken, one entry per side number (null = not yet)
//   {t:'nil', p, r, made}    whether p's nil held
//   {t:'clear', r}           empty the whole hand
export function apply(def, game, event) {
  if (event.t === 'end') return isEnded(game) ? game : {...game, events: [...game.events, {t: 'end'}]};
  if (def.type === 'rounds') return applyRounds(def, game, event);
  const state = deriveState(def, game);
  const {p} = event;
  if (!Number.isInteger(p) || p < 0 || p >= game.players.length) throw new RangeError('Bad player');
  if (event.t === 'score') {
    const cat = def.categories.find((c) => c.id === event.cat);
    if (!cat) throw new RangeError(`Unknown category ${event.cat}`);
    if (!isValidScore(event.v)) throw new RangeError(`Scores are whole numbers from 0 to ${MAX_SCORE}`);
    // Optional face (1-6) of the dice behind a score, e.g. a Yahtzee of 1s. Only for
    // achievements; it never changes the math.
    if (event.face !== undefined && !(Number.isInteger(event.face) && event.face >= 1 && event.face <= 6)) throw new RangeError('Bad face');
    if (state.scores[p][cat.id] === event.v && state.faces[p][cat.id] === event.face) return game; // no-op
  } else if (event.t === 'clear') {
    if (state.scores[p][event.cat] === undefined) return game;
  } else if (event.t === 'count') {
    const ctr = def.counters.find((c) => c.id === event.id);
    if (!ctr) throw new RangeError(`Unknown counter ${event.id}`);
    const next = state.counters[p][ctr.id] + event.d;
    if (next < 0 || next > ctr.max) throw new RangeError(`${ctr.label} count must stay between 0 and ${ctr.max}`);
    if (event.face !== undefined && !(event.d === 1 && Number.isInteger(event.face) && event.face >= 1 && event.face <= 6)) throw new RangeError('Bad face');
  } else throw new RangeError(`Unknown event ${event.t}`);
  return {...game, events: [...game.events, {...event}]};
}

function applyRounds(def, game, event) {
  const state = deriveRounds(def, game);
  if (event.t === 'target') {
    // {t:'target', v}: v = 0 removes the target.
    if (!isValidScore(event.v, 0, def.maxTarget)) throw new RangeError(`Target must be 0 to ${def.maxTarget}`);
    if ((state.target ?? 0) === event.v) return game;
    return {...game, events: [...game.events, {t: 'target', v: event.v}]};
  }
  if (def.bidding && event.t !== 'dealer') return applyBidding(def, game, state, event);
  const {p, r} = event;
  if (!Number.isInteger(p) || p < 0 || p >= game.players.length) throw new RangeError('Bad player');
  if (event.t === 'dealer') {
    // {t:'dealer', p, r}: p deals hand r; every other hand follows by rotation.
    if (!Number.isInteger(r) || r < 0) throw new RangeError('Bad round');
    if (state.dealerOf(r) === p) return game;
    return {...game, events: [...game.events, {t: 'dealer', p, r}]};
  }
  // Rows can be filled in any order, but not past the next empty row (no gaps).
  if (!Number.isInteger(r) || r < 0 || r > state.rounds || r >= def.maxRounds) throw new RangeError('Bad round');
  const cur = state.hands[r]?.[p];
  if (event.t === 'score') {
    if (!isValidScore(event.v, def.minScore, def.maxScore))
      throw new RangeError(`Scores are whole numbers from ${def.minScore} to ${def.maxScore}`);
    if (cur === event.v) return game;
  } else if (event.t === 'clear') {
    if (cur === undefined) return game;
  } else if (event.t === 'moon') {
    if (![event.v, event.o].every((v) => isValidScore(v, def.minScore, def.maxScore)))
      throw new RangeError(`Scores are whole numbers from ${def.minScore} to ${def.maxScore}`);
    if (game.players.every((_, q) => state.hands[r]?.[q] === (q === p ? event.v : event.o))) return game;
  } else throw new RangeError(`Unknown event ${event.t}`);
  return {...game, events: [...game.events, {...event}]};
}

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

export const isEnded = (game) => game.events.some((e) => e.t === 'end');

// Winners: highest total, or lowest when the game sets lowWins (all tied players).
export function winnersOf(def, totals) {
  const best = def.lowWins ? Math.min(...totals) : Math.max(...totals);
  return totals.flatMap((t, p) => (t === best ? [p] : []));
}

export function undo(game) {
  if (!game.events.length) return game;
  return {...game, events: game.events.slice(0, -1)};
}

// ---- Derived state --------------------------------------------------------------

// Fold the event log into scores, counters, derived totals, and turn info.
export function deriveState(def, game) {
  if (def.type === 'rounds') return deriveRounds(def, game);
  const n = game.players.length;
  const scores = Array.from({length: n}, () => ({}));
  const faces = Array.from({length: n}, () => ({}));
  const counters = Array.from({length: n}, () => Object.fromEntries(def.counters.map((c) => [c.id, 0])));
  // counterFaces[p][id]: the face noted with each +1 still counted (undefined = not noted)
  const counterFaces = Array.from({length: n}, () => Object.fromEntries(def.counters.map((c) => [c.id, []])));
  const lastFilled = Array(n).fill(-1);
  game.events.forEach((e, i) => {
    if (e.t === 'score') {
      scores[e.p][e.cat] = e.v;
      faces[e.p][e.cat] = e.face;
      lastFilled[e.p] = i;
    } else if (e.t === 'clear') {
      delete scores[e.p][e.cat];
      delete faces[e.p][e.cat];
    }
    else if (e.t === 'count') {
      counters[e.p][e.id] += e.d;
      const f = counterFaces[e.p][e.id];
      if (e.d > 0) f.push(e.face);
      else f.splice(f.length + e.d, -e.d); // unchecking takes off the latest
    }
  });
  const derived = scores.map((s, p) => computeDerived(def, s, counters[p]));
  const filled = scores.map((s) => def.categories.filter((c) => s[c.id] !== undefined).length);
  const minFilled = Math.min(...filled);
  const ended = isEnded(game);
  const complete = ended || minFilled === def.categories.length;
  // Whose turn: the first player (in seating order) with the fewest boxes filled.
  const current = complete ? -1 : filled.indexOf(minFilled);
  const totals = derived.map((d) => d[def.totalId]);
  return {
    scores,
    faces, // faces[p][cat]: the face recorded with that score, if any
    counters,
    counterFaces,
    derived,
    filled,
    totals,
    round: Math.min(minFilled + 1, def.categories.length),
    current,
    ended,
    complete,
    winners: complete ? winnersOf(def, totals) : [],
  };
}

export function computeDerived(def, playerScores, playerCounters) {
  const out = {};
  for (const ctr of def.counters) out[ctr.id] = (playerCounters[ctr.id] || 0) * ctr.per;
  const lookup = (id) => out[id] ?? playerScores[id] ?? 0;
  for (const row of def.derived) {
    if (row.sum?.section)
      out[row.id] = def.categories
        .filter((c) => c.section === row.sum.section)
        .reduce((acc, c) => acc + (playerScores[c.id] ?? 0), 0);
    else if (row.sum?.ids) out[row.id] = row.sum.ids.reduce((acc, id) => acc + lookup(id), 0);
    else if (row.threshold) out[row.id] = lookup(row.threshold.of) >= row.threshold.min ? row.threshold.award : 0;
  }
  return out;
}

// How far a player is from a threshold row (e.g. "need 15 for the upper bonus").
// Returns null once reached or no longer reachable.
export function thresholdProgress(def, playerScores, rowId) {
  const row = def.derived.find((r) => r.id === rowId);
  if (!row?.threshold) return null;
  const src = def.derived.find((r) => r.id === row.threshold.of);
  const cats = def.categories.filter((c) => c.section === src?.sum?.section);
  const have = cats.reduce((a, c) => a + (playerScores[c.id] ?? 0), 0);
  if (have >= row.threshold.min) return {reached: true, need: 0, possible: true};
  const maxLeft = cats
    .filter((c) => playerScores[c.id] === undefined)
    .reduce((a, c) => a + Math.max(...choicesFor(c).map((x) => x.value)), 0);
  return {reached: false, need: row.threshold.min - have, possible: have + maxLeft >= row.threshold.min};
}

// Rounds games: hands[r][p] (undefined = empty), running totals per row, and the row
// being filled now (the first row with an empty box, or the next new row).
export function deriveRounds(def, game) {
  const n = game.players.length;
  const hands = [];
  let target = game.startTarget ?? null;
  const deals = new Map(); // hand -> dealer, as set; later events for a hand win
  for (const e of game.events) {
    if (e.t === 'dealer') deals.set(e.r, e.p);
    else if (e.t === 'target') target = e.v || null;
    else if (e.t === 'score') (hands[e.r] ??= Array(n).fill(undefined))[e.p] = e.v;
    else if (e.t === 'moon') hands[e.r] = Array.from({length: n}, (_, q) => (q === e.p ? e.v : e.o));
    else if (e.t === 'clear' && !def.bidding && hands[e.r]) hands[e.r][e.p] = undefined;
  }
  const bidding = def.bidding ? deriveBidding(def, game) : null;
  if (bidding) hands.push(...bidding.hands);
  for (let r = 0; r < hands.length; r++) hands[r] ??= Array(n).fill(undefined);
  while (hands.length && hands.at(-1).every((v) => v === undefined)) hands.pop();
  const running = [];
  const acc = Array(n).fill(0);
  for (const row of hands) {
    row.forEach((v, p) => (acc[p] += v ?? 0));
    running.push(acc.slice());
  }
  const open = hands.findIndex((row) => row.some((v) => v === undefined));
  const round = open >= 0 ? open : hands.length;
  // Who deals hand r: the nearest dealer set at or before r, rotated one seat per hand
  // since (a change mid-game leaves earlier hands as they were). Before the first one
  // set, rotate backwards from it. null = dealer not tracked.
  const anchors = [...deals.entries()].sort((a, b) => a[0] - b[0]);
  const dealerOf = (r) => {
    if (!anchors.length) return null;
    const [ar, ap] = anchors.filter(([h]) => h <= r).at(-1) ?? anchors[0];
    return (((ap + r - ar) % n) + n) % n;
  };
  const ended = isEnded(game);
  // With a target set, the game is over once a full hand leaves someone at or past it
  // (Jim's call). Derived, so Undo or a correction below the target reopens it.
  const reached = target ? acc.flatMap((t, p) => (t >= target ? [p] : [])) : [];
  // finalRound games (Farkle): the first box, in turn order, that takes a player to the
  // target starts the final round; it ends once everyone else has had one more turn
  // (the rest of that row, then the next row up to the player before).
  let final = null;
  if (def.finalRound && target)
    for (let r = 0; r < hands.length && !final; r++)
      for (let p = 0; p < n && !final; p++) if (hands[r][p] !== undefined && running[r][p] >= target) final = {r, p};
  const finalDone =
    !!final && hands[final.r].every((v) => v !== undefined) && (final.p === 0 || (hands[final.r + 1] ?? Array(n).fill(undefined)).slice(0, final.p).every((v) => v !== undefined));
  const complete = ended || (def.finalRound ? finalDone : reached.length > 0 && open < 0);
  // entryMin games (Farkle): on the board once a single turn banks at least entryMin.
  const onBoard = def.entryMin ? Array.from({length: n}, (_, p) => hands.some((row) => (row[p] ?? 0) >= def.entryMin)) : null;
  // In the final round, the last player still to go (entry ends there).
  const lastTurn = final && !complete ? (final.p === 0 ? {r: final.r, p: n - 1} : {r: final.r + 1, p: final.p - 1}) : null;
  return {
    hands,
    running,
    rounds: hands.length,
    totals: acc,
    round, // 0-based row being filled
    target,
    dealerOf,
    dealer: dealerOf(round), // deals the hand being filled
    reached,
    final, // {r, p}: who started the final round, or null
    lastTurn, // {r, p}: the last turn of the final round still to be played, or null
    onBoard, // per player, or null when the game has no entry minimum
    current: -1,
    ended,
    complete,
    winners: complete ? winnersOf(def, acc) : [],
    ...bidding?.state,
  };
}

// Bidding games: fold bids, tricks and nils into a score per hand. hands[r][p] is the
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
