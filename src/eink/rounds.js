import {FOOT_H, H, HEAD_H, NAMES_H, P, TOTAL_H, W, dealerBadge, playerHeader, sidesHeading} from './base.js';

// ---- Rounds sheet (Rummy): one row per hand, paged to fit the screen ----
// The window follows the newest hand. With more rows than fit, an "▲ earlier" row (and
// "▼ later" when paged back) takes one row each. Swiping the table pages too. Paging,
// not smooth scrolling: each page is one e-ink refresh.
export function roundsWindow(st, page) {
  const top = HEAD_H + NAMES_H + 1;
  const bottom = H - FOOT_H - TOTAL_H;
  const cap = Math.floor((bottom - top) / P.roundRowH);
  // Filled rows plus the next new hand (none once the game has been ended).
  const total = Math.max(1, st.rounds + (st.complete && st.round >= st.rounds ? 0 : 1));
  if (total <= cap) return {start: 0, count: total, up: false, down: false, cap, total};
  const maxStart = total - (cap - 1);
  const start = Math.max(0, Math.min(page ?? maxStart, maxStart));
  const up = start > 0;
  let count = cap - (up ? 1 : 0);
  const down = start + count < total;
  if (down) count -= 1;
  return {start, count, up, down, cap, total, page: start, step: Math.max(1, cap - 3), maxStart};
}

// The target score at the top left of a rounds sheet (tap to set); shown, never enforced.
export function targetBox(g, st, ui, out, labelW) {
  const {fonts, text} = g;
  const rect = {x: 0, y: HEAD_H, w: labelW, h: NAMES_H, action: {type: 'target'}};
  text(fonts.r12, 'target', 8, HEAD_H + 2);
  text(fonts.b16, st.target ? String(st.target) : 'none', 8, HEAD_H + 13);
  if (!ui.readOnly && (!st.target || st.target < 10000)) text(fonts.r12, 'tap', labelW - 6, HEAD_H + 16, 'right'); // no room beside 5 digits
  out.hits.push(rect);
  return rect;
}

// "Earlier/later hands" rows of a paged sheet: add() takes the row's height at y; draw()
// goes last, because the rows span the full width, over the column rules.
export function pagerRows(g, out, h) {
  const rows = [];
  return {
    rows,
    add(y, label, dir) {
      const r = {x: 0, y, w: W, h, action: {type: 'page', dir}, label};
      rows.push(r);
      out.hits.push(r);
      g.dotted(y + h - 1);
      return y + h;
    },
    draw() {
      for (const r of rows) {
        g.white(0, r.y, W, r.h - 1);
        g.text(g.fonts.b16, r.label, W / 2, g.vmid(g.fonts.b16, r.y, r.h), 'center');
      }
    },
  };
}

