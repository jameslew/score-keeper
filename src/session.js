// Session helpers shared by the UIs: game history rows, name suggestions and seating
// changes. Pure functions over plain data (no DOM, no storage, no clock: callers pass
// "now"). The iPad app uses these. The e-ink shell (app.js) still has its own copies of
// the same logic (history, nameSuggestions, reorderPlayers); it can import these later.
import {GAMES, apply, deriveState, newGame, sideOf, sidesOf, usualVariant, withVariant} from './engine.js';

export const HISTORY_MAX = 200;
export const defOf = (g) => withVariant(GAMES[g.gameId], g.variant);

// True if a saved game still replays cleanly through the engine.
export function isValidGame(g) {
  try {
    const def = defOf(g);
    let x = {...newGame(def, g.players, g.teams, g.variant), startTarget: g.startTarget};
    for (const e of g.events) x = apply(def, x, e);
    return true;
  } catch {
    return false;
  }
}

// History: one row per game, newest first, capped. The summary fields (players, totals,
// winners) are what the history list shows; `game` is the whole game (its event log, a
// few KB) so the full score sheet can be shown read only. Rows saved before full games
// were kept have no `game`.
export const historyKey = (g) => `${g.gameId}:${g.startedAt}`;
export function gameRecord(g) {
  const r = {gameId: g.gameId, players: g.players.slice(), events: g.events.map((e) => ({...e})), startedAt: g.startedAt, updatedAt: g.updatedAt};
  if (g.startTarget !== undefined) r.startTarget = g.startTarget;
  if (g.teams) r.teams = g.teams.slice();
  if (g.variant) r.variant = g.variant;
  return r;
}
export function historyRow(g, finished) {
  const st = deriveState(defOf(g), g);
  return {
    key: historyKey(g),
    gameId: g.gameId,
    endedAt: g.updatedAt || g.startedAt,
    players: g.players.slice(),
    totals: st.totals.slice(),
    winners: finished ? st.winners.slice() : [],
    finished,
    game: gameRecord(g),
  };
}
export function putHistory(history, row) {
  return [row, ...history.filter((h) => h.key !== row.key)].sort((a, b) => b.endedAt - a.endedAt).slice(0, HISTORY_MAX);
}
// Has anyone put anything on the sheet? Choosing the dealer or the target is only setup.
export const isTouched = (game) => !!game && game.events.some((e) => !['dealer', 'target', 'end'].includes(e.t));
// Is there a score on the sheet? A 0 counts; an emptied box, or bids with nothing played, doesn't.
// A game without one is never kept in the history: there's no result to count.
export function hasScores(game) {
  if (!isTouched(game)) return false;
  const st = deriveState(defOf(game), game);
  if (st.hands) return st.hands.some((row) => row.some((v) => v !== undefined));
  return st.scores.some((s, p) => Object.keys(s).length > 0 || Object.values(st.counters[p]).some((n) => n > 0));
}
// Keep history in step with the current game: a finished (or ended) game with scores has a
// row; if Undo reopens it, the row goes away. Returns the same array when nothing changed.
export function syncHistory(history, game) {
  if (!game) return history;
  const key = historyKey(game);
  if (hasScores(game) && deriveState(defOf(game), game).complete) {
    const row = historyRow(game, true);
    const old = history.find((h) => h.key === key);
    return JSON.stringify(old) === JSON.stringify(row) ? history : putHistory(history, row);
  }
  return history.some((h) => h.key === key) ? history.filter((h) => h.key !== key) : history;
}

