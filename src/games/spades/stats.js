// Achievement stats for Spades; see src/games/stats.js.
import {sideOf} from '../../engine.js';
import {longest} from '../stats.js';

const ownBids = (c) => c.st.bids?.map((row) => row?.[c.p]).filter(Boolean);
const sideHands = (c) => c.st.results?.map((row) => row?.[sideOf(c.g, c.p)]).filter(Boolean);

export const SPADES_STATS = {
  // A player's own bids:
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
