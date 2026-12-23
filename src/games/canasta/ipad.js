// Canasta on the iPad: a sheet with one column per side, and one panel for a side's hand.
// Styles are in ipad.css. See src/ipad/games.js for what a game can bring.
import {firstMeldFor, scoreTally} from './game.js';
import {isTally, pickTallyField, saveTally, setTally, sideAlong, tallyPanel, typeTally} from './entry.js';
import {closeButton, esc, keypad, num, pc, sidesHeader} from '../../ipad/parts.js';

// A meld fanned out, a red three on top.
const CANASTA_ART = `<svg viewBox="0 0 96 72" aria-hidden="true">
  <g fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"><rect x="12" y="12" width="34" height="50" rx="6" transform="rotate(-16 29 60)"/>
    <rect x="22" y="9" width="34" height="50" rx="6" transform="rotate(-6 39 60)"/></g>
  <g transform="rotate(7 60 60)"><rect x="38" y="8" width="36" height="52" rx="6" fill="var(--accent)" stroke="var(--accent)" stroke-width="2.5"/>
    <text x="44" y="26" font-family="Fraunces, Georgia, serif" font-weight="700" font-size="17" fill="var(--accent-ink)">3</text>
    <path d="M58 52c-7-5.5-10-8.5-10-13a5.4 5.4 0 0 1 10-2.7a5.4 5.4 0 0 1 10 2.7c0 4.5-3 7.5-10 13Z" fill="var(--accent-ink)"/></g></svg>`;

const signed = (v) => (v > 0 ? `+${v}` : num(v));
// What a hand was made of: "1 natural, 2 mixed · red threes +100 · out · cards 345 − 40".
function tallyNotes(t, res) {
  const canastas = [t.natural && `${t.natural} natural`, t.mixed && `${t.mixed} mixed`].filter(Boolean).join(', ');
  return [canastas, res.reds && `red threes ${signed(res.reds)}`, ['', 'went out', 'out concealed'][t.out], `cards ${t.melded}${t.left ? ` − ${t.left}` : ''}`].filter(Boolean);
}
function tallySheet({def, st, G, pk: open}) {
  const pk = isTally(open) ? open : null;
  const last = st.complete ? st.rounds - 1 : Math.max(st.round, st.rounds - 1);
  let body = '';
  for (let r = 0; r <= last; r++) {
    const d = st.dealerOf(r);
    const cells = st.sides
      .map(({id, ps}) => {
        const t = st.tallies[r]?.[id];
        const res = st.results[r]?.[id];
        const on = pk && pk.r === r && pk.s === id;
        return `<td><button class="tallycell ${on ? 'editing' : ''}" data-act="tally" data-r="${r}" data-s="${id}"><span class="made">${t ? tallyNotes(t, res).map((x) => `<span>${x}</span>`).join('') : ''}</span>
          <span class="res"><span class="hv"><span class="hand">${t ? num(res.score) : '–'}</span><span class="run">${t ? num(st.running[r][ps[0]]) : ''}</span></span></span></button></td>`;
      })
      .join('');
    body += `<tr class="${!st.complete && r === st.round ? 'open' : ''}"><th class="lab">${r + 1}${d === null ? '' : `<small>${esc(G.players[d])} dealt</small>`}</th>${cells}</tr>`;
  }
  const foot = st.sides
    .map(({ps}) => {
      const t = st.totals[ps[0]];
      const goal = st.target ? (t >= st.target ? 'reached target' : `${st.target - t} to go`) : '';
      const meld = st.complete ? '' : `first meld ${firstMeldFor(def, t)}`;
      return `<td class="${st.winners.includes(ps[0]) ? 'won-col' : ''}"><div class="cell">${num(t)}<small>${[goal, meld].filter(Boolean).join(' · ')}</small></div></td>`;
    })
    .join('');
  return `<table class="sheet rounds sided tallies ${st.sides.length > 2 ? 'solo' : ''}"><thead><tr><th class="lab">${esc(def.roundLabel)}</th>${sidesHeader(G, st)}</tr></thead>
    <tbody>${body}</tbody><tfoot><tr><th class="lab">Total</th>${foot}</tr></tfoot></table>`;
}

