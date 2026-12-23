// Rummy on the iPad: the shared rounds sheet and entry panel, so just its menu button.
// See src/ipad/games.js for what a game can bring.

const RUMMY_ART = `<svg viewBox="0 0 96 72" aria-hidden="true">
  <g transform="rotate(-16 48 66)"><rect x="26" y="6" width="38" height="54" rx="6" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/></g>
  <g transform="rotate(0 48 66)"><rect x="29" y="6" width="38" height="54" rx="6" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>
    <text x="35" y="24" font-family="Fraunces, Georgia, serif" font-weight="700" font-size="15" fill="var(--ink)">7</text></g>
  <g transform="rotate(16 48 66)"><rect x="32" y="6" width="38" height="54" rx="6" fill="var(--accent)" stroke="var(--accent)" stroke-width="2.5"/>
    <text x="38" y="24" font-family="Fraunces, Georgia, serif" font-weight="700" font-size="15" fill="var(--accent-ink)">A</text>
    <path d="M51 34c-4 5-8 7-8 11a4 4 0 0 0 7 2l-1 5h4l-1-5a4 4 0 0 0 7-2c0-4-4-6-8-11Z" fill="var(--accent-ink)"/></g></svg>`;

export const RUMMY_IPAD = {art: RUMMY_ART, blurb: 'Hand by hand, running totals, dealer and target'};
