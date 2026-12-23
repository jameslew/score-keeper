// Achievement stats for Canasta, all for the player's side; see src/games/stats.js.
import {sideOf} from '../../engine.js';

// The side's hands so far, as entered, with their points under `pts`.
const tallies = (c) => c.st.tallies?.flatMap((row, r) => {
  const s = sideOf(c.g, c.p);
  return row?.[s] ? [{...row[s], pts: c.st.results[r][s]}] : [];
});
const most = (c, of) => c.st.tallies && Math.max(0, ...tallies(c).map(of));

export const CANASTA_STATS = {
  naturals: (c) => tallies(c)?.reduce((a, t) => a + t.natural, 0), // natural canastas in the game
  handCanastas: (c) => most(c, (t) => t.natural + t.mixed), // most canastas in one hand
  fourReds: (c) => tallies(c)?.filter((t) => t.reds === 4 && t.pts.reds > 0).length, // hands with all four red threes
  redsAgainst: (c) => tallies(c)?.filter((t) => t.pts.reds < 0).length, // hands where red threes counted against them
  concealed: (c) => tallies(c)?.filter((t) => t.out === 2).length, // times they went out concealed
  leftInHand: (c) => most(c, (t) => t.left), // most points caught in hand
};
