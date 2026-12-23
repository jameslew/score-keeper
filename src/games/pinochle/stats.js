// Achievement stats for Pinochle, all for the player's side; see src/games/stats.js. They
// count things rather than points, so they mean the same with a single or double deck.
import {sideOf} from '../../engine.js';
import {longest} from '../stats.js';

const scored = (c) => c.st.melds && c.st.results.map((row) => row?.[sideOf(c.g, c.p)]).filter(Boolean);
const bidHands = (c) => scored(c)?.filter((h) => h.bid !== null); // hands where the side won the bidding

export const PINOCHLE_STATS = {
  bidRun: (c) => c.st.melds && longest(bidHands(c), (h) => h.made), // bids made in a row (other sides' bids don't break it)
  bidsSet: (c) => bidHands(c)?.filter((h) => !h.made).length, // thrown in ones included
  throwIns: (c) => bidHands(c)?.filter((h) => h.thrown).length,
  exactBids: (c) => bidHands(c)?.filter((h) => h.made && h.score === h.bid).length,
  bareBids: (c) => bidHands(c)?.filter((h) => h.made && !h.meld).length,
  meldCovers: (c) => bidHands(c)?.filter((h) => h.made && h.meld >= h.bid).length,
  meldsLost: (c) => scored(c)?.filter((h) => h.lost).length,
  sweeps: (c) => c.st.melds && c.st.results.filter((row) => row && row[sideOf(c.g, c.p)].took > 0 && row.every((h, s) => s === sideOf(c.g, c.p) || !h.took)).length,
};
