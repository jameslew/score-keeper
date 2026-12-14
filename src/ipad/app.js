// Score Keeper for iPad: an installable web app (home-screen, full screen, offline).
// Same engine and the same product decisions as the e-ink prototype, with a touch UI
// that can use color, scrolling and real typography. The software never enforces game
// rules: it provides the slots and does the math.
import {GAMES, maxDigits, choicesFor, newGame, apply, undo, deriveState, thresholdProgress} from '../engine.js';
import {defOf, isValidGame, rowGame, deleteGame, forgetGames, historyRow, putHistory, syncHistory, nameSuggestions, reorderPlayers, describeEvent, exportHistory, importHistory} from '../session.js';
import {localChanges, applyRemote, normalizeServer} from '../sync.js';

const STORE = 'scoreKeeper.v2'; // same shape as the e-ink save: {v:2, game, prevGame, settings, history}
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]);
const num = (v) => (v < 0 ? `−${-v}` : String(v)); // true minus sign
const pc = (i) => `var(--p${i % 4})`;

// ---- Persistent state ----
let saved = null;
try {
  saved = JSON.parse(localStorage.getItem(STORE));
} catch {}
let game = isValidGame(saved?.game) ? saved.game : null;
let prevGame = isValidGame(saved?.prevGame) ? saved.prevGame : null;
let history = Array.isArray(saved?.history) ? saved.history : [];
const settings = {awake: true, players: null, ...saved?.settings};
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({v: 2, game, prevGame, settings, history}));
  } catch {}
}
// Ask the browser not to evict our storage (home-screen apps are already exempt on iPadOS).
navigator.storage?.persist?.().catch(() => {});

// ---- UI state ----
const ui = {
  screen: 'home', // 'home' | 'setup' | 'game' | 'view' (a history game, read only)
  view: null, // the history row being viewed (has .game)
  panel: null, // entry panel: {kind:'cat', p, id} | {kind:'hand', p, r, seq} | {kind:'target'}
  entry: '', // digits typed on the keypad
  dialog: null, // {kind:'dealer', order, mode} | {kind:'pmenu', p} | {kind:'end'} | {kind:'sync'}
  setup: null, // {id, last, count, names}
  scrollOpen: false, // scroll the open Rummy hand into view after the next render
};

// ---- Icons ----
const I = {
  undo: '<svg class="i" viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
  back: '<svg class="i" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>',
  next: '<svg class="i" viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>',
  x: '<svg class="i" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  check: '<svg class="i" viewBox="0 0 24 24" style="stroke-width:3"><path d="M20 6 9 17l-5-5"/></svg>',
  del: '<svg class="i" viewBox="0 0 24 24" style="width:28px;height:28px"><path d="M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1Z"/><path d="m17 9-6 6M11 9l6 6"/></svg>',
  flag: '<svg class="i" viewBox="0 0 24 24"><path d="M4 22V4M4 4h13l-2 4 2 4H4"/></svg>',
};
const pip = (cx, cy) => `<circle cx="${cx}" cy="${cy}" r="3.6" fill="currentColor"/>`;
const ART = {
  yahtzee: `<svg viewBox="0 0 96 72" aria-hidden="true">
    <g transform="rotate(-10 30 38)"><rect x="8" y="16" width="44" height="44" rx="9" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>
    <g color="var(--ink)">${pip(19, 27)}${pip(41, 27)}${pip(30, 38)}${pip(19, 49)}${pip(41, 49)}</g></g>
    <g transform="rotate(12 68 34)"><rect x="46" y="10" width="44" height="44" rx="9" fill="var(--accent)" stroke="var(--accent)" stroke-width="2.5"/>
    <g color="var(--accent-ink)">${pip(57, 21)}${pip(79, 21)}${pip(57, 32)}${pip(79, 32)}${pip(57, 43)}${pip(79, 43)}</g></g></svg>`,
  rummy: `<svg viewBox="0 0 96 72" aria-hidden="true">
    <g transform="rotate(-16 48 66)"><rect x="26" y="6" width="38" height="54" rx="6" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/></g>
    <g transform="rotate(0 48 66)"><rect x="29" y="6" width="38" height="54" rx="6" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>
      <text x="35" y="24" font-family="Fraunces, Georgia, serif" font-weight="700" font-size="15" fill="var(--ink)">7</text></g>
    <g transform="rotate(16 48 66)"><rect x="32" y="6" width="38" height="54" rx="6" fill="var(--accent)" stroke="var(--accent)" stroke-width="2.5"/>
      <text x="38" y="24" font-family="Fraunces, Georgia, serif" font-weight="700" font-size="15" fill="var(--accent-ink)">A</text>
      <path d="M51 34c-4 5-8 7-8 11a4 4 0 0 0 7 2l-1 5h4l-1-5a4 4 0 0 0 7-2c0-4-4-6-8-11Z" fill="var(--accent-ink)"/></g></svg>`,
  // Three dice showing the scoring faces: 1, 5, 1.
  farkle: `<svg viewBox="0 0 96 72" aria-hidden="true">
    <g transform="rotate(-8 22 46)"><rect x="4" y="30" width="34" height="34" rx="7" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>
    <g color="var(--ink)">${pip(21, 47)}</g></g>
    <g transform="rotate(6 48 26)"><rect x="31" y="8" width="34" height="34" rx="7" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>
    <g color="var(--ink)">${pip(40, 17)}${pip(56, 17)}${pip(48, 25)}${pip(40, 33)}${pip(56, 33)}</g></g>
    <g transform="rotate(14 74 46)"><rect x="57" y="30" width="34" height="34" rx="7" fill="var(--accent)" stroke="var(--accent)" stroke-width="2.5"/>
    <g color="var(--accent-ink)">${pip(74, 47)}</g></g></svg>`,
};

