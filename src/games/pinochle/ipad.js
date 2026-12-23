// Pinochle on the iPad: a sheet with one column per side, and one panel that goes through
// a hand: the bid, each side's meld, and the tricks. Styles are in ipad.css. See
// src/ipad/games.js for what a game can bring.
import {scoreHand, bidFor} from './game.js';
import {addMeld, handNotes, handPanel, isPinochle, moveOnFrom, needNote, nextStop, nextTookSide, openHandAt, pickBidder, pickTookSide, sameStop, saveHand, stopFilled, stopsOf, throwIn, typeHand, valueOf} from './entry.js';
import {closeButton, display, esc, keypad, num, pc} from '../../ipad/parts.js';
import {sidedSheet} from '../../ipad/rounds.js';

// The pinochle itself: the queen of spades and the jack of diamonds.
const PINOCHLE_ART = `<svg viewBox="0 0 96 72" aria-hidden="true">
  <g transform="rotate(-10 40 60)"><rect x="16" y="8" width="38" height="54" rx="6" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>
    <text x="22" y="26" font-family="Fraunces, Georgia, serif" font-weight="700" font-size="17" fill="var(--ink)">Q</text>
    <path d="M35 30c4 5.5 10 8.5 10 14a5 5 0 0 1-8.5 3.5c.2 2.6 1.1 4.5 2.7 6h-8.4c1.6-1.5 2.5-3.4 2.7-6A5 5 0 0 1 25 44c0-5.5 6-8.5 10-14Z" fill="var(--ink)"/></g>
  <g transform="rotate(9 60 60)"><rect x="42" y="8" width="38" height="54" rx="6" fill="var(--accent)" stroke="var(--accent)" stroke-width="2.5"/>
    <text x="48" y="26" font-family="Fraunces, Georgia, serif" font-weight="700" font-size="17" fill="var(--accent-ink)">J</text>
    <path d="m62 29 9 13-9 13-9-13Z" fill="var(--accent-ink)"/></g></svg>`;

const sideNames = (game, ps) => ps.map((p) => `<span style="color:${pc(p)}">${esc(game.players[p])}</span>`).join(' & ');

function pinochleSheet({def, st, G, pk}) {
  return sidedSheet({def, st, G}, {
    act: 'pinHand',
    on: (r, id) => isPinochle(pk) && pk.r === r && pk.step !== 'bid' && pk.s === id,
    cell: (r, id) => ({notes: handNotes(def, G, st, r, id), score: st.results[r]?.[id].score}),
    foot: () => [],
  });
}
// Under the title: the deck, and the bid being played.
function pinochleStatus(def, st) {
  const bid = st.bids[st.round];
  return ` · ${def.variantName}${bid && bid.p !== null ? ` · bid ${bid.v}` : ''}`;
}

function bidStop({def, game, pk}) {
  const who = (p, label) => `<button class="${pk.p === p ? 'on' : ''}" data-act="pinBidder" data-p="${p ?? ''}">${label}</button>`;
  return `<div class="pinwho">${game.players.map((n, p) => who(p, sideNames(game, [p]))).join('')}${who(null, 'No bid')}</div>
    <div class="pgrid"><div>${pk.p === null ? '<div class="note">Everyone scores their meld and tricks.</div>' : display(String(pk.v), '')}</div>${keypad(false)}</div>`;
}
function meldStop({def, pk}) {
  const v = valueOf(pk);
  const table = def.melds
    .map((m) => `<div><small>${m.name}</small><span>${m.values.map((x, i) => `<button data-act="pinMeld" data-v="${x}" aria-label="${esc(m.name)}, ${i + 1}">${x}</button>`).join('')}</span></div>`)
    .join('');
  return `<div class="pgrid"><div class="pinmelds ${def.melds[0].values.length > 2 ? 'many' : ''}">${table}</div>
    <div class="pinsum"><div class="pinadd"><span class="note">${pk.parts.length > 1 ? pk.parts.join(' + ') : v ? '' : 'Tap melds, or type the total'}</span>${display(v ? String(v) : '', '0')}</div>${keypad(false)}</div></div>`;
}
function tricksStop({def, st, game, pk}) {
  const bid = bidFor(def, st, pk.r);
  // What the hand comes to with the tricks as typed so far.
  const res = scoreHand(st.sides, bid, st.melds[pk.r], pk.row);
  const rows = st.sides
    .map(({id, ps}) => {
      const meld = st.melds[pk.r]?.[id];
      const mine = ps.includes(bid?.p);
      const notes = [mine && `bid ${bid.v}`, meld !== undefined && `meld ${meld}`, mine && !res && meld !== undefined && needNote(bid.v, meld), res && (res[id].thrown && mine ? 'thrown in' : !res[id].made ? 'set' : res[id].lost ? 'meld lost' : ''), res && `<b>${res[id].score > 0 ? '+' : ''}${num(res[id].score)}</b>`];
      return `<button class="${id === pk.s ? 'on' : ''}" data-act="pinSide" data-s="${id}"><span>${sideNames(game, ps)}</span><strong>${pk.row[id] ?? '–'}</strong><small>${notes.filter(Boolean).join(' · ')}</small></button>`;
    })
    .join('');
  return `<div class="pgrid"><div class="pintook">${rows}<div class="pinrest"><span class="note">${def.trickPoints} in all</span>${bid && bid.p !== null ? `<button class="chip" data-act="pinThrow">${esc(game.players[bid.p])} threw it in</button>` : ''}</div></div>${keypad(false)}</div>`;
}

