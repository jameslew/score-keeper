// Entering a hand, the same way in both apps. A hand has stops: the bid, each side's meld,
// and the tricks. The open panel (or picker) is at one of them:
//   {kind: 'pinochle', r, step: 'bid'|'meld'|'tricks', s, typing, changed, ...}
//     bid     p (player, null = no bid, undefined = not said), v
//     meld    s (side), parts: the melds added up
//     tricks  s (the side being typed), row (one entry per side number), typed (sides
//             entered by hand; the last one left is worked out, see fillTook)
// Each stop is saved as one event, so one Undo takes back one stop.
import {bidFor, fillTook} from './game.js';

export const isPinochle = (pk) => pk?.kind === 'pinochle';
const addAll = (list) => list.reduce((a, v) => a + v, 0);

export const stopsOf = (st) => [{step: 'bid'}, ...st.sides.map(({id}) => ({step: 'meld', s: id})), {step: 'tricks'}];
export const sameStop = (a, b) => a.step === b.step && (a.step !== 'meld' || a.s === b.s);
export function stopFilled(def, st, r, {step, s}) {
  if (step === 'bid') return !!bidFor(def, st, r);
  if (step === 'meld') return st.melds[r]?.[s] !== undefined;
  return st.sides.every(({id}) => (st.tricks[r]?.[id] ?? null) !== null);
}

export function handPanel(def, st, r, stop) {
  const pk = {kind: 'pinochle', r, step: stop.step, typing: false, changed: false};
  if (stop.step === 'bid') {
    const bid = bidFor(def, st, r);
    return {...pk, p: bid?.p, v: bid?.v ?? def.minBid};
  }
  if (stop.step === 'meld') return {...pk, s: stop.s, parts: [st.melds[r]?.[stop.s] ?? 0].filter(Boolean)};
  const row = Array.from({length: st.tookSlots}, (_, i) => st.tricks[r]?.[i] ?? null);
  const typed = st.sides.map(({id}) => id).filter((id) => row[id] !== null);
  return {...pk, s: stop.s ?? st.sides.find(({id}) => row[id] === null)?.id ?? st.sides[0].id, row, typed};
}
// Tapping a hand: whatever it is missing first, or the tapped side's meld to correct it.
export function openHandAt(def, st, r, s) {
  return handPanel(def, st, r, stopsOf(st).find((x) => !stopFilled(def, st, r, x)) ?? {step: 'meld', s});
}

// The number being entered at this stop.
export function valueOf(pk) {
  return pk.step === 'bid' ? pk.v : pk.step === 'meld' ? addAll(pk.parts) : pk.row[pk.s] ?? 0;
}
function setValue(def, st, pk, v) {
  if (pk.step === 'bid') pk.v = v;
  else if (pk.step === 'meld') pk.parts = v ? [v] : [];
  else {
    if (!pk.typed.includes(pk.s)) pk.typed.push(pk.s);
    pk.row = fillTook(def, st.sides, pk.row, pk.s, v, pk.typed);
  }
  pk.changed = true;
}
// A key for that number: '0'-'9', or 'back'. The first digit replaces what was there; back
// takes off the last digit typed, or the last meld added.
export function typeHand(def, st, pk, k) {
  if (k === 'back') {
    if (pk.step === 'meld' && !pk.typing) {
      if (pk.parts.length) pk.changed = true;
      pk.parts.pop();
      return;
    }
    pk.typing = true;
    return setValue(def, st, pk, Math.floor(valueOf(pk) / 10));
  }
  const v = (pk.typing ? valueOf(pk) * 10 : 0) + Number(k);
  pk.typing = true;
  if (v <= def.maxScore) setValue(def, st, pk, v);
}
export function addMeld(def, pk, v) {
  pk.typing = false;
  if (valueOf(pk) + v > def.maxScore) return;
  pk.parts.push(v);
  pk.changed = true;
}
export function pickBidder(pk, p) {
  pk.p = p;
  pk.typing = false;
  pk.changed = true;
}
export function pickTookSide(pk, s) {
  pk.s = s;
  pk.typing = false;
}

// Keeps what was entered at this stop. With `all`, an untouched meld counts as 0.
export function saveHand(app, all = false) {
  const pk = app.pk;
  if (!isPinochle(pk) || !(pk.changed || (all && pk.step === 'meld'))) return;
  const {r, step} = pk;
  if (step === 'bid' && pk.p !== undefined) app.commit(pk.p === null ? {t: 'bid', r, p: null} : {t: 'bid', r, p: pk.p, v: pk.v});
  if (step === 'meld') app.commit({t: 'meld', r, s: pk.s, v: valueOf(pk)});
  if (step === 'tricks') app.commit({t: 'tricks', r, v: pk.row});
  pk.changed = false;
}

// Whether the main button goes on to another stop (Next) or finishes (Done): on through
// the bid and the melds; the tricks come once the hand has been played.
export function nextStop(def, st, pk) {
  const stops = stopsOf(st);
  const after = stops.slice(stops.findIndex((x) => sameStop(x, pk)) + 1).concat(stops);
  const next = after.find((x) => !sameStop(x, pk) && !stopFilled(def, st, pk.r, x));
  return next && next.step !== 'tricks' ? next : undefined;
}
// The main button: save and go on. go(panel) opens another stop, done() closes.
export function moveOnFrom(app, go, done) {
  const pk = app.pk;
  if (pk.step === 'bid' && pk.p === undefined) return app.say('Tap who won the bid, or No bid.');
  saveHand(app, true);
  const st = app.state();
  const next = st.complete ? undefined : nextStop(app.def, st, pk);
  if (next) go(handPanel(app.def, st, pk.r, next));
  else done();
}
// OK or Enter on the keypad: with tricks still to type for another side, go to that one.
export function nextTookSide(st, pk) {
  const open = pk.step === 'tricks' ? st.sides.find(({id}) => pk.row[id] === null && id !== pk.s) : undefined;
  if (open) pickTookSide(pk, open.id);
  return !!open;
}
export function throwIn(app) {
  app.commit({t: 'tricks', r: app.pk.r, v: app.pk.row.map(() => 0)});
  app.pk.changed = false;
}

// Short notes on side s's part of hand r, for the score sheets.
export function handNotes(def, game, st, r, s) {
  const bid = st.bids[r];
  const {ps} = st.sides.find(({id}) => id === s);
  const res = st.results[r]?.[s];
  const mine = bid && ps.includes(bid.p);
  const meld = st.melds[r]?.[s], took = st.tricks[r]?.[s] ?? null;
  const out = [];
  if (mine) out.push(`${ps.length > 1 ? `${game.players[bid.p]} ` : ''}bid ${bid.v}`);
  if (meld !== undefined) out.push(`meld ${meld}${res?.lost ? ' lost' : ''}`);
  if (res?.thrown) return mine ? [...out, 'thrown in'] : out;
  if (took !== null) out.push(`tricks ${took}`);
  else if (mine && meld !== undefined) out.push(needNote(bid.v, meld));
  if (res && !res.made) out.push('set');
  return out;
}
// What the bidder still has to take: "needs 90".
export const needNote = (bid, meld) => `needs ${Math.max(0, bid - meld)}`;
