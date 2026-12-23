// Spades on the iPad: a sheet with one column per side, and panels for the bids and the
// tricks taken. Styles are in ipad.css. See src/ipad/games.js for what a game can bring.
import {biddingOrder, fillTricks} from './game.js';
import {closeButton, esc, num, panelHead, pc} from '../../ipad/parts.js';

// Two partners' cards crossed, the ace of spades on top.
const SPADES_ART = `<svg viewBox="0 0 96 72" aria-hidden="true">
  <g transform="rotate(-14 48 40)"><rect x="18" y="8" width="38" height="54" rx="6" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>
    <text x="24" y="26" font-family="Fraunces, Georgia, serif" font-weight="700" font-size="15" fill="var(--ink)">K</text></g>
  <g transform="rotate(10 48 40)"><rect x="40" y="8" width="38" height="54" rx="6" fill="var(--accent)" stroke="var(--accent)" stroke-width="2.5"/>
    <path d="M59 19c5 7 13 11 13 18a6.5 6.5 0 0 1-11 4.6c.3 3.4 1.5 5.9 3.5 7.9h-11c2-2 3.2-4.5 3.5-7.9A6.5 6.5 0 0 1 46 37c0-7 8-11 13-18Z" fill="var(--accent-ink)"/></g></svg>`;

