// Achievement stats for Farkle; see src/games/stats.js.
import {wonAlone} from '../stats.js';

export const FARKLE_STATS = {
  stole: (c) => (c.st.final && c.st.complete ? +(wonAlone(c) && c.st.final.p !== c.p) : undefined), // Farkle final round
  notOnBoard: (c) => (c.st.onBoard && c.st.complete ? +!c.st.onBoard[c.p] : undefined),
};

// These need the game over: an achievement using one waits for the end.
export const FARKLE_FINAL_STATS = ['stole', 'notOnBoard'];
