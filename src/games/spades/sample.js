import {newGame, apply, deriveState} from '../../engine.js';

// Spades hands (the usual partners with four players) until a side reaches the target:
// bids near what is taken, now and then a nil.
export function sampleSpades(def, nPlayers, rng = Math.random, target = def.defaultTarget ?? 500) {
  const events = target === def.defaultTarget ? [] : [{t: 'target', v: target}];
  events.push({t: 'dealer', p: Math.floor(rng() * nPlayers), r: 0});
  const teams = def.teams[nPlayers] ?? Array.from({length: nPlayers}, (_, p) => p);
  let game = events.reduce((g, e) => apply(def, g, e), newGame(def, Array.from({length: nPlayers}, (_, p) => `P${p}`)));
  const add = (e) => {
    events.push(e);
    game = apply(def, game, e);
  };
  for (let r = 0; r < def.maxRounds && !deriveState(def, game).complete; r++) {
    const took = Array(nPlayers).fill(0);
    for (let i = 0; i < def.tricks[nPlayers]; i++) took[Math.floor(rng() * nPlayers)]++;
    const bids = took.map((t) => (t <= 1 && rng() < 0.4 ? 0 : Math.max(1, t - (rng() < 0.6 ? 1 : 0) + (rng() < 0.15 ? 1 : 0))));
    bids.forEach((v, p) => add({t: 'bid', p, r, v}));
    const sides = Array(new Set(teams).size).fill(0);
    took.forEach((t, p) => (sides[teams[p]] += t));
    bids.forEach((v, p) => v === 0 && add({t: 'nil', p, r, made: took[p] === 0}));
    add({t: 'tricks', r, v: sides});
  }
  return events;
}
