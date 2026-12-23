// Browser shell: owns UI state, input (touch, simulated buttons, keyboard), power and
// standby, persistence, and drives the simulated e-paper panel. On the real device this
// is the firmware main loop; the engine and renderer are what carry over.
import {createEpaperDisplay} from '../vendor/epaper-playground/src/display.js';
import {parseBdf} from '../vendor/epaper-playground/src/bdf.js';
import {GAMES, maxDigits, newGame, apply, undo, deriveState, biddingOrder, fillTricks} from './engine.js';
import {render, renderHome, renderSetup, roundsWindow, historyWindow, historyBox, setProfile, W, H} from './render.js';
import {PROFILES, DEFAULT_PROFILE} from './profiles.js';
import {sampleYahtzee, sampleRummy, sampleFarkle, sampleHearts, sampleSpades} from './sample.js';
import {isValidGame, describeEvent, defaultPartner, pairing, seatPartners, defOf, historyRow, putHistory, syncHistory, rowGame, deleteGame, forgetGames, nameSuggestions, reorderPlayers, completeOrder} from './session.js';
import {localChanges, applyRemote, normalizeServer, authHeaders, syncErrorMessage} from './sync.js';

const STORE = 'einkScorer.v2';
const OLD_STORE = 'einkScorer.yahtzee.v1';
const DEFAULT_SETTINGS = {
  profile: DEFAULT_PROFILE,
  realistic: true,
  ...PROFILES[DEFAULT_PROFILE].panel, // partialMs, fullMs, fullEvery (21 = never)
  autoSleep: 60, // seconds, 0 = off
  fullOnWake: false,
  fullOnClose: true, // full refresh when a dialog closes back to the sheet or menu
  zoom: 0, // 0 = fit the window
};
const DEFAULT_PLAYERS = ['Jim', 'Player 2', 'Player 3', 'Player 4'];
const $ = (id) => document.getElementById(id);

// ---- Fonts ----
const FONT_IDS = {r12: 'terminus-12', r14: 'terminus-14', r16: 'terminus-16', b16: 'terminus-16-bold', b20: 'terminus-20-bold', b24: 'terminus-24-bold'};
const fonts = Object.fromEntries(Object.entries(FONT_IDS).map(([k, id]) => [k, parseBdf(window.FONT_DATA[id])]));
// Double-size versions for 2x panels (used by the renderer only on such profiles).
const HI_IDS = {r12: 'terminus-24', r14: 'terminus-28', r16: 'terminus-32', b16: 'terminus-32-bold'};
for (const [k, id] of Object.entries(HI_IDS)) fonts[k].hi = parseBdf(window.FONT_DATA[id]);

// ---- Persistent state ----
// One current game (any type) plus the previous one, so Undo right after starting a
// new game brings the old one back. Games carry startedAt/updatedAt (ms) for the menu.
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (s?.v === 2) return s; // history added later in v2; older saves simply have none
    const old = JSON.parse(localStorage.getItem(OLD_STORE)); // prototype 0.1 data
    if (old?.v === 1) return {v: 2, game: old.game, prevGame: old.prevGame, settings: old.settings};
  } catch {}
  return null;
}
const saved = load();
let game = isValidGame(saved?.game) ? saved.game : null;
let prevGame = isValidGame(saved?.prevGame) ? saved.prevGame : null;
// Game history (src/session.js): one row per game, newest first, capped at 200. Each row
// keeps the whole game, so a finished game can be opened read only. Kept in step with
// the current game: a finished (or ended) game has a row; if Undo reopens it, the row
// goes away. A game replaced while unfinished is kept, marked.
let history = Array.isArray(saved?.history) ? saved.history : [];
// Optional history sync state (the sync code is at the end of this file).
const SYNC_STORE = 'einkScorer.sync';
let sync = {server: '', key: '', off: false, cursor: 0, known: {}, lastOk: 0, lastError: ''};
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
const settings = {...DEFAULT_SETTINGS, ...saved?.settings};
if (!PROFILES[settings.profile] || !saved?.settings?.profile) {
  // Saves from before device profiles: move to the default device and its timings.
  Object.assign(settings, {profile: DEFAULT_PROFILE, ...PROFILES[DEFAULT_PROFILE].panel, zoom: 0});
}
let profile = PROFILES[settings.profile];
setProfile(profile);
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({v: 2, game, prevGame, settings, history}));
  } catch {}
}
function fresh(id, players, teams) {
  const now = Date.now();
  return {...newGame(GAMES[id], players.slice(0, GAMES[id].maxPlayers), teams), startedAt: now, updatedAt: now};
}
function describeDate(ms) {
  if (!ms) return 'Date unknown';
  const d = new Date(ms);
  const day = d.toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  const time = d.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'});
  return `${day}, ${time}`;
}

// ---- UI state ----
const ui = {
  screen: 'home', // a power-up shows the menu with Resume ready; wake from sleep does not
  picker: null,
  page: null, // rounds games: first visible row, null = follow the newest
  focusCol: 0,
  focusIndex: -1,
  showFocus: false,
  sleeping: false,
  waking: false,
  message: game ? 'Welcome back.' : '',
  hint: '',
  entry: '', // digits typed on the picker keypad
};
let layout = {hits: [], focusables: []};

