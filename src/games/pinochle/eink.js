// Pinochle on the e-ink screen: a sheet with one column per side, and one dialog that goes
// through a hand: the bid, each side's meld, and the tricks. See src/eink/games.js for
// what a game can bring.
import {bidFor, scoreHand} from './game.js';
import {addMeld, handNotes, handPanel, isPinochle, moveOnFrom, needNote, nextStop, nextTookSide, openHandAt, pickBidder, pickTookSide, sameStop, saveHand, stopFilled, stopsOf, throwIn, typeHand, valueOf} from './entry.js';
import {W, button} from '../../eink/base.js';
import {drawSided} from '../../eink/rounds.js';

// In three or four columns: "meld+tricks" beside the score, with * for the bid winner.
function shortNote(st, r, id) {
  const res = st.results[r]?.[id];
  if (res) return `${res.bid === null ? '' : '*'}${res.thrown && res.bid !== null ? 'thrown' : `${res.lost ? 0 : res.meld}+${res.took}`}`;
  const bid = st.bids[r], meld = st.melds[r]?.[id];
  const mine = bid && st.sides.find((x) => x.id === id).ps.includes(bid.p);
  return [mine && `bid ${bid.v}`, meld !== undefined && (mine ? needNote(bid.v, meld) : `meld ${meld}`)].filter(Boolean).join(', ');
}
function drawPinochle(g, def, game, st, ui, out) {
  return drawSided(g, def, game, st, ui, out, {
    open: (r, id) => ({type: 'pinHand', r, s: id ?? st.sides[0].id}),
    cell(r, id) {
      const notes = handNotes(def, game, st, r, id);
      const note = st.sides.length > 2 ? shortNote(st, r, id) : notes.join(' · ');
      return notes.length ? {note, score: st.results[r]?.[id].score} : undefined;
    },
    foot: (total, roomy) => (roomy && st.target > total ? `${st.target - total} to go` : ''),
  });
}

