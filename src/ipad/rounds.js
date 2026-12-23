// The shared sheet for rounds games (Rummy, Farkle, Hearts): one row per hand or turn.
import {header, sidesHeader, num, esc} from './parts.js';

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

// The sheet for games with partners whose hands are summed up in a few notes (Canasta,
// Pinochle): one column per side, one cell per side and hand.
//   act                 what tapping a cell does (data-act; it gets data-r and data-s)
//   on(r, id)           is this the cell being entered?
//   cell(r, id)         {notes: [...], score (undefined = not scored yet)}
//   foot(id, ps, total) more notes under the side's total
export function sidedSheet({def, st, G}, {act, on, cell, foot}) {
  const last = st.complete ? st.rounds - 1 : Math.max(st.round, st.rounds - 1);
  let body = '';
  for (let r = 0; r <= last; r++) {
    const d = st.dealerOf(r);
    const cells = st.sides
      .map(({id, ps}) => {
        const {notes, score} = cell(r, id);
        return `<td><button class="tallycell ${on(r, id) ? 'editing' : ''}" data-act="${act}" data-r="${r}" data-s="${id}"><span class="made">${notes.map((x) => `<span>${esc(x)}</span>`).join('')}</span>
          <span class="res"><span class="hv"><span class="hand">${score === undefined ? '–' : num(score)}</span><span class="run">${score === undefined ? '' : num(st.running[r][ps[0]])}</span></span></span></button></td>`;
      })
      .join('');
    body += `<tr class="${!st.complete && r === st.round ? 'open' : ''}"><th class="lab">${r + 1}${d === null ? '' : `<small>${esc(G.players[d])} dealt</small>`}</th>${cells}</tr>`;
  }
  const totals = st.sides
    .map(({id, ps}) => {
      const t = st.totals[ps[0]];
      const goal = st.target ? (t >= st.target ? 'reached target' : `${st.target - t} to go`) : '';
      return `<td class="${st.winners.includes(ps[0]) ? 'won-col' : ''}"><div class="cell">${num(t)}<small>${[goal, ...foot(id, ps, t)].filter(Boolean).join(' · ')}</small></div></td>`;
    })
    .join('');
  return `<table class="sheet rounds sided tallies ${st.sides.length > 2 ? 'solo' : ''}"><thead><tr><th class="lab">${esc(def.roundLabel)}</th>${sidesHeader(G, st)}</tr></thead>
    <tbody>${body}</tbody><tfoot><tr><th class="lab">Total</th>${totals}</tr></tfoot></table>`;
}
