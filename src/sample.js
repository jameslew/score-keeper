// Testing aid: event logs for plausible sample games, so layouts can be checked
// without entering every score by hand. Not part of the product.
//
// Yahtzee is played out with real dice and real scoring (a simple greedy player);
// Rummy hands are random but shaped like real ones (one player goes out per hand,
// others can go negative).

import {newGame, apply, deriveState} from './engine.js';

const FACE = {ones: 1, twos: 2, threes: 3, fours: 4, fives: 5, sixes: 6};
const roll = (rng) => 1 + Math.floor(rng() * 6);

// Score five dice in a category under the standard rules.
export function yahtzeeScore(cat, dice) {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dice) counts[d]++;
  const sum = dice.reduce((a, b) => a + b, 0);
  const max = Math.max(...counts);
  const has = (run) => run.every((f) => counts[f] > 0);
  if (FACE[cat]) return counts[FACE[cat]] * FACE[cat];
  switch (cat) {
    case 'threeKind': return max >= 3 ? sum : 0;
    case 'fourKind': return max >= 4 ? sum : 0;
    case 'fullHouse': return counts.includes(3) && counts.includes(2) ? 25 : 0;
    case 'smStraight': return has([1, 2, 3, 4]) || has([2, 3, 4, 5]) || has([3, 4, 5, 6]) ? 30 : 0;
    case 'lgStraight': return has([1, 2, 3, 4, 5]) || has([2, 3, 4, 5, 6]) ? 40 : 0;
    case 'yahtzee': return max === 5 ? 50 : 0;
    case 'chance': return sum;
  }
  return 0;
}

// One turn: roll, then twice keep the most common face (ties: the higher) and reroll the rest.
function playTurn(rng) {
  let dice = Array.from({length: 5}, () => roll(rng));
  for (let i = 0; i < 2; i++) {
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (const d of dice) counts[d]++;
    let keep = 6;
    for (let f = 6; f >= 1; f--) if (counts[f] > counts[keep]) keep = f;
    dice = dice.map((d) => (d === keep ? d : roll(rng)));
  }
  return dice;
}

// Play `rounds` rounds for every player; returns the events in table order.
export function sampleYahtzee(def, nPlayers, rng = Math.random, rounds = def.categories.length - 1) {
  const events = [];
  const open = Array.from({length: nPlayers}, () => new Set(def.categories.map((c) => c.id)));
  const yahtzee50 = Array(nPlayers).fill(false);
  const bonus = Array(nPlayers).fill(0);
  const upper = new Set(def.categories.filter((c) => c.section === 'upper').map((c) => c.id));
  for (let r = 0; r < rounds; r++) {
    for (let p = 0; p < nPlayers; p++) {
      const dice = playTurn(rng);
      if (yahtzee50[p] && yahtzeeScore('yahtzee', dice) === 50 && bonus[p] < 4) {
        bonus[p]++;
        events.push({t: 'count', p, id: 'yahtzeeBonus', d: 1});
      }
      // Best open box; upper boxes get a nudge so the 35 bonus sometimes happens, and
      // Chance is held back unless nothing else scores.
      let best = null;
      for (const id of open[p]) {
        const v = yahtzeeScore(id, dice);
        const weight = v + (upper.has(id) && v >= 3 * FACE[id] ? 8 : 0) - (id === 'chance' ? 12 : 0);
        if (!best || weight > best.weight) best = {id, v, weight};
      }
      if (best.v === 0) {
        // Nothing scores: scratch the box that costs least (ones first, then rare boxes).
        const order = ['ones', 'yahtzee', 'lgStraight', 'twos', 'fourKind', 'smStraight', 'fullHouse', 'threes', 'threeKind', 'fours', 'fives', 'sixes', 'chance'];
        const id = order.find((x) => open[p].has(x)) ?? [...open[p]][0];
        best = {id, v: yahtzeeScore(id, dice)};
      }
      if (best.id === 'yahtzee' && best.v === 50) yahtzee50[p] = true;
      open[p].delete(best.id);
      events.push({t: 'score', p, cat: best.id, v: best.v});
    }
  }
  return events;
}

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
