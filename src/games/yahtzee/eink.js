// Yahtzee on the e-ink screen: the fixed score sheet and what its picker offers.
// See src/eink/games.js for what a game can bring.
import {choicesFor, thresholdProgress} from '../../engine.js';
import {FOOT_H, H, HEAD_H, NAMES_H, P, TOTAL_H, W, playerHeader} from '../../eink/base.js';

function drawSheet(g, def, game, st, ui, out) {
  const {fonts, box, text, vmid} = g;
  const LABEL_W = Math.round(W * 0.295);
  const rows = def.sheet.length;
  const ROW_H = Math.min(P.sheetRowH, Math.floor((H - HEAD_H - NAMES_H - 1 - TOTAL_H - FOOT_H) / (rows - 1)));
  const big = ROW_H >= 36; // roomy portrait rows get larger values and hints
  const n = game.players.length;
  const colW = Math.floor((W - LABEL_W) / n);
  const colX = (p) => LABEL_W + p * colW;
  playerHeader(g, game, st, LABEL_W, colW, st.winners);
  text(fonts.r14, 'tap a box to score', 10, vmid(fonts.r14, HEAD_H, NAMES_H));
  const byId = (id) =>
    def.categories.find((c) => c.id === id) || def.counters.find((c) => c.id === id) || def.derived.find((c) => c.id === id);
  let y = HEAD_H + NAMES_H + 1;
  const cells = [];
  for (const id of def.sheet) {
    const row = byId(id);
    const isCat = def.categories.includes(row);
    const isCounter = def.counters.includes(row);
    const isTotal = id === def.totalId;
    const h = isTotal ? TOTAL_H : ROW_H;
    const valueFont = isTotal || big ? fonts.b20 : fonts.b16;
    const labelFont = isTotal ? fonts.b20 : isCat || isCounter ? fonts.r16 : fonts.b16;
    const hintFont = big ? fonts.r14 : fonts.r12;
    if (big && row.hint && !isTotal) {
      // Two lines: label, hint underneath.
      text(labelFont, row.label, 10, y + Math.floor(h / 2) - labelFont.height);
      text(hintFont, row.hint, 10, y + Math.floor(h / 2) + 2);
    } else {
      text(labelFont, row.label, 10, vmid(labelFont, y, h));
      if (row.hint) text(hintFont, row.hint, LABEL_W - 8, vmid(hintFont, y, h) + 1, 'right');
    }
    for (let p = 0; p < n; p++) {
      const x = colX(p);
      const cx = x + colW / 2;
      if (isCat || isCounter) {
        if (isCat) {
          const v = st.scores[p][id];
          // A scratch is a 0 in the same size as any other score.
          if (v !== undefined) text(valueFont, String(v), cx, vmid(valueFont, y, h), 'center');
        } else if (row.boxes) {
          // Checkboxes, tapped directly (no dialog): each takes a quarter of the cell
          // as its touch target; the drawn box is as big as the row allows.
          const count = st.counters[p][id];
          const slice = colW / row.max, inner = (colW - 20) / row.max;
          const bh = Math.min(h - (h < 30 ? 6 : 10), 30), bw = Math.min(inner - 8, Math.round(bh * 1.4)), inset = bh < 20 ? 3 : 5;
          for (let i = 0; i < row.max; i++) {
            const sx = Math.round(x + i * slice);
            const bx = Math.round(x + 10 + i * inner + (inner - bw) / 2), by = y + Math.floor((h - bh) / 2);
            g.frame(bx, by, bw, bh, 2);
            if (i < count) box(bx + inset, by + inset, bw - 2 * inset, bh - 2 * inset);
            out.hits.push({x: sx, y, w: Math.round(slice), h, action: {type: 'bonusBox', p, id, i}});
          }
        } else {
          const count = st.counters[p][id];
          if (count) text(valueFont, `${count}× = ${count * row.per}`, cx, vmid(valueFont, y, h), 'center');
        }
        // Buttons: Select on a checkbox cell adds one check.
        const r = {p, x, y, w: colW, h, action: isCat ? {type: 'cell', p, id} : row.boxes ? {type: 'bonusBox', p, id, i: st.counters[p][id]} : {type: 'counter', p, id}};
        if (!row.boxes) out.hits.push(r);
        cells.push(r);
      } else {
        const v = st.derived[p][id];
        if (row.threshold) {
          const prog = thresholdProgress(def, st.scores[p], id);
          if (prog.reached) text(valueFont, String(v), cx, vmid(valueFont, y, h), 'center');
          else text(hintFont, `need ${prog.need}`, cx, vmid(hintFont, y, h), 'center');
        } else text(valueFont, String(v), cx, vmid(valueFont, y, h), 'center');
      }
    }
    y += h;
    const heavy = id === 'sixes' || id === 'upperBonus' || def.sheet[def.sheet.indexOf(id) + 1] === def.totalId;
    if (heavy) box(0, y - 1, W, 2);
    else g.dotted(y - 1);
  }
  for (let p = 0; p < n; p++) box(colX(p), HEAD_H, 1, y - HEAD_H);
  return {column: cells.filter((c) => c.p === ui.focusCol), extras: []};
}

