// Hearts hands to the target: 13 hearts and the queen (13) go to random players, and now
// and then somebody shoots the moon.
export function sampleHearts(def, nPlayers, rng = Math.random, target = def.defaultTarget ?? 100) {
  const events = target === def.defaultTarget ? [] : [{t: 'target', v: target}];
  if (nPlayers > 1) events.push({t: 'dealer', p: Math.floor(rng() * nPlayers), r: 0});
  const totals = Array(nPlayers).fill(0);
  for (let r = 0; r < def.maxRounds && Math.max(...totals) < target; r++) {
    if (nPlayers > 1 && rng() < 0.08) {
      const p = Math.floor(rng() * nPlayers);
      events.push({t: 'moon', p, r, v: 0, o: def.rowTotal});
      totals.forEach((_, q) => q !== p && (totals[q] += def.rowTotal));
      continue;
    }
    const row = Array(nPlayers).fill(0);
    for (let i = 0; i < 13; i++) row[Math.floor(rng() * nPlayers)]++;
    row[Math.floor(rng() * nPlayers)] += 13;
    row.forEach((v, p) => {
      totals[p] += v;
      events.push({t: 'score', p, r, v});
    });
  }
  return events;
}
