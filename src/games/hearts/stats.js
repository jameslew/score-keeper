// Achievement stats for Hearts; see src/games/stats.js.
import {fullRows} from '../stats.js';

// Shot the moon, however it was entered: all the points went to the others (or came off p).
const shotMoon = (c, row) => {
  const all = c.def.rowTotal;
  const is = (own, rest) => row.every((v, q) => v === (q === c.p ? own : rest));
  return is(0, all) || is(-all, 0);
};

export const HEARTS_STATS = {
  moons: (c) => (c.def.rowTotal && c.n >= 2 ? fullRows(c.st).filter((r) => shotMoon(c, c.st.hands[r])).length : undefined),
};
