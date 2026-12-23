// Building blocks for the iPad screens: escaping, icons, the keypad, column headers.
// Pure functions that return HTML strings; no state, no DOM.

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
export const num = (v) => (v < 0 ? `−${-v}` : String(v)); // true minus sign
export const pc = (i) => `var(--p${i % 4})`;

export function joinNames(names) {
  return names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

// ---- Icons ----
export const I = {
  undo: '<svg class="i" viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
  back: '<svg class="i" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>',
  next: '<svg class="i" viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>',
  share: '<svg class="i" viewBox="0 0 24 24"><path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2"/></svg>',
  x: '<svg class="i" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  check: '<svg class="i" viewBox="0 0 24 24" style="stroke-width:3"><path d="M20 6 9 17l-5-5"/></svg>',
  del: '<svg class="i" viewBox="0 0 24 24" style="width:28px;height:28px"><path d="M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1Z"/><path d="m17 9-6 6M11 9l6 6"/></svg>',
  palette: '<svg class="i" viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.9 1.4-1.9l-.3-.9c-.4-1.1.4-2.2 1.6-2.2H17a4 4 0 0 0 4-4c0-5-4-9-9-9Z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10.5" cy="7" r="1.2"/><circle cx="15.5" cy="7.5" r="1.2"/></svg>',
  flag: '<svg class="i" viewBox="0 0 24 24"><path d="M4 22V4M4 4h13l-2 4 2 4H4"/></svg>',
  trophy: '<svg class="i" viewBox="0 0 24 24"><path d="M8 4h8v6a4 4 0 0 1-8 0V4ZM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 14v4M8 20h8"/></svg>',
};
// A die's pip, for the game pictures on the menu.
export const pip = (cx, cy) => `<circle cx="${cx}" cy="${cy}" r="3.6" fill="currentColor"/>`;

// ---- Entry panel ----
export function keypad(neg) {
  const k = (v, label = v) => `<button data-act="key" data-k="${v}">${label}</button>`;
  return `<div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => k(d)).join('')}${neg ? k('neg', '±') : '<span></span>'}${k(0)}${k('back', I.del)}</div>`;
}
// The number being typed (e), or a placeholder.
export function display(e, placeholder) {
  const shown = e ? (e.startsWith('-') ? `−${e.slice(1) || ''}` : e) : placeholder;
  return `<div class="disp ${e ? '' : 'ph0'}">${esc(shown)}</div>`;
}
// The panel's heading: a player, what is being entered, and the close button.
export const closeButton = `<button class="x" data-act="close" aria-label="Close">${I.x}</button>`;
export const panelHead = (game, p, what) =>
  `<div class="ph"><div class="grow"><h3 style="color:${pc(p)}">${esc(game.players[p])}</h3><div class="what">${what}</div></div>${closeButton}</div>`;

// ---- Score sheet ----
// One column heading per player. G is the game shown (the current one, or one from the history).
export function header(G, st, opts = {}) {
  return G.players
    .map((n, p) => {
      const turn = st.current === p ? 'Turn' : '';
      const d = opts.dealer === p ? '<span class="dealer">D</span>' : '';
      const cls = st.winners.includes(p) ? 'won-col' : st.current === p ? 'cur' : '';
      return `<th class="${cls}"><button class="pname" style="--pc:${pc(p)}" data-act="${opts.menu ? 'pmenu' : 'none'}" data-p="${p}"><span class="turn">${turn}</span><span class="nm">${esc(n)}${d}</span></button></th>`;
    })
    .join('');
}
// One column heading per side, for games with partners: each partner's name is a button.
export function sidesHeader(G, st) {
  const dealer = st.complete ? null : st.dealer;
  return st.sides
    .map(({ps}) => `<th class="${st.winners.includes(ps[0]) ? 'won-col' : ''}"><div class="side">${ps
      .map((p) => `<button class="pname" style="--pc:${pc(p)}" data-act="pmenu" data-p="${p}"><span class="nm">${esc(G.players[p])}${dealer === p ? '<span class="dealer">D</span>' : ''}</span></button>`)
      .join('')}</div></th>`)
    .join('');
}
