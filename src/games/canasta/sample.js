import {newGame, apply, deriveState} from '../../engine.js';

// Canasta hands (the usual partners with four players) until a side reaches the target.
export function sampleCanasta(def, nPlayers, rng = Math.random, target = def.defaultTarget ?? 5000) {
  const events = target === def.defaultTarget ? [] : [{t: 'target', v: target}];
  events.push({t: 'dealer', p: Math.floor(rng() * nPlayers), r: 0});
  let game = events.reduce((g, e) => apply(def, g, e), newGame(def, Array.from({length: nPlayers}, (_, p) => `P${p}`)));
  const upTo = (n) => Math.floor(rng() * (n + 1));
  const sides = deriveState(def, game).sides.map(({id}) => id);
  for (let r = 0; r < def.maxRounds && !deriveState(def, game).complete; r++) {
    const winner = rng() < 0.1 ? -1 : sides[upTo(sides.length - 1)]; // -1: the stock ran out
    let reds = 4;
    for (const s of sides) {
      const mine = upTo(reds);
      reds -= mine;
      const e = {t: 'tally', r, s, melded: 0, left: 5 * (8 + upTo(30)), natural: 0, mixed: 0, reds: mine, out: 0};
      if (s === winner || rng() > 0.1) {
        Object.assign(e, {natural: +(rng() < 0.3), mixed: upTo(2), melded: 5 * (20 + upTo(60))});
        if (s === winner) Object.assign(e, {out: rng() < 0.08 ? 2 : 1, left: 0, mixed: e.mixed || +!e.natural});
      }
      events.push(e);
      game = apply(def, game, e);
    }
  }
  return events;
}