// Delete one game from the history. Sync sends the missing row as a tombstone, so it
// disappears on every device. If it is this device's current (finished) game or the
// previous game kept for Undo, that copy goes too; otherwise the history would put the
// row straight back. Returns {history, game, prevGame}.
export function deleteGame({history, game, prevGame}, key) {
  return forgetGames({history: history.filter((h) => h.key !== key), game, prevGame}, [{key, rev: Infinity}]);
}
// Deletes that arrived by sync ([{key, rev}], rev = when it was deleted): drop the local
// copies of those games the same way, unless the local copy changed after the delete
// (for example it was reopened and finished again). An unfinished game is never dropped.
export function forgetGames({history, game, prevGame}, deletes) {
  const when = new Map(deletes.map((d) => [d.key, d.rev]));
  const gone = (g) => g && when.has(historyKey(g)) && when.get(historyKey(g)) >= (g.updatedAt || g.startedAt || 0);
  if (gone(game) && deriveState(defOf(game), game).complete) game = null;
  if (gone(prevGame)) prevGame = null;
  return {history, game, prevGame};
}

// Cancel the game being played: it's dropped without a trace, and the game before it is
// current again, as it was before this one was started. Returns {history, game, prevGame}.
export function cancelGame({history, game, prevGame}) {
  const key = historyKey(game);
  return {history: syncHistory(history.filter((h) => h.key !== key), prevGame), game: prevGame, prevGame: null};
}

// What the menu offers to do with the previous game: 'resume' an unfinished one, 'reopen' a
// finished one (to correct it), or null. Nothing is offered while a game is in progress:
// the menu then has one thing to go on with. The previous game is kept until it is over.
export function previousOffer(game, prevGame) {
  const done = (g) => deriveState(defOf(g), g).complete;
  if (!prevGame || (game && !done(game))) return null;
  return done(prevGame) ? 'reopen' : 'resume';
}
// Menu: trade the current game for the previous one. The current game becomes the previous
// one, so a second tap trades back and nothing is lost; an untouched new game is just
// dropped. An unfinished game set aside is listed in the history, as when a new game
// replaces it, and stamped `now` so an earlier synced removal of its row can't delete it.
// Returns {history, game, prevGame}.
export function swapPrevious({history, game, prevGame}, now) {
  if (!prevGame) return {history, game, prevGame};
  if (!isTouched(game)) return {history, game: prevGame, prevGame: null};
  if (deriveState(defOf(game), game).complete) return {history: syncHistory(history, game), game: prevGame, prevGame: game};
  const aside = {...game, updatedAt: now};
  return {history: hasScores(aside) ? putHistory(history, historyRow(aside, false)) : history, game: prevGame, prevGame: aside};
}

// ---- Sides: what a result means when partners share it ----
// The players of a history row's single winning side: one player, or both partners.
// Empty for a tie between sides, an unfinished game, or a game with no one to beat.
export function outrightWinners(row) {
  if (!row.finished || row.players.length < 2 || !row.winners.length) return [];
  return new Set(row.winners.map((p) => sideOf(row.game, p))).size === 1 ? row.winners : [];
}
// One entry per side, in column order, for lists of scores: {ps, name ("Ann & Bob"),
// total, won}. Takes a history row, or a game with its derived state.
export function standings({players, totals, winners, teams}) {
  return sidesOf({players, teams}).map(({ps}) => ({ps, name: ps.map((p) => players[p]).join(' & '), total: totals[ps[0]], won: winners.includes(ps[0])}));
}
export const gameStandings = (g, st) => standings({players: g.players, teams: g.teams, totals: st.totals, winners: st.winners});
export const rowStandings = (row) => standings({...row, teams: row.game?.teams});

