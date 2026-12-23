// The shared sheet for rounds games (Rummy, Farkle, Hearts): one row per hand or turn.
import {header, num, esc} from './parts.js';

export function roundsSheet({def, st, G, pk: open, entry}) {
  const pk = open?.kind === 'hand' ? open : null;
  const n = G.players.length;
  const last = st.complete ? st.rounds - 1 : Math.max(st.round, st.rounds - 1);
  let body = '';
  for (let r = 0; r <= last; r++) {
    const row = st.hands[r] ?? [];
    const open = !st.complete && r === st.round;
    const dealer = st.dealerOf(r);
    let cells = '';
    for (let p = 0; p < n; p++) {
      const v = row[p];
      const editing = pk && pk.p === p && pk.r === r;
      const shown = editing && entry ? (entry.startsWith('-') ? `−${entry.slice(1)}` : entry) : v === undefined ? (open ? '–' : '') : num(v);
      const run = r < st.rounds && v !== undefined ? num(st.running[r][p]) : '';
      cells += `<td><button class="cell ${v === undefined && !editing ? 'empty' : ''} ${editing ? 'editing' : ''}" data-act="hand" data-p="${p}" data-r="${r}">
        <span class="hv"><span class="hand">${shown}</span><span class="run">${run}</span></span>${dealer === p ? '<span class="dealer">D</span>' : ''}</button></td>`;
    }
    body += `<tr class="${open ? 'open' : ''}"><th class="lab">${r + 1}</th>${cells}</tr>`;
  }
  const foot = G.players
    .map((_, p) => {
      const t = st.totals[p];
      // Farkle: not on the board until one turn banks entryMin (display only).
      const note = st.onBoard && !st.onBoard[p] ? `not on the board (${num(def.entryMin)})` : st.target ? (t >= st.target ? (def.lowWins ? `reached ${st.target}` : 'reached target') : def.lowWins ? `${st.target - t} below ${st.target}` : `${st.target - t} to go`) : '';
      return `<td class="${st.winners.includes(p) ? 'won-col' : ''}"><div class="cell">${num(t)}<small>${note}</small></div></td>`;
    })
    .join('');
  return `<table class="sheet rounds"><thead><tr><th class="lab">${esc(def.roundLabel)}</th>${header(G, st, {menu: true, dealer: st.complete ? null : st.dealer})}</tr></thead>
    <tbody>${body}</tbody><tfoot><tr><th class="lab">Total</th>${foot}</tr></tfoot></table>`;
}
