// Achievements: fun milestones read off the game history. Pure functions, no storage.
//
// Nothing about them is saved. Every achievement is worked out again from the games in
// the history (and the game being played), so the list can change at any time: tune a
// threshold, rename one, add one, and old games count too. Synced history means every
// device shows the same thing. Players are matched by name, ignoring case and spaces.
//
// The list itself is data (src/achievements.json, or the home server's copy, see
// /api/achievements): each achievement names a game and a few conditions on "stats".
// The stats are the code part: a fixed vocabulary, below, worked out per player per game
// (game achievements) or across all of a player's finished games (career, game "all").
//
//   {id, game, name, desc, when: [{stat, min?, max?, eq?}, ...], final?}
//
// All conditions must hold. A condition with no min/max/eq means "stat is 1 or more".
// Game achievements show up as soon as they're earned while the game is played (and go
// away again on Undo), unless a condition needs the game over (won, margin, ...) or the
// achievement says "final": true. Career achievements are earned once.
import {GAMES, deriveState, sideOf} from './engine.js';
import {nameKey, outrightWinners} from './session.js';

export const ACHIEVEMENTS_FORMAT = 'score-keeper-achievements';

// ---- Stats for one player in one game --------------------------------------------
// Each returns a number, or undefined when it doesn't apply (the condition then fails).

// Partners share a score, so nobody is compared with their own partner.
const mate = (c, q) => sideOf(c.g, q) === sideOf(c.g, c.p);
const wonAlone = (c) => c.st.complete && c.st.winners.includes(c.p) && c.st.winners.every((q) => mate(c, q)); // the player's side, outright
const fullRows = (st) => st.hands.flatMap((row, r) => (row.every((v) => v !== undefined) ? [r] : []));
const longest = (list, test) => {
  let run = 0, best = 0;
  for (const x of list) best = Math.max(best, (run = test(x) ? run + 1 : 0));
  return best;
};
// Stats that need the game over: an achievement using one waits for the end.
// How well a number does in this game: bigger is better, unless the lowest score wins.
const good = (c, v) => (c.def.lowWins ? -v : v);
const FINAL_STATS = new Set(['won', 'margin', 'lastPlace', 'ledAll', 'maxDeficit', 'stole', 'notOnBoard']);