// ---- Helpers ----
function describeDate(ms, short = false) {
  if (!ms) return '';
  const d = new Date(ms);
  const day = d.toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  if (short) return day;
  return `${day}, ${d.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'})}`;
}
function joinNames(names) {
  return names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
function fresh(id, players) {
  const now = Date.now();
  return {...newGame(GAMES[id], players.slice(0, GAMES[id].maxPlayers)), startedAt: now, updatedAt: now};
}
let toastTimer = 0;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
function commit(event) {
  try {
    const before = game;
    game = apply(defOf(game), game, event);
    if (game !== before) game = {...game, updatedAt: Date.now()};
    return game !== before;
  } catch (err) {
    toast(err.message);
    return false;
  }
}

// ---- Rendering ----
function render() {
  const h = syncHistory(history, game);
  if (h !== history) history = h;
  if (history !== syncedRef) scheduleSync();
  if (ui.screen === 'game' && !game) ui.screen = 'home';
  if (ui.screen === 'view' && !ui.view) ui.screen = 'home';
  const main = document.querySelector('main');
  const keep = main && main.dataset.screen === ui.screen ? main.scrollTop : null;
  $('app').innerHTML = ui.screen === 'game' || ui.screen === 'view' ? gameView() : ui.screen === 'setup' ? setupView() : homeView();
  const m = document.querySelector('main');
  if (keep !== null) m.scrollTop = keep;
  if (ui.screen === 'home' && ui.homeScroll != null) {
    m.scrollTop = ui.homeScroll; // back from viewing a history game
    ui.homeScroll = null;
  }
  if (ui.screen === 'setup') fillSuggestions();
  renderPanel();
  renderDialog();
  document.body.classList.toggle('docked', !!ui.panel);
  if (ui.scrollOpen || ui.panel?.kind === 'hand' || ui.panel?.kind === 'cat') {
    const el = ui.panel ? m.querySelector('.editing') : m.querySelector('tr.open') ?? m.querySelector('tbody tr:last-child');
    el?.scrollIntoView({block: 'nearest', behavior: ui.scrollOpen === 'instant' ? 'auto' : 'smooth'});
    ui.scrollOpen = false;
  }
  save();
}

function homeView() {
  const awakeOk = 'wakeLock' in navigator;
  let recent = '';
  if (game) {
    const def = defOf(game);
    const st = deriveState(def, game);
    const status = st.complete
      ? 'Finished'
      : def.type === 'rounds'
        ? `${def.roundLabel} ${st.round + 1}${st.target ? `, playing to ${st.target}` : ''}`
        : `Round ${st.round} of ${def.categories.length}, ${game.players[st.current]}'s turn`;
    recent = `<section><h2>${st.complete ? 'Last game' : 'Game in progress'}</h2><div class="recent">
      <div><div class="what">${esc(def.name)}</div><div class="when">${esc(status)} · ${esc(describeDate(game.updatedAt || game.startedAt))}</div></div>
      <button class="btn primary big" data-act="resume">${st.complete ? 'View' : 'Resume'}</button>
      <div class="standings">${game.players.map((n, p) => `<div class="${st.winners.includes(p) ? 'won' : ''}"><span class="n">${esc(n)}</span><span class="s">${num(st.totals[p])}</span></div>`).join('')}</div>
    </div></section>`;
  }
  const rows = history
    .map((r) => {
      const def = GAMES[r.gameId];
      const ps = r.players.map((n, p) => (r.winners.includes(p) ? `<span><b>${esc(n)} ${num(r.totals[p])}</b></span>` : `<span>${esc(n)} ${num(r.totals[p])}</span>`)).join('');
      // A row with its full game opens it read only; an older summary-only row offers delete.
      const open = ` class="${r.game ? 'has-game' : 'summary'}" data-act="${r.game ? 'viewGame' : 'deleteAsk'}" data-key="${esc(r.key)}"`;
      return `<tr${open}><td class="date">${esc(describeDate(r.endedAt, true))}</td><td class="game">${esc(def?.name ?? r.gameId)}</td><td><div class="ps">${ps}${r.finished ? '' : '<span class="note">not finished</span>'}</div></td><td class="go">${r.game ? I.next : ''}</td></tr>`;
    })
    .join('');
  return `<header class="top"><h1>Score Keeper</h1><span class="grow"></span>
      <label class="toggle"><input type="checkbox" data-act="awake" ${settings.awake ? 'checked' : ''} ${awakeOk ? '' : 'disabled'}> ${awakeOk ? 'Keep screen on' : 'Keep screen on (not available in this browser)'}</label></header>
    <main data-screen="home"><div class="home">
      ${recent}
      <section><h2>New game</h2><div class="starts">
        <button class="start" data-act="start" data-id="yahtzee">${ART.yahtzee}<div><b>Yahtzee</b><span>13 boxes each, bonuses added for you</span></div></button>
        <button class="start" data-act="start" data-id="rummy">${ART.rummy}<div><b>Rummy</b><span>Hand by hand, running totals, dealer and target</span></div></button>
        <button class="start" data-act="start" data-id="farkle">${ART.farkle}<div><b>Farkle</b><span>Turn by turn, one-tap Farkle, playing to 10,000</span></div></button>
      </div></section>
      <section><div class="sechead"><h2>History</h2>
        <button class="btn sync ${sync.server ? (sync.lastError ? 'bad' : 'ok') : ''}" data-act="syncOpen">${esc(syncLabel())}</button><button class="btn" data-act="import">Import</button><button class="btn" data-act="export" ${history.length ? '' : 'disabled'}>Export</button></div>
        <input type="file" id="importFile" accept=".json,application/json" hidden>
        ${rows ? `<table class="hist"><thead><tr><th>Date</th><th>Game</th><th>Players and scores (winner highlighted)</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="empty">Finished games will be listed here.</div>'}</section>
    </div></main>
    ${prevGame ? `<footer class="bar"><span class="grow"></span><button class="btn" data-act="undo">${I.undo} Bring back previous game</button></footer>` : ''}`;
}

function setupView() {
  const s = ui.setup;
  const def = GAMES[s.id];
  const counts = Array.from({length: def.maxPlayers - def.minPlayers + 1}, (_, k) => k + def.minPlayers);
  const names = Array.from({length: s.count}, (_, i) => `<div class="name"><i style="background:${pc(i)}">${i + 1}</i>
      <input data-i="${i}" value="${esc(s.names[i])}" placeholder="Player ${i + 1}" maxlength="16" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="${i + 1 < s.count ? 'next' : 'go'}">
      <div class="sugg" id="sugg${i}"></div></div>`).join('');
  return `<header class="top"><button class="btn quiet" data-act="home">${I.back} Menu</button><h1>New ${esc(def.name)} game</h1></header>
    <main data-screen="setup"><div class="setup">
      ${s.last ? `<button class="same" data-act="setupSame"><b>Same players as last game</b><span>${esc(joinNames(s.last))}</span></button><div class="or">or choose players</div>` : ''}
      <div class="counts"><span class="lbl">Players</span>${counts.map((n) => `<button class="chip ${n === s.count ? 'on' : ''}" data-act="count" data-n="${n}">${n}</button>`).join('')}</div>
      <div class="names">${names}</div>
    </div></main>
    <footer class="bar"><span class="grow"></span><button class="btn primary big" data-act="setupStart">Start ${esc(def.name)}</button></footer>`;
}
// Suggestion chips under the name field being typed in (only that one).
function fillSuggestions() {
  const s = ui.setup;
  document.querySelectorAll('.sugg').forEach((el) => (el.innerHTML = ''));
  const i = s.focus;
  if (i === undefined || i >= s.count) return;
  const lineup = s.names.slice(0, s.count).filter((_, k) => k !== i && s.names[k].trim());
  const list = nameSuggestions({history, games: [game, prevGame], lineup, typed: s.names[i], now: Date.now()})
    .filter((n) => n !== s.names[i].trim())
    .slice(0, 8);
  const el = $(`sugg${i}`);
  if (el) el.innerHTML = list.map((n) => `<button class="chip" data-act="pickName" data-i="${i}" data-name="${esc(n)}">${esc(n)}</button>`).join('');
}

function gameView() {
  const G = ui.view?.game ?? game; // a history game being viewed, or the current one
  const def = defOf(G);
  const st = deriveState(def, G);
  const rounds = def.type === 'rounds';
  const status = st.complete
    ? 'Final scores'
    : rounds
      ? st.final
        ? `Final round: ${G.players[st.final.p]} reached ${num(st.target)}${st.lastTurn.p === st.final.p ? '' : ` · last turn: ${G.players[st.lastTurn.p]}`}`
        : `${def.roundLabel} ${st.round + 1}${st.dealer !== null ? ` · ${G.players[st.dealer]} deals` : ''}`
      : `Round ${st.round} of ${def.categories.length}`;
  const target = rounds ? `<button class="chip target" data-act="target">${I.flag} ${st.target ? `Target ${st.target}` : 'No target'}</button>` : '';
  let over = '';
  if (st.complete) {
    const best = st.totals[st.winners[0]];
    const who = st.winners.map((p) => G.players[p]);
    const line = who.length === 1 ? `${who[0]} wins with ${num(best)}` : `${joinNames(who)} tie at ${num(best)}`;
    const why = st.ended ? 'Game ended.' : st.final ? 'Final round played.' : `Reached the ${st.target} target.`;
    over = `<div class="over"><h2>${esc(line)}</h2><span class="grow"></span><span class="sub">${why}${ui.view ? '' : ' Undo reopens it.'}</span></div>`;
  }
  if (ui.view) {
    // A finished game from the history: the same sheet, read only.
    const when = describeDate(ui.view.endedAt);
    return `<header class="top"><button class="btn quiet" data-act="viewBack">${I.back} History</button>
        <div><h1>${esc(def.name)}</h1><div class="sub">${esc(ui.view.finished ? `Played ${when}` : `Not finished · ${when}`)}</div></div><span class="grow"></span>
        ${rounds && st.target ? `<span class="chip target static">${I.flag} Target ${st.target}</span>` : ''}</header>
      <main data-screen="view" class="readonly">${over}${rounds ? roundsSheet(def, st) : yahtzeeSheet(def, st)}</main>
      <footer class="bar"><button class="btn danger" data-act="deleteAsk" data-key="${esc(ui.view.key)}">Delete game</button><span class="sub">From the history. Read only.</span><span class="grow"></span><button class="btn" data-act="viewBack">Back to history</button></footer>`;
  }
  return `<header class="top"><button class="btn quiet" data-act="home">${I.back} Menu</button>
      <div><h1>${esc(def.name)}</h1><div class="sub">${esc(status)}</div></div><span class="grow"></span>${target}</header>
    <main data-screen="game">${over}${rounds ? roundsSheet(def, st) : yahtzeeSheet(def, st)}</main>
    <footer class="bar"><button class="btn" data-act="undo" ${G.events.length || prevGame ? '' : 'disabled'}>${I.undo} Undo</button><span class="grow"></span>
      ${st.complete ? '<button class="btn" data-act="home">Menu</button><button class="btn primary" data-act="newGame">New game</button>' : '<button class="btn" data-act="end">End game</button>'}</footer>`;
}

function header(st, opts = {}) {
  const G = ui.view?.game ?? game; // a history game being viewed, or the current one
  return G.players
    .map((n, p) => {
      const turn = st.current === p ? 'Turn' : '';
      const d = opts.dealer === p ? '<span class="dealer">D</span>' : '';
      const cls = st.winners.includes(p) ? 'won-col' : st.current === p ? 'cur' : '';
      return `<th class="${cls}"><button class="pname" style="--pc:${pc(p)}" data-act="${opts.menu ? 'pmenu' : 'none'}" data-p="${p}"><span class="turn">${turn}</span><span class="nm">${esc(n)}${d}</span></button></th>`;
    })
    .join('');
}

function yahtzeeSheet(def, st) {
  const G = ui.view?.game ?? game; // a history game being viewed, or the current one
  const pk = ui.panel?.kind === 'cat' ? ui.panel : null;
  const n = G.players.length;
  const colCls = (p) => (st.winners.includes(p) ? 'won-col' : st.current === p ? 'cur' : '');
  const body = def.sheet
    .map((id) => {
      const cat = def.categories.find((c) => c.id === id);
      const ctr = def.counters.find((c) => c.id === id);
      const der = def.derived.find((c) => c.id === id);
      const item = cat ?? ctr ?? der;
      const lab = `<th class="lab"><b>${esc(item.label)}</b>${item.hint ? `<small>${esc(item.hint)}</small>` : ''}</th>`;
      const gap = id === 'upperBonus' || id === 'yahtzeeBonus' ? 'gap' : '';
      let cells = '';
      for (let p = 0; p < n; p++) {
        if (cat) {
          const v = st.scores[p][id];
          const editing = pk && pk.p === p && pk.id === id;
          const shown = editing && ui.entry ? ui.entry : v === undefined ? '' : num(v);
          cells += `<td class="${colCls(p)}"><button class="cell ${v === undefined && !editing ? 'empty' : v === 0 ? 'zero' : ''} ${editing ? 'editing' : ''}" data-act="cell" data-p="${p}" data-id="${id}">${shown}</button></td>`;
        } else if (ctr) {
          const count = st.counters[p][id];
          const boxes = Array.from({length: ctr.max}, (_, i) => `<button class="box ${i < count ? 'on' : ''}" data-act="box" data-p="${p}" data-id="${id}" data-i="${i}" aria-label="${ctr.label} ${i + 1}">${i < count ? I.check : ''}</button>`).join('');
          cells += `<td class="${colCls(p)}"><div class="boxes">${boxes}</div></td>`;
        } else {
          const v = st.derived[p][id];
          let note = '';
          if (id === 'upperTotal') {
            const prog = thresholdProgress(def, st.scores[p], 'upperBonus');
            if (prog && !prog.reached && prog.possible && v > 0) note = `<small>${prog.need} to bonus</small>`;
          }
          cells += `<td class="${colCls(p)}"><div class="cell ${v === 0 ? 'nil' : ''}">${num(v)}${note}</div></td>`;
        }
      }
      const cls = [der ? 'sum' : '', id === def.totalId ? 'grand' : '', gap].join(' ');
      return `<tr class="${cls}">${lab}${cells}</tr>`;
    })
    .join('');
  return `<table class="sheet"><thead><tr><th class="lab"></th>${header(st)}</tr></thead><tbody>${body}</tbody></table>`;
}

function roundsSheet(def, st) {
  const G = ui.view?.game ?? game; // a history game being viewed, or the current one
  const pk = ui.panel?.kind === 'hand' ? ui.panel : null;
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
      const shown = editing && ui.entry ? (ui.entry.startsWith('-') ? `−${ui.entry.slice(1)}` : ui.entry) : v === undefined ? (open ? '–' : '') : num(v);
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
      const note = st.onBoard && !st.onBoard[p] ? `not on the board (${num(def.entryMin)})` : st.target ? (t >= st.target ? 'reached target' : `${st.target - t} to go`) : '';
      return `<td class="${st.winners.includes(p) ? 'won-col' : ''}"><div class="cell">${num(t)}<small>${note}</small></div></td>`;
    })
    .join('');
  return `<table class="sheet rounds"><thead><tr><th class="lab">${esc(def.roundLabel)}</th>${header(st, {menu: true, dealer: st.complete ? null : st.dealer})}</tr></thead>
    <tbody>${body}</tbody><tfoot><tr><th class="lab">Total</th>${foot}</tr></tfoot></table>`;
}

// ---- Entry panel ----
function keypad(neg) {
  const k = (v, label = v) => `<button data-act="key" data-k="${v}">${label}</button>`;
  return `<div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => k(d)).join('')}${neg ? k('neg', '±') : '<span></span>'}${k(0)}${k('back', I.del)}</div>`;
}
function display(placeholder) {
  const e = ui.entry;
  const shown = e ? (e.startsWith('-') ? `−${e.slice(1) || ''}` : e) : placeholder;
  return `<div class="disp ${e ? '' : 'ph0'}">${esc(shown)}</div>`;
}
function renderPanel() {
  const el = $('panel');
  const pk = ui.panel;
  if (!pk || ui.screen !== 'game') {
    el.hidden = true;
    el.innerHTML = '';
    ui.panel = null;
    return;
  }
  const def = defOf(game);
  const st = deriveState(def, game);
  const close = `<button class="x" data-act="close" aria-label="Close">${I.x}</button>`;
  const typed = /\d/.test(ui.entry);
  let html = '';
  if (pk.kind === 'cat') {
    const cat = def.categories.find((c) => c.id === pk.id);
    const v = st.scores[pk.p][pk.id];
    const head = `<div class="ph"><div class="grow"><h3 style="color:${pc(pk.p)}">${esc(game.players[pk.p])}</h3><div class="what">${esc(cat.label)} · ${esc(cat.hint)}</div></div>${close}</div>`;
    const clear = v !== undefined ? '<button class="btn danger" data-act="clear">Clear</button>' : '';
    if (cat.keypad === false) {
      const picks = choicesFor(cat)
        .map((c) => {
          const small = c.value === 0 ? 'scratch' : cat.choice.kind === 'multiples' ? `${c.value / cat.choice.face} × ${cat.choice.face}` : cat.label;
          return `<button class="${v === c.value ? 'sel' : ''}" data-act="choose" data-v="${c.value}">${c.value}<small>${esc(small)}</small></button>`;
        })
        .join('');
      html = `${head}<div class="picks">${picks}</div><div class="acts">${clear}<button class="btn" data-act="close">Cancel</button></div>`;
    } else {
      const ph = v !== undefined ? String(v) : `${cat.choice.min}–${cat.choice.max}`;
      html = `${head}<div class="pgrid"><div>${display(ph)}</div>${keypad(false)}</div>
        <div class="acts">${clear}<button class="btn" data-act="close">Cancel</button><button class="btn primary" data-act="ok" ${typed ? '' : 'disabled'}>OK</button></div>`;
    }
  } else if (pk.kind === 'hand') {
    const v = st.hands[pk.r]?.[pk.p];
    const n = game.players.length;
    const steps = pk.seq ? `<div class="steps">${game.players.map((_, p) => `<i class="${p <= pk.p ? 'on' : ''}"></i>`).join('')}</div>` : '';
    const what = `${def.roundLabel} ${pk.r + 1}${pk.seq ? ` · player ${pk.p + 1} of ${n}` : ' · correction'}`;
    const head = `<div class="ph"><div class="grow"><h3 style="color:${pc(pk.p)}">${esc(game.players[pk.p])}</h3><div class="what">${esc(what)}</div></div>${close}</div>`;
    const ph = v !== undefined ? num(v) : '0';
    let acts;
    if (pk.seq) {
      const lastP = pk.p + 1 >= n || (st.lastTurn?.r === pk.r && st.lastTurn.p === pk.p);
      acts = `<button class="btn" data-act="prev" ${pk.p > 0 ? '' : 'disabled'}>Back</button><button class="btn primary" data-act="ok">${lastP ? 'Done' : 'Next'}</button>`;
    } else {
      acts = `${v !== undefined ? '<button class="btn danger" data-act="clear">Clear</button>' : ''}<button class="btn" data-act="close">Cancel</button><button class="btn primary" data-act="ok" ${typed ? '' : 'disabled'}>OK</button>`;
    }
    // One-tap row (Farkle): a value that saves at once, or digits added to the entry.
    const quick = (def.quickPicks ?? [])
      .map((q) => (q.append ? `<button class="chip" data-act="key" data-k="${q.append}">+${q.append}</button>` : `<button class="chip ${v === q.value ? 'on' : ''}" data-act="choose" data-v="${q.value}">${esc(q.text)}</button>`))
      .join('');
    html = `${head}${steps}${quick ? `<div class="presets quick">${quick}</div>` : ''}<div class="pgrid"><div>${display(ph)}</div>${keypad(true)}</div><div class="acts">${acts}</div>`;
  } else if (pk.kind === 'target') {
    const presets = def.targetPresets.map((t) => `<button class="chip ${st.target === t ? 'on' : ''}" data-act="choose" data-v="${t}">${t}</button>`).join('');
    html = `<div class="ph"><div class="grow"><h3>Target score</h3><div class="what">Shown on the sheet. The game ends once a full ${esc(def.roundLabel.toLowerCase())} leaves someone at or past it.</div></div>${close}</div>
      <div class="presets">${presets}<button class="chip ${st.target ? '' : 'on'}" data-act="choose" data-v="0">None</button></div>
      <div class="pgrid"><div>${display(st.target ? String(st.target) : 'None')}</div>${keypad(false)}</div>
      <div class="acts"><button class="btn" data-act="close">Cancel</button><button class="btn primary" data-act="ok" ${typed ? '' : 'disabled'}>Set</button></div>`;
  }
  el.innerHTML = html;
  el.hidden = false;
}

// ---- Dialogs ----
function renderDialog() {
  const el = $('dialog');
  const d = ui.dialog;
  if (!d) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  let html = '';
  if (d.kind === 'dealer' && !defOf(game).dealer) {
    // Fixed turn order, no dealer.
    const seat = d.mode === 'seat';
    const list = game.players
      .map((n, p) => {
        const k = d.order.indexOf(p);
        return `<button class="${k >= 0 ? 'on' : ''}" data-act="dorder" data-p="${p}"><i>${k >= 0 ? k + 1 : ''}</i>${esc(n)}<small>${k === 0 ? 'goes first' : ''}</small></button>`;
      })
      .join('');
    html = `<div class="dlg"><h3>${seat ? 'Turn order' : 'Who goes first?'}</h3>
      <p>Tap the players in turn order. The columns will follow that order. The last one fills in by itself.</p>
      <div class="order">${list}</div>
      <div class="acts"><button class="btn" data-act="dreset" ${d.order.length ? '' : 'disabled'}>Start over</button><button class="btn" data-act="dskip">${seat ? 'Cancel' : 'Keep as entered'}</button></div></div>`;
  } else if (d.kind === 'dealer') {
    const seat = d.mode === 'seat';
    const list = game.players
      .map((n, p) => {
        const k = d.order.indexOf(p);
        const note = k === 0 ? (seat ? 'deals this hand' : 'deals first') : '';
        return `<button class="${k >= 0 ? 'on' : ''}" data-act="dorder" data-p="${p}"><i>${k >= 0 ? k + 1 : ''}</i>${esc(n)}<small>${note}</small></button>`;
      })
      .join('');
    html = `<div class="dlg"><h3>${seat ? 'Seating order' : 'Who deals first?'}</h3>
      <p>${seat ? 'Tap the players in the order they sit, starting with the dealer of this hand.' : 'Tap the players in deal order, starting with the first dealer. The columns will follow that order.'} The last one fills in by itself.</p>
      <div class="order">${list}</div>
      <div class="acts"><button class="btn" data-act="dreset" ${d.order.length ? '' : 'disabled'}>Start over</button><button class="btn" data-act="dskip">${seat ? 'Cancel' : "Don't track dealer"}</button></div></div>`;
  } else if (d.kind === 'pmenu') {
    const st = deriveState(defOf(game), game);
    const name = esc(game.players[d.p]);
    html = `<div class="dlg"><h3>${name}</h3><div class="menu">
      <button class="btn" data-act="setDealer" data-p="${d.p}" ${st.complete ? 'disabled' : ''}>${name} deals ${defOf(game).roundLabel.toLowerCase()} ${st.round + 1}</button>
      <button class="btn" data-act="seating" ${game.players.length > 1 ? '' : 'disabled'}>Change seating order</button>
      <button class="btn quiet" data-act="dclose">Cancel</button></div></div>`;
  } else if (d.kind === 'sync') {
    const status = syncStatus();
    html = `<div class="dlg"><h3>Sync history</h3>
      <p>Share the game history with every Score Keeper in the house through your own server (for example the Score Keeper container on a home NAS). Games are always saved on this device first, so play goes on when the server can't be reached.</p>
      <input class="field" id="syncServer" value="${esc(sync.server)}" placeholder="scores.example.org" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" inputmode="url" enterkeyhint="done">
      <p class="status">${esc(status)}</p>
      <div class="acts"><button class="btn" data-act="syncOff" ${sync.server ? '' : 'disabled'}>Turn off</button><button class="btn" data-act="dclose">Close</button><button class="btn primary" data-act="syncSave">${sync.server ? 'Sync now' : 'Turn on'}</button></div></div>`;
  } else if (d.kind === 'delete') {
    const r = history.find((h) => h.key === d.key);
    const line = r ? r.players.map((n, p) => `${esc(n)} ${num(r.totals[p])}`).join(' · ') : '';
    html = `<div class="dlg"><h3>Delete this game?</h3>
      <p><b>${esc(GAMES[r?.gameId]?.name ?? 'Game')}</b>, ${esc(describeDate(r?.endedAt))}<br>${line}</p>
      <p>It's removed from the history${sync.server ? ' on every device that syncs with this one' : ''}. This can't be undone.</p>
      <div class="acts"><button class="btn" data-act="dclose">Keep it</button><button class="btn primary danger-fill" data-act="confirmDelete">Delete game</button></div></div>`;
  } else if (d.kind === 'end') {
    const st = deriveState(defOf(game), game);
    const line = game.players.map((n, p) => `${esc(n)} ${num(st.totals[p])}`).join(' · ');
    html = `<div class="dlg"><h3>End this game?</h3><p>${line}</p><p>It goes into the history with the highest total as the winner. Undo reopens it.</p>
      <div class="acts"><button class="btn" data-act="dclose">Keep playing</button><button class="btn primary" data-act="confirmEnd">End game</button></div></div>`;
  }
  el.innerHTML = html;
  el.hidden = false;
}

// ---- Actions ----
function openPanel(pk) {
  ui.panel = pk;
  ui.entry = '';
}
function closePanel(scroll = false) {
  ui.panel = null;
  ui.entry = '';
  if (scroll) ui.scrollOpen = true;
}
function choose(v) {
  const pk = ui.panel;
  if (pk.kind === 'target') {
    commit({t: 'target', v});
    return closePanel();
  }
  if (pk.kind === 'cat') {
    commit({t: 'score', p: pk.p, cat: pk.id, v});
    return closePanel();
  }
  commit({t: 'score', p: pk.p, r: pk.r, v});
  // Back to back until the row is done, or a final round's last turn ends the game.
  if (pk.seq && pk.p + 1 < game.players.length && !deriveState(defOf(game), game).complete) return openPanel({...pk, p: pk.p + 1});
  closePanel(true);
}
function key(k) {
  const pk = ui.panel;
  if (!pk || (pk.kind === 'cat' && defOf(game).categories.find((c) => c.id === pk.id).keypad === false)) return;
  const neg = ui.entry.startsWith('-');
  let digits = ui.entry.replace('-', '');
  if (k === 'back') {
    if (digits) digits = digits.slice(0, -1);
    else if (neg) return (ui.entry = '');
  } else if (k === 'neg') {
    if (pk.kind !== 'hand') return;
    ui.entry = neg ? digits : `-${digits}`;
    return;
  } else if (digits.length + k.length <= (pk.kind === 'target' ? 5 : maxDigits(defOf(game)))) digits = (digits + k).replace(/^0+(?=\d)/, ''); // k: 0-9, '00' or '50'
  ui.entry = (neg ? '-' : '') + digits;
}
function ok() {
  const pk = ui.panel;
  if (!pk) return;
  if (/\d/.test(ui.entry)) return choose(Number(ui.entry));
  // Next / Done with nothing typed leaves the box as it is.
  if (pk.kind === 'hand' && pk.seq) {
    const lt = deriveState(defOf(game), game).lastTurn;
    if (pk.p + 1 < game.players.length && !(lt?.r === pk.r && lt.p === pk.p)) openPanel({...pk, p: pk.p + 1});
    else closePanel(true);
  }
}

function doUndo() {
  if (ui.dialog) return act({act: ui.dialog.kind === 'dealer' ? 'dskip' : 'dclose'});
  if (ui.screen === 'setup') return go('home');
  closePanel();
  if (ui.screen === 'home') {
    if (prevGame) {
      game = prevGame;
      prevGame = null;
      toast('Brought back the previous game.');
    }
  } else if (game.events.length) {
    toast(`Undid: ${describeEvent(game.events.at(-1), game)}`);
    game = {...undo(game), updatedAt: Date.now()};
    ui.scrollOpen = true;
  } else if (prevGame) {
    game = prevGame;
    prevGame = null;
    toast(`Brought back the previous ${defOf(game).name} game.`);
  }
}
function go(screen) {
  ui.screen = screen;
  ui.panel = null;
  ui.dialog = null;
  ui.entry = '';
  if (screen !== 'setup') ui.setup = null;
  if (screen !== 'view') ui.view = null;
  if (screen === 'game') ui.scrollOpen = 'instant';
}
function openSetup(id) {
  const def = GAMES[id];
  const last = settings.players ?? game?.players ?? null;
  const names = Array.from({length: 4}, (_, i) => {
    const n = last?.[i] ?? '';
    return /^Player \d$/.test(n) ? '' : n;
  });
  go('setup');
  ui.setup = {id, last: last ? last.slice(0, def.maxPlayers) : null, count: Math.min(last?.length ?? 2, def.maxPlayers), names};
}
function startNewGame(id, players) {
  settings.players = players.slice();
  if (game?.events.length) {
    prevGame = game;
    if (!deriveState(defOf(game), game).complete) history = putHistory(history, historyRow(game, false));
  }
  game = fresh(id, players);
  go('game');
  // Dealer games ask the deal order; turn-order games (Farkle) who goes first.
  if ((GAMES[id].dealer || GAMES[id].turnOrder) && players.length > 1) ui.dialog = {kind: 'dealer', order: [], mode: 'new'};
  toast(prevGame ? 'New game. Undo brings back the last one.' : 'New game.');
}

function act(a) {
  const st = () => deriveState(defOf(game), game);
  // Viewing a history game: nothing on the sheet can change it.
  if (ui.screen === 'view' && !['viewBack', 'home', 'syncOpen', 'dclose', 'deleteAsk', 'confirmDelete'].includes(a.act)) return;
  switch (a.act) {
    case 'viewGame': {
      const row = history.find((h) => h.key === a.key);
      const g = rowGame(row);
      if (!g) return toast("This game's score sheet can't be shown.");
      ui.view = {...row, game: g};
      ui.homeScroll = document.querySelector('main')?.scrollTop ?? 0;
      ui.screen = 'view';
      ui.panel = null;
      ui.dialog = null;
      break;
    }
    case 'viewBack':
      ui.view = null;
      ui.screen = 'home';
      break;
    case 'deleteAsk':
      if (history.some((h) => h.key === a.key)) ui.dialog = {kind: 'delete', key: a.key};
      break;
    case 'confirmDelete': {
      const key = ui.dialog?.key;
      ui.dialog = null;
      if (!key) break;
      ({history, game, prevGame} = deleteGame({history, game, prevGame}, key));
      if (ui.view) {
        ui.view = null;
        ui.screen = 'home';
      }
      toast(sync.server ? 'Game deleted here and on the other synced devices.' : 'Game deleted.');
      break;
    }
    case 'none':
      return;
    case 'awake':
      settings.awake = a.el.checked;
      keepAwake();
      break;
    case 'start':
      openSetup(a.id);
      break;
    case 'resume':
      go('game');
      break;
    case 'home':
      go('home');
      break;
    case 'newGame':
      openSetup(game.gameId);
      break;
    case 'count':
      ui.setup.count = Number(a.n);
      break;
    case 'pickName': {
      const i = Number(a.i);
      ui.setup.names[i] = a.name;
      const next = ui.setup.names.findIndex((n, k) => k < ui.setup.count && k > i && !n.trim());
      ui.setup.focus = next >= 0 ? next : undefined;
      render();
      if (next >= 0) document.querySelector(`input[data-i="${next}"]`)?.focus();
      return;
    }
    case 'setupSame':
      startNewGame(ui.setup.id, ui.setup.last);
      break;
    case 'setupStart': {
      const s = ui.setup;
      startNewGame(s.id, s.names.slice(0, s.count).map((n, i) => n.trim().replace(/\s+/g, ' ') || `Player ${i + 1}`));
      break;
    }
    case 'cell':
      openPanel({kind: 'cat', p: Number(a.p), id: a.id});
      break;
    case 'box': {
      const def = defOf(game);
      const ctr = def.counters.find((c) => c.id === a.id);
      const p = Number(a.p);
      const count = st().counters[p][a.id];
      commit({t: 'count', p, id: a.id, d: Number(a.i) < count ? -1 : 1});
      if (ctr && count >= ctr.max && Number(a.i) >= count) toast(`All ${ctr.max} boxes are checked.`);
      break;
    }
    case 'hand': {
      const r = Number(a.r);
      openPanel({kind: 'hand', p: Number(a.p), r, seq: r >= st().round});
      break;
    }
    case 'target':
      openPanel({kind: 'target'});
      break;
    case 'key':
      key(a.k === 'neg' || a.k === 'back' ? a.k : String(a.k));
      break;
    case 'ok':
      ok();
      break;
    case 'choose':
      choose(Number(a.v));
      break;
    case 'prev':
      if (ui.panel.p > 0) openPanel({...ui.panel, p: ui.panel.p - 1});
      break;
    case 'clear': {
      const pk = ui.panel;
      commit(pk.kind === 'hand' ? {t: 'clear', p: pk.p, r: pk.r} : {t: 'clear', p: pk.p, cat: pk.id});
      closePanel();
      break;
    }
    case 'close':
      closePanel(ui.panel?.kind === 'hand' && ui.panel.seq);
      break;
    case 'undo':
      doUndo();
      break;
    case 'export':
      exportFile();
      return;
    case 'import':
      $('importFile').click();
      return;
    case 'syncOpen':
      ui.dialog = {kind: 'sync'};
      break;
    case 'syncSave':
      return saveSyncServer($('syncServer').value);
    case 'syncOff':
      setSync({server: '', off: true, cursor: 0, known: {}, lastOk: 0, lastError: ''});
      toast('Sync turned off. History stays on this device.');
      break;
    case 'end':
      ui.dialog = {kind: 'end'};
      break;
    case 'confirmEnd':
      commit({t: 'end'});
      go('home');
      toast('Game saved to the history. View, then Undo, reopens it.');
      break;
    case 'dclose':
      ui.dialog = null;
      break;
    case 'pmenu':
      // No dealer to set (Farkle): a name goes straight to the turn order.
      if (!ui.panel) ui.dialog = defOf(game).dealer ? {kind: 'pmenu', p: Number(a.p)} : game.players.length > 1 && !st().complete ? {kind: 'dealer', order: [], mode: 'seat'} : null;
      break;
    case 'setDealer': {
      const p = Number(a.p);
      commit({t: 'dealer', p, r: st().round});
      ui.dialog = null;
      toast(`${game.players[p]} deals ${defOf(game).roundLabel.toLowerCase()} ${st().round + 1}.`);
      break;
    }
    case 'seating':
      ui.dialog = {kind: 'dealer', order: [], mode: 'seat'};
      break;
    case 'dreset':
      ui.dialog.order = [];
      break;
    case 'dskip':
      if (ui.dialog.mode === 'new') toast(defOf(game).dealer ? 'Dealer not tracked. Tap a name at the top to set one later.' : 'Turn order as entered. Tap a name at the top to change it.');
      ui.dialog = null;
      break;
    case 'dorder': {
      // Tap order = deal order; tapping a numbered player takes them (and later ones) back.
      const d = ui.dialog;
      const p = Number(a.p);
      const k = d.order.indexOf(p);
      if (k >= 0) d.order.splice(k);
      else d.order.push(p);
      const n = game.players.length;
      if (d.order.length >= n - 1) {
        for (let q = 0; q < n; q++) if (!d.order.includes(q)) d.order.push(q);
        game = {...reorderPlayers(game, d.order), updatedAt: Date.now()};
        settings.players = game.players.slice();
        ui.dialog = null;
        if (!defOf(game).dealer) {
          toast(d.mode === 'seat' ? 'Turn order updated.' : `${game.players[0]} goes first.`);
          break;
        }
        commit({t: 'dealer', p: 0, r: st().round});
        const s = st();
        toast(d.mode === 'seat' ? `Seating updated. ${game.players[s.dealer]} deals.` : `${game.players[s.dealer]} deals first. Tap a name at the top to change it.`);
      }
      break;
    }
  }
  render();
}

// ---- Input wiring ----
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  // A tap on the dimmed backdrop closes a dialog (except the first "who deals" question).
  if (ev.target.id === 'dialog' && ui.dialog?.mode !== 'new') return act({act: 'dclose'});
  // A tap outside the entry panel stops entry and keeps what was saved; a tap on another
  // box opens that box instead.
  if (ui.panel && !ev.target.closest('#panel')) {
    if (!el || !['cell', 'hand', 'box', 'undo', 'home', 'end', 'target'].includes(el.dataset.act)) {
      act({act: 'close'});
      return;
    }
  }
  if (!el || el.tagName === 'INPUT') return;
  act({...el.dataset, el});
});
document.addEventListener('change', (ev) => {
  if (ev.target.dataset.act === 'awake') act({act: 'awake', el: ev.target});
  if (ev.target.id === 'importFile') importFile(ev.target.files[0]);
});

// ---- History export / import (same file for the iPad app and the e-ink prototype) ----
async function exportFile() {
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const name = `score-keeper-history-${stamp}.json`;
  const text = JSON.stringify(exportHistory(history, Date.now()), null, 1);
  const file = new File([text], name, {type: 'application/json'});
  // iPad: the share sheet (AirDrop, Save to Files, Mail). Elsewhere: a download.
  if (navigator.canShare?.({files: [file]})) {
    try {
      await navigator.share({files: [file], title: 'Score Keeper history'});
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast(`Saved ${name}.`);
  } catch {
    toast('This browser blocked the export.');
  }
}
async function importFile(f) {
  if (!f) return;
  try {
    const res = importHistory(history, JSON.parse(await f.text()));
    history = res.history;
    const parts = [`${res.added} new game${res.added === 1 ? '' : 's'}`];
    if (res.updated) parts.push(`${res.updated} updated`);
    if (res.skipped) parts.push(`${res.skipped} unreadable skipped`);
    toast(`Imported ${parts.join(', ')}.`);
  } catch (err) {
    toast(err instanceof SyntaxError ? 'That file is not readable JSON.' : err.message);
  }
  render();
}
// ---- History sync with an optional home server (see src/sync.js, server/) ----
// History is always saved here first; sync runs in the background when something
// changed, when the app comes back to the screen, and every few minutes.
const SYNC_STORE = 'scoreKeeper.sync';
let sync = {server: '', off: false, cursor: 0, known: {}, lastOk: 0, lastError: ''};
try {
  sync = {...sync, ...JSON.parse(localStorage.getItem(SYNC_STORE))};
} catch {}
sync.busy = false;
let syncedRef = history; // the history as of the last sync (or load)
let syncTimer = 0;
let syncAgain = false;
function setSync(patch) {
  Object.assign(sync, patch);
  try {
    const {busy, ...keep} = sync;
    localStorage.setItem(SYNC_STORE, JSON.stringify(keep));
  } catch {}
}
function syncHost() {
  try {
    return new URL(sync.server).host;
  } catch {
    return sync.server;
  }
}
function syncLabel() {
  if (!sync.server) return 'Sync off';
  if (sync.lastError) return 'Not synced';
  return sync.lastOk ? 'Synced' : 'Sync';
}
function syncStatus() {
  if (!sync.server) return 'Sync is off. History stays on this device only.';
  if (sync.busy) return 'Syncing…';
  if (sync.lastError) return sync.lastError;
  return sync.lastOk ? `Synced with ${syncHost()}, ${describeDate(sync.lastOk)}.` : 'Not synced yet.';
}
// Refresh what shows sync status without re-rendering (keeps typing in the dialog).
function showSyncStatus() {
  const st = document.querySelector('#dialog .status');
  if (st) st.textContent = syncStatus();
  if (ui.screen === 'home' && !ui.dialog) render();
}
function scheduleSync(ms = 1500) {
  if (!sync.server) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => runSync(), ms);
}
async function runSync(manual = false) {
  if (!sync.server) return;
  if (sync.busy) {
    syncAgain = true;
    return;
  }
  sync.busy = true;
  showSyncStatus();
  const sent = history;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10000);
  try {
    const res = await fetch(`${sync.server}/api/history/sync`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({since: sync.cursor, changes: localChanges(sent, sync.known, Date.now())}),
      signal: ctl.signal,
    });
    if (!res.ok) throw new Error(`The server answered ${res.status}.`);
    const data = await res.json();
    if (data?.format !== 'score-keeper-sync' || !Array.isArray(data.changes)) throw new Error("That address doesn't look like a Score Keeper server.");
    // Merge into whatever the history is now (it may have changed while we waited).
    const merged = applyRemote(history, sync.known, data.changes);
    const changed = JSON.stringify(merged.history) !== JSON.stringify(history);
    if (history !== sent) syncAgain = true;
    history = merged.history;
    syncedRef = history;
    // Games deleted on another device: drop this device's copies too.
    const deletes = data.changes.filter((c) => !c.row);
    if (deletes.length) ({game, prevGame} = forgetGames({history, game, prevGame}, deletes));
    setSync({cursor: data.cursor, known: merged.known, lastOk: Date.now(), lastError: ''});
    if (manual) toast(`History synced with ${syncHost()}.`);
    if (changed || manual) render();
  } catch (err) {
    const msg = err.name === 'AbortError' || err instanceof TypeError
      ? `Couldn't reach ${syncHost()}. Games are saved here and will sync when it's reachable.`
      : err.message;
    setSync({lastError: msg});
    if (manual) toast(msg);
  } finally {
    clearTimeout(timer);
    sync.busy = false;
    if (syncedRef !== history) syncedRef = sent === history ? history : syncedRef;
    showSyncStatus();
    if (syncAgain) {
      syncAgain = false;
      scheduleSync(500);
    }
  }
}
function saveSyncServer(input) {
  let server;
  try {
    server = normalizeServer(input, location.protocol);
  } catch (err) {
    toast(err.message.startsWith('This page') ? err.message : "That doesn't look like a web address.");
    return;
  }
  if (!server) return toast('Type the server address first, for example scores.example.org.');
  // A different server starts over: send everything, get everything.
  if (server !== sync.server) setSync({server, off: false, cursor: 0, known: {}, lastOk: 0, lastError: ''});
  ui.dialog = null;
  render();
  runSync(true);
}
// Served by the Score Keeper server itself? Then sync with it without being asked.
async function detectSameOriginServer() {
  if (sync.server || sync.off || !/^https?:$/.test(location.protocol)) return;
  try {
    const res = await fetch(`${location.origin}/api/health`, {cache: 'no-store'});
    if ((await res.json())?.app === 'score-keeper-sync') {
      setSync({server: location.origin});
      runSync();
    }
  } catch {}
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && scheduleSync(300));
addEventListener('online', () => scheduleSync(300));
setInterval(() => document.visibilityState === 'visible' && scheduleSync(0), 5 * 60e3);

// Setup name fields: typing updates the name and its suggestions without a re-render.
document.addEventListener('input', (ev) => {
  const i = ev.target.dataset.i;
  if (ui.screen !== 'setup' || i === undefined) return;
  ui.setup.names[i] = ev.target.value;
  ui.setup.focus = Number(i);
  fillSuggestions();
});
document.addEventListener('focusin', (ev) => {
  if (ui.screen !== 'setup' || ev.target.dataset.i === undefined) return;
  ui.setup.focus = Number(ev.target.dataset.i);
  fillSuggestions();
});
// Suggestion chips: keep the keyboard up while tapping one.
document.addEventListener('pointerdown', (ev) => {
  if (ev.target.closest('[data-act="pickName"]')) ev.preventDefault();
  if (!wakeLock && settings.awake) keepAwake();
});
document.addEventListener('keydown', (ev) => {
  if (ev.target.tagName === 'INPUT') {
    if (ev.key === 'Enter' && ev.target.id === 'syncServer') {
      ev.preventDefault();
      return saveSyncServer(ev.target.value);
    }
    if (ev.key === 'Enter' && ui.screen === 'setup') {
      const i = Number(ev.target.dataset.i);
      const next = document.querySelector(`input[data-i="${i + 1}"]`);
      if (next) next.focus();
      else act({act: 'setupStart'});
      ev.preventDefault();
    }
    return;
  }
  if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') {
    ev.preventDefault();
    return act({act: 'undo'});
  }
  if (ui.panel) {
    if (/^\d$/.test(ev.key)) act({act: 'key', k: ev.key});
    else if (ev.key === '-') act({act: 'key', k: 'neg'});
    else if (ev.key === 'Backspace') act({act: 'key', k: 'back'});
    else if (ev.key === 'Enter') act({act: 'ok'});
    else if (ev.key === 'Escape') act({act: 'close'});
    else return;
    ev.preventDefault();
  } else if (ev.key === 'Escape' && ui.dialog) act({act: ui.dialog.kind === 'dealer' ? 'dskip' : 'dclose'});
});

// ---- Keep the screen on (Screen Wake Lock; iPadOS 18.4+ in home-screen apps) ----
let wakeLock = null;
async function keepAwake() {
  if (!settings.awake) {
    wakeLock?.release().catch(() => {});
    wakeLock = null;
    return;
  }
  if (wakeLock || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => (wakeLock = null));
  } catch {
    wakeLock = null; // not allowed yet (needs a tap first) or not supported
  }
}
document.addEventListener('visibilitychange', keepAwake);

// ---- Offline: cache the app with a service worker when served over https ----
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  try {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  } catch {}
}

render();
keepAwake();
if (sync.server) runSync();
else detectSameOriginServer();
window.__sk = {get game() { return game; }, get history() { return history; }, sync, ui, act}; // for tests
