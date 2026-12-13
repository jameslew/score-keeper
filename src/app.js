// Browser shell: owns UI state, input (touch, simulated buttons, keyboard), power and
// standby, persistence, and drives the simulated e-paper panel. On the real device this
// is the firmware main loop; the engine and renderer are what carry over.
import {createEpaperDisplay} from '../vendor/epaper-playground/src/display.js';
import {preset} from '../vendor/epaper-playground/src/presets.js';
import {parseBdf} from '../vendor/epaper-playground/src/bdf.js';
import {GAMES, newGame, apply, undo, deriveState} from './engine.js';
import {render, W, H} from './render.js';

const STORE = 'einkScorer.yahtzee.v1';
const PANEL = preset('7.5');
const DEFAULT_SETTINGS = {
  realistic: true,
  partialMs: PANEL.partialMs,
  fullMs: PANEL.fullMs,
  fullEvery: PANEL.fullEvery, // 21 = never
  autoSleep: 60, // seconds, 0 = off
  fullOnWake: false,
  zoom: 1,
};
const def = GAMES.yahtzee;
const $ = (id) => document.getElementById(id);

// ---- Fonts ----
const FONT_IDS = {r12: 'terminus-12', r14: 'terminus-14', r16: 'terminus-16', b16: 'terminus-16-bold', b20: 'terminus-20-bold', b24: 'terminus-24-bold'};
const fonts = Object.fromEntries(Object.entries(FONT_IDS).map(([k, id]) => [k, parseBdf(window.FONT_DATA[id])]));

// ---- Persistent state ----
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (s?.v === 1 && s.game?.gameId === def.id) return s;
  } catch {}
  return null;
}
const saved = load();
let game = saved?.game ?? newGame(def, ['Jim', 'Player 2', 'Player 3', 'Player 4']);
let prevGame = saved?.prevGame ?? null;
const settings = {...DEFAULT_SETTINGS, ...saved?.settings};
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({v: 1, game, prevGame, settings}));
  } catch {}
}
// Validate a restored log by replaying it; drop it if it no longer applies.
try {
  let g = newGame(def, game.players);
  for (const e of game.events) g = apply(def, g, e);
} catch {
  game = newGame(def, game.players);
}

// ---- UI state ----
const ui = {
  picker: null,
  focusCol: 0,
  focusIndex: 0,
  showFocus: false,
  sleeping: false,
  waking: false,
  message: saved ? 'Game restored from storage.' : 'New game. Tap a box to enter a score.',
  hint: '',
  entry: '', // digits typed on the picker keypad
};
let layout = {hits: [], focusables: []};

// ---- Display ----
const canvas = $('panel');
const frameCanvas = document.createElement('canvas');
frameCanvas.width = W;
frameCanvas.height = H;
const fctx = frameCanvas.getContext('2d', {willReadFrequently: true});
const stats = {partial: 0, full: 0, mode: 'idle', busyMs: 0, since: 0};
const display = createEpaperDisplay(canvas, {
  ...PANEL,
  scale: 2,
  enabled: settings.realistic,
  onState: (s) => {
    if (s.mode !== stats.mode) {
      const now = performance.now();
      if (stats.mode !== 'idle') stats.busyMs += now - stats.since;
      if (s.mode === 'partial') stats.partial++;
      if (s.mode === 'full') stats.full++;
      stats.mode = s.mode;
      stats.since = now;
      showStats();
    }
  },
});
window.__display = display; // for tests

function applyPanelSettings() {
  const p = display.panel;
  p.partialMs = settings.partialMs;
  p.fullMs = settings.fullMs;
  p.fullEvery = settings.fullEvery >= 21 ? Infinity : settings.fullEvery;
  display.setEnabled(settings.realistic);
  document.documentElement.style.setProperty('--pw', `${W * settings.zoom}px`);
}

function redraw({full = false} = {}) {
  const st = deriveState(def, game);
  if (!ui.picker && ui.focusCol >= game.players.length) ui.focusCol = 0;
  ui.hint = ui.sleeping ? '' : ui.picker ? '' : ui.showFocus ? '◀ ▶ move · Select opens · hold ▶ next player' : '';
  layout = render(fctx, fonts, def, game, st, ui);
  if (ui.focusIndex < 0) ui.focusIndex = layout.preferred ?? 0;
  display.submit(frameCanvas, {full});
  save();
  showStats();
  window.__state = {game, ui: {...ui}, st}; // for tests
}

