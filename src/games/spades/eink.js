// Spades on the e-ink screen: a sheet with one column per side, and pickers for the bids
// and the tricks taken. See src/eink/games.js for what a game can bring.
import {biddingOrder, fillTricks} from './game.js';
import {FOOT_H, H, HEAD_H, NAMES_H, P, TOTAL_H, W, button, dealerBadge} from '../../eink/base.js';
import {pagerRows, roundsWindow, targetBox} from '../../eink/rounds.js';

// A cell reads "bids · tricks taken", then the hand's score and the running total.
const bidMark = (b) => (!b ? '–' : b.v ? String(b.v) : `${b.blind ? 'blind' : 'nil'}${b.made === undefined ? '' : b.made ? '+' : '−'}`);
function drawBids(g, def, game, st, ui, out) {
  const {fonts, box, text, vmid} = g;
  const LABEL_W = 110;
  const RH = P.roundRowH;
  const sides = st.sides;
  const colW = Math.floor((W - LABEL_W) / sides.length);
  const colX = (i) => LABEL_W + i * colW;
  const dealer = st.complete ? null : st.dealer;
  sides.forEach(({ps}, i) => {
    const w = Math.floor(colW / ps.length);
    ps.forEach((p, k) => {
      const x = colX(i) + k * w, deals = p === dealer;
      const label = g.fit(fonts.b20, (st.winners.includes(p) ? '* ' : '') + game.players[p], w - (deals ? 56 : 10));
      text(fonts.b20, label, x + w / 2 + (deals ? 12 : 0), vmid(fonts.b20, HEAD_H, NAMES_H), 'center');
      if (deals) dealerBadge(g, x + (k ? 14 : 6), HEAD_H + Math.floor((NAMES_H - 20) / 2), 20);
      if (k) text(fonts.b20, '&', x, vmid(fonts.b20, HEAD_H, NAMES_H), 'center');
      if (!st.complete) out.hits.push({x, y: HEAD_H, w, h: NAMES_H, action: {type: 'playerMenu', p}});
    });
  });
  box(0, HEAD_H + NAMES_H - 1, W, 2);
  const targetRect = targetBox(g, st, ui, out, LABEL_W);
  const win = roundsWindow(st, ui.page);
  let y = HEAD_H + NAMES_H + 1;
  const cells = [];
  const pagers = pagerRows(g, out, RH);
  if (win.up) y = pagers.add(y, `▲ earlier hands (${win.start} above) · or swipe down`, -1);
  for (let r = win.start; r < win.start + win.count; r++) {
    const lw = text(r >= st.rounds ? fonts.r14 : fonts.r16, `${def.roundLabel} ${r + 1}`, 10, vmid(fonts.r16, y, RH));
    const d = st.dealerOf(r);
    if (d !== null) text(fonts.r12, g.fit(fonts.r12, `D ${game.players[d]}`, LABEL_W - lw - 20), LABEL_W - 5, vmid(fonts.r12, y, RH) + 1, 'right');
    out.hits.push({x: 0, y, w: LABEL_W, h: RH, action: {type: 'bidHand', r, id: sides[0].id}});
    sides.forEach(({id, ps}, i) => {
      const x = colX(i);
      const row = ps.map((p) => st.bids[r]?.[p]);
      const took = st.tricks[r]?.[id] ?? null;
      const res = st.results[r]?.[id];
      if (row.some(Boolean)) {
        const roomy = colW > 280;
        const bid = row.map(bidMark).join(roomy ? ' & ' : '&');
        const t = took === null ? '' : roomy ? ` · took ${took}` : `/${took}`;
        text(fonts.r16, `${roomy ? 'bid ' : ''}${bid}${t}`, x + 10, vmid(fonts.r16, y, RH));
      }
      if (res) {
        text(fonts.b20, String(res.score), x + colW - 58, vmid(fonts.b20, y, RH), 'right');
        text(fonts.r16, String(st.running[r][ps[0]]), x + colW - 8, vmid(fonts.r16, y, RH) + 1, 'right');
      }
      const cell = {ps, r, x, y, w: colW, h: RH, action: {type: 'bidHand', r, id}};
      out.hits.push(cell);
      cells.push(cell);
    });
    y += RH;
    g.dotted(y - 1);
  }
  if (win.down) y = pagers.add(y, '▼ later hands · or swipe up', 1);
  const ty = H - FOOT_H - TOTAL_H;
  box(0, ty - 1, W, 2);
  text(fonts.b20, 'TOTAL', 10, vmid(fonts.b20, ty, TOTAL_H));
  sides.forEach(({id, ps}, i) => {
    const x = colX(i);
    const reached = st.reached.includes(ps[0]);
    if (reached) box(x + 1, ty, colW - 1, TOTAL_H - 1);
    text(fonts.b20, String(st.totals[ps[0]]), x + colW / 2, vmid(fonts.b20, ty, TOTAL_H), 'center', reached);
    text(fonts.r12, `${st.bags[id]} bag${st.bags[id] === 1 ? '' : 's'}`, x + 8, vmid(fonts.r12, ty, TOTAL_H), 'left', reached);
  });
  box(0, ty + TOTAL_H - 1, W, 2);
  sides.forEach((_, i) => box(colX(i), HEAD_H, 1, ty + TOTAL_H - HEAD_H));
  pagers.draw();
  return {column: cells.filter((c) => c.ps.includes(ui.focusCol)), extras: [...pagers.rows, targetRect]};
}

