// Screen renderer: draws one 800x480 1-bit frame (home screen, or a score sheet plus
// any open picker) onto a 2D context with bitmap fonts, and returns the touch hit
// regions and the ordered list of button-focusable targets. Pure drawing: it never
// changes state. This is the layer that would be rewritten in C for the ESP32.
// Shared basics are in eink/base.js, the rounds sheet in eink/rounds.js, and what is
// special to one game in games/<game>/eink.js (listed in eink/games.js).
import {GAMES, offeredVariants, rowLeft, quickPicksFor, passFor} from './engine.js';
import {rowStandings, partnerChoices} from './session.js';
import {FOOT_H, H, HEAD_H, W, button, leadersOf, painter, winVerb} from './eink/base.js';
import {drawRounds} from './eink/rounds.js';
import {einkOf} from './eink/games.js';

function clear(ctx) {
  ctx.setTransform(P.scale, 0, 0, P.scale, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#000';
}

function sleepBadge(g, ui) {
  if (!ui.sleeping) return;
  g.box(W - 92, 5, 84, 20);
  g.text(g.fonts.b16, 'zZ sleep', W - 50, 7, 'center', true);
}

function footer(g, ui) {
  const footY = H - FOOT_H;
  if (ui.message) g.text(g.fonts.r16, g.fit(g.fonts.r16, ui.message, W - 360), 10, g.vmid(g.fonts.r16, footY, FOOT_H));
  return footY;
}

// ---- Home screen: resume the most recent game, or start a new one ----
// `recent` is {def, game, st} or null. Only the most recent game is kept and shown.
export function renderHome(ctx, fonts, recent, ui, describeDate, history = []) {
  const g = painter(ctx, fonts);
  const {box, text, vmid, frame} = g;
  clear(ctx);
  const out = {hits: [], focusables: [], preferred: 0};
  text(fonts.b24, 'SCORE KEEPER', 10, vmid(fonts.b24, 0, HEAD_H));
  sleepBadge(g, ui);
  box(0, HEAD_H - 2, W, 2);
  const tight = H < 600;
  let y = HEAD_H + (tight ? 8 : 14);
  if (recent) {
    const {def, game, st} = recent;
    const cardH = tight ? 124 : 150;
    const ls = tight ? [8, 28, 58, 80, 102] : [10, 30, 64, 88, 112];
    frame(16, y, W - 32, cardH, 3);
    text(fonts.r14, st.complete ? 'Last game (finished)' : 'Game in progress', 32, y + ls[0]);
    text(fonts.b24, def.name, 32, y + ls[1]);
    text(fonts.r16, g.fit(fonts.r16, game.players.join(', '), 480), 32, y + ls[2]);
    const where = st.complete ? 'finished' : def.type === 'rounds' ? `${def.roundLabel} ${st.round + 1}` : `round ${st.round} of ${def.categories.length}`;
    text(fonts.r16, g.fit(fonts.r16, `${describeDate(game.updatedAt || game.startedAt)} · ${where}`, 480), 32, y + ls[3]);
    const lead = leadersOf(def, game, st);
    const names = lead.map((s) => s.name);
    const best = lead[0].total;
    if (game.events.length)
      text(fonts.r16, g.fit(fonts.r16, `${st.complete ? 'Won' : def.lowWins ? 'Low' : 'High'}: ${names.length > 2 ? `${names.length} tied` : names.join(' & ')} ${best}`, 480), 32, y + ls[4]);
    homeButton(g, out, W - 16 - 16 - 220, y + (cardH - 64) / 2, 220, 64, st.complete ? 'View' : 'Resume', {type: 'resume'}, {selected: !st.complete, prefer: !st.complete});
    y += cardH + (tight ? 12 : 22);
  }
  text(fonts.b20, recent && !recent.st.complete ? 'Or start a new game' : 'Start a new game', 16, y);
  y += 28;
  const games = Object.values(GAMES);
  const startPref = !recent || recent.st.complete;
  if (H > W) {
    // Portrait: big buttons, three to a row.
    const bw = Math.floor((W - 32 - 2 * 16) / 3);
    games.forEach((d, i) => homeButton(g, out, 16 + (i % 3) * (bw + 16), y + Math.floor(i / 3) * 76, bw, 64, d.name, {type: 'start', id: d.id}, {prefer: startPref && i === 0}));
    y += Math.ceil(games.length / 3) * 76 + 8;
  } else {
    const gap = games.length > 6 ? 8 : 16;
    const bw = Math.floor((W - 32 - (games.length - 1) * gap) / games.length);
    const widest = Math.max(...games.map((d) => g.measure(fonts.b24, d.name)));
    games.forEach((d, i) => homeButton(g, out, 16 + i * (bw + gap), y, bw, tight ? 52 : 64, d.name, {type: 'start', id: d.id}, {prefer: startPref && i === 0, font: widest > bw - 12 ? fonts.b20 : undefined}));
    y += (tight ? 52 : 64) + (tight ? 12 : 20);
  }
  const footY = footer(g, ui);
  drawHistory(g, out, history, ui, y, footY - 4);
  if (!ui.message) text(fonts.r14, history.length ? 'Tap a past game to open it' : 'In a game, tap ◀ and its name at the top to come back here', W - 10, vmid(fonts.r14, footY, FOOT_H), 'right');
  if (ui.confirmDelete) return drawConfirmDelete(g, ui, out);
  if (ui.showFocus && out.focusables.length) g.ring(out.focusables[Math.min(ui.focusIndex < 0 ? out.preferred : ui.focusIndex, out.focusables.length - 1)], 3);
  return out;
}

// Rows of history that fit between y0 and y1, and the paging that goes with them.
export function historyWindow(count, page, y0 = 0, y1 = 0) {
  const rowH = H < 600 ? 24 : 30;
  const fit = Math.max(1, Math.floor((y1 - y0 - 26) / rowH));
  const maxStart = Math.max(0, count - fit);
  const start = Math.min(page ?? 0, maxStart);
  return {start, fit, rowH, maxStart, up: start > 0, down: start < maxStart};
}
let lastHistoryBox = [0, 0];
export const historyBox = () => lastHistoryBox;

// Finished games, newest first: date, game, and each player's final score with the
// winners in bold and boxed. Games left unfinished carry a * and no winner.
function drawHistory(g, out, history, ui, y0, y1) {
  const {fonts, box, text, vmid, frame} = g;
  lastHistoryBox = [y0, y1];
  text(fonts.b20, 'Game history', 16, y0);
  if (!history.length) {
    text(fonts.r14, 'Finished games show up here, newest first.', 170, y0 + 4);
    return;
  }
  const win = historyWindow(history.length, ui.histPage, y0, y1);
  const shown = history.slice(win.start, win.start + win.fit);
  const range = `${win.start + 1}–${win.start + shown.length} of ${history.length}`;
  const notes = [range, history.some((h) => !h.finished) && '* not finished', ui.syncNote].filter(Boolean);
  text(fonts.r14, notes.join(' · '), 170, y0 + 4);
  // Pager buttons (also: swipe up/down on the list).
  const pb = (label, dir, x, enabled) => {
    const r = {x, y: y0 - 4, w: 110, h: 24, action: {type: 'histPage', dir}};
    if (!enabled) return text(fonts.r14, label, x + 55, vmid(fonts.r14, r.y, r.h), 'center');
    frame(r.x, r.y, r.w, r.h, 1);
    text(fonts.b16, label, x + 55, vmid(fonts.b16, r.y, r.h), 'center');
    out.hits.push(r);
    out.focusables.push(r);
  };
  if (win.up || win.down) {
    pb('▲ newer', -1, W - 16 - 230, win.up);
    pb('▼ older', 1, W - 16 - 110, win.down);
  }
  const ty = y0 + 26;
  const dateW = 76, gameW = H > W ? 96 : 120, px0 = 16 + dateW + gameW, cellW = Math.floor((W - 16 - px0) / 4);
  box(16, ty - 2, W - 32, 1);
  shown.forEach((h, i) => {
    const ry = ty + i * win.rowH, rh = win.rowH;
    const d = new Date(h.endedAt);
    text(fonts.r16, d.toLocaleDateString(undefined, {month: 'short', day: 'numeric'}), 20, vmid(fonts.r16, ry, rh));
    text(fonts.r16, g.fit(fonts.r16, (GAMES[h.gameId]?.name ?? h.gameId) + (h.finished ? '' : ' *'), gameW - 8), 16 + dateW, vmid(fonts.r16, ry, rh));
    rowStandings(h).forEach(({name, ps, total, won}, i) => {
      // Partners share one entry, as wide as their two columns.
      const x = px0 + i * ps.length * cellW, w = ps.length * cellW;
      // Winners in bold with a box; everyone else regular.
      const f = won ? fonts.b16 : fonts.r16;
      if (won) frame(x + 2, ry + 2, w - 4, rh - 4, 2);
      const sw = text(f, String(total), x + w - 8, vmid(f, ry, rh), 'right');
      text(f, g.fit(f, name, w - 22 - sw), x + 8, vmid(f, ry, rh));
    });
    g.dotted(ry + rh - 1);
    // Tap a game to open it read only (or to delete it).
    const hit = {x: 16, y: ry, w: W - 32, h: rh, action: {type: 'openHistory', key: h.key}};
    out.hits.push(hit);
    out.focusables.push(hit);
  });
}

// ---- New-game setup: player count and names, or "same players as last game" ----
export function renderSetup(ctx, fonts, setup, ui) {
  const g = painter(ctx, fonts);
  const {box, text, vmid} = g;
  clear(ctx);
  const out = {hits: [], focusables: [], preferred: 0};
  const def = GAMES[setup.id];
  const tw = text(fonts.b24, `◀ NEW ${def.name.toUpperCase()} GAME`, 8, vmid(fonts.b24, 0, HEAD_H));
  out.hits.push({x: 0, y: 0, w: tw + 20, h: HEAD_H, action: {type: 'home'}});
  sleepBadge(g, ui);
  box(0, HEAD_H - 2, W, 2);
  let y = HEAD_H + 14;
  if (setup.last) {
    const r = {x: 16, y, w: W - 32, h: 64};
    button(g, out, r.x, r.y, r.w, r.h, '', '', {type: 'setupSame'}, {prefer: true});
    text(fonts.b20, 'Same players as last game', r.x + 20, r.y + 10);
    text(fonts.r16, g.fit(fonts.r16, setup.lastText, r.w - 40), r.x + 20, r.y + 36);
    y += 64 + 18;
    text(fonts.b20, 'Or choose players', 16, y);
  } else text(fonts.b20, 'Players', 16, y);
  y += 30;
  text(fonts.r16, 'How many:', 16, vmid(fonts.r16, y, 46));
  const counts = [];
  for (let n = def.minPlayers; n <= def.maxPlayers; n++) counts.push(n);
  counts.forEach((n, i) =>
    button(g, out, 130 + i * 72, y, 64, 46, String(n), '', {type: 'setupCount', n}, {selected: n === setup.count}),
  );
  // Games that come in variants (Pinochle's decks): beside the count.
  const variants = offeredVariants(def);
  const vx = 130 + counts.length * 72 + 24, vw = Math.min(170, Math.floor((W - 16 - vx - (variants.length - 1) * 8) / variants.length));
  variants.forEach(([v, x], i) => button(g, out, vx + i * (vw + 8), y, vw, 46, x.variantName, '', {type: 'variant', v}, {selected: v === setup.deck, font: vw < 130 ? fonts.b16 : fonts.b20}));
  y += 46 + 14;
  text(fonts.r14, 'Tap a name to change it', 16, y);
  y += 20;
  const nw = (W - 32 - 16) / 2;
  for (let i = 0; i < setup.count; i++) {
    const x = 16 + (i % 2) * (nw + 16);
    const yy = y + Math.floor(i / 2) * 54;
    const t = {x, y: yy, w: nw, h: 46, action: {type: 'editName', i}};
    g.frame(x, yy, nw, 46, 2);
    text(fonts.r14, `${i + 1}`, x + 10, vmid(fonts.r14, yy, 46));
    text(fonts.b20, g.fit(fonts.b20, setup.names[i], nw - 60), x + 32, vmid(fonts.b20, yy, 46));
    text(fonts.r12, 'edit', x + nw - 10, vmid(fonts.r12, yy, 46), 'right');
    out.hits.push(t);
    out.focusables.push(t);
  }
  if (setup.pair !== undefined) {
    // Partnerships: who plays with the first player.
    const py = y + 2 * 54 - 4;
    const bw = Math.floor((W - 32 - 3 * 8) / 4);
    const h = H < 600 ? 40 : 46;
    partnerChoices(def, setup.names).forEach(({q, label: full}, i) => {
      const [label, small] = full.split(' vs ');
      const font = g.measure(fonts.b20, label) > bw - 12 ? fonts.b16 : fonts.b20;
      button(g, out, 16 + i * (bw + 8), py, bw, h, g.fit(font, label, bw - 12), small ? g.fit(fonts.r12, `vs ${small}`, bw - 12) : '', {type: 'partner', q}, {selected: q === setup.pair, font});
    });
  }
  const by = H - FOOT_H - 56;
  button(g, out, W - 16 - 240, by, 240, 50, 'Start game', '', {type: 'setupStart'}, {selected: true, prefer: !setup.last});
  button(g, out, 16, by, 160, 50, 'Cancel', '', {type: 'home'});
  footer(g, ui);
  if (ui.keyboard) return drawKeyboard(g, setup, ui, out);
  if (ui.showFocus && out.focusables.length) g.ring(out.focusables[Math.min(ui.focusIndex < 0 ? out.preferred : ui.focusIndex, out.focusables.length - 1)], 3);
  return out;
}

// On-screen keyboard for player names (touch; buttons can walk it too).
const KB_ROWS = ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'];
function drawKeyboard(g, setup, ui, out) {
  out.hits = [];
  out.focusables = [];
  const {fonts, text, vmid, frame} = g;
  const SUG = 52; // suggestion row
  const rect = g.dialog(Math.min(720, W - 12), 320 + SUG);
  const {x: px, y: py, w: PW} = rect;
  text(fonts.b20, `Player ${ui.keyboard.i + 1} name`, px + 16, py + 12);
  frame(px + 16, py + 42, PW - 32, 44, 2);
  text(fonts.b24, `${ui.keyboard.text}_`, px + 28, vmid(fonts.b24, py + 42, 44));
  // Recent players, one tap each (only as many as fit; filtered by what is typed).
  const sy = py + 94;
  let sx = px + 16;
  const names = ui.keyboard.suggestions ?? [];
  let shown = 0;
  for (const name of names) {
    const bw = Math.max(90, g.measure(fonts.b16, name) + 28);
    if (sx + bw > px + PW - 16) break;
    button(g, out, sx, sy, bw, 44, name, '', {type: 'kbPick', name}, {prefer: shown === 0});
    sx += bw + 8;
    shown++;
  }
  if (!shown) text(fonts.r14, ui.keyboard.text ? 'No recent player starts like that' : 'Names from recent games show up here', px + 16, vmid(fonts.r14, sy, 44));
  const ky = py + 98 + SUG;
  const gap = 6, kh = 44, kw = Math.min(60, Math.floor((PW - 32 - 9 * gap) / 10));
  KB_ROWS.forEach((row, ri) => {
    const rowW = row.length * kw + (row.length - 1) * gap + (ri === 2 ? gap + 96 : 0);
    const x0 = px + (PW - rowW) / 2;
    [...row].forEach((ch, i) =>
      button(g, out, x0 + i * (kw + gap), ky + ri * (kh + gap), kw, kh, ch, '', {type: 'kb', k: ch}, {prefer: !shown && ri === 0 && i === 0}),
    );
    if (ri === 2) button(g, out, x0 + row.length * (kw + gap), ky + ri * (kh + gap), 96, kh, '←', '', {type: 'kb', k: 'back'});
  });
  const ay = ky + 3 * (kh + gap) + 6;
  button(g, out, px + 16, ay, 200, kh, 'Space', '', {type: 'kb', k: ' '});
  button(g, out, px + 224, ay, 140, kh, 'Clear', '', {type: 'kb', k: 'clear'});
  button(g, out, px + PW - 16 - 180, ay, 180, kh, 'Done', '', {type: 'kbDone'}, {selected: true});
  out.hits.push({...rect, action: {type: 'none'}}, {x: 0, y: 0, w: W, h: H, action: {type: 'kbDone'}});
  if (ui.showFocus && out.focusables.length)
    g.ring(out.focusables[Math.min(ui.focusIndex < 0 ? out.preferred : ui.focusIndex, out.focusables.length - 1)], 3);
  return out;
}

function homeButton(g, out, x, y, w, h, label, action, opts) {
  button(g, out, x, y, w, h, label, '', action, opts);
}

// ---- Game screen ----
export function render(ctx, fonts, def, game, st, ui) {
  const g = painter(ctx, fonts);
  const {box, text, vmid} = g;
  clear(ctx);
  const out = {hits: [], focusables: [], preferred: 0};

  // Header: "◀ GAME" returns to the home screen; status line. A finished game opened
  // from the history is read only and "◀ HISTORY" goes back.
  const ro = !!ui.readOnly;
  const title = ro ? '◀ HISTORY' : `◀ ${def.name.toUpperCase()}`;
  const tw = text(fonts.b24, title, 8, vmid(fonts.b24, 0, HEAD_H));
  const home = {x: 0, y: 0, w: tw + 20, h: HEAD_H, action: {type: ro ? 'closeView' : 'home'}};
  out.hits.push(home);
  text(fonts.b20, g.fit(fonts.b20, statusLine(def, game, st), 520), W / 2 + 70, vmid(fonts.b20, 0, HEAD_H), 'center');
  sleepBadge(g, ui);
  box(0, HEAD_H - 2, W, 2);

  const table = (einkOf(def).sheet ?? drawRounds)(g, def, game, st, ui, out);
  if (ro) return readOnlyFooter(g, def, game, ui, out, home);

  const footY = footer(g, ui);
  // Footer buttons, right to left: Undo (touch devices have no Undo key), then
  // End game while playing or New game once it is over.
  const foot = [];
  let fx = W - 8;
  const footBtn = (label, w, action, bold) => {
    fx -= w;
    const r = {x: fx, y: footY + 3, w, h: FOOT_H - 6, action};
    g.frame(r.x, r.y, r.w, r.h, 2);
    if (bold) g.box(r.x, r.y, r.w, r.h);
    text(fonts.b16, label, r.x + r.w / 2, vmid(fonts.b16, r.y, r.h), 'center', bold);
    out.hits.push(r);
    foot.unshift(r);
    fx -= 8;
  };
  footBtn('Undo', 90, {type: 'undo'});
  if (st.complete) {
    footBtn('New game', 130, {type: 'newGame'}, true);
    footBtn('Menu', 90, {type: 'home'});
  }
  else footBtn('End game', 130, {type: 'endGame'});
  if (!st.complete) text(fonts.r14, ui.hint || '', fx - 4, vmid(fonts.r14, footY, FOOT_H), 'right');

  if (ui.confirmEnd) return drawConfirmEnd({...g, ui}, def, game, st, out);
  if (ui.dealerPick) return drawDealerPick(g, def, game, ui, out);
  if (ui.playerMenu) return drawPlayerMenu(g, game, st, ui, out);
  if (ui.picker) return drawPicker(g, def, game, st, ui, out);
  // Button navigation walks one player's column, then extras, then "◀ home".
  out.focusables = [...table.column, ...table.extras, ...foot, home];
  if (ui.showFocus && out.focusables.length) g.ring(out.focusables[Math.max(0, Math.min(ui.focusIndex, out.focusables.length - 1))], -3);
  return out;
}

// Read-only footer for a game opened from the history: only paging, Back and Delete.
function readOnlyFooter(g, def, game, ui, out, home) {
  const {fonts, text, vmid} = g;
  out.hits = out.hits.filter((h) => h === home || h.action.type === 'page');
  const pagers = out.hits.filter((h) => h.action.type === 'page');
  const footY = footer(g, {...ui, message: ui.message || `${def.name} · ${game.players.length} players · read only`});
  const btn = (label, x, w, action) => {
    const r = {x, y: footY + 3, w, h: FOOT_H - 6, action};
    g.frame(r.x, r.y, r.w, r.h, 2);
    text(fonts.b16, label, r.x + r.w / 2, vmid(fonts.b16, r.y, r.h), 'center');
    out.hits.push(r);
    return r;
  };
  const del = btn('Delete', W - 8 - 110, 110, {type: 'askDelete', key: ui.view.key});
  const back = btn('Back', W - 8 - 110 - 8 - 110, 110, {type: 'closeView'});
  if (ui.confirmDelete) return drawConfirmDelete(g, ui, out);
  out.focusables = [back, ...pagers, del];
  if (ui.showFocus) g.ring(out.focusables[Math.max(0, Math.min(ui.focusIndex, out.focusables.length - 1))], 3);
  return out;
}

// "Delete this game?" (from a game opened read only, or a history row with no full game).
function drawConfirmDelete(g, ui, out) {
  out.hits = [];
  out.focusables = [];
  const {fonts, text} = g;
  const rect = g.dialog(560, 190);
  const {x: px, y: py, w: PW, h: PH} = rect;
  text(fonts.b20, 'Delete this game from the history?', px + 16, py + 12);
  text(fonts.r14, ui.confirmDelete.summary ? 'Only its final scores were saved, so it cannot be opened.' : 'This cannot be undone.', px + 16, py + 46);
  if (ui.syncOn) text(fonts.r14, 'With sync on, it is deleted on the other devices too.', px + 16, py + 70);
  const bw = Math.floor((PW - 40) / 2), ay = py + PH - 64;
  button(g, out, px + 16, ay, bw, 48, ui.confirmDelete.summary ? 'Close' : 'Keep it', '', {type: 'cancelDelete'}, {prefer: true});
  button(g, out, px + 24 + bw, ay, bw, 48, 'Delete', '', {type: 'doDelete', key: ui.confirmDelete.key}, {selected: true});
  out.hits.push({...rect, action: {type: 'none'}}, {x: 0, y: 0, w: W, h: H, action: {type: 'cancelDelete'}});
  if (ui.showFocus) g.ring(out.focusables[Math.min(ui.focusIndex < 0 ? out.preferred : ui.focusIndex, out.focusables.length - 1)], 3);
  return out;
}

// "End game?" confirmation: shows who wins if the game ends now.
function drawConfirmEnd(g, def, game, st, out) {
  out.hits = [];
  out.focusables = [];
  const {fonts, text} = g;
  const rect = g.dialog(560, 190);
  const {x: px, y: py, w: PW, h: PH} = rect;
  text(fonts.b20, `End this ${def.name} game?`, px + 16, py + 12);
  const lead = leadersOf(def, game, st);
  const who = lead.length > 2 ? `${lead.length}-way tie at ${lead[0].total}` : `${lead.map((s) => s.name).join(' & ')} ${winVerb(lead)} with ${lead[0].total}`;
  text(fonts.r16, g.fit(fonts.r16, `${who}.`, PW - 32), px + 16, py + 50);
  text(fonts.r14, 'It goes into the game history and you return to the menu.', px + 16, py + 78);
  const bw = Math.floor((PW - 40) / 2), ay = py + PH - 64;
  button(g, out, px + 16, ay, bw, 48, 'Keep playing', '', {type: 'keepPlaying'});
  button(g, out, px + 24 + bw, ay, bw, 48, 'End game', '', {type: 'confirmEnd'}, {selected: true, prefer: true});
  out.hits.push({...rect, action: {type: 'none'}}, {x: 0, y: 0, w: W, h: H, action: {type: 'keepPlaying'}});
  if (g.ui?.showFocus) g.ring(out.focusables[Math.min(g.ui.focusIndex < 0 ? out.preferred : g.ui.focusIndex, out.focusables.length - 1)], 3);
  return out;
}

function statusLine(def, game, st) {
  if (st.complete) {
    const won = leadersOf(def, game, st);
    return won.length > 2
      ? `Game over · ${won.length}-way tie at ${won[0].total}`
      : `Game over · ${won.map((s) => s.name).join(' & ')} ${winVerb(won)} with ${won[0].total}`;
  }
  if (def.type === 'rounds') {
    const way = passFor(def, game.players.length, st.round);
    const pass = way ? ` · ${way.toLowerCase()}` : '';
    const target = st.target && !pass ? ` / ${st.target}` : '';
    if (st.final) {
      const last = st.lastTurn.p === st.final.p ? '' : ` · last turn: ${game.players[st.lastTurn.p]}`;
      return `Final round: ${game.players[st.final.p]} reached ${st.target}${last}`;
    }
    if (st.reached.length && !def.play) {
      const names = st.reached.map((p) => game.players[p]);
      return `${names.length > 2 ? `${names.length} players` : names.join(' & ')} reached ${st.target}!`;
    }
    if (!st.rounds) return `${def.roundLabel} 1${st.dealer !== null ? ` · ${game.players[st.dealer]} deals` : ''}${pass}${st.target ? ` · target ${st.target}` : ''}`;
    const lead = leadersOf(def, game, st);
    const best = lead[0].total;
    const leaders = lead.map((s) => s.name);
    const deals = st.dealer !== null ? ` · ${game.players[st.dealer]} deals` : '';
    return `${def.roundLabel} ${st.round + 1}${deals}${pass} · ${def.lowWins ? 'low' : 'high'}: ${leaders.length > 2 ? `${leaders.length} tied` : leaders.join(' & ')} ${best}${target}`;
  }
  return `Round ${st.round} of ${def.categories.length} · ${game.players[st.current]} to play`;
}

// Deal order for a new game that tracks the dealer: tap players in the order they deal
// (the last one fills in). The columns are then put in that order, so the deal moves
// left to right like the seating.
function drawDealerPick(g, def, game, ui, out) {
  out.hits = [];
  out.focusables = [];
  const {fonts, text} = g;
  const n = game.players.length;
  const order = ui.dealerPick.order;
  const rect = g.dialog(Math.min(720, W - 12), 210);
  const {x: px, y: py, w: PW, h: PH} = rect;
  const seat = ui.dealerPick.mode === 'seat';
  if (def.dealer) {
    text(fonts.b20, n > 2 ? (seat ? 'Tap players in seating order' : 'Tap players in deal order') : 'Who deals first?', px + 16, py + 12);
    text(fonts.r14, n > 2 ? `${seat ? "Start with this hand's dealer" : 'First dealer first'}, or pick one and tap ${seat ? 'Done' : 'Start game'}. Columns follow this order.` : 'The deal then alternates each hand.', px + 16, py + 42);
  } else {
    // Fixed turn order (Farkle): no dealer, just who plays first, second...
    text(fonts.b20, n > 2 ? 'Tap players in turn order' : 'Who goes first?', px + 16, py + 12);
    text(fonts.r14, n > 2 ? 'First player first, or pick one and tap Start game. Columns follow this order.' : 'Columns follow this order.', px + 16, py + 42);
  }
  const bw = Math.floor((PW - 32 - (n - 1) * 8) / n);
  game.players.forEach((name, p) => {
    const k = order.indexOf(p);
    const bx = px + 16 + p * (bw + 8), by = py + 70;
    button(g, out, bx, by, bw, 60, g.fit(fonts.b20, name, bw - 12), k >= 0 ? ['1st', '2nd', '3rd', '4th'][k] : '', {type: 'pickDealer', p}, {selected: k >= 0, prefer: p === 0 && !order.length});
  });
  if (order.length) button(g, out, px + 16, py + PH - 56, 160, 42, 'Start over', '', {type: 'resetDealer'});
  // Once someone is picked, the rest can keep their order.
  const skipX = px + PW - 16 - (order.length ? 200 + 8 + 180 : 200);
  button(g, out, skipX, py + PH - 56, 200, 42, seat ? 'Cancel' : def.dealer ? "Don't track" : 'Keep as is', '', {type: 'skipDealer'});
  if (order.length) button(g, out, px + PW - 16 - 180, py + PH - 56, 180, 42, seat ? 'Done' : 'Start game', '', {type: 'doneDealer'}, {prefer: true});
  out.hits.push({...rect, action: {type: 'none'}});
  if (ui.showFocus) g.ring(out.focusables[Math.min(ui.focusIndex < 0 ? out.preferred : ui.focusIndex, out.focusables.length - 1)], 3);
  return out;
}

// Tapped a player's name in a rounds game: dealer or seating.
function drawPlayerMenu(g, game, st, ui, out) {
  out.hits = [];
  out.focusables = [];
  const {fonts, text} = g;
  const name = game.players[ui.playerMenu.p];
  const rect = g.dialog(560, 190);
  const {x: px, y: py, w: PW, h: PH} = rect;
  text(fonts.b20, g.fit(fonts.b20, name, PW - 32), px + 16, py + 12);
  const bw = Math.floor((PW - 40) / 2);
  button(g, out, px + 16, py + 50, bw, 56, `${g.fit(fonts.b20, name, bw - 60)} deals`, `this hand`, {type: 'setDealer', p: ui.playerMenu.p}, {prefer: true, disabled: st.dealer === ui.playerMenu.p});
  button(g, out, px + 24 + bw, py + 50, bw, 56, 'Seating order', 'reorder columns', {type: 'seating'});
  button(g, out, px + PW - 16 - 160, py + PH - 56, 160, 42, 'Cancel', '', {type: 'closeMenu'});
  out.hits.push({...rect, action: {type: 'none'}}, {x: 0, y: 0, w: W, h: H, action: {type: 'closeMenu'}});
  if (ui.showFocus) g.ring(out.focusables[Math.min(ui.focusIndex < 0 ? out.preferred : ui.focusIndex, out.focusables.length - 1)], 3);
  return out;
}

// ---- Overlays ----
// What the picker for the open box offers: shortcuts, keypad, sign key, counter buttons.
function pickerSpec(def, game, st, pk) {
  const who = game.players[pk.p];
  if (pk.kind === 'target') {
    const current = st.target ?? 0;
    return {title: 'Target score', sub: 'Shown on screen; play is never stopped', current, choices: [{value: 0, text: 'None'}, ...def.targetPresets.map((v) => ({value: v}))], keypad: true, signed: false};
  }
  if (def.type === 'rounds') {
    const current = st.hands[pk.r]?.[pk.p];
    const n = game.players.length;
    const sub = pk.seq ? `Player ${pk.p + 1} of ${n}${current === undefined ? '' : ` · now ${current}`}` : current === undefined ? `Enter the score for this ${def.roundLabel.toLowerCase()}` : `Now ${current}`;
    const left = pk.seq ? rowLeft(def, st, pk.r, pk.p) : null;
    // In a final round the last player still to go gets Done, not Next.
    const last = pk.p >= n - 1 || (st.lastTurn?.r === pk.r && st.lastTurn.p === pk.p);
    return {title: `${who} · ${def.roundLabel} ${pk.r + 1}`, sub: left === null ? sub : `${sub} · ${left} of ${def.rowTotal} left`, current, choices: [], quick: quickPicksFor(def, st, pk.r, pk.p), keypad: true, signed: def.minScore < 0, seq: pk.seq ? {back: pk.p > 0, next: last ? null : game.players[pk.p + 1]} : null};
  }
  return einkOf(def).pickerSpec(def, game, st, pk);
}

function drawPicker(g, def, game, st, ui, out) {
  out.hits = [];
  out.focusables = [];
  const {fonts, text, vmid, frame} = g;
  const own = einkOf(def).pickers?.[ui.picker.kind];
  if (own) {
    out.hits.push({...own(g, def, game, st, ui, out), action: {type: 'none'}}, {x: 0, y: 0, w: W, h: H, action: {type: 'cancel'}});
    if (ui.showFocus) g.ring(out.focusables[Math.min(ui.focusIndex < 0 ? out.preferred : ui.focusIndex, out.focusables.length - 1)], 3);
    return out;
  }
  const spec = pickerSpec(def, game, st, ui.picker);
  const small = !!spec.counter || !spec.keypad;
  // Rounds games: the dialog sits over the first player column, near the cells being
  // tapped, instead of mid-screen.
  const atX = def.type === 'rounds' && ui.picker.kind !== 'target' ? Math.max(6, Math.min(110, W - 640 - 6)) : undefined;
  const rect = g.dialog(640, small ? 200 : 316, atX);
  const {x: px, y: py, w: PW, h: PH} = rect;
  text(fonts.b20, spec.title, px + 16, py + 12);
  text(fonts.r14, spec.sub, px + PW - 16, py + 16, 'right');
  const ay = py + PH - 52;
  const aw = 140;
  const sublabel = (o) => (o.text ? '' : o.value === 0 ? 'scratch' : spec.row?.choice.kind === 'multiples' ? `${o.value / spec.row.choice.face}×${spec.row.choice.face}` : '');
  const face = (o) => o.text ?? String(o.value);
  if (spec.counter) {
    const bw = (PW - 40) / 2;
    button(g, out, px + 16, py + 52, bw, 64, '+1', `add ${spec.counter.per}`, {type: 'count', d: 1}, {prefer: true});
    button(g, out, px + 24 + bw, py + 52, bw, 64, '−1', 'remove one', {type: 'count', d: -1}, {disabled: !spec.current});
  } else if (!spec.keypad) {
    const opts = spec.choices;
    const bw = Math.floor((PW - 32 - (opts.length - 1) * 8) / opts.length);
    opts.forEach((o, i) =>
      button(g, out, px + 16 + i * (bw + 8), py + 52, bw, 64, face(o), sublabel(o), {type: 'choose', v: o.value}, {
        selected: o.value === spec.current,
        prefer: o.value === spec.current || (spec.current === undefined && i === 1),
      }),
    );
    if (spec.current !== undefined) button(g, out, px + 16, ay, aw, 40, 'Clear box', '', {type: 'clear'});
  } else {
    // Keypad on the left (focus order fixed: 0-11), readout and shortcuts on the right.
    const kx = px + 16, ky = py + 48, kw = 64, kh = 46, kg = 8;
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '←', '0', 'OK'].forEach((k, i) => {
      const action = k === 'OK' ? {type: 'enter'} : k === '←' ? {type: 'key', k: 'back'} : {type: 'key', k};
      button(g, out, kx + (i % 3) * (kw + kg), ky + Math.floor(i / 3) * (kh + kg), kw, kh, k, '', action, {
        selected: k === 'OK' && /\d/.test(ui.entry || ''),
        prefer: i === 0 && spec.current === undefined && !spec.choices.length,
      });
    });
    const rx = kx + 3 * kw + 2 * kg + 24;
    const rw = px + PW - 16 - rx;
    const readW = spec.signed ? rw - 72 : rw;
    frame(rx, ky, readW, 46, 2);
    if (ui.entry) text(fonts.b24, ui.entry, rx + readW - 12, vmid(fonts.b24, ky, 46), 'right');
    else text(fonts.r14, spec.choices.length ? 'type a number, or tap a common one' : 'type a score', rx + 10, vmid(fonts.r14, ky, 46));
    if (spec.signed) button(g, out, rx + readW + 8, ky, 64, 46, '+/−', '', {type: 'key', k: 'neg'}, {selected: (ui.entry || '').startsWith('-')});
    if (spec.choices.length) {
      const sy = ky + 46 + 26;
      text(fonts.r14, 'Common:', rx, sy - 20);
      const cols = Math.min(spec.choices.length, 3);
      const sw = Math.floor((rw - (cols - 1) * 8) / cols);
      spec.choices.slice(0, 6).forEach((o, i) => {
        const fixedValue = spec.row?.choice.kind === 'fixed' && o.value !== 0;
        button(g, out, rx + (i % cols) * (sw + 8), sy + Math.floor(i / cols) * (kh + kg), sw, kh, face(o), sublabel(o), {type: 'choose', v: o.value}, {
          selected: o.value === spec.current,
          prefer: o.value === spec.current || (spec.current === undefined && fixedValue),
        });
      });
    } else if (spec.quick?.length) {
      // One-tap row (Farkle): a value that saves at once, or keys that add digits.
      const qn = spec.quick.length;
      const qw = Math.floor((rw - (qn - 1) * 8) / qn);
      spec.quick.forEach((o, i) => {
        const action = o.append ? {type: 'key', k: o.append} : o.moon ? {type: 'moon', ...o.moon} : {type: 'choose', v: o.value};
        button(g, out, rx + i * (qw + 8), ky + 54, qw, kh, o.short ?? o.text, o.small ?? (o.append ? 'add' : ''), action, {selected: o.value !== undefined && o.value === spec.current});
      });
    } else if (spec.signed) text(fonts.r14, 'Minus hand? Tap +/− any time.', rx, ky + 58);
    if (spec.seq) {
      // Back-to-back entry: Next saves and moves on; the last player gets Done instead.
      const sy = spec.quick?.length ? ky + 132 : ky + 104;
      text(fonts.r14, spec.seq.next ? `Next up: ${spec.seq.next}` : `Last player in this ${def.roundLabel.toLowerCase()}`, rx, sy - 24);
      // Save keeps the number and closes, so another box can be tapped out of order.
      const sw = Math.floor((rw - 16) / 3);
      button(g, out, rx, sy, sw, 46, '◀ Back', '', {type: 'seq', dir: -1}, {disabled: !spec.seq.back});
      button(g, out, rx + sw + 8, sy, sw, 46, 'Save', '', {type: 'seq', dir: 0});
      button(g, out, rx + 2 * (sw + 8), sy, sw, 46, spec.seq.next ? 'Next ▶' : 'Done', '', {type: 'seq', dir: 1}, {selected: !spec.seq.next});
    }
    if (spec.current !== undefined && !ui.picker.kind) button(g, out, rx, ay, aw, 40, 'Clear box', '', {type: 'clear'});
  }
  if (!spec.seq) button(g, out, px + PW - 16 - aw, ay, aw, 40, 'Cancel', '', {type: 'cancel'});
  out.hits.push({...rect, action: {type: 'none'}}, {x: 0, y: 0, w: W, h: H, action: {type: 'cancel'}});
  if (ui.showFocus && out.focusables.length)
    g.ring(out.focusables[Math.min(ui.focusIndex < 0 ? out.preferred : ui.focusIndex, out.focusables.length - 1)], 3);
  return out;
}