// ---- Actions ----
const catLabel = (id) => [...def.categories, ...def.counters].find((c) => c.id === id)?.label ?? id;
function describe(e, g) {
  const who = g.players[e.p];
  if (e.t === 'score') return `${who} · ${catLabel(e.cat)} ${e.v}`;
  if (e.t === 'clear') return `${who} · cleared ${catLabel(e.cat)}`;
  return `${who} · ${catLabel(e.id)} ${e.d > 0 ? '+1' : '−1'}`;
}
function focusCurrentPlayer() {
  const st = deriveState(def, game);
  if (st.current < 0) return;
  ui.focusCol = st.current;
  const firstEmpty = def.sheet
    .filter((id) => def.categories.some((c) => c.id === id) || def.counters.some((c) => c.id === id))
    .findIndex((id) => st.scores[st.current][id] === undefined && def.categories.some((c) => c.id === id));
  ui.focusIndex = Math.max(0, firstEmpty);
}
function commit(event) {
  try {
    game = apply(def, game, event);
    ui.message = `Entered: ${describe(event, game)}`;
  } catch (err) {
    ui.message = err.message;
  }
}

function doAction(a) {
  const pk = ui.picker;
  switch (a.type) {
    case 'cell':
    case 'counter':
      ui.picker = {p: a.p, id: a.id};
      ui.focusCol = a.p;
      ui.entry = '';
      ui.tableFocus = ui.focusIndex;
      ui.focusIndex = -1; // renderer picks the preferred target
      break;
    case 'key':
      if (a.k === 'back') ui.entry = ui.entry.slice(0, -1);
      else if (ui.entry.length < 3) ui.entry = (ui.entry === '0' ? '' : ui.entry) + a.k;
      break;
    case 'enter':
      if (!ui.entry) break;
      return doAction({type: 'choose', v: Number(ui.entry)});
    case 'choose': {
      const before = game.events.length;
      commit({t: 'score', p: pk.p, cat: pk.id, v: a.v});
      closePicker(game.events.length > before);
      break;
    }
    case 'clear':
      commit({t: 'clear', p: pk.p, cat: pk.id});
      closePicker(false);
      break;
    case 'count':
      commit({t: 'count', p: pk.p, id: pk.id, d: a.d});
      closePicker(false);
      break;
    case 'cancel':
      closePicker(false);
      break;
    case 'newGame':
      startNewGame(game.players);
      break;
  }
  redraw();
}
function closePicker(advance) {
  if (!ui.picker) return;
  ui.picker = null;
  ui.focusIndex = ui.tableFocus ?? 0;
  if (advance) focusCurrentPlayer();
}
function doUndo() {
  if (ui.picker) {
    closePicker(false);
  } else if (game.events.length) {
    const last = game.events.at(-1);
    ui.message = `Undid: ${describe(last, game)}`;
    game = undo(game);
  } else if (prevGame) {
    game = prevGame;
    prevGame = null;
    ui.message = 'Restored the previous game.';
  } else ui.message = 'Nothing to undo.';
  redraw();
}
function startNewGame(players) {
  prevGame = game.events.length ? game : prevGame;
  game = newGame(def, players);
  ui.picker = null;
  ui.focusCol = 0;
  ui.focusIndex = 0;
  ui.message = prevGame ? 'New game. Undo brings back the last one.' : 'New game.';
  redraw({full: true});
}

// ---- Button navigation (3 buttons: Prev / Select / Next; Undo; Power) ----
function move(delta) {
  const n = layout.focusables.length;
  if (!n) return;
  ui.focusIndex = (((ui.focusIndex + delta) % n) + n) % n;
}
function press(btn, held = false) {
  bumpIdle();
  if (ui.waking) return;
  if (ui.sleeping) {
    if (btn !== 'touch') wake();
    return;
  }
  if (btn === 'power') return sleep();
  if (btn === 'undo' || (btn === 'select' && held)) return doUndo();
  if (!ui.showFocus) {
    // The first button press after touch only reveals the cursor (on the current
    // player's first empty box), so a stray press never enters anything.
    ui.showFocus = true;
    if (!ui.picker) focusCurrentPlayer();
    return redraw();
  }
  if (btn === 'next' || btn === 'prev') {
    const dir = btn === 'next' ? 1 : -1;
    if (held && !ui.picker) {
      const n = game.players.length;
      ui.focusCol = (ui.focusCol + dir + n) % n;
    } else move(held ? dir * 5 : dir);
  } else if (btn === 'select') {
    const f = layout.focusables[Math.min(ui.focusIndex, layout.focusables.length - 1)];
    if (f) return doAction(f.action);
  }
  redraw();
}