// One column per side. Each hand shows every partner's bid, the
// tricks taken, the hand's score and the running total.
const bidText = (b) => (!b ? '–' : b.v ? String(b.v) : `${b.blind ? 'blind nil' : 'nil'}${b.made === undefined ? '' : b.made ? ' ✓' : ' ✗'}`);
const addUp = (list) => list.reduce((a, b) => a + b, 0);
function bidStatus(def, st) {
  const row = (st.bids[st.round] ?? []).filter(Boolean);
  const n = st.totals.length;
  return row.length === n ? ` · ${addUp(row.map((b) => b.v))} of ${def.tricks[n]} tricks bid` : '';
}
function bidsSheet({def, st, G, pk: open, entry}) {
  const pk = ['bid', 'took'].includes(open?.kind) ? open : null;
  const last = st.complete ? st.rounds - 1 : Math.max(st.round, st.rounds - 1);
  const badge = '<span class="dealer">D</span>';
  const dealer = st.complete ? null : st.dealer;
  const head = st.sides
    .map(({ps}) => `<th class="${st.winners.includes(ps[0]) ? 'won-col' : ''}"><div class="side">${ps
      .map((p) => `<button class="pname" style="--pc:${pc(p)}" data-act="pmenu" data-p="${p}"><span class="nm">${esc(G.players[p])}${dealer === p ? badge : ''}</span></button>`)
      .join('')}</div></th>`)
    .join('');
  let body = '';
  for (let r = 0; r <= last; r++) {
    const open = !st.complete && r === st.round;
    const cells = st.sides
      .map(({id, ps}) => {
        const res = st.results[r]?.[id];
        const took = st.tricks[r]?.[id] ?? null;
        const chips = ps
          .map((p) => {
            const b = st.bids[r]?.[p];
            const on = pk?.kind === 'bid' && pk.r === r && pk.p === p;
            return `<button class="bid ${b ? '' : 'none'} ${on ? 'editing' : ''}" style="--pc:${pc(p)}" data-act="bid" data-p="${p}" data-r="${r}"><small>${esc(G.players[p])}${st.dealerOf(r) === p ? badge : ''}</small>${bidText(b)}</button>`;
          })
          .join('');
        const notes = took === null ? '' : [`took ${took}`, res?.bags ? `${res.bags} bag${res.bags > 1 ? 's' : ''}` : '', res && !res.made ? 'set' : '', res?.penalty ? `bags −${res.penalty}` : ''].filter(Boolean).join(' · ');
        const on = pk?.kind === 'took' && pk.r === r && pk.id === id;
        return `<td><div class="bidcell ${on ? 'editing' : ''}" role="button" data-act="took" data-r="${r}" data-s="${id}"><div class="bids">${chips}</div>
          <div class="res"><span class="hv"><span class="hand">${res ? num(res.score) : ''}</span><span class="run">${res ? num(st.running[r][ps[0]]) : ''}</span></span><small>${notes}</small></div></div></td>`;
      })
      .join('');
    body += `<tr class="${open ? 'open' : ''}"><th class="lab">${r + 1}</th>${cells}</tr>`;
  }
  const foot = st.sides
    .map(({id, ps}) => {
      const t = st.totals[ps[0]];
      const goal = st.target ? (t >= st.target ? 'reached target' : `${st.target - t} to go`) : '';
      const bags = `${st.bags[id]} of ${def.scoring.bagLimit} bags`;
      return `<td class="${st.winners.includes(ps[0]) ? 'won-col' : ''}"><div class="cell">${num(t)}<small>${[goal, bags].filter(Boolean).join(' · ')}</small></div></td>`;
    })
    .join('');
  return `<table class="sheet rounds bidding"><thead><tr><th class="lab">${esc(def.roundLabel)}</th>${head}</tr></thead>
    <tbody>${body}</tbody><tfoot><tr><th class="lab">Total</th>${foot}</tr></tfoot></table>`;
}
// The entry panel for a hand's bids (one player after another, one tap each) ...
function bidPanel({def, st, game, pk}) {
  const n = game.players.length;
  const order = biddingOrder(st, n, pk.r);
  const at = order.indexOf(pk.p);
  const row = st.bids[pk.r] ?? [];
  const b = row[pk.p];
  const pick = (v, label, blind = false) => `<button class="${b && b.v === v && b.blind === blind ? 'sel' : ''}" data-act="bidSet" data-v="${v}" ${blind ? 'data-blind="1"' : ''}>${label}</button>`;
  const others = order.filter((p) => p !== pk.p && row[p]).map((p) => `${game.players[p]} ${bidText({...row[p], made: undefined})}`);
  const total = addUp(row.filter(Boolean).map((x) => x.v));
  return `${panelHead(game, pk.p, `${def.roundLabel} ${pk.r + 1} · ${pk.seq ? `bid ${at + 1} of ${n}` : 'change bid'}`)}
    ${pk.seq ? `<div class="steps">${order.map((_, i) => `<i class="${i <= at ? 'on' : ''}"></i>`).join('')}</div>` : ''}
    <div class="picks nums"><div class="nils">${pick(0, 'Nil')}${pick(0, 'Blind nil', true)}</div>${Array.from({length: def.tricks[n]}, (_, i) => pick(i + 1, i + 1)).join('')}</div>
    <div class="note">${others.length ? esc(`${others.join(', ')} · ${total} of ${def.tricks[n]} bid`) : ''}</div>
    <div class="acts">${row.some(Boolean) ? '<button class="btn danger" data-act="handClear">Clear hand</button>' : ''}${pk.seq ? `<button class="btn" data-act="bidBack" ${at ? '' : 'disabled'}>Back</button>` : ''}<button class="btn" data-act="close">Close</button></div>`;
}
// ... and for its tricks: pick a side, tap a number (the last side gets the rest), and
// say how any nil went.
function tookPanel({def, st, game, pk}) {
  const n = game.players.length;
  const row = st.bids[pk.r] ?? [];
  const nameOf = (ps) => ps.map((p) => game.players[p]).join(' & ');
  const took = (id) => st.tricks[pk.r]?.[id] ?? null;
  const sides = st.sides
    .map(({id, ps}) => `<button class="${id === pk.id ? 'on' : ''}" data-act="tookSide" data-s="${id}"><b>${esc(nameOf(ps))}</b><span>${took(id) ?? '–'}</span><small>bid ${ps.map((p) => bidText(row[p] && {...row[p], made: undefined})).join(' + ')}</small></button>`)
    .join('');
  const picks = Array.from({length: def.tricks[n] + 1}, (_, v) => `<button class="${took(pk.id) === v ? 'sel' : ''}" data-act="tookSet" data-v="${v}">${v}</button>`).join('');
  const nils = row
    .flatMap((b, p) => (b?.v === 0 ? [`<div class="nilrow"><span>${esc(game.players[p])} bid ${b.blind ? 'blind nil' : 'nil'}</span>
      <button class="chip ${b.made === true ? 'on' : ''}" data-act="nilSet" data-p="${p}" data-made="1">Made it</button><button class="chip ${b.made === false ? 'on' : ''}" data-act="nilSet" data-p="${p}" data-made="">Took a trick</button></div>`] : []))
    .join('');
  return `<div class="ph"><div class="grow"><h3>Tricks taken</h3><div class="what">${def.roundLabel} ${pk.r + 1}</div></div>${closeButton}</div>
    <div class="tsides">${sides}</div><div class="picks nums">${picks}</div>${nils}
    <div class="acts"><button class="btn danger" data-act="handClear">Clear hand</button><button class="btn primary" data-act="close">Done</button></div>`;
}