export function drawRounds(g, def, game, st, ui, out) {
  const {fonts, box, text, vmid} = g;
  const LABEL_W = 110;
  const ROUND_ROW_H = P.roundRowH;
  const n = game.players.length;
  const colW = Math.floor((W - LABEL_W) / n);
  const colX = (p) => LABEL_W + p * colW;
  // Marked players: at or past the target; once a low-wins game is over, its winners.
  const marked = def.lowWins && st.complete ? st.winners : st.reached;
  playerHeader(g, game, st, LABEL_W, colW, marked, st.complete ? null : st.dealer);
  // Tapping a player's name: make them the dealer of this hand, or change the seating.
  if (!st.complete && n > 1)
    for (let p = 0; p < n; p++) out.hits.push({x: colX(p), y: HEAD_H, w: colW, h: NAMES_H, action: {type: 'playerMenu', p}});
  const targetRect = targetBox(g, st, ui, out, LABEL_W);
  const win = roundsWindow(st, ui.page);
  let y = HEAD_H + NAMES_H + 1;
  const cells = [];
  const pagers = pagerRows(g, out, ROUND_ROW_H);
  const noun = def.roundLabel.toLowerCase();
  if (win.up) y = pagers.add(y, `▲ earlier ${noun}s (${win.start} above) · or swipe down`, -1);
  for (let r = win.start; r < win.start + win.count; r++) {
    const isNew = r >= st.rounds;
    text(isNew ? fonts.r14 : fonts.r16, `${def.roundLabel} ${r + 1}${isNew ? '…' : ''}`, 10, vmid(fonts.r16, y, ROUND_ROW_H));
    if (r === st.round) {
      // Tapping the open hand's label enters everyone's score from the first empty box.
      const first = Math.max(0, game.players.findIndex((_, p) => st.hands[r]?.[p] === undefined));
      out.hits.push({x: 0, y, w: LABEL_W, h: ROUND_ROW_H, action: {type: 'hand', p: first, r}});
    }
    for (let p = 0; p < n; p++) {
      const x = colX(p);
      const v = st.hands[r]?.[p];
      if (st.dealerOf(r) === p) dealerBadge(g, x + 6, y + Math.floor((ROUND_ROW_H - 14) / 2), 14);
      if (v !== undefined) {
        // Hand score large; running total smaller at the right (bigger on tall rows).
        const run = ROUND_ROW_H >= 28 ? fonts.r16 : fonts.r12;
        text(fonts.b20, String(v), x + colW / 2 + 8, vmid(fonts.b20, y, ROUND_ROW_H), 'right');
        text(run, String(st.running[r][p]), x + colW - 8, vmid(run, y, ROUND_ROW_H) + 1, 'right');
      }
      const cell = {p, r, x, y, w: colW, h: ROUND_ROW_H, action: {type: 'hand', p, r}};
      out.hits.push(cell);
      cells.push(cell);
    }
    y += ROUND_ROW_H;
    g.dotted(y - 1);
  }
  if (win.down) y = pagers.add(y, `▼ later ${noun}s · or swipe up`, 1);
  const ty = H - FOOT_H - TOTAL_H;
  box(0, ty - 1, W, 2);
  text(fonts.b20, 'TOTAL', 10, vmid(fonts.b20, ty, TOTAL_H));
  for (let p = 0; p < n; p++) {
    const reached = marked.includes(p);
    const x = colX(p);
    if (reached) box(x + 1, ty, colW - 1, TOTAL_H - 1);
    text(fonts.b20, String(st.totals[p]), x + colW / 2, vmid(fonts.b20, ty, TOTAL_H), 'center', reached);
    // Farkle: not on the board yet (no single turn of entryMin or more). Display only.
    if (st.onBoard && !st.onBoard[p]) text(fonts.r12, 'not on', x + 6, ty + 2), text(fonts.r12, 'board', x + 6, ty + 14);
  }
  box(0, ty + TOTAL_H - 1, W, 2);
  for (let p = 0; p < n; p++) box(colX(p), HEAD_H, 1, ty + TOTAL_H - HEAD_H);
  pagers.draw();
  return {column: cells.filter((c) => c.p === ui.focusCol), extras: [...pagers.rows, targetRect]};
}

// The sheet for games with partners whose hands are summed up in a short note (Canasta,
// Pinochle): one column per side; a cell reads note, hand score, running total.
//   open(r, id)         the action for a tap on side id's hand r (id undefined: on its label)
//   cell(r, id)         {note, score (undefined = not scored yet)}, or undefined
//   foot(total, roomy)  a note beside the side's total while the game is on ('' = none)
export function drawSided(g, def, game, st, ui, out, {open, cell, foot}) {
  const {fonts, box, text, vmid} = g;
  const LABEL_W = 110;
  const RH = P.roundRowH;
  const sides = st.sides;
  const colW = Math.floor((W - LABEL_W) / sides.length);
  const colX = (i) => LABEL_W + i * colW;
  const roomy = colW > 200;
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
    out.hits.push({x: 0, y, w: LABEL_W, h: RH, action: open(r)});
    sides.forEach(({id, ps}, i) => {
      const x = colX(i);
      const c = cell(r, id);
      if (c) {
        const scored = c.score !== undefined;
        if (scored) {
          text(fonts.b20, String(c.score), x + colW - 58, vmid(fonts.b20, y, RH), 'right');
          text(fonts.r16, String(st.running[r][ps[0]]), x + colW - 8, vmid(fonts.r16, y, RH) + 1, 'right');
        }
        const f = roomy ? fonts.r16 : fonts.r12;
        text(f, g.fit(f, c.note, colW - (scored ? 124 : 16)), x + 8, vmid(f, y, RH));
      }
      const hit = {ps, r, x, y, w: colW, h: RH, action: open(r, id)};
      out.hits.push(hit);
      cells.push(hit);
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
    const note = st.complete ? '' : foot(total, roomy);
    if (note) text(fonts.r12, note, x + 8, vmid(fonts.r12, ty, TOTAL_H), 'left', reached);
  });
  box(0, ty + TOTAL_H - 1, W, 2);
  sides.forEach((_, i) => box(colX(i), HEAD_H, 1, ty + TOTAL_H - HEAD_H));
  pagers.draw();
  return {column: cells.filter((c) => c.ps.includes(ui.focusCol)), extras: [...pagers.rows, targetRect]};
}
