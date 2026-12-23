// The iPad and iPhone panel asks one thing per screen. On top of the stops in entry.js:
//   bid      ask: 'who' (tap a name) or 'amount' (type it)
//   meld     table: adding melds up instead of typing the total; taps[i] says which meld
//            parts[i] is ({name, m, k}), if it was tapped
//   summary  the finished hand
// Next goes through them in order. After the last meld the panel closes while the hand is
// played; tapping the hand then asks for the tricks.
import {addMeld, handPanel, nextTookSide, openHandAt, pickBidder, sameStop, saveHand, stopFilled, stopsOf, throwIn, typeHand} from './entry.js';

const handScreen = (def, st, r, stop) =>
  stop.step === 'summary' ? {kind: 'pinochle', r, step: 'summary'} : {...handPanel(def, st, r, stop), ask: stop.ask ?? 'who', table: false, taps: []};
const firstMissing = (def, st, r) => stopsOf(st).find((x) => !stopFilled(def, st, r, x));

export const openHandScreen = (def, st, r, s) =>
  firstMissing(def, st, r) ? {...openHandAt(def, st, r, s), ask: 'who', table: false, taps: []} : handScreen(def, st, r, {step: 'summary'});

// The screen after pk; undefined = the hand has to be played first.
export function screenAfter(def, st, pk) {
  const stops = stopsOf(st);
  const at = stops.findIndex((x) => sameStop(x, pk));
  // What this screen is about to save counts as entered.
  const missing = stops.find((x) => !sameStop(x, pk) && !stopFilled(def, st, pk.r, x));
  if (pk.step === 'tricks') return missing ?? {step: 'summary'};
  const next = stops[at + 1];
  return next.step === 'tricks' && missing ? (missing.step === 'tricks' ? undefined : missing) : next;
}
export function goForward(app) {
  const pk = app.pk;
  if (pk.step === 'summary') return app.closePanel(true);
  if (pk.step === 'bid' && pk.ask === 'who') {
    if (pk.p === undefined) return app.say('Tap who won the bid, or No bid.');
    if (pk.p !== null) return void (pk.ask = 'amount');
  }
  if (nextTookSide(app.state(), pk)) return;
  saveHand(app, true);
  const st = app.state();
  const next = screenAfter(app.def, st, pk);
  if (next && !(st.complete && next.step === 'summary')) return app.openPanel(handScreen(app.def, st, pk.r, next));
  app.closePanel(true);
  if (!next) app.say('When the hand is played, tap it to enter the tricks.');
}
export function goBack(app) {
  const pk = app.pk;
  if (pk.table) return void (pk.table = false);
  if (pk.step === 'bid') return void (pk.ask = 'who');
  saveHand(app);
  const st = app.state();
  const stops = stopsOf(st);
  const prev = pk.step === 'summary' ? stops.at(-1) : stops[stops.findIndex((x) => sameStop(x, pk)) - 1];
  app.openPanel(handScreen(app.def, st, pk.r, prev.step === 'bid' && st.bids[pk.r]?.p != null ? {...prev, ask: 'amount'} : prev));
}
// The progress line: straight to the bid, the melds (the first one missing) or the tricks.
export function goToPart(app, step) {
  const {r} = app.pk;
  saveHand(app);
  const st = app.state();
  const parts = stopsOf(st).filter((x) => x.step === step);
  app.openPanel(handScreen(app.def, st, r, parts.find((x) => !stopFilled(app.def, st, r, x)) ?? parts[0]));
}

export function tapBidder(app, p) {
  pickBidder(app.pk, p);
  goForward(app);
}
export function openMeldTable(pk) {
  pk.table = true;
  pk.typing = false;
}
export function tapMeld(def, pk, m, k) {
  const n = pk.parts.length;
  addMeld(def, pk, def.melds[m].values[k]);
  if (pk.parts.length > n) pk.taps[n] = {name: def.melds[m].name, m, k};
}
export function typeOnScreen(def, st, pk, k) {
  if (pk.step === 'summary' || (pk.step === 'bid' && pk.ask === 'who') || (pk.table && k !== 'back')) return;
  typeHand(def, st, pk, k);
  if (pk.step === 'meld') pk.taps.length = pk.typing ? 0 : pk.parts.length;
}
export function throwHandIn(app) {
  const {r} = app.pk;
  throwIn(app);
  const st = app.state();
  if (st.complete) app.closePanel(true);
  else app.openPanel(handScreen(app.def, st, r, firstMissing(app.def, st, r) ?? {step: 'summary'}));
}