// ---- Power / standby ----
let idleTimer = null;
function bumpIdle() {
  clearTimeout(idleTimer);
  if (settings.autoSleep > 0 && !ui.sleeping) idleTimer = setTimeout(sleep, settings.autoSleep * 1000);
}
function sleep() {
  if (ui.sleeping) return;
  ui.sleeping = true;
  ui.picker = null;
  ui.showFocus = false;
  redraw(); // firmware draws the sleep badge, then the MCU deep-sleeps; the image stays
  setPowerUi();
}
function wake() {
  ui.waking = true;
  setPowerUi();
  setTimeout(() => {
    ui.waking = false;
    ui.sleeping = false;
    ui.message = 'Awake.';
    redraw({full: settings.fullOnWake});
    setPowerUi();
    bumpIdle();
  }, 350); // ESP32-S3 deep-sleep wake + panel init, roughly
}
function setPowerUi() {
  const led = $('led');
  led.dataset.state = ui.waking ? 'waking' : ui.sleeping ? 'asleep' : 'on';
  $('powerState').textContent = ui.waking ? 'Waking…' : ui.sleeping ? 'Asleep. Touch is off; press any button to wake.' : 'Awake';
}

// ---- Input wiring ----
canvas.addEventListener('pointerdown', (ev) => {
  ev.preventDefault();
  bumpIdle();
  if (ui.sleeping || ui.waking) {
    flashNote('Touch is off while asleep. Press any button to wake.');
    return;
  }
  const r = canvas.getBoundingClientRect();
  const x = ((ev.clientX - r.left) * W) / r.width;
  const y = ((ev.clientY - r.top) * H) / r.height;
  const hit = layout.hits.find((h) => x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h);
  ui.showFocus = false;
  if (hit) doAction(hit.action);
});
for (const el of document.querySelectorAll('[data-btn]')) {
  let timer = null;
  let held = false;
  const name = el.dataset.btn;
  el.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    el.setPointerCapture?.(ev.pointerId);
    held = false;
    el.classList.add('down');
    if (name === 'next' || name === 'prev' || name === 'select')
      timer = setTimeout(() => {
        held = true;
        press(name, true);
      }, 650);
  });
  const up = () => {
    if (!el.classList.contains('down')) return;
    el.classList.remove('down');
    clearTimeout(timer);
    if (!held) press(name);
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', () => {
    el.classList.remove('down');
    clearTimeout(timer);
  });
  el.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      ev.stopPropagation();
      press(name);
    }
  });
}
window.addEventListener('keydown', (ev) => {
  if (ev.target.closest?.('input,select,textarea')) return;
  const map = {ArrowRight: 'next', ArrowDown: 'next', ArrowLeft: 'prev', ArrowUp: 'prev', Enter: 'select', ' ': 'select', Backspace: 'undo', u: 'undo', U: 'undo', p: 'power', P: 'power'};
  const pickerRow = ui.picker && def.categories.find((c) => c.id === ui.picker.id);
  if (pickerRow && pickerRow.keypad !== false && !ui.sleeping && /^[0-9]$/.test(ev.key)) {
    bumpIdle();
    doAction({type: 'key', k: ev.key});
    ui.focusIndex = 11; // OK key, so Enter commits
    ui.showFocus = true;
    return redraw();
  }
  if (ui.picker && ev.key === 'Backspace' && ui.entry) {
    doAction({type: 'key', k: 'back'});
    return;
  }
  const btn = map[ev.key];
  if (!btn) return;
  ev.preventDefault();
  // Shift+arrow = hold (switch player column / jump)
  press(btn, ev.shiftKey && btn !== 'undo');
});

