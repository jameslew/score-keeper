// Pinochle on the iPad: a sheet with one column per side, and one panel that goes through
// a hand, one question per screen (see flow.js). Styles are in ipad.css. See
// src/ipad/games.js for what a game can bring.
import {bidFor} from './game.js';
import {handNotes, isPinochle, needNote, pickTookSide, saveHand, stopFilled, stopsOf, valueOf} from './entry.js';
import {goBack, goForward, goToPart, openHandScreen, openMeldTable, screenAfter, tapBidder, tapMeld, throwHandIn, typeOnScreen} from './flow.js';
import {I, closeButton, esc, keypad, num, pc} from '../../ipad/parts.js';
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
    // The box being entered; the whole hand for "who won the bid" and the summary.
    on: (r, id) => isPinochle(pk) && pk.r === r && (pk.step === 'bid' && pk.ask === 'amount' ? st.sides.find((x) => x.id === id).ps.includes(pk.p) : pk.s === undefined || pk.s === id),
    cell: (r, id) => ({notes: handNotes(def, G, st, r, id), score: st.results[r]?.[id].score}),
    foot: () => [],
  });
}
// Under the title: the bid being played, and the deck.
function pinochleStatus(def, st) {
  const bid = st.bids[st.round];
  return `${bid && bid.p !== null ? ` · bid ${bid.v}` : ''} · ${def.variantName}`;
}

const sideOfStop = (st, pk) => st.sides.find(({id}) => id === pk.s).ps;
const plainNames = (game, ps) => ps.map((p) => esc(game.players[p])).join(' & ');
const amountBox = (label, v, more = '') => `<div class="pinnum"><span>${label}</span>${more}<strong>${v}</strong></div>`;

// Each screen: {title, what (the line under it), body, keys (the keypad), main (its button)}
function whoScreen({st, game, pk}) {
  const who = (p, label) => `<button class="${pk.p === p ? 'on' : ''}" data-act="pinBidder" data-p="${p ?? ''}">${label}</button>`;
  const some = st.bids[pk.r] || st.melds[pk.r] || st.tricks[pk.r];
  return {
    title: 'Who won the bid?',
    body: `<div class="pinwho">${game.players.map((n, p) => who(p, sideNames(game, [p]))).join('')}${who(null, 'No bid this hand')}</div>`,
    main: some ? '<button class="btn danger" data-act="pinClear">Clear hand</button>' : '',
  };
}
function amountScreen({game, pk}) {
  return {title: `What was ${esc(game.players[pk.p])}’s bid?`, body: amountBox('Bid', pk.v), keys: true};
}
function meldScreen({def, st, game, pk}) {
  const ps = sideOfStop(st, pk), bid = st.bids[pk.r];
  const title = `${plainNames(game, ps)}’s meld`;
  if (!pk.table) {
    const at = st.sides.findIndex(({id}) => id === pk.s) + 1;
    return {
      title,
      what: `${ps.length > 1 ? 'Side' : 'Player'} ${at} of ${st.sides.length}${ps.includes(bid?.p) ? ` · bid ${bid.v}` : ''}`,
      body: `${amountBox('Meld', valueOf(pk))}<button class="btn" data-act="pinTable">Add it up from the cards</button>`,
      keys: true,
    };
  }
  const times = def.melds[0].values.map((_, k) => `<small>${['Single', 'Double', 'Triple', 'Quad'][k]}</small>`).join('');
  const rows = def.melds.map(
    ({name, values}, m) =>
      `<div><span>${name}</span>${values.map((v, k) => `<button class="${pk.taps.some((t) => t?.m === m && t.k === k) ? 'on' : ''}" data-act="pinMeld" data-m="${m}" data-k="${k}" aria-label="${esc(name)}, ${v}">${v}</button>`).join('')}</div>`,
  );
  const half = Math.ceil(rows.length / 2);
  rows.splice(half, 0, `<div class="second"><span></span>${times}</div>`); // shown when there are two columns
  return {
    title,
    what: pk.parts.map((v, i) => `${pk.taps[i]?.name ?? ''} ${v}`).join(' + ') || 'Tap each meld',
    body: `${amountBox('Meld', valueOf(pk), `<button data-act="key" data-k="back" aria-label="Take off the last meld">${I.del}</button>`)}
      <div class="pinmelds" style="--times:${def.melds[0].values.length};--rows:${half + 1}"><div><span></span>${times}</div>${rows.join('')}</div>`,
  };
}
function tricksScreen({def, st, game, pk}) {
  const bid = bidFor(def, st, pk.r);
  const bidder = bid && bid.p !== null ? esc(game.players[bid.p]) : '';
  const meld = bidder && st.melds[pk.r]?.[st.sides.find(({ps}) => ps.includes(bid.p)).id];
  const rest = st.sides.find(({id}) => pk.row[id] !== null && !pk.typed.includes(id));
  const sum = st.sides.reduce((a, {id}) => a + (pk.row[id] ?? 0), 0);
  const off = sum > def.trickPoints || (sum !== def.trickPoints && st.sides.every(({id}) => pk.row[id] !== null));
  return {
    title: 'Points taken in tricks',
    what: Number.isInteger(meld) ? `${bidder} ${needNote(bid.v, meld)} to make ${bid.v}` : '',
    body: `<div class="pintook">${st.sides
      .map(({id, ps}) => `<button class="${id === pk.s ? 'on' : ''} ${id === rest?.id ? 'rest' : ''}" data-act="pinSide" data-s="${id}"><span>${sideNames(game, ps)}</span><strong>${pk.row[id] ?? '–'}</strong></button>`)
      .join('')}</div>
      <div class="pinrest"><span class="note">${off ? `Adds up to ${sum}, not ${def.trickPoints}` : rest ? `${plainNames(game, rest.ps)} gets what’s left of ${def.trickPoints}` : `${def.trickPoints} in all`}</span>${bidder ? `<button class="chip" data-act="pinThrow">${bidder} threw it in</button>` : ''}</div>`,
    keys: true,
  };
}
function summaryScreen({def, st, game, pk}) {
  const bid = bidFor(def, st, pk.r), res = st.results[pk.r];
  const own = bid.p !== null && res[st.sides.find(({ps}) => ps.includes(bid.p)).id];
  const who = own && esc(game.players[bid.p]);
  return {
    title: !own ? `${def.roundLabel} ${pk.r + 1}` : own.thrown ? `${who} threw it in` : own.made ? `${who} made the bid` : `${who} was set`,
    what: !own ? 'No bid' : own.thrown ? `Bid ${bid.v}` : `Bid ${bid.v}, took ${(own.lost ? 0 : own.meld) + own.took}`,
    body: `<table class="pinsum"><tr><th></th><th>Meld</th><th>Tricks</th><th>Score</th></tr>${st.sides
      .map(({id, ps}) => `<tr><th>${sideNames(game, ps)}</th><td>${res[id].lost ? `<s>${res[id].meld}</s>` : res[id].meld}</td><td>${res[id].took}</td><td><b>${num(res[id].score)}</b></td></tr>`)
      .join('')}</table>${st.sides.some(({id}) => res[id].lost) ? '<div class="note">Meld doesn’t count without a point in tricks.</div>' : ''}`,
  };
}

