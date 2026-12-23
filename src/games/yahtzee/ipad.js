// Yahtzee on the iPad: the fixed score sheet and the panels for its boxes and bonuses.
// See src/ipad/games.js for what a game can bring.
import {choicesFor, thresholdProgress} from '../../engine.js';
import {I, display, esc, header, keypad, num, panelHead, pip} from '../../ipad/parts.js';

const YAHTZEE_ART = `<svg viewBox="0 0 96 72" aria-hidden="true">
  <g transform="rotate(-10 30 38)"><rect x="8" y="16" width="44" height="44" rx="9" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>
  <g color="var(--ink)">${pip(19, 27)}${pip(41, 27)}${pip(30, 38)}${pip(19, 49)}${pip(41, 49)}</g></g>
  <g transform="rotate(12 68 34)"><rect x="46" y="10" width="44" height="44" rx="9" fill="var(--accent)" stroke="var(--accent)" stroke-width="2.5"/>
  <g color="var(--accent-ink)">${pip(57, 21)}${pip(79, 21)}${pip(57, 32)}${pip(79, 32)}${pip(57, 43)}${pip(79, 43)}</g></g></svg>`;

function yahtzeeSheet({def, st, G, pk: open, entry}) {
  const pk = open?.kind === 'cat' ? open : null;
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
          const shown = editing && entry ? entry : v === undefined ? '' : num(v);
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
  return `<table class="sheet"><thead><tr><th class="lab"></th>${header(G, st)}</tr></thead><tbody>${body}</tbody></table>`;
}

// One box: shortcuts, or the keypad for sums of dice.
function catPanel({def, st, game, pk, entry}) {
  const typed = /\d/.test(entry);
  const cat = def.categories.find((c) => c.id === pk.id);
  const v = st.scores[pk.p][pk.id];
  const head = panelHead(game, pk.p, `${esc(cat.label)} · ${esc(cat.hint)}`);
  const clear = v !== undefined ? '<button class="btn danger" data-act="clear">Clear</button>' : '';
  if (pk.id === 'yahtzee' && cat.choice.kind === 'fixed') {
    // The Yahtzee box: one tap on the face it was made of (for achievements), or scratch.
    const f = st.faces[pk.p].yahtzee;
    const faces = [1, 2, 3, 4, 5, 6]
      .map((k) => `<button class="${v === cat.choice.value && f === k ? 'sel' : ''}" data-act="choose" data-v="${cat.choice.value}" data-face="${k}">${cat.choice.value}<small>five ${k}s</small></button>`)
      .join('');
    const plain = v === cat.choice.value && f === undefined ? `<button class="sel" data-act="choose" data-v="${v}">${v}<small>face not noted</small></button>` : '';
    return `${head}<div class="picks faces">${faces}${plain}<button class="${v === 0 ? 'sel' : ''}" data-act="choose" data-v="0">0<small>scratch</small></button></div>
      <div class="acts">${clear}<button class="btn" data-act="close">Cancel</button></div>`;
  } else if (cat.keypad === false) {
    const picks = choicesFor(cat)
      .map((c) => {
        const small = c.value === 0 ? 'scratch' : cat.choice.kind === 'multiples' ? `${c.value / cat.choice.face} × ${cat.choice.face}` : cat.label;
        return `<button class="${v === c.value ? 'sel' : ''}" data-act="choose" data-v="${c.value}">${c.value}<small>${esc(small)}</small></button>`;
      })
      .join('');
    return `${head}<div class="picks">${picks}</div><div class="acts">${clear}<button class="btn" data-act="close">Cancel</button></div>`;
  } else {
    const ph = v !== undefined ? String(v) : `${cat.choice.min}–${cat.choice.max}`;
    return `${head}<div class="pgrid"><div>${display(entry, ph)}</div>${keypad(false)}</div>
      <div class="acts">${clear}<button class="btn" data-act="close">Cancel</button><button class="btn primary" data-act="ok" ${typed ? '' : 'disabled'}>OK</button></div>`;
  }
}
// A bonus check: which Yahtzee was it?
function bonusPanel({def, st, game, pk}) {
  const ctr = def.counters.find((c) => c.id === pk.id);
  const faces = [1, 2, 3, 4, 5, 6].map((k) => `<button data-act="choose" data-v="1" data-face="${k}">+${ctr.per}<small>five ${k}s</small></button>`).join('');
  return `${panelHead(game, pk.p, `${esc(ctr.label)} ${st.counters[pk.p][pk.id] + 1} · which Yahtzee?`)}
    <div class="picks faces">${faces}</div><div class="acts"><button class="btn" data-act="close">Cancel</button></div>`;
}

export const YAHTZEE_IPAD = {
  art: YAHTZEE_ART,
  blurb: '13 boxes each, bonuses added for you',
  sheet: yahtzeeSheet,
  panels: {cat: catPanel, bonus: bonusPanel},
  opens: ['cell', 'box'],
  noKeypad: (def, pk) => pk.kind === 'bonus' || def.categories.find((c) => c.id === pk.id).keypad === false,
  actions: {
    cell: (a, app) => app.openPanel({kind: 'cat', p: Number(a.p), id: a.id}),
    box(a, app) {
      const ctr = app.def.counters.find((c) => c.id === a.id);
      const p = Number(a.p);
      const count = app.state().counters[p][a.id];
      if (ctr && count >= ctr.max && Number(a.i) >= count) app.say(`All ${ctr.max} boxes are checked.`);
      // Checking a Yahtzee bonus asks the face it was made of (as the Yahtzee box does).
      else if (a.id === 'yahtzeeBonus' && Number(a.i) >= count) app.openPanel({kind: 'bonus', p, id: a.id});
      else app.commit({t: 'count', p, id: a.id, d: Number(a.i) < count ? -1 : 1});
    },
    clear(a, app) {
      app.commit({t: 'clear', p: app.pk.p, cat: app.pk.id});
      app.closePanel();
    },
  },
  // A value picked or typed in one of its panels.
  choose(v, face, app) {
    const pk = app.pk;
    if (pk.kind === 'bonus') app.commit({t: 'count', p: pk.p, id: pk.id, d: 1, face});
    else app.commit(face ? {t: 'score', p: pk.p, cat: pk.id, v, face} : {t: 'score', p: pk.p, cat: pk.id, v});
    app.closePanel();
  },
};