let noteTimer = null;
function flashNote(s) {
  $('note').textContent = s;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => ($('note').textContent = ''), 2500);
}

// ---- Controls panel ----
function showStats() {
  const p = display.panel;
  const every = settings.fullEvery >= 21 ? null : settings.fullEvery;
  const next = every === null ? 'never' : `after ${Math.max(0, every - p.partials)} more partial${every - p.partials === 1 ? '' : 's'}`;
  $('stats').textContent = `${stats.partial} partial · ${stats.full} full refreshes · screen busy ${(stats.busyMs / 1000).toFixed(1)} s · next auto full refresh ${next}`;
  $('mode').textContent = stats.mode === 'idle' ? 'Idle' : stats.mode === 'full' ? 'Full refresh' : 'Partial refresh';
  $('mode').dataset.mode = stats.mode;
}
function bindRange(id, key, fmt) {
  const el = $(id);
  const out = $(`${id}Out`);
  el.value = settings[key];
  const set = () => {
    settings[key] = Number(el.value);
    out.textContent = fmt(settings[key]);
    applyPanelSettings();
    save();
    showStats();
  };
  el.addEventListener('input', set);
  out.textContent = fmt(settings[key]);
}
bindRange('partialMs', 'partialMs', (v) => `${v} ms`);
bindRange('fullMs', 'fullMs', (v) => `${(v / 1000).toFixed(1)} s`);
bindRange('fullEvery', 'fullEvery', (v) => (v >= 21 ? 'never' : `every ${v}`));
$('realistic').checked = settings.realistic;
$('realistic').addEventListener('change', (e) => {
  settings.realistic = e.target.checked;
  applyPanelSettings();
  save();
});
$('fullOnWake').checked = settings.fullOnWake;
$('fullOnWake').addEventListener('change', (e) => {
  settings.fullOnWake = e.target.checked;
  save();
});
$('autoSleep').value = String(settings.autoSleep);
$('autoSleep').addEventListener('change', (e) => {
  settings.autoSleep = Number(e.target.value);
  save();
  bumpIdle();
});
$('zoom').value = String(settings.zoom);
$('zoom').addEventListener('change', (e) => {
  settings.zoom = Number(e.target.value);
  applyPanelSettings();
  save();
});
$('clean').addEventListener('click', () => display.refresh());
$('defaults').addEventListener('click', () => {
  Object.assign(settings, {partialMs: PANEL.partialMs, fullMs: PANEL.fullMs, fullEvery: PANEL.fullEvery, realistic: true});
  for (const k of ['partialMs', 'fullMs', 'fullEvery']) {
    $(k).value = settings[k];
    $(k).dispatchEvent(new Event('input'));
  }
  $('realistic').checked = true;
  applyPanelSettings();
  save();
});

// Players
function renderPlayerInputs() {
  const n = Number($('playerCount').value);
  for (let i = 0; i < 4; i++) {
    const el = $(`name${i}`);
    el.closest('label').hidden = i >= n;
    if (!el.value) el.value = game.players[i] ?? `Player ${i + 1}`;
  }
}
$('playerCount').value = String(game.players.length);
game.players.forEach((name, i) => ($(`name${i}`).value = name));
renderPlayerInputs();
$('playerCount').addEventListener('change', renderPlayerInputs);
$('players').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const n = Number($('playerCount').value);
  const names = Array.from({length: n}, (_, i) => $(`name${i}`).value.trim().slice(0, 14) || `Player ${i + 1}`);
  if (n === game.players.length) {
    game = {...game, players: names};
    ui.message = 'Names updated.';
    redraw();
  } else startNewGame(names);
  flashNote(n === game.players.length ? 'Saved.' : '');
});
let confirmTimer = null;
$('newGame').addEventListener('click', (ev) => {
  const b = ev.currentTarget;
  if (b.dataset.confirm) {
    delete b.dataset.confirm;
    b.textContent = 'New game';
    clearTimeout(confirmTimer);
    startNewGame(game.players);
    return;
  }
  b.dataset.confirm = '1';
  b.textContent = 'Tap again to clear scores';
  confirmTimer = setTimeout(() => {
    delete b.dataset.confirm;
    b.textContent = 'New game';
  }, 3000);
});

applyPanelSettings();
setPowerUi();
redraw({full: true});
bumpIdle();
