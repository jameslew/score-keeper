// Rounds games (def.type 'rounds'): open-ended rows of per-player numbers with running
// totals, a target and optionally a dealer. Events (r = 0-based round):
//   {t:'score', p, r, v}     set (or correct) a box
//   {t:'clear', p, r}        empty it
//   {t:'target', v}          the target score (0 = none)
//   {t:'dealer', p, r}       p deals hand r; the deal then rotates one seat per hand
// A game can add to this in two ways (both live in its own file, src/games/<game>/game.js):
//   def.events[t]            one more event that fills a whole row at once (Hearts):
//                            {row(e, n) -> a value per player, describe(who)}
//   def.play                 the game's own events replace 'score' and 'clear', and its
//                            hands are worked out from them (Spades): {apply(def, game,
//                            state, event), derive(def, game) -> {hands, state},
//                            describe(event, who, hand, game), and optionally
//                            winners({...state, hands, reached}) -> players, or undefined
//                            for the highest total}.
//                            hands[r][p] is a score or undefined; state adds to the result.
import {isEnded, isValidScore, winnersOf} from './core.js';

const own = (def, e) => (def.events && Object.hasOwn(def.events, e.t) ? def.events[e.t] : undefined);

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

export function applyRounds(def, game, event) {
  const state = deriveRounds(def, game);
  if (event.t === 'target') {
    // {t:'target', v}: v = 0 removes the target.
    if (!isValidScore(event.v, 0, def.maxTarget)) throw new RangeError(`Target must be 0 to ${def.maxTarget}`);
    if ((state.target ?? 0) === event.v) return game;
    return {...game, events: [...game.events, {t: 'target', v: event.v}]};
  }
  if (def.play && event.t !== 'dealer') return def.play.apply(def, game, state, event);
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
  } else if (own(def, event)) {
    const row = own(def, event).row(event, game.players.length);
    if (!row.every((v) => isValidScore(v, def.minScore, def.maxScore)))
      throw new RangeError(`Scores are whole numbers from ${def.minScore} to ${def.maxScore}`);
    if (row.every((v, q) => state.hands[r]?.[q] === v)) return game;
  } else throw new RangeError(`Unknown event ${event.t}`);
  return {...game, events: [...game.events, {...event}]};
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
    else if (own(def, e)) hands[e.r] = own(def, e).row(e, n);
    else if (e.t === 'clear' && !def.play && hands[e.r]) hands[e.r][e.p] = undefined;
  }
  const played = def.play?.derive(def, game);
  if (played) hands.push(...played.hands);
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
    winners: complete ? (def.play?.winners?.({...played.state, hands, reached}) ?? winnersOf(def, acc)) : [],
    ...played?.state,
  };
}