// ---- Display ----
const canvas = $('panel');
const frameCanvas = document.createElement('canvas');
const fctx = frameCanvas.getContext('2d', {willReadFrequently: true});
const stats = {partial: 0, full: 0, mode: 'idle', busyMs: 0, since: 0};
let display = null;
// (Re)build the simulated panel for the current device profile.
function setupDisplay() {
  display?.dispose();
  setProfile(profile);
  frameCanvas.width = W * profile.scale;
  frameCanvas.height = H * profile.scale;
  Object.assign(stats, {partial: 0, full: 0, mode: 'idle', busyMs: 0});
  display = createEpaperDisplay(canvas, {
    width: W * profile.scale,
    height: H * profile.scale,
    partialMs: settings.partialMs,
    fullMs: settings.fullMs,
    fullEvery: settings.fullEvery,
    // Large panels skip the 2x grain backing: it would be 10M pixels per frame.
    scale: profile.scale === 2 ? 1 : 2,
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
  const dev = document.querySelector('.device');
  dev.classList.toggle('portrait', profile.keysAt === 'side');
  dev.classList.toggle('keys-top', profile.keysAt === 'top');
  // Keys: the E1003 has ↻ ← → (no Undo key: Undo is on screen, or hold ↻).
  const e1003 = profile.keys === 'e1003';
  document.querySelector('[data-btn=select]').textContent = e1003 ? '↻' : 'Select';
  document.querySelector('[data-btn=undo]').hidden = e1003;
  $('keysNote').textContent = e1003
    ? (profile.keysAt === 'near' ? 'Keys ↻ ← → are on the edge nearest you when it lies flat; firmware swaps ← and → for the 180° flip. ' : '') + '↻ acts as Select (hold: undo).'
    : '';
  $('deviceName').textContent = profile.short;
}

// CSS size of the panel: "fit" sizes it to the window height (never below 60% or above
// 125% of one logical pixel per CSS pixel); a fixed zoom is logical pixels x zoom.
function panelCssWidth() {
  const reserve = H > W ? 150 : 260;
  const fit = Math.max(0.6, Math.min(1.25, (window.innerHeight - reserve) / H));
  return W * (settings.zoom || fit);
}
function applyPanelSettings() {
  const p = display.panel;
  p.partialMs = settings.partialMs;
  p.fullMs = settings.fullMs;
  p.fullEvery = settings.fullEvery >= 21 ? Infinity : settings.fullEvery;
  display.setEnabled(settings.realistic);
  document.documentElement.style.setProperty('--pw', `${Math.round(panelCssWidth())}px`);
}
window.addEventListener('resize', () => !settings.zoom && applyPanelSettings());

let overlayWasOpen = false;
function redraw({full = false} = {}) {
  history = syncHistory(history, game);
  ui.syncOn = !!sync.server;
  ui.syncNote = sync.server ? (sync.lastError ? 'not synced' : sync.lastOk ? 'synced' : 'syncing') : ''; // before drawing, so the menu shows a game the moment it ends
  let st = null;
  if (ui.screen === 'game' && game) {
    const def = defOf(game);
    st = deriveState(def, game);
    if (!ui.picker && ui.focusCol >= game.players.length) ui.focusCol = 0;
    if (ui.focusIndex <= -2 && def.type === 'rounds') {
      // Focus a hand row: -2 = the row being filled, -3-r = row r. Page so it is visible.
      const row = ui.focusIndex === -2 ? st.round : -3 - ui.focusIndex;
      let win = roundsWindow(st, ui.page);
      if (row < win.start || row >= win.start + win.count) {
        ui.page = row >= win.maxStart ? null : row;
        win = roundsWindow(st, ui.page);
      }
      ui.focusIndex = Math.max(0, row - win.start);
    } else if (ui.focusIndex <= -2) ui.focusIndex = 0;
    ui.hint = ui.sleeping || ui.picker ? '' : ui.showFocus ? '◀ ▶ move · Select opens · hold ▶ next player' : '';
    layout = render(fctx, fonts, def, game, st, ui);
  } else if (ui.screen === 'view' && ui.view) {
    // A finished game from the history, read only.
    const vg = ui.view.game;
    st = deriveState(defOf(vg), vg);
    ui.hint = '';
    layout = render(fctx, fonts, defOf(vg), vg, st, {...ui, picker: null, readOnly: true});
  } else if (ui.screen === 'setup') {
    if (ui.keyboard)
      ui.keyboard.suggestions = nameSuggestions({history, games: [game, prevGame], lineup: ui.setup.names.slice(0, ui.setup.count), typed: ui.keyboard.text, now: Date.now()});
    const s = ui.setup;
    const paired = (names) => GAMES[s.id].teams?.[names.length];
    const names = s.names.slice(0, s.count);
    s.pair = paired(names) ? (s.partner === undefined ? partnerOf(names) : s.partner) : undefined;
    s.lastPairing = s.last && paired(s.last) ? pairing(s.last, partnerOf(s.last)) : undefined;
    layout = renderSetup(fctx, fonts, ui.setup, ui);
  } else {
    ui.screen = 'home';
    const recent = game ? {def: defOf(game), game, st: deriveState(defOf(game), game)} : null;
    layout = renderHome(fctx, fonts, recent, ui, describeDate, history);
  }
  if (ui.focusIndex < 0) ui.focusIndex = layout.preferred ?? 0;
  // Closing a dialog leaves its ghost on the sheet: clean it with one full refresh.
  // A dialog that stays open across steps (Rummy player-by-player) refreshes once, at the end.
  const overlayOpen = !!(ui.picker || ui.keyboard || ui.confirmEnd || ui.dealerPick || ui.playerMenu || ui.confirmDelete);
  if (ui.view && !history.some((h) => h.key === ui.view.key)) ui.view = null; // deleted elsewhere
  if (settings.fullOnClose && overlayWasOpen && !overlayOpen && ui.screen !== 'setup') full = true;
  overlayWasOpen = overlayOpen;
  // No automatic (every-N-partials) full refresh while a dialog is open: typing a
  // score should never flash the screen. The close refresh above takes its place.
  display.panel.fullEvery = overlayOpen || settings.fullEvery >= 21 ? Infinity : settings.fullEvery;
  display.submit(frameCanvas, {full});
  save();
  if (history !== syncedRef) scheduleSync();
  showSyncPanel();
  showStats();
  syncPlayersForm();
  window.__state = {game, ui: {...ui}, st}; // for tests
  window.__act = doAction;
}

// ---- Actions ----
const partnerOf = (names) => defaultPartner(names, [game, prevGame, ...history.map((h) => h.game)]);
// Start a game from the setup screen; partners are seated across from each other.
function startSeated(id, names, partner) {
  if (!GAMES[id].teams?.[names.length]) return startNewGame(id, names);
  const {players, teams} = seatPartners(names, partner);
  startNewGame(id, players, teams);
}
function describe(e, g) {
  const def = defOf(g);
  if (def.bidding) return describeEvent(e, g);
  const who = g.players[e.p];
  if (e.t === 'end') return 'game ended';
  if (e.t === 'dealer') return `${who} deals ${def.roundLabel} ${e.r + 1}`;
  if (e.t === 'target') return e.v ? `target set to ${e.v}` : 'target removed';
  if (e.t === 'moon') return `${who} shot the moon · ${def.roundLabel} ${e.r + 1}`;
  if (def.type === 'rounds') return e.t === 'score' ? `${who} · ${def.roundLabel} ${e.r + 1}: ${e.v}` : `${who} · cleared ${def.roundLabel} ${e.r + 1}`;
  const label = (id) => [...def.categories, ...def.counters].find((c) => c.id === id)?.label ?? id;
  if (e.t === 'score') return `${who} · ${label(e.cat)} ${e.v}`;
  if (e.t === 'clear') return `${who} · cleared ${label(e.cat)}`;
  return `${who} · ${label(e.id)} ${e.d > 0 ? '+1' : '−1'}`;
}
// Put the button cursor on the next box that probably needs filling.
function focusNext() {
  const def = defOf(game);
  const st = deriveState(def, game);
  if (def.type === 'rounds') {
    const row = st.hands[st.round] ?? [];
    const p = Math.max(0, game.players.findIndex((_, i) => row[i] === undefined));
    ui.page = null;
    ui.focusCol = p;
    ui.focusIndex = -2; // resolved after render: the cell of the open row
    return;
  }
  if (st.current < 0) return;
  ui.focusCol = st.current;
  const ids = def.sheet.filter((id) => def.categories.some((c) => c.id === id) || def.counters.some((c) => c.id === id));
  ui.focusIndex = Math.max(0, ids.findIndex((id) => st.scores[st.current][id] === undefined && def.categories.some((c) => c.id === id)));
}
function commit(event) {
  try {
    const before = game;
    game = apply(defOf(game), game, event);
    if (game !== before) game = {...game, updatedAt: Date.now()};
    ui.message = `Entered: ${describe(event, game)}`;
    return game !== before;
  } catch (err) {
    ui.message = err.message;
    return false;
  }
}
function openPicker(pk) {
  ui.picker = pk;
  if (pk.p !== undefined) ui.focusCol = pk.p;
  ui.entry = '';
  ui.tableFocus = ui.focusIndex;
  ui.focusIndex = -1; // renderer picks the preferred target
}

// The next step of an open entry dialog: keeps where the sheet's cursor was.
function reopenPicker(pk) {
  const back = ui.tableFocus;
  openPicker(pk);
  ui.tableFocus = back;
}

// Completes a deal/turn order (see completeOrder) and starts play from it.
function finishOrder() {
  const order = ui.dealerPick.order;
  const n = game.players.length;
  order.splice(0, order.length, ...completeOrder(order, n));
  // Columns go into deal order; the first tapped deals the hand being played.
  // Games with a fixed turn order (Farkle) only reorder the columns.
  game = {...reorderPlayers(game, order), updatedAt: Date.now()};
  settings.players = game.players.slice();
  const dealt = defOf(game).dealer;
  if (dealt) commit({t: 'dealer', p: 0, r: deriveState(defOf(game), game).round});
  const seat = ui.dealerPick.mode === 'seat';
  ui.dealerPick = false;
  const st = deriveState(defOf(game), game);
  ui.message = !dealt
    ? `${seat ? 'Turn order updated' : `${game.players[0]} goes first`}. Tap a name at the top to change the order.`
    : seat
      ? `Seating updated. ${game.players[st.dealer]} deals ${defOf(game).roundLabel} ${st.round + 1}.`
      : `${game.players[st.dealer]} deals first. Tap a name at the top to change the dealer or seating.`;
  if (seat) ui.focusIndex = 0;
  focusNext();
}

function doAction(a) {
  const pk = ui.picker;
  switch (a.type) {
    case 'none':
      return;
    case 'cell':
    case 'counter':
      openPicker({p: a.p, id: a.id});
      break;
    case 'bonusBox': {
      // Tap an empty box: one more check. Tap a checked one: one fewer.
      const ctr = defOf(game).counters.find((c) => c.id === a.id);
      const count = deriveState(defOf(game), game).counters[a.p][a.id];
      if (a.i >= ctr.max) ui.message = `${ctr.label}: all ${ctr.max} boxes are checked; tap one to remove a check.`;
      else commit({t: 'count', p: a.p, id: a.id, d: a.i < count ? -1 : 1});
      break;
    }
    case 'hand': {
      // In the hand being played, entry runs player to player; older hands are single edits.
      const seq = a.r >= deriveState(defOf(game), game).round;
      openPicker({p: a.p, r: a.r, seq});
      break;
    }
    case 'bidHand': {
      // Whatever the hand is missing first: bids in turn, then tricks.
      const st = deriveState(defOf(game), game);
      const next = biddingOrder(st, game.players.length, a.r).find((p) => !st.bids[a.r]?.[p]);
      openPicker(next !== undefined ? {kind: 'bid', p: next, r: a.r, seq: true} : {kind: 'took', r: a.r, id: st.tricks[a.r] ? a.id : st.sides[0].id});
      break;
    }
    case 'bidSet': {
      commit({t: 'bid', p: pk.p, r: pk.r, v: a.v, ...(a.blind && {blind: true})});
      const st = deriveState(defOf(game), game);
      const order = biddingOrder(st, game.players.length, pk.r);
      const at = order.indexOf(pk.p);
      const next = pk.edit ? order[at + 1] : order.slice(at + 1).concat(order).find((p) => !st.bids[pk.r]?.[p]);
      if (next !== undefined) reopenPicker({...pk, p: next});
      else closePicker(true);
      break;
    }
    case 'bidBack': {
      const order = biddingOrder(deriveState(defOf(game), game), game.players.length, pk.r);
      const at = order.indexOf(pk.p);
      if (at > 0) reopenPicker({...pk, p: order[at - 1]});
      break;
    }
    case 'editBids': // through everyone's bids again, from the first bidder
      reopenPicker({kind: 'bid', p: biddingOrder(deriveState(defOf(game), game), game.players.length, pk.r)[0], r: pk.r, seq: true, edit: true});
      break;
    case 'tookSide':
      reopenPicker({...pk, id: a.id});
      break;
    case 'tookSet': {
      const n = game.players.length;
      commit({t: 'tricks', r: pk.r, v: fillTricks(defOf(game), deriveState(defOf(game), game), n, pk.r, pk.id, a.v)});
      const st = deriveState(defOf(game), game);
      if (st.complete) closePicker(true);
      else reopenPicker({...pk, id: st.sides.find(({id}) => st.tricks[pk.r][id] === null)?.id ?? pk.id});
      break;
    }
    case 'nilSet':
      commit({t: 'nil', p: a.p, r: pk.r, made: a.made});
      if (deriveState(defOf(game), game).complete) closePicker(true);
      break;
    case 'handClear':
      commit({t: 'clear', r: pk.r});
      closePicker(true);
      break;
    case 'partner':
      ui.setup.partner = a.q;
      ui.focusIndex = Math.max(0, layout.focusables.findIndex((f) => f.action.type === 'partner' && f.action.q === a.q));
      break;
    case 'seq': {
      // Save (dir 0) keeps a typed number and closes, so another box can be tapped out of order.
      if (a.dir === 0) {
        if (/\d/.test(ui.entry || '')) commit({t: 'score', p: pk.p, r: pk.r, v: Number(ui.entry)});
        closePicker(true);
        break;
      }
      // Next / Done saves a typed number first; with nothing typed the box is left as it is.
      if (a.dir > 0 && /\d/.test(ui.entry || '')) return doAction({type: 'choose', v: Number(ui.entry)});
      const next = pk.p + a.dir;
      if (next < 0) break;
      const lt = deriveState(defOf(game), game).lastTurn;
      if (next >= game.players.length || (a.dir > 0 && lt?.r === pk.r && lt.p === pk.p)) closePicker(true);
      else openPicker({...pk, p: next});
      break;
    }
    case 'target':
      openPicker({kind: 'target'});
      break;
    case 'key': {
      const neg = ui.entry.startsWith('-');
      let digits = ui.entry.replace('-', '');
      if (a.k === 'back') {
        if (digits) digits = digits.slice(0, -1);
        else if (neg) return setEntry('');
      } else if (a.k === 'neg') return setEntry(neg ? digits : `-${digits}`);
      else if (digits.length + a.k.length <= (pk?.kind === 'target' ? 5 : maxDigits(defOf(game))))
        digits = (digits + a.k).replace(/^0+(?=\d)/, ''); // keys may be 0-9 or '00'/'50'
      return setEntry((neg ? '-' : '') + digits);
    }
    case 'enter':
      if (!/\d/.test(ui.entry)) break;
      return doAction({type: 'choose', v: Number(ui.entry)});
    case 'choose': {
      let changed;
      // Correcting an earlier hand keeps the page; filling the open hand moves on.
      const openRow = pk.r === undefined || pk.r >= deriveState(defOf(game), game).round;
      if (pk.kind === 'target') changed = commit({t: 'target', v: a.v});
      else if (pk.r !== undefined) changed = commit({t: 'score', p: pk.p, r: pk.r, v: a.v});
      else changed = commit({t: 'score', p: pk.p, cat: pk.id, v: a.v});
      // Back to back until the row is done, or a final round's last turn ends the game.
      if (pk.seq && pk.p + 1 < game.players.length && !deriveState(defOf(game), game).complete) {
        openPicker({...pk, p: pk.p + 1});
        break;
      }
      closePicker((changed || pk.seq) && pk.kind !== 'target' && openRow);
      break;
    }
    case 'moon': {
      // Fills everyone's box for the hand, so entry is done.
      const openRow = pk.r >= deriveState(defOf(game), game).round;
      commit({t: 'moon', p: pk.p, r: pk.r, v: a.v, o: a.o});
      closePicker(openRow);
      break;
    }
    case 'clear':
      commit(pk.r !== undefined ? {t: 'clear', p: pk.p, r: pk.r} : {t: 'clear', p: pk.p, cat: pk.id});
      closePicker(false);
      break;
    case 'count':
      commit({t: 'count', p: pk.p, id: pk.id, d: a.d});
      closePicker(false);
      break;
    case 'cancel':
      closePicker(false);
      break;
    case 'page': {
      const pg = ui.screen === 'view' ? ui.view.game : game;
      const win = roundsWindow(deriveState(defOf(pg), pg), ui.page);
      const next = win.start + a.dir * win.step;
      ui.page = a.dir > 0 && next >= win.maxStart ? null : Math.max(0, next);
      ui.focusIndex = 0;
      break;
    }
    case 'undo':
      return doUndo();
    case 'pickDealer': {
      // Tap order = deal order; tapping a numbered player takes them (and later ones) back.
      const order = ui.dealerPick.order;
      const k = order.indexOf(a.p);
      if (k >= 0) order.splice(k);
      else order.push(a.p);
      if (order.length >= game.players.length - 1) finishOrder();
      break;
    }
    case 'doneDealer':
      if (ui.dealerPick?.order.length) finishOrder();
      break;
    case 'playerMenu':
      ui.tableFocus = ui.focusIndex;
      // No dealer to pick: tapping a name goes straight to the turn order.
      if (!defOf(game).dealer) {
        ui.dealerPick = {order: [], mode: 'seat'};
        ui.focusIndex = -1;
        break;
      }
      ui.playerMenu = {p: a.p};
      ui.focusIndex = -1;
      break;
    case 'closeMenu':
      ui.playerMenu = null;
      ui.focusIndex = ui.tableFocus ?? 0;
      break;
    case 'seating':
      ui.playerMenu = null;
      ui.dealerPick = {order: [], mode: 'seat'};
      ui.focusIndex = -1;
      break;
    case 'resetDealer':
      ui.dealerPick.order = [];
      break;
    case 'skipDealer':
      if (ui.dealerPick?.mode === 'seat') {
        ui.dealerPick = false;
        ui.focusIndex = ui.tableFocus ?? 0;
        break;
      }
      ui.dealerPick = false;
      ui.message = defOf(game).dealer ? 'Dealer not tracked.' : 'Turn order as entered.';
      focusNext();
      break;
    case 'setDealer': {
      ui.playerMenu = null;
      ui.focusIndex = ui.tableFocus ?? 0;
      const st = deriveState(defOf(game), game);
      commit({t: 'dealer', p: a.p, r: st.round});
      ui.message = `${game.players[a.p]} deals ${defOf(game).roundLabel} ${st.round + 1}.`;
      break;
    }
    case 'endGame':
      ui.confirmEnd = true;
      ui.tableFocus = ui.focusIndex;
      ui.focusIndex = -1;
      break;
    case 'keepPlaying':
      ui.confirmEnd = false;
      ui.focusIndex = ui.tableFocus ?? 0;
      break;
    case 'confirmEnd':
      ui.confirmEnd = false;
      commit({t: 'end'});
      Object.assign(ui, {screen: 'home', picker: null, histPage: 0, focusIndex: -1});
      ui.message = 'Game saved to the history. View, then Undo, reopens it.';
      return redraw({full: true});
    case 'histPage': {
      const win = historyWindow(history.length, ui.histPage, ...historyBox());
      ui.histPage = Math.max(0, Math.min(win.maxStart, win.start + a.dir * win.fit));
      ui.focusIndex = Math.max(0, layout.focusables.findIndex((f) => f.action.type === 'histPage' && f.action.dir === a.dir));
      break;
    }
    case 'newGame':
      return openSetup(game.gameId);
    case 'setupSame':
      return startSeated(ui.setup.id, ui.setup.last, partnerOf(ui.setup.last));
    case 'setupCount':
      ui.setup.count = a.n;
      ui.focusIndex = Math.max(0, layout.focusables.findIndex((f) => f.action.n === a.n));
      break;
    case 'setupStart':
      return startSeated(ui.setup.id, ui.setup.names.slice(0, ui.setup.count), ui.setup.pair);
    case 'editName':
      ui.keyboard = {i: a.i, text: ui.setup.names[a.i].startsWith('Player ') ? '' : ui.setup.names[a.i], from: ui.focusIndex};
      ui.focusIndex = -1;
      break;
    case 'kb': {
      const kb = ui.keyboard;
      if (a.k === 'back') kb.text = kb.text.slice(0, -1);
      else if (a.k === 'clear') kb.text = '';
      else if (kb.text.length < 12) {
        // Capitalize the first letter of each word, lower-case the rest.
        const upper = !kb.text || kb.text.endsWith(' ');
        if (!(a.k === ' ' && (!kb.text || kb.text.endsWith(' ')))) kb.text += upper ? a.k.toUpperCase() : a.k.toLowerCase();
      }
      break;
    }
    case 'kbPick':
      ui.keyboard.text = a.name;
      return doAction({type: 'kbDone'});
    case 'kbDone': {
      const kb = ui.keyboard;
      ui.setup.names[kb.i] = kb.text.trim() || `Player ${kb.i + 1}`;
      ui.keyboard = null;
      ui.focusIndex = kb.from ?? 0;
      break;
    }
    case 'openHistory': {
      const row = history.find((h) => h.key === a.key);
      if (!row) break;
      const vg = rowGame(row);
      ui.message = '';
      if (!vg) {
        // Saved before full games were kept: only the summary exists.
        ui.confirmDelete = {key: a.key, summary: true};
        ui.tableFocus = ui.focusIndex;
        ui.focusIndex = -1;
        break;
      }
      ui.view = {key: a.key, game: vg};
      ui.screen = 'view';
      ui.page = null;
      ui.focusIndex = 0;
      ui.message = '';
      return redraw({full: true});
    }
    case 'closeView':
      ui.view = null;
      ui.confirmDelete = null;
      ui.screen = 'home';
      ui.focusIndex = -1;
      ui.message = '';
      return redraw({full: true});
    case 'askDelete':
      ui.confirmDelete = {key: a.key};
      ui.tableFocus = ui.focusIndex;
      ui.focusIndex = -1;
      break;
    case 'cancelDelete':
      ui.confirmDelete = null;
      ui.focusIndex = ui.tableFocus ?? 0;
      break;
    case 'doDelete':
      ({history, game, prevGame} = deleteGame({history, game, prevGame}, a.key));
      ui.confirmDelete = null;
      ui.view = null;
      ui.screen = 'home';
      ui.histPage = Math.min(ui.histPage || 0, Math.max(0, history.length - 1));
      ui.focusIndex = -1;
      ui.message = 'Game deleted from the history.';
      return redraw({full: true});
    case 'home':
      ui.screen = 'home';
      ui.view = null;
      ui.confirmDelete = null;
      ui.histPage = 0;
      ui.confirmEnd = false;
      ui.setup = null;
      ui.keyboard = null;
      ui.picker = null;
      ui.focusIndex = -1;
      ui.message = '';
      return redraw({full: true});
    case 'resume':
      ui.screen = 'game';
      ui.page = null;
      ui.message = `Resumed ${defOf(game).name}.`;
      focusNext();
      return redraw({full: true});
    case 'start':
      return openSetup(a.id);
  }
  redraw();
}
// New-game setup: count and names, with "same players as last game" one tap away.
function openSetup(id) {
  const def = GAMES[id];
  let last = settings.players ?? game?.players ?? null;
  if (last && last.length < def.minPlayers) last = null; // too few to play this one again
  const names = Array.from({length: 4}, (_, i) => last?.[i] ?? `Player ${i + 1}`);
  ui.setup = {id, last: last ? last.slice(0, def.maxPlayers) : null, count: Math.min(last?.length ?? 2, def.maxPlayers), names};
  ui.screen = 'setup';
  ui.keyboard = null;
  ui.picker = null;
  ui.focusIndex = -1;
  ui.message = '';
  redraw({full: true});
}
function setEntry(v) {
  ui.entry = v;
  redraw();
}
function closePicker(advance) {
  if (!ui.picker) return;
  ui.picker = null;
  ui.focusIndex = ui.tableFocus ?? 0;
  if (advance) focusNext();
}
function doUndo() {
  if (ui.keyboard) return doAction({type: 'kbDone'});
  if (ui.confirmDelete) return doAction({type: 'cancelDelete'});
  if (ui.screen === 'view') return doAction({type: 'closeView'});
  if (ui.dealerPick) return doAction({type: 'skipDealer'});
  if (ui.playerMenu) return doAction({type: 'closeMenu'});
  if (ui.confirmEnd) return doAction({type: 'keepPlaying'});
  if (ui.screen === 'setup') return doAction({type: 'home'});
  if (ui.picker) {
    closePicker(false);
  } else if (ui.screen === 'home') {
    if (prevGame) {
      game = prevGame;
      prevGame = null;
      ui.message = 'Brought back the previous game.';
    } else ui.message = 'Nothing to undo here.';
  } else if (game.events.length) {
    ui.message = `Undid: ${describe(game.events.at(-1), game)}`;
    game = {...undo(game), updatedAt: Date.now()};
    ui.page = null;
  } else if (prevGame) {
    game = prevGame;
    prevGame = null;
    ui.message = `Brought back the previous ${defOf(game).name} game.`;
  } else ui.message = 'Nothing to undo.';
  redraw();
}
function startNewGame(id, players, teams) {
  settings.players = players.slice();
  ui.setup = null;
  ui.keyboard = null;
  if (game?.events.length) {
    prevGame = game;
    if (!deriveState(defOf(game), game).complete) history = putHistory(history, historyRow(game, false));
  }
  game = fresh(id, players, teams);
  ui.screen = 'game';
  ui.picker = null;
  ui.page = null;
  ui.focusCol = 0;
  ui.focusIndex = 0;
  ui.message = prevGame ? 'New game. Undo brings back the last one.' : 'New game.';
  focusNext();
  // Games that track the dealer ask who deals first; turn-order games who goes first.
  ui.dealerPick = (GAMES[id].dealer || GAMES[id].turnOrder) && players.length > 1 ? {order: []} : false;
  if (ui.dealerPick) ui.focusIndex = -1;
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
    wake();
    return;
  }
  if (btn === 'power') return sleep();
  if (btn === 'undo' && held) return doAction({type: 'home'});
  if (btn === 'undo' || (btn === 'select' && held)) return doUndo();
  if (!ui.showFocus) {
    // The first button press after touch only reveals the cursor, so a stray press
    // never enters anything.
    ui.showFocus = true;
    if (!ui.picker && ui.screen === 'game') focusNext();
    return redraw();
  }
  if (btn === 'next' || btn === 'prev') {
    const dir = btn === 'next' ? 1 : -1;
    if (held && !ui.picker && ui.screen === 'game') {
      const n = game.players.length;
      const row = layout.focusables[ui.focusIndex]?.r;
      ui.focusCol = (ui.focusCol + dir + n) % n;
      if (row !== undefined) ui.focusIndex = -3 - row; // keep the same hand row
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
// Touch: a tap hits a target on release; a vertical swipe pages a rounds sheet
// (swipe down = earlier hands); a swipe down that starts in the header goes home.
let touchStart = null;
const toPanel = (ev) => {
  const r = canvas.getBoundingClientRect();
  return {x: ((ev.clientX - r.left) * W) / r.width, y: ((ev.clientY - r.top) * H) / r.height};
};
canvas.addEventListener('pointerdown', (ev) => {
  ev.preventDefault();
  canvas.setPointerCapture?.(ev.pointerId);
  bumpIdle();
  if (ui.sleeping || ui.waking) {
    flashNote('Touch is off while asleep. Press any button to wake.');
    touchStart = null;
    return;
  }
  touchStart = toPanel(ev);
});
canvas.addEventListener('pointerup', (ev) => {
  if (!touchStart) return;
  const start = touchStart;
  touchStart = null;
  const {x, y} = toPanel(ev);
  const dy = y - start.y;
  ui.showFocus = false;
  if (Math.abs(dy) > 40 && Math.abs(dy) > Math.abs(x - start.x) && ui.screen === 'home' && start.y >= historyBox()[0]) {
    const win = historyWindow(history.length, ui.histPage, ...historyBox());
    if ((dy > 0 && win.up) || (dy < 0 && win.down)) return doAction({type: 'histPage', dir: dy > 0 ? -1 : 1});
    return;
  }
  if (Math.abs(dy) > 40 && Math.abs(dy) > Math.abs(x - start.x) && (ui.screen === 'game' || ui.screen === 'view') && !ui.picker && !ui.confirmEnd && !ui.confirmDelete) {
    const pg = ui.screen === 'view' ? ui.view.game : game;
    if (start.y < 30 && dy > 0) return doAction({type: ui.screen === 'view' ? 'closeView' : 'home'});
    if (defOf(pg).type === 'rounds') {
      const win = roundsWindow(deriveState(defOf(pg), pg), ui.page);
      if ((dy > 0 && win.up) || (dy < 0 && win.down)) return doAction({type: 'page', dir: dy > 0 ? -1 : 1});
    }
    return;
  }
  const hit = layout.hits.find((h) => start.x >= h.x && start.x < h.x + h.w && start.y >= h.y && start.y < h.y + h.h);
  if (hit) doAction(hit.action);
});
canvas.addEventListener('pointercancel', () => (touchStart = null));
for (const el of document.querySelectorAll('[data-btn]')) {
  let timer = null;
  let held = false;
  const name = el.dataset.btn;
  el.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    el.setPointerCapture?.(ev.pointerId);
    held = false;
    el.classList.add('down');
    if (name !== 'power')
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
  if (ui.keyboard && !ui.sleeping) {
    if (/^[a-zA-Z ]$/.test(ev.key)) {
      ev.preventDefault();
      return doAction({type: 'kb', k: ev.key.toUpperCase()});
    }
    if (ev.key === 'Backspace') {
      ev.preventDefault();
      return doAction({type: 'kb', k: 'back'});
    }
    if (ev.key === 'Enter' || ev.key === 'Escape') {
      ev.preventDefault();
      return doAction({type: 'kbDone'});
    }
  }
  const def = game && defOf(game);
  const pickerRow = ui.picker && def.type === 'sheet' && def.categories.find((c) => c.id === ui.picker.id);
  const keypad = ui.picker && !['bid', 'took'].includes(ui.picker.kind) && !(pickerRow?.keypad === false) && !def.counters?.some((c) => c.id === ui.picker.id);
  if (keypad && !ui.sleeping && (/^[0-9]$/.test(ev.key) || ev.key === '-')) {
    bumpIdle();
    ui.focusIndex = 11; // OK key, so Enter commits
    ui.showFocus = true;
    return doAction({type: 'key', k: ev.key === '-' ? 'neg' : ev.key});
  }
  if (ev.key === 'Escape' || ev.key === 'm' || ev.key === 'M') {
    ev.preventDefault();
    bumpIdle();
    return doAction(ui.picker ? {type: 'cancel'} : ui.confirmEnd ? {type: 'keepPlaying'} : ui.confirmDelete ? {type: 'cancelDelete'} : ui.screen === 'view' ? {type: 'closeView'} : ui.dealerPick ? {type: 'skipDealer'} : ui.playerMenu ? {type: 'closeMenu'} : {type: 'home'});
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
$('fullOnClose').checked = settings.fullOnClose;
$('fullOnClose').addEventListener('change', (e) => {
  settings.fullOnClose = e.target.checked;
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
  Object.assign(settings, {...profile.panel, realistic: true});
  for (const k of ['partialMs', 'fullMs', 'fullEvery']) {
    $(k).value = settings[k];
    $(k).dispatchEvent(new Event('input'));
  }
  $('realistic').checked = true;
  applyPanelSettings();
  save();
});

// Players: names for the current game (or the next one when none is in progress).
const currentPlayers = () => game?.players ?? settings.players ?? DEFAULT_PLAYERS;
function renderPlayerInputs() {
  const n = Number($('playerCount').value);
  for (let i = 0; i < 4; i++) {
    const el = $(`name${i}`);
    el.closest('label').hidden = i >= n;
    if (!el.value) el.value = currentPlayers()[i] ?? `Player ${i + 1}`;
  }
}
let syncedFor = undefined;
function syncPlayersForm() {
  const key = game ? `${game.gameId}:${game.startedAt}:${game.players.join('|')}` : 'none';
  if (key === syncedFor) return; // don't overwrite what someone is typing
  syncedFor = key;
  const players = currentPlayers();
  $('playerCount').value = String(players.length);
  for (let i = 0; i < 4; i++) $(`name${i}`).value = players[i] ?? '';
  renderPlayerInputs();
}
$('playerCount').addEventListener('change', renderPlayerInputs);
$('players').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const n = Number($('playerCount').value);
  const names = Array.from({length: n}, (_, i) => $(`name${i}`).value.trim().slice(0, 14) || `Player ${i + 1}`);
  settings.players = names;
  if (!game) {
    ui.message = 'Players saved for the next game.';
    redraw();
  } else if (n === game.players.length) {
    game = {...game, players: names};
    ui.message = 'Names updated.';
    redraw();
  } else startNewGame(game.gameId, names);
  flashNote('Saved.');
});
let confirmTimer = null;
$('newGame').addEventListener('click', (ev) => {
  const b = ev.currentTarget;
  if (!game) return doAction({type: 'home'});
  if (b.dataset.confirm) {
    delete b.dataset.confirm;
    b.textContent = 'New game';
    clearTimeout(confirmTimer);
    openSetup(game.gameId);
    return;
  }
  b.dataset.confirm = '1';
  b.textContent = 'Tap again to start over';
  confirmTimer = setTimeout(() => {
    delete b.dataset.confirm;
    b.textContent = 'New game';
  }, 3000);
});
$('home').addEventListener('click', () => doAction({type: 'home'}));

// Testing: replace the current game with a sample one (same players), or clear history.
function fillSample(id) {
  const def = GAMES[id];
  const players = (game?.players ?? settings.players ?? DEFAULT_PLAYERS).slice(0, def.maxPlayers);
  while (players.length < def.minPlayers) players.push(`Player ${players.length + 1}`);
  // Keep a target already chosen in the current game of this kind.
  const target = game?.gameId === id ? deriveState(def, game).target : null;
  startNewGame(id, players);
  const sample = {rummy: sampleRummy, farkle: sampleFarkle, hearts: sampleHearts, spades: sampleSpades}[id];
  const events = sample ? sample(def, players.length, Math.random, target || undefined) : sampleYahtzee(def, players.length);
  ui.dealerPick = false;
  for (const e of events) game = apply(def, game, e);
  game = {...game, updatedAt: Date.now()};
  ui.message = `Sample ${def.name} game. New game or Undo to leave it.`;
  ui.page = null;
  focusNext();
  redraw({full: true});
}
$('sampleYahtzee').addEventListener('click', () => fillSample('yahtzee'));
$('sampleRummy').addEventListener('click', () => fillSample('rummy'));
$('sampleFarkle').addEventListener('click', () => fillSample('farkle'));
$('sampleHearts').addEventListener('click', () => fillSample('hearts'));
$('sampleSpades').addEventListener('click', () => fillSample('spades'));
$('clearHistory').addEventListener('click', (ev) => {
  const b = ev.currentTarget;
  if (!b.dataset.confirm) {
    b.dataset.confirm = '1';
    b.textContent = 'Tap again to clear';
    setTimeout(() => { delete b.dataset.confirm; b.textContent = 'Clear history'; }, 3000);
    return;
  }
  delete b.dataset.confirm;
  b.textContent = 'Clear history';
  history = [];
  // This device only: forget what the server knew, so nothing is deleted there.
  if (sync.server) setSync({known: {}});
  syncedRef = history;
  redraw({full: true});
});

$('profile').value = settings.profile;
$('profile').addEventListener('change', (e) => {
  settings.profile = e.target.value;
  profile = PROFILES[settings.profile];
  Object.assign(settings, profile.panel);
  for (const k of ['partialMs', 'fullMs', 'fullEvery']) {
    $(k).value = settings[k];
    $(`${k}Out`).textContent = k === 'partialMs' ? `${settings[k]} ms` : k === 'fullMs' ? `${(settings[k] / 1000).toFixed(1)} s` : `every ${settings[k]}`;
  }
  ui.picker = null;
  ui.keyboard = null;
  ui.page = null;
  setupDisplay();
  applyPanelSettings();
  redraw({full: true});
});

setupDisplay();
applyPanelSettings();
setPowerUi();
redraw({full: true});
bumpIdle();

// ---- History sync with an optional home server (see src/sync.js, server/) ----
// Offline first: everything is saved here before any network call, and sync runs in the
// background only when a server is set. Same API and rules as the iPad app, with its own
// state (this page keeps a separate history from the iPad app on the same site).
function syncHost() {
  try {
    return new URL(sync.server).host;
  } catch {
    return sync.server;
  }
}
function syncStatus() {
  if (!sync.server) return 'Sync is off. History stays on this device only.';
  if (sync.busy) return 'Syncing…';
  if (sync.lastError) return sync.lastError;
  return sync.lastOk ? `Synced with ${syncHost()}, ${describeDate(sync.lastOk)}.` : 'Not synced yet.';
}
function showSyncPanel() {
  const st = $('syncStatus');
  if (!st) return;
  st.textContent = syncStatus();
  $('syncSave').textContent = sync.server ? 'Sync now' : 'Turn on';
  $('syncOff').disabled = !sync.server;
  if (document.activeElement !== $('syncServer')) $('syncServer').value = sync.server;
  if (document.activeElement !== $('syncKey')) $('syncKey').value = sync.key;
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
  showSyncPanel();
  const sent = history;
  const wasNote = sync.lastError ? 'bad' : sync.lastOk ? 'ok' : '';
  let changed = false;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10000);
  try {
    const res = await fetch(`${sync.server}/api/history/sync`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', ...authHeaders(sync.key)},
      body: JSON.stringify({since: sync.cursor, changes: localChanges(sent, sync.known, Date.now())}),
      signal: ctl.signal,
    });
    if (!res.ok) throw new Error(syncErrorMessage(res.status));
    const data = await res.json();
    if (data?.format !== 'score-keeper-sync' || !Array.isArray(data.changes)) throw new Error("That address doesn't look like a Score Keeper server.");
    // Merge into whatever the history is now (it may have changed while we waited).
    const merged = applyRemote(history, sync.known, data.changes);
    changed = JSON.stringify(merged.history) !== JSON.stringify(history);
    if (history !== sent) syncAgain = true;
    history = merged.history;
    syncedRef = history;
    // Games deleted on another device: drop this device's copies too.
    const deletes = data.changes.filter((c) => !c.row);
    if (deletes.length) {
      const before = game;
      ({game, prevGame} = forgetGames({history, game, prevGame}, deletes));
      if (game !== before) changed = true;
    }
    setSync({cursor: data.cursor, known: merged.known, lastOk: Date.now(), lastError: ''});
    if (manual) flashNote(`History synced with ${syncHost()}.`);
  } catch (err) {
    const msg = err.name === 'AbortError' || err instanceof TypeError
      ? `Couldn't reach ${syncHost()}. Games are saved here and will sync when it's reachable.`
      : err.message;
    setSync({lastError: msg});
    if (manual) flashNote(msg);
  } finally {
    clearTimeout(timer);
    sync.busy = false;
    const nowNote = sync.lastError ? 'bad' : sync.lastOk ? 'ok' : '';
    // Redraw the panel only if something on it changed (each redraw is an e-ink refresh).
    if (changed || (ui.screen === 'home' && nowNote !== wasNote)) redraw();
    else showSyncPanel();
    if (syncAgain) {
      syncAgain = false;
      scheduleSync(500);
    }
  }
}
function saveSyncServer() {
  let server;
  try {
    server = normalizeServer($('syncServer').value, location.protocol);
  } catch (err) {
    return flashNote(err.message.startsWith('This page') ? err.message : "That doesn't look like a web address.");
  }
  if (!server) return flashNote('Type the server address first, for example scores.example.org.');
  const key = $('syncKey').value.trim();
  // A different server starts over: send everything, get everything.
  if (server !== sync.server) setSync({server, key, off: false, cursor: 0, known: {}, lastOk: 0, lastError: ''});
  else if (key !== sync.key) setSync({key, lastError: ''});
  $('syncServer').blur();
  $('syncKey').blur();
  runSync(true);
}
$('syncSave').addEventListener('click', saveSyncServer);
for (const id of ['syncServer', 'syncKey']) {
  $(id).addEventListener('keydown', (ev) => {
    ev.stopPropagation(); // typing here is not the device's keys
    if (ev.key === 'Enter') saveSyncServer();
  });
}
$('syncOff').addEventListener('click', () => {
  setSync({server: '', key: '', off: true, cursor: 0, known: {}, lastOk: 0, lastError: ''});
  flashNote('Sync turned off. History stays on this device.');
  redraw();
});
// Served by the Score Keeper server itself? Then sync with it without being asked.
(async () => {
  if (sync.server || sync.off || !/^https?:$/.test(location.protocol)) return showSyncPanel();
  try {
    const res = await fetch(`${location.origin}/api/health`, {cache: 'no-store'});
    if ((await res.json())?.app === 'score-keeper-sync') {
      setSync({server: location.origin});
      runSync();
    }
  } catch {}
  showSyncPanel();
})();
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && scheduleSync(300));
addEventListener('online', () => scheduleSync(300));
setInterval(() => document.visibilityState === 'visible' && scheduleSync(0), 5 * 60e3);
if (sync.server) scheduleSync(300);

