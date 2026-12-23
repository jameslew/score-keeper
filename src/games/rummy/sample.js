// Shaped like real hands: one player goes out per hand, others can go negative.

// Rummy hands until someone reaches the target (scores in 5s, as with card points).
// Uses the given target (the one already set, if any); with none it plays to 500.
export function sampleRummy(def, nPlayers, rng = Math.random, target = def.defaultTarget ?? 500) {
  const events = target === def.defaultTarget ? [] : [{t: 'target', v: target}]; // new games start at the default
  if (def.dealer && nPlayers > 1) events.push({t: 'dealer', p: Math.floor(rng() * nPlayers), r: 0});
  const totals = Array(nPlayers).fill(0);
  const five = (lo, hi) => 5 * Math.round((lo + rng() * (hi - lo)) / 5);
  for (let r = 0; r < def.maxRounds && Math.max(...totals) < target; r++) {
    const out = Math.floor(rng() * nPlayers);
    for (let p = 0; p < nPlayers; p++) {
      const v = p === out ? five(30, 120) : five(-60, 85);
      totals[p] += v;
      events.push({t: 'score', p, r, v});
    }
  }
  return events;
}
