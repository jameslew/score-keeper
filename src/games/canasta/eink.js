// Canasta on the e-ink screen: a sheet with one column per side, and one dialog for a
// side's hand. See src/eink/games.js for what a game can bring.
import {firstMeldFor, scoreTally} from './game.js';
import {isTally, pickTallyField, saveTally, setTally, sideAlong, tallyPanel, typeTally} from './entry.js';
import {FOOT_H, H, HEAD_H, NAMES_H, P, TOTAL_H, W, button, sidesHeading} from '../../eink/base.js';
import {pagerRows, roundsWindow, targetBox} from '../../eink/rounds.js';

// A cell reads "canastas · red threes · out" (N = natural, M = mixed, R = red threes),
// then the hand's score and the running total.
const madeOf = (t) => [t.natural && `${t.natural}N`, t.mixed && `${t.mixed}M`, t.reds && `${t.reds}R`, ['', 'out', 'concealed'][t.out]].filter(Boolean).join(' ');
function drawTallies(g, def, game, st, ui, out) {
  const {fonts, box, text, vmid} = g;
  const LABEL_W = 110;
  const RH = P.roundRowH;
  const sides = st.sides;
  const colW = Math.floor((W - LABEL_W) / sides.length);
  const colX = (i) => LABEL_W + i * colW;
  sidesHeading(g, game, st, out, LABEL_W, colW);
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
    // Tapping the hand's label starts with the first side still to enter.
    const first = sides.find(({id}) => !st.tallies[r]?.[id]) ?? sides[0];
    out.hits.push({x: 0, y, w: LABEL_W, h: RH, action: {type: 'tally', r, s: first.id}});
    sides.forEach(({id, ps}, i) => {
      const x = colX(i);
      const t = st.tallies[r]?.[id];
      if (t) {
        const run = st.running[r][ps[0]];
        text(fonts.b20, String(st.results[r][id].score), x + colW - 58, vmid(fonts.b20, y, RH), 'right');
        text(fonts.r16, String(run), x + colW - 8, vmid(fonts.r16, y, RH) + 1, 'right');
        const f = colW > 200 ? fonts.r16 : fonts.r12;
        text(f, g.fit(f, madeOf(t), colW - 124), x + 8, vmid(f, y, RH));
      }
      const cell = {ps, r, x, y, w: colW, h: RH, action: {type: 'tally', r, s: id}};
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
  sides.forEach(({ps}, i) => {
    const x = colX(i);
    const total = st.totals[ps[0]];
    const reached = st.reached.includes(ps[0]);
    if (reached) box(x + 1, ty, colW - 1, TOTAL_H - 1);
    text(fonts.b20, String(total), x + colW - 58, vmid(fonts.b20, ty, TOTAL_H), 'right', reached);
    if (!st.complete) text(fonts.r12, `${colW > 200 ? 'first meld' : 'meld'} ${firstMeldFor(def, total)}`, x + 8, vmid(fonts.r12, ty, TOTAL_H), 'left', reached);
  });
  box(0, ty + TOTAL_H - 1, W, 2);
  sides.forEach((_, i) => box(colX(i), HEAD_H, 1, ty + TOTAL_H - HEAD_H));
  pagers.draw();
  return {column: cells.filter((c) => c.ps.includes(ui.focusCol)), extras: [...pagers.rows, targetRect]};
}

// Everything one side notes at the end of a hand.
function drawTallyPicker(g, def, game, st, ui, out) {
  const {fonts, text, vmid} = g;
  const pk = ui.picker;
  const d = pk.draft;
  const sc = def.scoring;
  const names = (ps) => ps.map((p) => game.players[p]).join(' & ');
  const at = st.sides.findIndex(({id}) => id === pk.s);
  const rect = g.dialog(640, 404, Math.max(6, Math.min(110, W - 640 - 6)));
  const {x: px, y: py, w: PW, h: PH} = rect;
  text(fonts.b20, g.fit(fonts.b20, `${names(st.sides[at].ps)} · ${def.roundLabel} ${pk.r + 1}`, 470), px + 16, py + 12);
  text(fonts.r14, pk.seq ? `${at + 1} of ${st.sides.length}` : 'correction', px + PW - 16, py + 16, 'right');
  // The keypad comes first: the app counts on its place in the button order (0-11).
  const kx = px + 16, ky = py + 118, kw = 68, kh = 46, kg = 6;
  const keysW = 3 * kw + 2 * kg;
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '←', '0', 'OK'].forEach((k, i) =>
    button(g, out, kx + (i % 3) * (kw + kg), ky + Math.floor(i / 3) * (kh + kg), kw, kh, k, '', k === 'OK' ? {type: 'enter'} : {type: 'key', k: k === '←' ? 'back' : k}, {prefer: i === 0}),
  );
  const fw = Math.floor((keysW - 8) / 2);
  [['melded', 'cards melded'], ['left', 'left in hand']].forEach(([k, label], i) => button(g, out, kx + i * (fw + 8), py + 46, fw, 62, String(d[k]), label, {type: 'tallyField', k}, {selected: pk.field === k}));
  // Canastas, red threes and going out.
  const rx = kx + keysW + 24, rw = px + PW - 16 - rx, bh = 46;
  [['natural', 'Natural canastas', sc.natural], ['mixed', 'Mixed canastas', sc.mixed]].forEach(([k, label, each], i) => {
    const y = py + 46 + i * 54;
    text(fonts.b16, label, rx, y + 5);
    text(fonts.r12, `${each} each`, rx, y + 26);
    button(g, out, rx + rw - 176, y, 56, bh, '−', '', {type: 'tallySet', k, v: d[k] - 1}, {disabled: !d[k]});
    text(fonts.b24, String(d[k]), rx + rw - 88, vmid(fonts.b24, y, bh), 'center');
    button(g, out, rx + rw - 56, y, 56, bh, '+', '', {type: 'tallySet', k, v: d[k] + 1}, {disabled: d[k] >= def.maxCanastas});
  });
  const ry = py + 154;
  text(fonts.b16, 'Red threes', rx, vmid(fonts.b16, ry, bh));
  for (let v = 0; v <= 4; v++) button(g, out, rx + rw - 5 * 48 + 4 + v * 48, ry, 44, bh, String(v), '', {type: 'tallySet', k: 'reds', v}, {selected: d.reds === v});
  const oy = py + 208;
  const other = !d.out && st.sides.find(({id}) => id !== pk.s && st.tallies[pk.r]?.[id]?.out);
  text(fonts.b16, 'Went out', rx, other ? oy + 5 : vmid(fonts.b16, oy, bh));
  if (other) text(fonts.r12, g.fit(fonts.r12, `${names(other.ps)} did`, rw - 244), rx, oy + 26);
  [['No', 56], ['Yes', 60], ['Concealed', 112]].reduce((x, [label, w], v) => {
    button(g, out, x, oy, w, bh, label, '', {type: 'tallySet', k: 'out', v}, {selected: d.out === v, font: fonts.b20});
    return x + w + 4;
  }, rx + rw - 236);
  const res = scoreTally(def, d);
  text(fonts.b24, `This hand: ${res.score}`, rx, py + 268);
  text(fonts.r12, res.reds < 0 ? 'Nothing melded: red threes count against them.' : 'Card points are melded minus left in hand.', rx, py + 298);
  text(fonts.r12, g.fit(fonts.r12, def.cardValues, rw), rx, py + 314);
  const ay = py + PH - 52;
  if (st.tallies[pk.r]?.[pk.s]) button(g, out, px + 16, ay, 100, 40, 'Clear', '', {type: 'tallyClear'});
  const next = pk.seq && sideAlong(st, pk.s, 1) !== undefined;
  const right = px + PW - 16 - 124;
  if (pk.seq) button(g, out, right - 2 * 132, ay, 124, 40, '◀ Back', '', {type: 'tallyGo', dir: -1}, {disabled: !at});
  if (next) button(g, out, right - 132, ay, 124, 40, 'Save', '', {type: 'cancel'});
  button(g, out, right, ay, 124, 40, next ? 'Next ▶' : 'Done', '', {type: 'tallyGo', dir: 1}, {selected: !next});
  return rect;
}

export const CANASTA_EINK = {
  sheet: drawTallies,
  pickers: {tally: drawTallyPicker},
  actions: {
    tally: (a, app) => app.openPicker(tallyPanel(app.state(), a.r, a.s)),
    tallyField: (a, app) => pickTallyField(app.pk, a.k),
    tallySet: (a, app) => setTally(app.pk, a.k, a.v),
    // Save the open side, then go to the side `dir` places along, or finish.
    tallyGo(a, app) {
      const {r, s, seq} = app.pk;
      saveTally(app);
      const st = app.state();
      const to = seq && !st.complete ? sideAlong(st, s, a.dir) : undefined;
      if (to !== undefined) app.reopenPicker({...tallyPanel(st, r, to), seq});
      else app.closePicker(seq);
    },
    tallyClear(a, app) {
      app.commit({t: 'clear', r: app.pk.r, s: app.pk.s});
      app.closePicker(false);
    },
    // The shared keypad and Cancel; with the target dialog open these are the shared ones.
    key(a, app) {
      if (!isTally(app.pk)) return false;
      if (/^(\d|back)$/.test(a.k)) typeTally(app.pk, a.k);
    },
    enter(a, app) {
      if (!isTally(app.pk)) return false;
      if (app.pk.field === 'melded') pickTallyField(app.pk, 'left');
      else CANASTA_EINK.actions.tallyGo({dir: 1}, app);
    },
    cancel(a, app) {
      if (!isTally(app.pk)) return false;
      const {seq} = app.pk;
      saveTally(app); // a tap outside keeps what was entered; Undo drops it
      app.closePicker(seq);
    },
  },
};