function drawHandPicker(g, def, game, st, ui, out) {
  const {fonts, text, vmid, frame} = g;
  const pk = ui.picker;
  const wide = W >= 780;
  const names = (ps) => ps.map((p) => game.players[p]).join(' & ');
  const cols = wide ? 2 : 1; // of melds
  const areaH = Math.max(258, Math.ceil(def.melds.length / cols) * 50);
  const rect = g.dialog(Math.min(780, W - 12), 86 + areaH + 60);
  const {x: px, y: py, w: PW, h: PH} = rect;
  const side = st.sides.find(({id}) => id === pk.s);
  const title = pk.step === 'bid' ? 'Who won the bid?' : pk.step === 'tricks' ? 'Points in tricks' : `${names(side.ps)}: meld`;
  text(fonts.b20, g.fit(fonts.b20, `${def.roundLabel} ${pk.r + 1} · ${title}`, PW - 190), px + 16, py + 12);
  text(fonts.r14, def.variantName, px + PW - 16, py + 16, 'right');
  // The keypad comes first: the app counts on its place in the button order (0-11).
  const top = py + 86, kx = px + 16, ky = top + 56, kw = 68, kh = 46, kg = 6;
  const keysW = 3 * kw + 2 * kg;
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '←', '0', 'OK'].forEach((k, i) =>
    button(g, out, kx + (i % 3) * (kw + kg), ky + Math.floor(i / 3) * (kh + kg), kw, kh, k, '', k === 'OK' ? {type: 'enter'} : {type: 'key', k: k === '←' ? 'back' : k}, {prefer: i === 0}),
  );
  frame(kx, top, keysW, 48, 2);
  if (!(pk.step === 'bid' && pk.p === null)) text(fonts.b24, String(valueOf(pk)), kx + keysW - 12, vmid(fonts.b24, top, 48), 'right');
  if (pk.step === 'meld' && pk.parts.length > 1) text(fonts.r12, g.fit(fonts.r12, pk.parts.join('+'), keysW - 76), kx + 8, vmid(fonts.r12, top, 48));
  // The stops of the hand; filled ones are marked.
  const stops = stopsOf(st);
  const tw = Math.floor((PW - 32 - (stops.length - 1) * 6) / stops.length);
  stops.forEach((x, i) => {
    const label = x.step === 'bid' ? 'Bid' : x.step === 'tricks' ? 'Tricks' : names(st.sides.find(({id}) => id === x.s).ps);
    button(g, out, px + 16 + i * (tw + 6), py + 42, tw, 36, g.fit(fonts.b16, `${stopFilled(def, st, pk.r, x) ? '* ' : ''}${label}`, tw - 10), '', {type: 'pinStop', i}, {selected: sameStop(x, pk), font: fonts.b16});
  });
  const rx = kx + keysW + 20, rw = px + PW - 16 - rx;
  if (pk.step === 'bid') {
    const bw = Math.floor((rw - 8) / 2);
    [...game.players.keys(), null].forEach((p, i) => button(g, out, rx + (i % 2) * (bw + 8), top + Math.floor(i / 2) * 58, bw, 50, p === null ? 'No bid' : g.fit(fonts.b20, game.players[p], bw - 12), '', {type: 'pinBidder', p}, {selected: pk.p === p, font: fonts.b20}));
    text(fonts.r14, 'No bid: everyone scores meld and tricks.', rx, top + 232);
  } else if (pk.step === 'meld') {
    // Tap melds to add them up; the columns are for once, twice, ...
    const cw = Math.floor((rw - (cols - 1) * 14) / cols), rows = Math.ceil(def.melds.length / cols);
    const nw = 92;
    def.melds.forEach((m, i) => {
      const x = rx + Math.floor(i / rows) * (cw + 14), y = top + (i % rows) * 50;
      text(fonts.r12, m.name, x, vmid(fonts.r12, y, 44));
      const n = m.values.length, bw = Math.floor((cw - nw - (n - 1) * 4) / n);
      m.values.forEach((v, k) => button(g, out, x + nw + k * (bw + 4), y, bw, 44, String(v), '', {type: 'pinMeld', v}, {font: n > 2 ? fonts.b16 : fonts.b20}));
    });
  } else {
    const bid = bidFor(def, st, pk.r);
    const res = scoreHand(st.sides, bid, st.melds[pk.r], pk.row);
    st.sides.forEach(({id, ps}, i) => {
      const y = top + i * 52, on = id === pk.s;
      const meld = st.melds[pk.r]?.[id], mine = ps.includes(bid?.p);
      button(g, out, rx, y, rw, 46, '', '', {type: 'pinSide', s: id}, {selected: on});
      text(fonts.b20, g.fit(fonts.b20, names(ps), rw - 80), rx + 10, y + 4, 'left', on);
      const notes = [mine && `bid ${bid.v}`, meld !== undefined && `meld ${meld}`, mine && !res && meld !== undefined && needNote(bid.v, meld), res && (!res[id].made ? 'set' : res[id].lost ? 'meld lost' : ''), res && `scores ${res[id].score}`];
      text(fonts.r12, notes.filter(Boolean).join(' · '), rx + 10, y + 27, 'left', on);
      text(fonts.b24, String(pk.row[id] ?? '–'), rx + rw - 12, vmid(fonts.b24, y, 46), 'right', on);
    });
    const y = top + st.sides.length * 52;
    text(fonts.r12, `${def.trickPoints} in all, last trick included`, rx, y + 2);
    if (bid && bid.p !== null) button(g, out, px + 166, py + PH - 52, 260, 40, g.fit(fonts.b20, `${game.players[bid.p]} threw it in`, 248), '', {type: 'pinThrow'});
  }
  const ay = py + PH - 52;
  if (st.bids[pk.r] || st.melds[pk.r] || st.tricks[pk.r]) button(g, out, px + 16, ay, 140, 40, 'Clear hand', '', {type: 'pinClear'});
  const next = nextStop(def, st, pk);
  button(g, out, px + PW - 16 - 140, ay, 140, 40, next ? 'Next ▶' : 'Done', '', {type: 'pinNext'}, {selected: !next});
  return rect;
}

const carryOn = (app) => moveOnFrom(app, app.reopenPicker, () => app.closePicker(true));

export const PINOCHLE_EINK = {
  sheet: drawPinochle,
  pickers: {pinochle: drawHandPicker},
  actions: {
    pinHand: (a, app) => app.openPicker(openHandAt(app.def, app.state(), a.r, a.s)),
    pinStop(a, app) {
      const {r} = app.pk;
      saveHand(app);
      const st = app.state();
      app.reopenPicker(handPanel(app.def, st, r, stopsOf(st)[a.i]));
    },
    pinBidder: (a, app) => pickBidder(app.pk, a.p),
    pinMeld: (a, app) => addMeld(app.def, app.pk, a.v),
    pinSide: (a, app) => pickTookSide(app.pk, a.s),
    pinThrow(a, app) {
      throwIn(app);
      app.closePicker(true);
    },
    pinNext: (a, app) => carryOn(app),
    pinClear(a, app) {
      app.commit({t: 'clear', r: app.pk.r});
      app.closePicker(true);
    },
    // The shared keypad and Cancel; with the target dialog open these are the shared ones.
    key(a, app) {
      if (!isPinochle(app.pk)) return false;
      if (/^(\d|back)$/.test(a.k)) typeHand(app.def, app.state(), app.pk, a.k);
    },
    enter(a, app) {
      if (!isPinochle(app.pk)) return false;
      if (!nextTookSide(app.state(), app.pk)) carryOn(app);
    },
    cancel(a, app) {
      if (!isPinochle(app.pk)) return false;
      saveHand(app); // a tap outside keeps what was entered; Undo drops it
      app.closePicker(true);
    },
  },
};
