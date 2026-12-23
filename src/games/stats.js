// Helpers for achievement stats (see src/achievements.js), shared by the generic stats and
// each game's own (src/games/<game>/stats.js). A stat gets c: {g (game), def, st (state),
// p (player), n (players), sheet (a sheet game?), rows (p's hands, rounds games)}.
import {sideOf} from '../engine.js';

// Partners share a score, so nobody is compared with their own partner.
export const mate = (c, q) => sideOf(c.g, q) === sideOf(c.g, c.p);
export const wonAlone = (c) => c.st.complete && c.st.winners.includes(c.p) && c.st.winners.every((q) => mate(c, q)); // the player's side, outright
export const fullRows = (st) => st.hands.flatMap((row, r) => (row.every((v) => v !== undefined) ? [r] : []));
export const longest = (list, test) => {
  let run = 0, best = 0;
  for (const x of list) best = Math.max(best, (run = test(x) ? run + 1 : 0));
  return best;
};
// How well a number does in this game: bigger is better, unless the lowest score wins.
export const good = (c, v) => (c.def.lowWins ? -v : v);