// The ways to pair up four players, as [the first player's partner, or null for no
// partners]. Default: the partners these four had last time, else `usual` (the third).
export function defaultPartner(names, games, usual = 2) {
  const keys = names.map(nameKey);
  for (const g of games) {
    if (!g?.teams || g.players.length !== 4 || sidesOf(g).length !== 2) continue;
    const old = g.players.map(nameKey);
    if (!keys.every((k) => old.includes(k)) || new Set(keys).size !== 4) continue;
    const side = keys.map((k) => sideOf(g, old.indexOf(k)));
    const q = [1, 2, 3].filter((i) => side[i] === side[0]);
    if (q.length === 1) return q[0];
  }
  return usual;
}
// The setup screen's choices for a new game: {partner, variant}, each undefined when the
// game (or this many players) doesn't have it. Most games suggest the partners these four
// had last time. A soloFirst game (Pinochle) starts from individual play and the usual
// variant, unless `again`: then it is set up like the last game of it with these players.
export function usualSetup(def, names, games, again = false) {
  const keys = names.map(nameKey).sort().join('\n');
  const last = again ? games.find((g) => g?.gameId === def.id && g.players.map(nameKey).sort().join('\n') === keys) : undefined;
  const paired = def.teams?.[names.length];
  return {
    partner: !paired ? undefined : def.soloFirst ? defaultPartner(names, [last], null) : defaultPartner(names, games),
    variant: def.variants?.[last?.variant]?.replacedBy ?? last?.variant ?? usualVariant(def),
  };
}
// The partner choices to offer, the usual one first: [{q, label}].
export function partnerChoices(def, names) {
  const pairs = [1, 2, 3].map((q) => ({q, label: pairing(names, q)}));
  return def.soloFirst ? [{q: null, label: 'Individual'}, ...pairs] : [...pairs, {q: null, label: 'No partners'}];
}
// What "same players as last game" will start; `joined` is how the caller lists the names.
export function describeSetup(def, names, joined, {partner, variant}) {
  const who = partner === undefined ? joined : partner === null ? (def.soloFirst ? `${joined}, individual` : 'No partners') : pairing(names, partner);
  return variant ? `${who} · ${def.variants[variant].variantName}` : who;
}
// "Ann & Cat vs Bob & Dan" for the first player's partner q.
export function pairing(names, q) {
  const [a, b] = [1, 2, 3].filter((i) => i !== q);
  return `${names[0]} & ${names[q]} vs ${names[a]} & ${names[b]}`;
}
// Seat four players so partners sit across from each other: the first player, then the
// next opponent, the partner, the other opponent. partner null = everyone for themselves.
export function seatPartners(names, partner) {
  if (partner === null) return {players: names.slice(), teams: [0, 1, 2, 3]};
  const [a, b] = [1, 2, 3].filter((i) => i !== partner);
  return {players: [0, a, partner, b].map((i) => names[i]), teams: [0, 1, 0, 1]};
}

// Name suggestions while typing a player name: everyone who played in the last month
// (history plus the current and previous game), most recent first. De-duplicated
// ignoring case and spaces (most recent spelling wins), minus names already in the
// lineup and placeholder "Player N" names, narrowed by the typed prefix.
export const nameKey = (n) => n.trim().replace(/\s+/g, ' ').toLowerCase();
export function nameSuggestions({history = [], games = [], lineup = [], typed = '', now}) {
  const since = now - 31 * 864e5;
  const seen = [];
  for (const h of history) h.players.forEach((n) => seen.push({name: n, at: h.endedAt}));
  for (const g of games) g?.players.forEach((n) => seen.push({name: n, at: g.updatedAt || g.startedAt || 0}));
  const taken = new Set(lineup.map(nameKey));
  const t = nameKey(typed);
  const out = new Map();
  for (const {name, at} of seen.filter((r) => r.at >= since).sort((a, b) => b.at - a.at)) {
    const k = nameKey(name);
    if (!k || out.has(k) || taken.has(k) || /^player \d$/.test(k) || (t && !k.startsWith(t))) continue;
    out.set(k, name.trim().replace(/\s+/g, ' '));
  }
  return [...out.values()];
}