// Entry for a hand: each player's bid in turn (one tap each) ...
function drawBidPicker(g, def, game, st, ui, out) {
  const {fonts, text} = g;
  const {p, r, seq} = ui.picker;
  const n = game.players.length;
  const order = biddingOrder(st, n, r);
  const row = st.bids[r] ?? [];
  const cur = row[p];
  const rect = g.dialog(640, 316, Math.max(6, Math.min(110, W - 640 - 6)));
  const {x: px, y: py, w: PW, h: PH} = rect;
  text(fonts.b20, g.fit(fonts.b20, `${game.players[p]} · ${def.roundLabel} ${r + 1} bid`, 330), px + 16, py + 12);
  const sofar = row.filter(Boolean).reduce((a, b) => a + b.v, 0);
  text(fonts.r14, `${seq ? `${order.indexOf(p) + 1} of ${n} · ` : ''}${sofar} of ${def.tricks[n]} tricks bid`, px + PW - 16, py + 16, 'right');
  const is = (v, blind) => !!cur && cur.v === v && cur.blind === blind;
  const half = (PW - 40) / 2;
  button(g, out, px + 16, py + 46, half, 46, 'Nil', '', {type: 'bidSet', v: 0}, {selected: is(0, false)});
  button(g, out, px + 24 + half, py + 46, half, 46, 'Blind nil', '', {type: 'bidSet', v: 0, blind: true}, {selected: is(0, true)});
  const bw = Math.floor((PW - 32 - 6 * 8) / 7);
  for (let v = 1; v <= def.tricks[n]; v++)
    button(g, out, px + 16 + ((v - 1) % 7) * (bw + 8), py + 100 + Math.floor((v - 1) / 7) * 52, bw, 46, String(v), '', {type: 'bidSet', v}, {selected: is(v, false), prefer: cur ? is(v, false) : v === 3});
  const ay = py + PH - 52;
  if (row.some(Boolean)) button(g, out, px + 16, ay, 140, 40, 'Clear hand', '', {type: 'handClear'});
  if (seq) button(g, out, px + PW - 16 - 288, ay, 140, 40, '◀ Back', '', {type: 'bidBack'}, {disabled: order[0] === p});
  button(g, out, px + PW - 16 - 140, ay, 140, 40, 'Close', '', {type: 'cancel'});
  return rect;
}
// ... then the tricks each side took (the last side gets the rest) and how nils went.
function drawTookPicker(g, def, game, st, ui, out) {
  const {fonts, text, vmid} = g;
  const {r, id: cur} = ui.picker;
  const n = game.players.length;
  const row = st.bids[r] ?? [];
  const nils = row.flatMap((b, p) => (b?.v === 0 ? [p] : []));
  const nilRows = Math.ceil(nils.length / 2);
  const rect = g.dialog(640, 278 + nilRows * 46, Math.max(6, Math.min(110, W - 640 - 6)));
  const {x: px, y: py, w: PW, h: PH} = rect;
  text(fonts.b20, `${def.roundLabel} ${r + 1} · tricks taken`, px + 16, py + 12);
  text(fonts.r14, 'Pick a side, then its tricks', px + PW - 16, py + 16, 'right');
  const sw = Math.floor((PW - 32 - (st.sides.length - 1) * 8) / st.sides.length);
  const tookOf = (id) => st.tricks[r]?.[id] ?? null;
  st.sides.forEach(({id, ps}, i) => {
    const name = `${ps.map((p) => game.players[p]).join(' & ')}: ${tookOf(id) ?? '–'}`;
    button(g, out, px + 16 + i * (sw + 8), py + 44, sw, 52, g.fit(fonts.b20, name, sw - 12), `bid ${ps.map((p) => bidMark(row[p])).join(' & ')}`, {type: 'tookSide', id}, {selected: id === cur, font: fonts.b20});
  });
  const count = def.tricks[n] + 1, cols = 9;
  const bw = Math.floor((PW - 32 - (cols - 1) * 6) / cols);
  for (let v = 0; v < count; v++)
    button(g, out, px + 16 + (v % cols) * (bw + 6), py + 108 + Math.floor(v / cols) * 52, bw, 46, String(v), '', {type: 'tookSet', v}, {selected: tookOf(cur) === v, prefer: tookOf(cur) === null ? v === 6 : tookOf(cur) === v});
  nils.forEach((p, i) => {
    const x = px + 16 + (i % 2) * ((PW - 32) / 2), y = py + 214 + Math.floor(i / 2) * 46;
    text(fonts.r14, g.fit(fonts.r14, `${game.players[p]}'s nil`, 116), x, vmid(fonts.r14, y, 40));
    button(g, out, x + 120, y, 84, 40, 'Made', '', {type: 'nilSet', p, made: true}, {selected: row[p].made === true});
    button(g, out, x + 210, y, 84, 40, 'Lost', '', {type: 'nilSet', p, made: false}, {selected: row[p].made === false});
  });
  const ay = py + PH - 52;
  button(g, out, px + 16, ay, 140, 40, 'Clear hand', '', {type: 'handClear'});
  button(g, out, px + 164, ay, 150, 40, 'Change bids', '', {type: 'editBids'});
  button(g, out, px + PW - 16 - 140, ay, 140, 40, 'Done', '', {type: 'cancel'}, {selected: true});
  return rect;
}

