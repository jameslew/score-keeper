// Entering one side's hand, the same way in both apps. The open panel (or picker) is
//   {kind: 'tally', r, s, seq, draft, field, typing, changed}
// draft is the side's hand as typed so far. It is saved as one event, so one Undo.
import {EMPTY_TALLY} from './game.js';

export const isTally = (pk) => pk?.kind === 'tally';

// seq: filling the hand being played, one side after the other.
export function tallyPanel(st, r, s) {
  return {kind: 'tally', r, s, seq: r >= st.round, draft: {...EMPTY_TALLY, ...st.tallies[r]?.[s]}, field: 'melded', typing: false, changed: false};
}

export function setTally(pk, field, v) {
  pk.draft[field] = v;
  pk.changed = true;
}

// A key for the number being typed: '0'-'9', or 'back'. The first digit replaces what was there.
export function typeTally(pk, k) {
  const old = pk.typing || k === 'back' ? String(pk.draft[pk.field]) : '';
  const s = k === 'back' ? old.slice(0, -1) : old + k;
  pk.typing = true;
  if (s.length <= 4) setTally(pk, pk.field, Number(s));
}
export function pickTallyField(pk, field) {
  pk.field = field;
  pk.typing = false;
}

// Keeps what was entered (nothing entered leaves the hand as it is).
export function saveTally(app) {
  const pk = app.pk;
  if (isTally(pk) && pk.changed) app.commit({t: 'tally', r: pk.r, s: pk.s, ...pk.draft});
  if (pk) pk.changed = false;
}
// The side `dir` places along, for Next and Back; undefined past either end.
export function sideAlong(st, s, dir) {
  return st.sides[st.sides.findIndex(({id}) => id === s) + dir]?.id;
}