function pinochlePanel(c) {
  const {def, st, game, pk} = c;
  const stops = stopsOf(st);
  const tabs = stops
    .map((x, i) => {
      const label = x.step === 'bid' ? 'Bid' : x.step === 'tricks' ? 'Tricks' : `${st.sides.find(({id}) => id === x.s).ps.map((p) => esc(game.players[p])).join(' & ')}`;
      return `<button class="${sameStop(x, pk) ? 'on' : ''} ${stopFilled(def, st, pk.r, x) ? 'in' : ''}" data-act="pinStop" data-i="${i}">${label}</button>`;
    })
    .join('');
  const title = pk.step === 'bid' ? 'Who won the bid?' : pk.step === 'tricks' ? 'Points in tricks' : `${sideNames(game, st.sides.find(({id}) => id === pk.s).ps)}`;
  const next = nextStop(def, st, pk);
  return `<div class="ph"><div class="grow"><h3>${title}</h3><div class="what">${def.roundLabel} ${pk.r + 1}${pk.step === 'meld' ? ' · meld' : ''}</div></div>${closeButton}</div>
    <div class="pintabs">${tabs}</div><div class="pinstop">${{bid: bidStop, meld: meldStop, tricks: tricksStop}[pk.step](c)}</div>
    <div class="acts">${st.bids[pk.r] || st.melds[pk.r] || st.tricks[pk.r] ? '<button class="btn danger" data-act="pinClear">Clear hand</button>' : ''}<button class="btn primary" data-act="pinNext">${next ? 'Next' : 'Done'}</button></div>`;
}

const goOn = (app) => moveOnFrom(app, app.openPanel, () => app.closePanel(true));
// Leaving the panel some other way keeps what was entered; the shared action then goes on.
const keepHand = (a, app) => (saveHand(app), false);

export const PINOCHLE_IPAD = {
  art: PINOCHLE_ART,
  blurb: 'Bid, meld and tricks, single or double deck',
  sheet: pinochleSheet,
  status: pinochleStatus,
  panels: {pinochle: pinochlePanel},
  opens: ['pinHand'],
  actions: {
    pinHand(a, app) {
      saveHand(app);
      app.openPanel(openHandAt(app.def, app.state(), Number(a.r), Number(a.s)));
    },
    pinStop(a, app) {
      const {r} = app.pk;
      saveHand(app);
      const st = app.state();
      app.openPanel(handPanel(app.def, st, r, stopsOf(st)[Number(a.i)]));
    },
    pinBidder: (a, app) => pickBidder(app.pk, a.p === '' ? null : Number(a.p)),
    pinMeld: (a, app) => addMeld(app.def, app.pk, Number(a.v)),
    pinSide: (a, app) => pickTookSide(app.pk, Number(a.s)),
    pinThrow(a, app) {
      throwIn(app);
      app.closePanel(true);
    },
    pinNext: (a, app) => goOn(app),
    pinClear(a, app) {
      app.commit({t: 'clear', r: app.pk.r});
      app.closePanel();
    },
    // The shared keypad and keyboard; with the target panel open these are the shared ones.
    key(a, app) {
      if (!isPinochle(app.pk)) return false;
      if (/^(\d|back)$/.test(a.k)) typeHand(app.def, app.state(), app.pk, String(a.k));
    },
    ok(a, app) {
      if (!isPinochle(app.pk)) return false;
      if (!nextTookSide(app.state(), app.pk)) goOn(app);
    },
    close(a, app) {
      if (!isPinochle(app.pk)) return false;
      saveHand(app);
      app.closePanel(true);
    },
    home: keepHand,
    target: keepHand,
    end: keepHand,
    cancel: keepHand,
    // Undo with something entered but not saved yet drops just that.
    undo(a, app) {
      if (!isPinochle(app.pk) || !app.pk.changed) return false;
      app.closePanel();
      app.say('Entry dropped.');
    },
  },
};
