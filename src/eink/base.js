// E-ink drawing basics shared by every screen: the screen size and device profile, a small
// bitmap-font painter, buttons and headers. Pure drawing on a 2D context.
import {drawText, measureText} from '../../vendor/epaper-playground/src/bdf.js';
import {winnersOf} from '../engine.js';
import {gameStandings} from '../session.js';
import {PROFILES} from '../profiles.js';

// Logical screen size and device profile; see profiles.js. setProfile() switches both.
export let W = 800;
export let H = 480;
export let P = PROFILES.e1001;
export function setProfile(profile) {
  P = profile;
  W = profile.W;
  H = profile.H;
}
export const HEAD_H = 30;
export const NAMES_H = 30;
export const TOTAL_H = 28;
export const FOOT_H = 30;

export function painter(ctx, fonts) {
  const box = (x, y, w, h) => ctx.fillRect(x, y, w, h);
  const frame = (x, y, w, h, t = 1) => {
    box(x, y, w, t);
    box(x, y + h - t, w, t);
    box(x, y, t, h);
    box(x + w - t, y, t, h);
  };
  // On a 2x profile, fonts that have a native double-size version (font.hi) are drawn
  // at panel resolution; the rest are pixel-doubled by the context transform.
  const hi = (font) => (P.scale === 2 && font.hi ? font.hi : null);
  const measure = (font, s) => (hi(font) ? measureText(font.hi, s) / 2 : measureText(font, s));
  const text = (font, s, x, y, align = 'left', white = false) => {
    const w = measure(font, s);
    const dx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
    if (white) ctx.fillStyle = '#fff';
    if (hi(font)) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      drawText(ctx, font.hi, s, Math.round(dx * 2), Math.round(y * 2));
      ctx.restore();
    } else drawText(ctx, font, s, Math.round(dx), Math.round(y));
    if (white) ctx.fillStyle = '#000';
    return w;
  };
  const vmid = (font, y, h) => y + Math.floor((h - font.height) / 2);
  const fit = (font, s, max) => {
    if (measure(font, s) <= max) return s;
    while (s.length > 1 && measure(font, s + '…') > max) s = s.slice(0, -1);
    return s + '…';
  };
  const dotted = (y) => {
    for (let x = 0; x < W; x += 2) box(x, y, 1, 1);
  };
  const ring = (r, inset) => frame(r.x - inset - 1, r.y - inset - 1, r.w + 2 * inset + 2, r.h + 2 * inset + 2, 3);
  const dialog = (PW, PH, atX) => {
    const px = atX ?? (W - PW) / 2;
    const py = Math.max(36, Math.floor((H - PH) / 2));
    box(px + 6, py + 6, PW, PH);
    ctx.fillStyle = '#fff';
    box(px, py, PW, PH);
    ctx.fillStyle = '#000';
    frame(px, py, PW, PH, 3);
    return {x: px, y: py, w: PW, h: PH};
  };
  const white = (x, y, w, h) => {
    ctx.fillStyle = '#fff';
    box(x, y, w, h);
    ctx.fillStyle = '#000';
  };
  return {fonts, box, white, frame, text, vmid, fit, dotted, ring, dialog, measure};
}

// The sides ahead on points, or the winners once it's over (one entry for partners), as
// gameStandings gives them.
export const leadersOf = (def, game, st) => gameStandings(game, {totals: st.totals, winners: st.complete ? st.winners : winnersOf(def, st.totals)}).filter((s) => s.won);
export const winVerb = (list) => (list.length > 1 ? 'tie' : list[0].ps.length > 1 ? 'win' : 'wins');

export function button(g, out, x, y, w, h, label, small, action, {selected = false, disabled = false, prefer = false, font} = {}) {
  const {fonts, box, text, vmid} = g;
  if (disabled) {
    for (let i = 0; i < w; i += 4) box(x + i, y, 2, 1), box(x + i, y + h - 1, 2, 1);
    for (let i = 0; i < h; i += 4) box(x, y + i, 1, 2), box(x + w - 1, y + i, 1, 2);
  } else if (selected) box(x, y, w, h);
  else g.frame(x, y, w, h, 2);
  const f = font ?? (h >= 46 ? fonts.b24 : fonts.b20);
  const ly = small ? vmid(f, y, h) - 6 : vmid(f, y, h);
  text(f, label, x + w / 2, ly, 'center', selected);
  if (small) text(fonts.r12, small, x + w / 2, ly + f.height - 1, 'center', selected);
  if (disabled) return;
  const t = {x, y, w, h, action};
  if (prefer) out.preferred = out.focusables.length;
  out.hits.push(t);
  out.focusables.push(t);
}

export function playerHeader(g, game, st, labelW, colW, marked, dealer = null) {
  const {fonts, box, text, vmid} = g;
  for (let p = 0; p < game.players.length; p++) {
    const x = labelW + p * colW;
    const cur = p === st.current;
    if (cur) box(x, HEAD_H, colW, NAMES_H);
    const deals = p === dealer;
    const label = g.fit(fonts.b20, (marked.includes(p) ? '* ' : '') + game.players[p], colW - (deals ? 56 : 10));
    text(fonts.b20, label, x + colW / 2 + (deals ? 12 : 0), vmid(fonts.b20, HEAD_H, NAMES_H), 'center', cur);
    if (deals) dealerBadge(g, x + 6, HEAD_H + Math.floor((NAMES_H - 20) / 2), 20);
  }
  box(0, HEAD_H + NAMES_H - 1, W, 2);
}

// The same for games with partners: one column per side, each partner's name tappable.
export function sidesHeading(g, game, st, out, labelW, colW) {
  const {fonts, box, text, vmid} = g;
  const dealer = st.complete ? null : st.dealer;
  st.sides.forEach(({ps}, i) => {
    const w = Math.floor(colW / ps.length);
    ps.forEach((p, k) => {
      const x = labelW + i * colW + k * w, deals = p === dealer;
      const label = g.fit(fonts.b20, (st.winners.includes(p) ? '* ' : '') + game.players[p], w - (deals ? 56 : 10));
      text(fonts.b20, label, x + w / 2 + (deals ? 12 : 0), vmid(fonts.b20, HEAD_H, NAMES_H), 'center');
      if (deals) dealerBadge(g, x + (k ? 14 : 6), HEAD_H + Math.floor((NAMES_H - 20) / 2), 20);
      if (k) text(fonts.b20, '&', x, vmid(fonts.b20, HEAD_H, NAMES_H), 'center');
      if (!st.complete) out.hits.push({x, y: HEAD_H, w, h: NAMES_H, action: {type: 'playerMenu', p}});
    });
  });
  box(0, HEAD_H + NAMES_H - 1, W, 2);
}

// The dealer mark: a small reversed "D".
export function dealerBadge(g, x, y, s) {
  g.box(x, y, s, s);
  const f = s >= 20 ? g.fonts.b16 : g.fonts.r12;
  g.text(f, 'D', x + s / 2, g.vmid(f, y, s), 'center', true);
}