// The entry panel: everything one side notes at the end of a hand.
function tallyEntry({def, st, game, pk}) {
  const sc = def.scoring;
  const d = pk.draft;
  const names = (id) => st.sides.find((s) => s.id === id).ps.map((p) => `<span style="color:${pc(p)}">${esc(game.players[p])}</span>`).join(' & ');
  const at = st.sides.findIndex(({id}) => id === pk.s);
  const field = (k, label) => `<button class="${pk.field === k ? 'on' : ''}" data-act="tallyField" data-k="${k}"><small>${label}</small><b>${d[k]}</b></button>`;
  const stepper = (k, label, each) => `<div class="trow"><span>${label}<small>${each} each</small></span><button class="step" data-act="tallySet" data-k="${k}" data-v="${d[k] - 1}" ${d[k] ? '' : 'disabled'} aria-label="One less">−</button><b>${d[k]}</b><button class="step" data-act="tallySet" data-k="${k}" data-v="${d[k] + 1}" ${d[k] < def.maxCanastas ? '' : 'disabled'} aria-label="One more">+</button></div>`;
  const chips = (k, opts) => `<div class="tchips">${opts.map((text, v) => `<button class="chip ${d[k] === v ? 'on' : ''}" data-act="tallySet" data-k="${k}" data-v="${v}">${text}</button>`).join('')}</div>`;
  const res = scoreTally(def, d);
  const against = res.reds < 0 ? 'Nothing melded, so red threes count against them. ' : '';
  const other = !d.out && st.sides.find(({id}) => id !== pk.s && st.tallies[pk.r]?.[id]?.out);
  const next = pk.seq && sideAlong(st, pk.s, 1) !== undefined;
  return `<div class="ph"><div class="grow"><h3>${names(pk.s)}</h3><div class="what">${def.roundLabel} ${pk.r + 1}${pk.seq ? ` · ${at + 1} of ${st.sides.length}` : ' · correction'}</div></div>${closeButton}</div>
    <div class="pgrid tally"><div class="tcol"><div class="tfields">${field('melded', 'Cards melded')}${field('left', 'Left in hand')}</div>${keypad(false)}<div class="note">${def.cardValues}</div></div>
      <div class="tcol">${stepper('natural', 'Natural canastas', sc.natural)}${stepper('mixed', 'Mixed canastas', sc.mixed)}
        <div class="tline"><span>Red threes</span>${chips('reds', [0, 1, 2, 3, 4])}</div>
        <div class="tline"><span>Went out${other ? `<small>${names(other.id)} did</small>` : ''}</span>${chips('out', ['No', 'Yes', 'Concealed'])}</div>
        <div class="tsum"><small>${against}This hand</small><b>${num(res.score)}</b></div></div></div>
    <div class="acts">${st.tallies[pk.r]?.[pk.s] ? '<button class="btn danger" data-act="tallyClear">Clear</button>' : ''}${pk.seq && at ? '<button class="btn" data-act="tallyBack">Back</button>' : ''}${next ? '<button class="btn" data-act="close">Save</button>' : ''}<button class="btn primary" data-act="tallyNext">${next ? 'Next' : 'Done'}</button></div>`;
}

// Save the open side, then go to the side `dir` places along, or finish.
function moveOn(app, dir) {
  const {r, s, seq} = app.pk;
  saveTally(app);
  const st = app.state();
  const to = seq && !st.complete ? sideAlong(st, s, dir) : undefined;
  // Still the same hand being entered, even when every side is in by now.
  if (to !== undefined) app.openPanel({...tallyPanel(st, r, to), seq});
  else app.closePanel(true);
}
// Leaving the panel some other way keeps what was entered; the shared action then goes on.
const saveFirst = (a, app) => (saveTally(app), false);

export const CANASTA_IPAD = {
  art: CANASTA_ART,
  blurb: 'Canastas and red threes, partners or solo, to 5,000',
  sheet: tallySheet,
  panels: {tally: tallyEntry},
  opens: ['tally'],
  actions: {
    tally(a, app) {
      saveTally(app);
      app.openPanel(tallyPanel(app.state(), Number(a.r), Number(a.s)));
    },
    tallyField: (a, app) => pickTallyField(app.pk, a.k),
    tallySet: (a, app) => setTally(app.pk, a.k, Number(a.v)),
    tallyNext: (a, app) => moveOn(app, 1),
    tallyBack: (a, app) => moveOn(app, -1),
    tallyClear(a, app) {
      app.commit({t: 'clear', r: app.pk.r, s: app.pk.s});
      app.closePanel();
    },
    // The shared keypad and keyboard; with the target panel open these are the shared ones.
    key(a, app) {
      if (!isTally(app.pk)) return false;
      if (/^(\d|back)$/.test(a.k)) typeTally(app.pk, String(a.k));
    },
    ok(a, app) {
      if (!isTally(app.pk)) return false;
      if (app.pk.field === 'melded') pickTallyField(app.pk, 'left');
      else moveOn(app, 1);
    },
    close(a, app) {
      if (!isTally(app.pk)) return false;
      saveTally(app);
      app.closePanel(true);
    },
    home: saveFirst,
    target: saveFirst,
    end: saveFirst,
    // Undo with something entered but not saved yet drops just that.
    undo(a, app) {
      if (!isTally(app.pk) || !app.pk.changed) return false;
      app.closePanel();
      app.say('Entry dropped.');
    },
  },
};