// Whoever is next: the first player, from `turns`, without a bid in hand r.
const noBid = (st, turns, r) => turns.find((p) => !st.bids[r]?.[p]);
const turnsOf = (app, r) => biddingOrder(app.state(), app.game.players.length, r);
// A tap on a hand asks for whatever is missing first: bids, then tricks.
function openHand(a, app) {
  const s = app.state();
  const r = Number(a.r);
  const next = noBid(s, turnsOf(app, r), r);
  if (next !== undefined) app.openPanel({kind: 'bid', p: a.act === 'bid' && s.bids[r] ? Number(a.p) : next, r, seq: true});
  else if (a.act === 'bid') app.openPanel({kind: 'bid', p: Number(a.p), r});
  else app.openPanel({kind: 'took', r, id: s.tricks[r] ? Number(a.s) : s.sides[0].id});
}

export const SPADES_IPAD = {
  art: SPADES_ART,
  blurb: 'Bids and tricks, nils and bags, partners or solo',
  sheet: bidsSheet,
  status: bidStatus,
  panels: {bid: bidPanel, took: tookPanel},
  opens: ['bid', 'took'],
  noKeypad: (def, pk) => pk.kind === 'bid' || pk.kind === 'took',
  actions: {
    bid: openHand,
    took: openHand,
    bidSet(a, app) {
      const pk = app.pk;
      app.commit({t: 'bid', p: pk.p, r: pk.r, v: Number(a.v), ...(a.blind && {blind: true})});
      const turns = turnsOf(app, pk.r);
      const next = noBid(app.state(), turns.slice(turns.indexOf(pk.p) + 1).concat(turns), pk.r);
      if (pk.seq && next !== undefined) app.openPanel({...pk, p: next});
      else app.closePanel(true);
    },
    bidBack(a, app) {
      const turns = turnsOf(app, app.pk.r);
      const i = turns.indexOf(app.pk.p);
      if (i > 0) app.openPanel({...app.pk, p: turns[i - 1]});
    },
    tookSide: (a, app) => (app.pk.id = Number(a.s)),
    tookSet(a, app) {
      const pk = app.pk;
      app.commit({t: 'tricks', r: pk.r, v: fillTricks(app.def, app.state(), app.game.players.length, pk.r, pk.id, Number(a.v))});
      const s = app.state();
      if (s.complete) app.closePanel(true);
      else pk.id = s.sides.find(({id}) => s.tricks[pk.r][id] === null)?.id ?? pk.id;
    },
    nilSet(a, app) {
      app.commit({t: 'nil', p: Number(a.p), r: app.pk.r, made: !!a.made});
      if (app.state().complete) app.closePanel(true);
    },
    handClear(a, app) {
      app.commit({t: 'clear', r: app.pk.r});
      app.closePanel();
    },
  },
};
