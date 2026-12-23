import {newGame, apply, deriveState, withVariant} from '../../engine.js';

// Pinochle hands until a side reaches the target: a bid near what the bidder can make,
// now and then a set. opts: {teams, variant} as for newGame.
export function samplePinochle(base, nPlayers, rng = Math.random, target, {teams, variant} = {}) {
  let game = newGame(base, Array.from({length: nPlayers}, (_, p) => `P${p}`), teams, variant);
  const def = withVariant(base, game.variant);
  const add = (e) => (game = apply(def, game, e));
  if (target && target !== def.defaultTarget) add({t: 'target', v: target});
  add({t: 'dealer', p: Math.floor(rng() * nPlayers), r: 0});
  const upTo = (n) => Math.floor(rng() * (n + 1));
  const {sides, tookSlots} = deriveState(def, game);
  const unit = def.melds.at(-1).values[0] === 10 ? 10 : 1;
  for (let r = 0; r < def.maxRounds && !deriveState(def, game).complete; r++) {
    const bidder = upTo(nPlayers - 1);
    const mine = sides.findIndex(({ps}) => ps.includes(bidder));
    // Marriages, a pinochle, something around, and usually a run for the bidder.
    const meld = sides.map((_, i) => def.melds.reduce((a, m) => a + (rng() < (i === mine ? 0.45 : 0.2) ? m.values[0] : 0), 0));
    const row = Array(tookSlots).fill(0);
    let left = def.trickPoints / unit;
    sides.forEach(({id}, i) => {
      const share = i === sides.length - 1 ? left : upTo(Math.min(left, Math.ceil((2 * left) / (sides.length - i))));
      row[id] = share * unit;
      left -= share;
    });
    const worth = Math.max(def.minBid, meld[mine] + row[sides[mine].id] - unit * upTo(8));
    if (nPlayers >= def.biddingFrom) add({t: 'bid', r, p: bidder, v: worth});
    sides.forEach(({id}, i) => add({t: 'meld', r, s: id, v: meld[i]}));
    add({t: 'tricks', r, v: row});
  }
  return game.events;
}
