// Screen renderer: draws one 800x480 1-bit frame of the score sheet (and any open
// picker) onto a 2D context with bitmap fonts, and returns the touch hit regions and
// the ordered list of button-focusable targets. Pure drawing: no state changes.
// This is the layer that would be rewritten in C for the ESP32 (same layout maths).
import {drawText, measureText} from '../vendor/epaper-playground/src/bdf.js';
import {choicesFor, thresholdProgress} from './engine.js';

export const W = 800;
export const H = 480;
const HEAD_H = 30;
const NAMES_H = 30;
const ROW_H = 22;
const TOTAL_H = 28;
const LABEL_W = 236;

export function render(ctx, fonts, def, game, st, ui) {
  const hits = [];
  const focusables = [];
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#000';
  const box = (x, y, w, h) => ctx.fillRect(x, y, w, h);
  const frame = (x, y, w, h, t = 1) => {
    box(x, y, w, t);
    box(x, y + h - t, w, t);
    box(x, y, t, h);
    box(x + w - t, y, t, h);
  };
  const text = (font, s, x, y, align = 'left', white = false) => {
    const w = measureText(font, s);
    const dx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    if (white) ctx.fillStyle = '#fff';
    drawText(ctx, font, s, Math.round(dx), Math.round(y));
    if (white) ctx.fillStyle = '#000';
    return w;
  };
  const vmid = (font, y, h) => y + Math.floor((h - font.height) / 2);
  const fit = (font, s, max) => {
    if (measureText(font, s) <= max) return s;
    while (s.length > 1 && measureText(font, s + '…') > max) s = s.slice(0, -1);
    return s + '…';
  };
  const ring = (x, y, w, h) => {
    frame(x - 1, y - 1, w + 2, h + 2, 3);
  };

  // ---- Header ----
  text(fonts.b24, def.name.toUpperCase(), 10, vmid(fonts.b24, 0, HEAD_H));
  let status;
  if (st.complete) {
    const best = st.totals[st.winners[0]];
    const names = st.winners.map((p) => game.players[p]).join(' & ');
    status =
      st.winners.length > 2 ? `Game over · ${st.winners.length}-way tie at ${best}`
        : `Game over · ${names} ${st.winners.length > 1 ? 'tie' : 'wins'} with ${best}`;
  } else status = `Round ${st.round} of ${def.categories.length} · ${game.players[st.current]} to play`;
  text(fonts.b20, status, W / 2 + 40, vmid(fonts.b20, 0, HEAD_H), 'center');
  if (ui.sleeping) {
    box(W - 92, 5, 84, 20);
    text(fonts.b16, 'zZ sleep', W - 50, 7, 'center', true);
  }
  box(0, HEAD_H - 2, W, 2);

  // ---- Columns ----
  const n = game.players.length;
  const colW = Math.floor((W - LABEL_W) / n);
  const colX = (p) => LABEL_W + p * colW;
  const namesY = HEAD_H;
  for (let p = 0; p < n; p++) {
    const x = colX(p);
    const cur = p === st.current;
    const win = st.winners.includes(p);
    if (cur) box(x, namesY, colW, NAMES_H);
    const label = fit(fonts.b20, (win ? '* ' : '') + game.players[p], colW - 10);
    text(fonts.b20, label, x + colW / 2, vmid(fonts.b20, namesY, NAMES_H), 'center', cur);
  }
  text(fonts.r14, 'tap a box to score', 10, vmid(fonts.r14, namesY, NAMES_H));
  box(0, namesY + NAMES_H - 1, W, 2);

  // ---- Rows ----
  const byId = (id) =>
    def.categories.find((c) => c.id === id) ||
    def.counters.find((c) => c.id === id) ||
    def.derived.find((c) => c.id === id);
  let y = namesY + NAMES_H + 1;
  const cellRects = []; // for the focus ring
  for (const id of def.sheet) {
    const row = byId(id);
    const isCat = def.categories.includes(row);
    const isCounter = def.counters.includes(row);
    const isTotal = id === def.totalId;
    const h = isTotal ? TOTAL_H : ROW_H;
    const valueFont = isTotal ? fonts.b20 : fonts.b16;
    // Label column
    const labelFont = isCat || isCounter ? fonts.r16 : fonts.b16;
    text(isTotal ? fonts.b20 : labelFont, row.label, 10, vmid(isTotal ? fonts.b20 : labelFont, y, h));
    if (row.hint) text(fonts.r12, row.hint, LABEL_W - 8, vmid(fonts.r12, y, h) + 1, 'right');
    for (let p = 0; p < n; p++) {
      const x = colX(p);
      const cx = x + colW / 2;
      if (isCat) {
        const v = st.scores[p][id];
        if (v !== undefined) {
          // A scratch is written as a plain 0, like on paper.
          text(v === 0 ? fonts.r16 : valueFont, String(v), cx, vmid(valueFont, y, h), 'center');
        }
        const action = {type: 'cell', p, id};
        hits.push({x, y, w: colW, h, action});
        cellRects.push({p, id, x, y, w: colW, h, action});
      } else if (isCounter) {
        const count = st.counters[p][id];
        if (count) text(valueFont, `${count}× = ${count * row.per}`, cx, vmid(valueFont, y, h), 'center');
        const action = {type: 'counter', p, id};
        hits.push({x, y, w: colW, h, action});
        cellRects.push({p, id, x, y, w: colW, h, action});
      } else {
        const v = st.derived[p][id];
        if (row.threshold) {
          const prog = thresholdProgress(def, st.scores[p], id);
          if (prog.reached) text(valueFont, String(v), cx, vmid(valueFont, y, h), 'center');
          else text(fonts.r12, `need ${prog.need}`, cx, vmid(fonts.r12, y, h), 'center');
        } else text(valueFont, String(v), cx, vmid(valueFont, y, h), 'center');
      }
    }
    y += h;
    // Separators: heavy after section ends, light otherwise.
    const heavy = id === 'sixes' || id === 'upperBonus' || def.sheet[def.sheet.indexOf(id) + 1] === def.totalId;
    if (heavy) box(0, y - 1, W, 2);
    else for (let x = 0; x < W; x += 2) box(x, y - 1, 1, 1); // dotted rule
  }
  const tableBottom = y;
  for (let p = 0; p < n; p++) box(colX(p), namesY, 1, tableBottom - namesY);

  // ---- Footer ----
  const footY = tableBottom + 1;
  const footH = H - footY;
  if (ui.message) text(fonts.r16, fit(fonts.r16, ui.message, 560), 10, vmid(fonts.r16, footY, footH));
  if (st.complete) {
    const bw = 150, bx = W - bw - 8, by = footY + 5, bh = footH - 10;
    frame(bx, by, bw, bh, 2);
    text(fonts.b16, 'New game', bx + bw / 2, vmid(fonts.b16, by, bh), 'center');
    const action = {type: 'newGame'};
    hits.push({x: bx, y: by, w: bw, h: bh, action});
    focusables.push({x: bx, y: by, w: bw, h: bh, action});
  } else {
    text(fonts.r14, ui.hint || '', W - 10, vmid(fonts.r14, footY, footH), 'right');
  }

  // ---- Focus for the table (button navigation walks one player's column) ----
  if (!ui.picker) {
    const col = cellRects.filter((c) => c.p === ui.focusCol);
    focusables.unshift(...col);
    if (ui.showFocus && focusables.length) {
      const f = focusables[Math.min(ui.focusIndex, focusables.length - 1)];
      ring(f.x + 2, f.y + 2, f.w - 4, f.h - 4);
    }
    return {hits, focusables};
  }

  // ---- Picker overlay: shortcuts + keypad (any value allowed; no rules enforced) ----
  const pk = ui.picker;
  const pHits = [];
  const pFocus = [];
  let preferred = 0;
  const row = byId(pk.id);
  const isCounter = def.counters.includes(row);
  const current = isCounter ? st.counters[pk.p][pk.id] : st.scores[pk.p][pk.id];
  const PW = 640;
  const pickOnly = !isCounter && row.keypad === false;
  const PH = isCounter || pickOnly ? 200 : 316;
  const px = (W - PW) / 2;
  const py = Math.max(36, Math.floor((H - PH) / 2));
  box(px + 6, py + 6, PW, PH); // shadow
  ctx.fillStyle = '#fff';
  box(px, py, PW, PH);
  ctx.fillStyle = '#000';
  frame(px, py, PW, PH, 3);
  text(fonts.b20, `${game.players[pk.p]} · ${row.label}`, px + 16, py + 12);
  const sub = isCounter ? `${row.per} points each · now ${current || 0}` : current === undefined ? `Usually: ${row.hint}` : `Now ${current}`;
  text(fonts.r14, sub, px + PW - 16, py + 16, 'right');
  const button = (x, y, w, h, label, small, action, {selected = false, disabled = false, prefer = false} = {}) => {
    if (disabled) {
      for (let i = 0; i < w; i += 4) box(x + i, y, 2, 1), box(x + i, y + h - 1, 2, 1);
      for (let i = 0; i < h; i += 4) box(x, y + i, 1, 2), box(x + w - 1, y + i, 1, 2);
    } else if (selected) box(x, y, w, h);
    else frame(x, y, w, h, 2);
    const f = h >= 46 ? fonts.b24 : fonts.b20;
    const ly = small ? vmid(f, y, h) - 6 : vmid(f, y, h);
    text(f, label, x + w / 2, ly, 'center', selected);
    if (small) text(fonts.r12, small, x + w / 2, ly + f.height - 1, 'center', selected);
    if (disabled) return;
    const t = {x, y, w, h, action};
    if (prefer) preferred = pFocus.length;
    pHits.push(t);
    pFocus.push(t);
  };
  const ay = py + PH - 52;
  const aw = 140;
  if (isCounter) {
    const gy = py + 52;
    const bw = (PW - 32 - 8) / 2;
    button(px + 16, gy, bw, 64, '+1', `add ${row.per}`, {type: 'count', d: 1}, {prefer: true});
    button(px + 24 + bw, gy, bw, 64, '−1', 'remove one', {type: 'count', d: -1}, {disabled: !current});
  } else if (pickOnly) {
    // Common values only, one big row.
    const opts = choicesFor(row);
    const gy = py + 52;
    const bw = Math.floor((PW - 32 - (opts.length - 1) * 8) / opts.length);
    opts.forEach((o, i) => {
      const small = o.value === 0 ? 'scratch' : row.choice.kind === 'multiples' ? `${o.value / row.choice.face}×${row.choice.face}` : '';
      button(px + 16 + i * (bw + 8), gy, bw, 64, String(o.value), small, {type: 'choose', v: o.value}, {selected: o.value === current, prefer: o.value === current || (current === undefined && i === 1)});
    });
    if (current !== undefined) button(px + 16, ay, aw, 40, 'Clear box', '', {type: 'clear'});
  } else {
    // Keypad on the left.
    const kx = px + 16, ky = py + 48, kw = 64, kh = 46, kg = 8;
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '←', '0', 'OK'];
    keys.forEach((k, i) => {
      const x = kx + (i % 3) * (kw + kg);
      const y = ky + Math.floor(i / 3) * (kh + kg);
      const action = k === 'OK' ? {type: 'enter'} : k === '←' ? {type: 'key', k: 'back'} : {type: 'key', k};
      // OK and ← stay focusable when the entry is empty so the keypad's focus order is fixed.
      button(x, y, kw, kh, k, '', action, {selected: k === 'OK' && !!ui.entry});
    });
    // Entry readout and shortcuts on the right.
    const rx = kx + 3 * kw + 2 * kg + 24;
    const rw = px + PW - 16 - rx;
    frame(rx, ky, rw, 46, 2);
    if (ui.entry) text(fonts.b24, ui.entry, rx + rw - 12, vmid(fonts.b24, ky, 46), 'right');
    else text(fonts.r14, 'type a score, or tap a common one', rx + 10, vmid(fonts.r14, ky, 46));
    const opts = choicesFor(row);
    const sy = ky + 46 + 26;
    text(fonts.r14, 'Common:', rx, sy - 20);
    const cols = Math.min(opts.length, 3);
    const sw = Math.floor((rw - (cols - 1) * 8) / cols);
    opts.slice(0, 6).forEach((o, i) => {
      const x = rx + (i % cols) * (sw + 8);
      const y = sy + Math.floor(i / cols) * (kh + kg);
      const small = o.value === 0 ? 'scratch' : row.choice.kind === 'multiples' ? `${o.value / row.choice.face}×${row.choice.face}` : '';
      const fixedValue = row.choice.kind === 'fixed' && o.value !== 0;
      button(x, y, sw, kh, String(o.value), small, {type: 'choose', v: o.value}, {selected: o.value === current, prefer: o.value === current || (current === undefined && fixedValue)});
    });
    if (current !== undefined) button(rx, ay, aw, 40, 'Clear box', '', {type: 'clear'});
  }
  button(px + PW - 16 - aw, ay, aw, 40, 'Cancel', '', {type: 'cancel'});
  // Touches outside the picker cancel it.
  hits.length = 0;
  hits.push(...pHits, {x: px, y: py, w: PW, h: PH, action: {type: 'none'}}, {x: 0, y: 0, w: W, h: H, action: {type: 'cancel'}});
  if (ui.showFocus && pFocus.length) {
    const f = pFocus[Math.min(ui.focusIndex < 0 ? preferred : ui.focusIndex, pFocus.length - 1)];
    ring(f.x - 3, f.y - 3, f.w + 6, f.h + 6);
  }
  return {hits, focusables: pFocus, preferred};
}