const bidOrder = (app, r) => biddingOrder(app.state(), app.game.players.length, r);

export const SPADES_EINK = {
  sheet: drawBids,
  pickers: {bid: drawBidPicker, took: drawTookPicker},
  noKeypad: (def, pk) => pk.kind === 'bid' || pk.kind === 'took',
  actions: {
    bidHand(a, app) {
      // Whatever the hand is missing first: bids in turn, then tricks.
      const st = app.state();
      const next = bidOrder(app, a.r).find((p) => !st.bids[a.r]?.[p]);
      app.openPicker(next !== undefined ? {kind: 'bid', p: next, r: a.r, seq: true} : {kind: 'took', r: a.r, id: st.tricks[a.r] ? a.id : st.sides[0].id});
    },
    bidSet(a, app) {
      const pk = app.pk;
      app.commit({t: 'bid', p: pk.p, r: pk.r, v: a.v, ...(a.blind && {blind: true})});
      const st = app.state();
      const turns = bidOrder(app, pk.r);
      const at = turns.indexOf(pk.p);
      const next = pk.edit ? turns[at + 1] : turns.slice(at + 1).concat(turns).find((p) => !st.bids[pk.r]?.[p]);
      if (next !== undefined) app.reopenPicker({...pk, p: next});
      else app.closePicker(true);
    },
    bidBack(a, app) {
      const turns = bidOrder(app, app.pk.r);
      const at = turns.indexOf(app.pk.p);
      if (at > 0) app.reopenPicker({...app.pk, p: turns[at - 1]});
    },
    // Through everyone's bids again, from the first bidder.
    editBids: (a, app) => app.reopenPicker({kind: 'bid', p: bidOrder(app, app.pk.r)[0], r: app.pk.r, seq: true, edit: true}),
    tookSide: (a, app) => app.reopenPicker({...app.pk, id: a.id}),
    tookSet(a, app) {
      const pk = app.pk;
      app.commit({t: 'tricks', r: pk.r, v: fillTricks(app.def, app.state(), app.game.players.length, pk.r, pk.id, a.v)});
      const st = app.state();
      if (st.complete) app.closePicker(true);
      else app.reopenPicker({...pk, id: st.sides.find(({id}) => st.tricks[pk.r][id] === null)?.id ?? pk.id});
    },
    nilSet(a, app) {
      app.commit({t: 'nil', p: a.p, r: app.pk.r, made: a.made});
      if (app.state().complete) app.closePicker(true);
    },
    handClear(a, app) {
      app.commit({t: 'clear', r: app.pk.r});
      app.closePicker(true);
    },
  },
};