// Leaderboard periods. The week is the calendar week (Monday to Sunday); the others roll
// back from today, today included.
export const LEADER_RANGES = ['week', 'month', 'days90', 'year', 'all'];
// First and last day (ms, local midnight) of a period. 'all' starts at null (no limit).
export function leaderPeriod(range, now) {
  const d = new Date(now);
  const [y, m, day] = [d.getFullYear(), d.getMonth(), d.getDate()];
  const at = (...ymd) => new Date(...ymd).getTime();
  // The same date in an earlier month, or that month's last day if it is shorter.
  const back = (months) => at(y, m - months, Math.min(day, new Date(y, m - months + 1, 0).getDate()));
  const today = at(y, m, day);
  if (range === 'week') {
    const monday = day - ((d.getDay() + 6) % 7);
    return {start: at(y, m, monday), end: at(y, m, monday + 6)};
  }
  if (range === 'month') return {start: back(1), end: today};
  if (range === 'days90') return {start: at(y, m, day - 89), end: today};
  if (range === 'year') return {start: back(12), end: today};
  return {start: null, end: today};
}
// The leaderboard for a period: outright wins in finished games with 2+ players. Players
// matched by name like the suggestions. Returns {start, end, leaders: [{name, wins}]} with
// the top `top` players by wins (ties: most recent win first). For 'all', start is the day
// of the oldest game that counts (null when there is none).
export function leaderboard(history, range, now, top = 3) {
  let {start, end} = leaderPeriod(range, now);
  const e0 = new Date(end);
  const next = new Date(e0.getFullYear(), e0.getMonth(), e0.getDate() + 1).getTime();
  const by = new Map();
  let oldest = Infinity;
  for (const h of history) {
    if (h.endedAt >= next || (start !== null && h.endedAt < start)) continue;
    for (const p of outrightWinners(h)) { // both partners of a winning side
      const name = h.players[p];
      const k = nameKey(name);
      if (!k || /^player \d$/.test(k)) continue;
      oldest = Math.min(oldest, h.endedAt);
      const e = by.get(k) ?? {name: name.trim().replace(/\s+/g, ' '), wins: 0, last: 0};
      e.wins++;
      if (h.endedAt >= e.last) Object.assign(e, {last: h.endedAt, name: name.trim().replace(/\s+/g, ' ')});
      by.set(k, e);
    }
  }
  if (start === null && by.size) start = new Date(oldest).setHours(0, 0, 0, 0);
  const leaders = [...by.values()].sort((a, b) => b.wins - a.wins || b.last - a.last).slice(0, top).map(({name, wins}) => ({name, wins}));
  return {start, end, leaders};
}

// One player's record (matched by name like the suggestions) over finished games with
// 2+ players: wins (outright), ties (shared top) and losses, overall and per game type.
export function playerRecord(history, key) {
  const blank = () => ({games: 0, wins: 0, ties: 0, losses: 0});
  const all = blank();
  const byGame = {};
  for (const h of history) {
    if (!h.finished || h.players.length < 2) continue;
    const p = h.players.findIndex((n) => nameKey(n) === key);
    if (p < 0) continue;
    const g = (byGame[h.gameId] ??= blank());
    const res = !h.winners.includes(p) ? 'losses' : outrightWinners(h).length ? 'wins' : 'ties';
    for (const r of [all, g]) {
      r.games++;
      r[res]++;
    }
  }
  return {...all, byGame};
}

// Finish a partly tapped deal/turn order for n players. Players not tapped keep their
// seats: they follow on, in column order, after the last one tapped, so one tap just
// rotates the columns to start with that player.
export function completeOrder(tapped, n) {
  const order = tapped.slice();
  const from = order.length ? order[order.length - 1] + 1 : 0;
  for (let i = 0; i < n; i++) {
    const q = (from + i) % n;
    if (!order.includes(q)) order.push(q);
  }
  return order;
}

// Put the player columns in a new order (order[i] = old index of new column i). Scores
// move with their players. Dealers of hands already played are pinned, so a change
// mid-game only affects the deal from now on.
export function reorderPlayers(game, order) {
  const def = defOf(game);
  if (order.every((o, i) => o === i)) return game;
  const old = deriveState(def, game);
  const inv = [];
  order.forEach((o, i) => (inv[o] = i));
  let g = {
    ...game,
    players: order.map((o) => game.players[o]),
    events: game.events.map((e) => ((e.p ?? null) === null ? e : {...e, p: inv[e.p]})),
  };
  if (game.teams) g.teams = order.map((o) => game.teams[o]); // sides stay with their players
  if (old.dealerOf && old.dealer !== null)
    for (let r = 0; r < old.round; r++) {
      const want = inv[old.dealerOf(r)];
      if (deriveState(def, g).dealerOf(r) !== want) g = apply(def, g, {t: 'dealer', p: want, r});
    }
  return g;
}

