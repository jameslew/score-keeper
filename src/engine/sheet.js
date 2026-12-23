// Sheet games (def.type 'sheet'): fixed boxes per player, counters and derived rows, as in
// Yahtzee. Events:
//   {t:'score', p, cat, v}   set (or correct) a category; optional face: 1-6 (the dice
//                            a Yahtzee was made of; display and achievements only)
//   {t:'clear', p, cat}      empty a category (correction)
//   {t:'count', p, id, d}    change a counter by d (+1/-1); a +1 may carry face (1-6),
//                            like a score (the dice of a bonus Yahtzee)
import {MAX_SCORE, isEnded, isValidScore, winnersOf} from './core.js';

// Suggested values for a category, as [{value, label}], scratch (0) first.
export function choicesFor(category) {
  const c = category.choice;
  const out = [{value: 0, label: 'Scratch 0'}];
  if (c.kind === 'multiples')
    for (let n = 1; n <= 5; n++) out.push({value: n * c.face, label: `${n}×${c.face} = ${n * c.face}`});
  else if (c.kind === 'range') for (let v = c.min; v <= c.max; v++) out.push({value: v, label: String(v)});
  else if (c.kind === 'fixed') out.push({value: c.value, label: String(c.value)});
  return out;
}

export function applySheet(def, game, event) {
  const state = deriveSheet(def, game);
  const {p} = event;
  if (!Number.isInteger(p) || p < 0 || p >= game.players.length) throw new RangeError('Bad player');
  if (event.t === 'score') {
    const cat = def.categories.find((c) => c.id === event.cat);
    if (!cat) throw new RangeError(`Unknown category ${event.cat}`);
    if (!isValidScore(event.v)) throw new RangeError(`Scores are whole numbers from 0 to ${MAX_SCORE}`);
    // Optional face (1-6) of the dice behind a score, e.g. a Yahtzee of 1s. Only for
    // achievements; it never changes the math.
    if (event.face !== undefined && !(Number.isInteger(event.face) && event.face >= 1 && event.face <= 6)) throw new RangeError('Bad face');
    if (state.scores[p][cat.id] === event.v && state.faces[p][cat.id] === event.face) return game; // no-op
  } else if (event.t === 'clear') {
    if (state.scores[p][event.cat] === undefined) return game;
  } else if (event.t === 'count') {
    const ctr = def.counters.find((c) => c.id === event.id);
    if (!ctr) throw new RangeError(`Unknown counter ${event.id}`);
    const next = state.counters[p][ctr.id] + event.d;
    if (next < 0 || next > ctr.max) throw new RangeError(`${ctr.label} count must stay between 0 and ${ctr.max}`);
    if (event.face !== undefined && !(event.d === 1 && Number.isInteger(event.face) && event.face >= 1 && event.face <= 6)) throw new RangeError('Bad face');
  } else throw new RangeError(`Unknown event ${event.t}`);
  return {...game, events: [...game.events, {...event}]};
}

// Fold the event log into scores, counters, derived totals, and turn info.
export function deriveSheet(def, game) {
  const n = game.players.length;
  const scores = Array.from({length: n}, () => ({}));
  const faces = Array.from({length: n}, () => ({}));
  const counters = Array.from({length: n}, () => Object.fromEntries(def.counters.map((c) => [c.id, 0])));
  // counterFaces[p][id]: the face noted with each +1 still counted (undefined = not noted)
  const counterFaces = Array.from({length: n}, () => Object.fromEntries(def.counters.map((c) => [c.id, []])));
  const lastFilled = Array(n).fill(-1);
  game.events.forEach((e, i) => {
    if (e.t === 'score') {
      scores[e.p][e.cat] = e.v;
      faces[e.p][e.cat] = e.face;
      lastFilled[e.p] = i;
    } else if (e.t === 'clear') {
      delete scores[e.p][e.cat];
      delete faces[e.p][e.cat];
    }
    else if (e.t === 'count') {
      counters[e.p][e.id] += e.d;
      const f = counterFaces[e.p][e.id];
      if (e.d > 0) f.push(e.face);
      else f.splice(f.length + e.d, -e.d); // unchecking takes off the latest
    }
  });
  const derived = scores.map((s, p) => computeDerived(def, s, counters[p]));
  const filled = scores.map((s) => def.categories.filter((c) => s[c.id] !== undefined).length);
  const minFilled = Math.min(...filled);
  const ended = isEnded(game);
  const complete = ended || minFilled === def.categories.length;
  // Whose turn: the first player (in seating order) with the fewest boxes filled.
  const current = complete ? -1 : filled.indexOf(minFilled);
  const totals = derived.map((d) => d[def.totalId]);
  return {
    scores,
    faces, // faces[p][cat]: the face recorded with that score, if any
    counters,
    counterFaces,
    derived,
    filled,
    totals,
    round: Math.min(minFilled + 1, def.categories.length),
    current,
    ended,
    complete,
    winners: complete ? winnersOf(def, totals) : [],
  };
}

export function computeDerived(def, playerScores, playerCounters) {
  const out = {};
  for (const ctr of def.counters) out[ctr.id] = (playerCounters[ctr.id] || 0) * ctr.per;
  const lookup = (id) => out[id] ?? playerScores[id] ?? 0;
  for (const row of def.derived) {
    if (row.sum?.section)
      out[row.id] = def.categories
        .filter((c) => c.section === row.sum.section)
        .reduce((acc, c) => acc + (playerScores[c.id] ?? 0), 0);
    else if (row.sum?.ids) out[row.id] = row.sum.ids.reduce((acc, id) => acc + lookup(id), 0);
    else if (row.threshold) out[row.id] = lookup(row.threshold.of) >= row.threshold.min ? row.threshold.award : 0;
  }
  return out;
}

// How far a player is from a threshold row (e.g. "need 15 for the upper bonus").
// Returns null once reached or no longer reachable.
export function thresholdProgress(def, playerScores, rowId) {
  const row = def.derived.find((r) => r.id === rowId);
  if (!row?.threshold) return null;
  const src = def.derived.find((r) => r.id === row.threshold.of);
  const cats = def.categories.filter((c) => c.section === src?.sum?.section);
  const have = cats.reduce((a, c) => a + (playerScores[c.id] ?? 0), 0);
  if (have >= row.threshold.min) return {reached: true, need: 0, possible: true};
  const maxLeft = cats
    .filter((c) => playerScores[c.id] === undefined)
    .reduce((a, c) => a + Math.max(...choicesFor(c).map((x) => x.value)), 0);
  return {reached: false, need: row.threshold.min - have, possible: have + maxLeft >= row.threshold.min};
}