export const GAME_STATS = {
  // Any game
  won: (c) => (c.st.complete ? +(wonAlone(c) && c.n >= 2) : undefined), // won outright against someone
  margin: (c) => {
    // how far the outright winner finished ahead of second place
    if (!wonAlone(c) || c.n < 2) return undefined;
    return good(c, c.st.totals[c.p]) - Math.max(...c.st.totals.filter((_, q) => !mate(c, q)).map((t) => good(c, t)));
  },
  lastPlace: (c) => (c.st.complete && c.n >= 2 ? +c.st.totals.every((t, q) => mate(c, q) || good(c, t) > good(c, c.st.totals[c.p])) : undefined),
  total: (c) => c.st.totals[c.p],
  players: (c) => c.n,
  // Yahtzee (sheet games): 'box:<category>' is the number in that box
  yahtzees: (c) => (c.sheet ? (c.st.scores[c.p].yahtzee > 0 ? 1 : 0) + (c.st.counters[c.p].yahtzeeBonus ?? 0) : undefined),
  upperTotal: (c) => c.st.derived?.[c.p].upperTotal,
  scratches: (c) => (c.sheet ? c.def.categories.filter((k) => c.st.scores[c.p][k.id] === 0).length : undefined),
  filled: (c) => (c.sheet ? c.st.filled[c.p] : undefined),
  // Rounds games (Rummy and Hearts hands, Farkle turns): one number per player per row.
  // Best and worst follow the game: in Hearts the best hand is the lowest.
  bestRow: (c) => (c.rows.length ? (c.def.lowWins ? Math.min : Math.max)(...c.rows) : undefined),
  worstRow: (c) => (c.rows.length ? (c.def.lowWins ? Math.max : Math.min)(...c.rows) : undefined),
  rows: (c) => (c.sheet ? undefined : c.rows.length),
  zeroRun: (c) => (c.sheet ? undefined : longest(c.rows, (v) => v === 0)), // most 0s in a row (Farkle: farkles)
  negativeRun: (c) => (c.sheet ? undefined : longest(c.rows, (v) => v < 0)),
  topRun: (c) => {
    // most rows in a row with the outright top score of the row
    if (c.sheet || c.n < 2) return undefined;
    return longest(fullRows(c.st), (r) => c.st.hands[r].every((v, q) => mate(c, q) || good(c, v) < good(c, c.st.hands[r][c.p])));
  },
  ledAll: (c) => {
    // won after leading outright after every full row (3 rows at least)
    if (c.sheet || !wonAlone(c) || c.n < 2) return c.sheet ? undefined : 0;
    const rows = fullRows(c.st);
    return +(rows.length >= 3 && rows.every((r) => c.st.running[r].every((t, q) => mate(c, q) || good(c, t) < good(c, c.st.running[r][c.p]))));
  },
  maxDeficit: (c) => (c.sheet ? undefined : Math.max(0, ...fullRows(c.st).map((r) => Math.max(...c.st.running[r].map((t) => good(c, t))) - good(c, c.st.running[r][c.p])))),
  moons: (c) => (c.def.rowTotal && c.n >= 2 ? fullRows(c.st).filter((r) => shotMoon(c, c.st.hands[r])).length : undefined), // Hearts
  stole: (c) => (c.st.final && c.st.complete ? +(wonAlone(c) && c.st.final.p !== c.p) : undefined), // Farkle final round
  notOnBoard: (c) => (c.st.onBoard && c.st.complete ? +!c.st.onBoard[c.p] : undefined),
  // Bidding games (Spades). A player's own bids:
  nils: (c) => ownBids(c)?.filter((b) => b.v === 0 && b.made).length, // nils made, blind ones included
  blindNils: (c) => ownBids(c)?.filter((b) => b.blind && b.made).length,
  nilsBroken: (c) => ownBids(c)?.filter((b) => b.v === 0 && b.made === false).length,
  topBid: (c) => (ownBids(c)?.length ? Math.max(...ownBids(c).map((b) => b.v)) : undefined),
  // and what their side did with them, over the scored hands:
  sets: (c) => sideHands(c)?.filter((h) => !h.made).length, // hands short of the bid
  exactRun: (c) => c.st.bids && longest(sideHands(c), (h) => h.bid > 0 && h.took === h.bid), // bids made on the nose in a row
  topMade: (c) => c.st.bids && Math.max(0, ...sideHands(c).map((h) => (h.made ? h.bid : 0))), // highest bid made
  handBags: (c) => c.st.bids && Math.max(0, ...sideHands(c).map((h) => h.bags)), // most bags in one hand
  bagPenalties: (c) => sideHands(c)?.filter((h) => h.penalty).length,
};
// Shot the moon, however it was entered: all the points went to the others (or came off p).
const shotMoon = (c, row) => {
  const all = c.def.rowTotal;
  const is = (own, rest) => row.every((v, q) => v === (q === c.p ? own : rest));
  return is(0, all) || is(-all, 0);
};
const ownBids = (c) => c.st.bids?.map((row) => row?.[c.p]).filter(Boolean);
const sideHands = (c) => c.st.results?.map((row) => row?.[sideOf(c.g, c.p)]).filter(Boolean);
// Faces noted for a player's Yahtzees: the Yahtzee box (if 50) and each bonus check.
const yahtzeeFaces = (c) => [...(c.st.scores[c.p].yahtzee > 0 ? [c.st.faces[c.p].yahtzee] : []), ...(c.st.counterFaces[c.p].yahtzeeBonus ?? [])];
function gameStat(name, c) {
  if (name.startsWith('box:')) return c.sheet ? c.st.scores[c.p][name.slice(4)] : undefined;
  // 'yahtzeesOf:<face>': Yahtzees of that face in the game (box and bonus), where the face was noted
  if (name.startsWith('yahtzeesOf:')) return c.sheet ? yahtzeeFaces(c).filter((f) => f === Number(name.slice(11))).length : undefined;
  // 'rowOf:<n>': hands or turns of exactly n points
  if (name.startsWith('rowOf:')) return c.sheet ? undefined : c.rows.filter((v) => v === Number(name.slice(6))).length;
  return GAME_STATS[name]?.(c);
}