// One line for an event, for "Undid: ..." messages.
export function describeEvent(e, g) {
  const def = defOf(g);
  const who = g.players[e.p];
  if (e.t === 'end') return 'game ended';
  if (e.t === 'dealer') return `${who} deals ${def.roundLabel.toLowerCase()} ${e.r + 1}`;
  if (e.t === 'target') return e.v ? `target set to ${e.v}` : 'target removed';
  const hand = `${def.roundLabel?.toLowerCase()} ${e.r + 1}`;
  if (def.events?.[e.t]) return `${def.events[e.t].describe(who)}, ${hand}`;
  if (def.play) return def.play.describe(e, who, hand, g);
  if (def.type === 'rounds')
    return e.t === 'score' ? `${who}, ${hand}: ${e.v}` : `${who}, cleared ${hand}`;
  const label = (id) => [...def.categories, ...def.counters].find((c) => c.id === id)?.label ?? id;
  if (e.t === 'score') return `${who}, ${label(e.cat)}: ${e.v}${e.face ? ` (${e.face}s)` : ''}`;
  if (e.t === 'clear') return `${who}, cleared ${label(e.cat)}`;
  return `${who}, ${label(e.id)} ${e.d > 0 ? '+1' : '−1'}${e.face ? ` (${e.face}s)` : ''}`;
}

// ---- History export / import (shared file format for every Score Keeper UI) ----
// A file is {format: 'score-keeper-history', v: 1, exportedAt, history: [row...]} where a
// row is exactly a history row above (`game` optional; older files and apps leave it out). Import merges by row key (game id + start time):
// rows already present are kept unless the file's copy is newer; the result is sorted
// and capped like any history.
export const HISTORY_FORMAT = 'score-keeper-history';
export function exportHistory(history, now) {
  return {format: HISTORY_FORMAT, v: 1, exportedAt: now, history};
}
function validRow(r) {
  return (
    r && typeof r.key === 'string' && GAMES[r.gameId] && Number.isFinite(r.endedAt) &&
    Array.isArray(r.players) && r.players.length >= 1 && r.players.length <= 8 && r.players.every((n) => typeof n === 'string') &&
    Array.isArray(r.totals) && r.totals.length === r.players.length && r.totals.every(Number.isFinite) &&
    Array.isArray(r.winners) && r.winners.every((p) => Number.isInteger(p) && p >= 0 && p < r.players.length)
  );
}
// The full game stored with a row, if there is one and it belongs to that row and still
// replays through the engine; otherwise null (the row is kept as a summary).
export function rowGame(r) {
  const g = r?.game;
  if (!g || typeof g !== 'object' || !Array.isArray(g.players) || !Array.isArray(g.events)) return null;
  if (historyKey(g) !== r.key || !isValidGame(g)) return null;
  return gameRecord(g);
}
// Returns {history, added, updated, skipped}; throws on a file that is not a history export.
export function importHistory(history, data) {
  if (data?.format !== HISTORY_FORMAT || !Array.isArray(data.history)) throw new Error('This file is not a Score Keeper history export.');
  const byKey = new Map(history.map((h) => [h.key, h]));
  let added = 0, updated = 0, skipped = 0;
  for (const raw of data.history) {
    if (!validRow(raw)) {
      skipped++;
      continue;
    }
    const row = {key: raw.key, gameId: raw.gameId, endedAt: raw.endedAt, players: raw.players.slice(), totals: raw.totals.slice(), winners: raw.winners.slice(), finished: !!raw.finished};
    const game = rowGame(raw);
    if (game) row.game = game;
    const old = byKey.get(row.key);
    if (!old) added++;
    else if (row.endedAt > old.endedAt) updated++;
    else continue;
    byKey.set(row.key, row);
  }
  const merged = [...byKey.values()].sort((a, b) => b.endedAt - a.endedAt).slice(0, HISTORY_MAX);
  return {history: merged, added, updated, skipped};
}