// Shortcuts, keypad or counter buttons for one box.
function sheetPicker(def, game, st, pk) {
  const who = game.players[pk.p];
  const row = def.categories.find((c) => c.id === pk.id) || def.counters.find((c) => c.id === pk.id);
  if (def.counters.includes(row)) {
    const current = st.counters[pk.p][pk.id];
    return {title: `${who} · ${row.label}`, sub: `${row.per} points each · now ${current}`, current, counter: row};
  }
  const current = st.scores[pk.p][pk.id];
  // Sums of dice (3/4 of a kind, Chance) have no common values: keypad only.
  const choices = row.choice.kind === 'range' ? [] : choicesFor(row);
  return {title: `${who} · ${row.label}`, sub: current === undefined ? `Usually: ${row.hint}` : `Now ${current}`, current, row, choices, keypad: row.keypad !== false, signed: false};
}

export const YAHTZEE_EINK = {
  sheet: drawSheet,
  pickerSpec: sheetPicker,
  noKeypad: (def, pk) => def.categories.find((c) => c.id === pk.id)?.keypad === false || def.counters.some((c) => c.id === pk.id),
  // The next box that probably needs filling, for the button cursor.
  nextBox(def, st) {
    if (st.current < 0) return null;
    const ids = def.sheet.filter((id) => def.categories.some((c) => c.id === id) || def.counters.some((c) => c.id === id));
    return {col: st.current, index: Math.max(0, ids.findIndex((id) => st.scores[st.current][id] === undefined && def.categories.some((c) => c.id === id)))};
  },
  actions: {
    cell: (a, app) => app.openPicker({p: a.p, id: a.id}),
    counter: (a, app) => app.openPicker({p: a.p, id: a.id}),
    bonusBox(a, app) {
      // Tap an empty box: one more check. Tap a checked one: one fewer.
      const ctr = app.def.counters.find((c) => c.id === a.id);
      const count = app.state().counters[a.p][a.id];
      if (a.i >= ctr.max) app.say(`${ctr.label}: all ${ctr.max} boxes are checked; tap one to remove a check.`);
      else app.commit({t: 'count', p: a.p, id: a.id, d: a.i < count ? -1 : 1});
    },
    choose: (a, app) => app.closePicker(app.commit({t: 'score', p: app.pk.p, cat: app.pk.id, v: a.v})),
    clear(a, app) {
      app.commit({t: 'clear', p: app.pk.p, cat: app.pk.id});
      app.closePicker(false);
    },
    count(a, app) {
      app.commit({t: 'count', p: app.pk.p, id: app.pk.id, d: a.d});
      app.closePicker(false);
    },
  },
};