function pinochlePanel(c) {
  const {def, st, game, pk} = c;
  const s = {bid: pk.ask === 'who' ? whoScreen : amountScreen, meld: meldScreen, tricks: tricksScreen, summary: summaryScreen}[pk.step](c);
  const parts = ['bid', 'meld', 'tricks'].map((step) => {
    const done = pk.step !== step && stopsOf(st).every((x) => x.step !== step || stopFilled(def, st, pk.r, x));
    return `<button class="${pk.step === step ? 'on' : done ? 'done' : ''}" data-act="pinPart" data-step="${step}">${done ? '✓ ' : ''}${{bid: 'Bid', meld: 'Meld', tricks: 'Tricks'}[step]}</button>`;
  });
  return `<div class="pinprog">${parts.join('')}</div>
    <div class="ph"><div class="grow"><h3>${s.title}</h3>${s.what ? `<div class="what">${s.what}</div>` : ''}</div>${closeButton}</div>
    <div class="pinstop ${s.keys ? 'typed' : ''}"><div class="pinask">${s.body}</div>${s.keys ? keypad(false) : ''}</div>
    <div class="acts pinacts">${s.main ?? `<button class="btn" data-act="pinBack">Back</button><button class="btn primary" data-act="pinNext"><span>${mainLabel(c)}</span></button>`}</div>`;
}
// The main button says where it goes.
function mainLabel({def, st, game, pk}) {
  if (pk.step === 'summary') return 'Done';
  const open = pk.step === 'tricks' && st.sides.find(({id}) => pk.row[id] === null && id !== pk.s);
  if (open) return `Next: ${plainNames(game, open.ps)}`;
  const next = screenAfter(def, st, pk);
  if (!next) return 'Play the hand';
  if (pk.step === 'tricks' && next.step === 'summary') return 'Finish hand';
  return next.step !== 'meld' ? `Next: ${next.step}` : pk.step === 'bid' ? 'Next: meld' : `Next: ${plainNames(game, sideOfStop(st, next))}`;
}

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
      app.openPanel(openHandScreen(app.def, app.state(), Number(a.r), Number(a.s)));
    },
    pinPart: (a, app) => goToPart(app, a.step),
    pinBidder: (a, app) => tapBidder(app, a.p === '' ? null : Number(a.p)),
    pinTable: (a, app) => openMeldTable(app.pk),
    pinMeld: (a, app) => tapMeld(app.def, app.pk, Number(a.m), Number(a.k)),
    pinSide: (a, app) => pickTookSide(app.pk, Number(a.s)),
    pinThrow: (a, app) => throwHandIn(app),
    pinNext: (a, app) => goForward(app),
    pinBack: (a, app) => goBack(app),
    pinClear(a, app) {
      app.commit({t: 'clear', r: app.pk.r});
      app.closePanel();
    },
    // The shared keypad and keyboard; with the target panel open these are the shared ones.
    key(a, app) {
      if (!isPinochle(app.pk)) return false;
      if (/^(\d|back)$/.test(a.k)) typeOnScreen(app.def, app.state(), app.pk, String(a.k));
    },
    ok(a, app) {
      if (!isPinochle(app.pk)) return false;
      goForward(app);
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
