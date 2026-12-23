// What every game shares: players, sides, winners, undo. Pure functions, no DOM, no
// storage, no clock. Imports nothing, so game definitions and engine parts can use it.

export const MAX_SCORE = 999;

// Only sanity limits: a whole number that fits the box. No game rules.
export function isValidScore(value, min = 0, max = MAX_SCORE) {
  return Number.isInteger(value) && value >= min && value <= max;
}

// Longest number (digits, no sign) the keypad accepts for a rounds game's boxes.
export const maxDigits = (def) => String(Math.max(Math.abs(def.minScore ?? 0), def.maxScore ?? MAX_SCORE)).length;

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

// Fill in one side's share when the rest of a hand's total is known: a copy of row (one
// entry per side number, null = not entered) with row[id] = what's left of total, or null
// if the others already have more than that.
export function fillRest(row, id, total) {
  const rest = total - row.reduce((a, x, i) => a + (i === id ? 0 : (x ?? 0)), 0);
  return row.map((x, i) => (i === id ? (rest >= 0 ? rest : null) : x));
}

// ---- Variants --------------------------------------------------------------------
// A game may come in variants (Pinochle's decks): def.variants is {id: {variantName, ...
// settings that replace the definition's own}}, the first one the usual one, and a game in
// progress notes which in game.variant. One with `replacedBy` (another's id) is no longer
// offered, and stays for the games already played with it. withVariant gives the definition that applies;
// the engine does this itself, and defOf (session.js) for the apps.
export const offeredVariants = (def) => Object.entries(def.variants ?? {}).filter(([, x]) => !x.replacedBy);
export const usualVariant = (def) => def.variants && Object.keys(def.variants)[0];
export const withVariant = (def, variant) => (def?.variants?.[variant] ? {...def, ...def.variants[variant]} : def);

// ---- Game lifecycle -------------------------------------------------------------

// teams: sides for a game that has them (def.teams); left out = the usual ones.
// variant: for a game that has them; left out = the usual one.
export function newGame(base, players, teams, variant = usualVariant(base)) {
  if (base.variants && !Object.hasOwn(base.variants, variant)) throw new RangeError('Bad variant');
  const def = withVariant(base, variant);
  if (players.length < def.minPlayers || players.length > def.maxPlayers)
    throw new RangeError(`${def.name} takes ${def.minPlayers}-${def.maxPlayers} players`);
  const game = {gameId: def.id, players: players.slice(), events: []};
  if (def.variants) game.variant = variant;
  // Rounds games start with the default target; games saved before it existed have none.
  if (def.defaultTarget) game.startTarget = def.defaultTarget;
  if (def.teams) {
    game.teams = (teams ?? (def.soloFirst ? undefined : def.teams[players.length]) ?? players.map((_, p) => p)).slice();
    if (!validTeams(game.teams, players.length)) throw new RangeError('Bad teams');
  }
  return game;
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