// ---- Career stats: one player's finished games, oldest first ----------------------
// games: [{gameId, at, won, lost, multi, earned: Set(game achievement ids)}]
const dayOf = (ms) => new Date(ms).toDateString();
const maxPerDay = (list) => {
  const by = new Map();
  for (const x of list) by.set(dayOf(x.at), (by.get(dayOf(x.at)) ?? 0) + 1);
  return Math.max(0, ...by.values());
};
export const CAREER_STATS = {
  games: (s) => s.length,
  wins: (s) => s.filter((x) => x.won).length,
  winStreak: (s) => longest(s.filter((x) => x.multi), (x) => x.won),
  lossStreak: (s) => longest(s.filter((x) => x.multi), (x) => !x.won),
  winsInADay: (s) => maxPerDay(s.filter((x) => x.won)),
  gamesInADay: (s) => maxPerDay(s),
  days: (s) => new Set(s.map((x) => dayOf(x.at))).size,
  gameTypesWon: (s) => new Set(s.filter((x) => x.won).map((x) => x.gameId)).size,
  // 'games:<game>' and 'wins:<game>' count one game type; 'earned:<id>' counts the
  // games in which that game achievement was earned.
};
function careerStat(name, s) {
  const [k, arg] = name.split(':');
  if (k === 'games' && arg) return s.filter((x) => x.gameId === arg).length;
  if (k === 'wins' && arg) return s.filter((x) => x.won && x.gameId === arg).length;
  if (k === 'earned' && arg) return s.filter((x) => x.earned.has(arg)).length;
  return CAREER_STATS[name]?.(s);
}

const holds = (cond, v) =>
  v !== undefined && (cond.eq !== undefined ? v === cond.eq : (cond.min === undefined || v >= cond.min) && (cond.max === undefined || v <= cond.max) && (cond.min !== undefined || cond.max !== undefined || v >= 1));

// ---- The list ----------------------------------------------------------------------

const knownStat = (name, career) => {
  if (career) return name in CAREER_STATS || /^(games|wins|earned):[\w-]+$/.test(name);
  return name in GAME_STATS || /^box:\w+$/.test(name) || /^yahtzeesOf:[1-6]$/.test(name) || /^rowOf:-?\d+$/.test(name);
};
const optNumber = (x) => x === undefined || Number.isFinite(x);
// "since": "YYYY-MM-DD" in the file: only games finished on or after that day (local
// time) count. 0 = every game.
export function parseSince(v) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(v ?? '').trim());
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : 0;
}
// Clean a list from a file: keep the well-formed achievements, drop the rest (with the
// reason, for the server log or a test). Returns {list, problems, since}.
export function cleanAchievements(data) {
  const raw = Array.isArray(data) ? data : data?.format === ACHIEVEMENTS_FORMAT ? data.achievements : null;
  if (!Array.isArray(raw)) return {list: [], problems: ['not a Score Keeper achievements list'], since: 0};
  const since = Array.isArray(data) ? 0 : parseSince(data.since);
  const list = [], problems = [], seen = new Set();
  if (!Array.isArray(data) && data.since && !since) problems.push(`since: "${data.since}" is not a YYYY-MM-DD date, so every game counts`);
  for (const a of raw) {
    const bad = (why) => problems.push(`${a?.id ?? '?'}: ${why}`);
    if (!a || typeof a.id !== 'string' || !a.id || seen.has(a.id)) { bad('missing or repeated id'); continue; }
    if (a.game !== 'all' && !GAMES[a.game]) { bad(`unknown game "${a.game}"`); continue; }
    if (typeof a.name !== 'string' || !a.name.trim()) { bad('no name'); continue; }
    const when = Array.isArray(a.when) ? a.when : [];
    const career = a.game === 'all';
    const off = when.find((c) => !c || typeof c.stat !== 'string' || !knownStat(c.stat, career) || !optNumber(c.min) || !optNumber(c.max) || !optNumber(c.eq));
    if (!when.length || off) { bad(off ? `unknown stat or bad number in ${JSON.stringify(off)}` : 'no conditions'); continue; }
    seen.add(a.id);
    const item = {id: a.id, game: a.game, name: a.name.trim().slice(0, 60), desc: String(a.desc ?? '').trim().slice(0, 140), when: when.map((c) => ({...c}))};
    if (!career) item.final = !!a.final || when.some((c) => FINAL_STATS.has(c.stat));
    list.push(item);
  }
  return {list, problems, since};
}

