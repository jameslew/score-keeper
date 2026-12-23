// Farkle turns until someone reaches the target and the others have had a last turn: about one turn in four farkles (0),
// the rest bank 300-2000 in 50s.
export function sampleFarkle(def, nPlayers, rng = Math.random, target = def.defaultTarget ?? 10000) {
  const events = target === def.defaultTarget ? [] : [{t: 'target', v: target}];
  const totals = Array(nPlayers).fill(0);
  let hit = null; // {r, p}: reached the target; then everyone else gets one more turn
  for (let r = 0; r < def.maxRounds; r++)
    for (let p = 0; p < nPlayers; p++) {
      if (hit && (r > hit.r + 1 || (r === hit.r + 1 && p >= hit.p))) return events;
      const v = rng() < 0.25 ? 0 : 50 * Math.round((300 + rng() * rng() * 1700) / 50);
      totals[p] += v;
      events.push({t: 'score', p, r, v});
      if (!hit && totals[p] >= target) hit = {r, p};
    }
  return events;
}