// ---- Earning them -----------------------------------------------------------------

// Game achievements in one game: [{id, p}], in list order. A game still being played
// only gets the ones that don't wait for the end.
export function gameAchievements(list, game) {
  const def = GAMES[game?.gameId];
  if (!def || !game.events?.length) return [];
  const st = deriveState(def, game);
  const n = game.players.length;
  const out = [];
  for (let p = 0; p < n; p++) {
    const c = {g: game, def, st, p, n, sheet: def.type === 'sheet', rows: def.type === 'rounds' ? st.hands.map((row) => row[p]).filter((v) => v !== undefined) : []};
    for (const a of list) {
      if (a.game !== def.id || (a.final && !st.complete)) continue;
      if (a.when.every((cond) => holds(cond, gameStat(cond.stat, c)))) out.push({id: a.id, p});
    }
  }
  const order = new Map(list.map((a, i) => [a.id, i]));
  return out.sort((x, y) => order.get(x.id) - order.get(y.id) || x.p - y.p);
}

// Awards in `after` that weren't in `before` (the same game a step earlier), for a
// message as they happen.
export function newAchievements(list, before, after) {
  const had = new Set((before ? gameAchievements(list, before) : []).map((x) => `${x.id}/${x.p}`));
  return gameAchievements(list, after).filter((x) => !had.has(`${x.id}/${x.p}`));
}

// Everything earned, from the history (any order). Only finished games count (those
// finished on or after `since`, ms), and game achievements need the full game kept
// with the row. Returns
//   players: [{key, name, awards: [{id, count, first, last}]}]   most awards first
//   log:     [{id, key, name, at, gameKey, first}]   newest first; first = first time
//            that player earned it
export function achievementsFrom(list, history, since = 0) {
  const career = list.filter((a) => a.game === 'all');
  const rows = history.filter((h) => h.finished && h.players?.length && h.endedAt >= since).slice().sort((a, b) => a.endedAt - b.endedAt);
  const people = new Map();
  const log = [];
  const person = (name) => {
    const key = nameKey(name);
    const pr = people.get(key) ?? {key, awards: new Map(), games: []};
    pr.name = name.trim().replace(/\s+/g, ' '); // most recent spelling wins
    people.set(key, pr);
    return pr;
  };
  const award = (pr, id, at, gameKey) => {
    const a = pr.awards.get(id);
    if (a) Object.assign(a, {count: a.count + 1, last: at});
    else pr.awards.set(id, {id, count: 1, first: at, last: at});
    log.push({id, key: pr.key, name: pr.name, at, gameKey, first: !a});
  };
  for (const h of rows) {
    if (!h.players.every((n) => nameKey(n))) continue;
    const prs = h.players.map(person);
    const earned = h.players.map(() => new Set());
    if (h.game)
      for (const {id, p} of gameAchievements(list, h.game)) {
        award(prs[p], id, h.endedAt, h.key);
        earned[p].add(id);
      }
    const multi = h.players.length >= 2;
    const won = outrightWinners(h);
    h.players.forEach((_, p) => {
      const pr = prs[p];
      pr.games.push({gameId: h.gameId, at: h.endedAt, won: won.includes(p), multi, earned: earned[p]});
      for (const a of career) if (!pr.awards.has(a.id) && a.when.every((cond) => holds(cond, careerStat(cond.stat, pr.games)))) award(pr, a.id, h.endedAt, h.key);
    });
  }
  const players = [...people.values()]
    .filter((pr) => !/^player \d$/.test(pr.key))
    .map((pr) => ({key: pr.key, name: pr.name, awards: [...pr.awards.values()]}))
    .sort((a, b) => b.awards.length - a.awards.length || a.name.localeCompare(b.name));
  const named = new Set(players.map((p) => p.key));
  return {players, log: log.filter((x) => named.has(x.key)).reverse()};
}
