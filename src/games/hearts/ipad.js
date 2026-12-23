// Hearts on the iPad: the shared rounds sheet and entry panel, plus shooting the moon.
// See src/ipad/games.js for what a game can bring.

// A fanned hand with a heart in front of the queen of spades.
const HEARTS_ART = `<svg viewBox="0 0 96 72" aria-hidden="true">
  <g transform="rotate(-12 48 66)"><rect x="24" y="6" width="38" height="54" rx="6" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>
    <text x="30" y="24" font-family="Fraunces, Georgia, serif" font-weight="700" font-size="15" fill="var(--ink)">Q</text>
    <path d="M33 29c-3 4-6 5-6 8a3 3 0 0 0 5 1.5l-1 3.5h4l-1-3.5a3 3 0 0 0 5-1.5c0-3-3-4-6-8Z" fill="var(--ink)"/></g>
  <g transform="rotate(12 48 66)"><rect x="34" y="6" width="38" height="54" rx="6" fill="var(--accent)" stroke="var(--accent)" stroke-width="2.5"/>
    <path d="M53 46c-9-7-13-11-13-17a7 7 0 0 1 13-3.5a7 7 0 0 1 13 3.5c0 6-4 10-13 17Z" fill="var(--accent-ink)"/></g></svg>`;

export const HEARTS_IPAD = {
  art: HEARTS_ART,
  blurb: 'Low score wins, one-tap shooting the moon, playing to 100',
  actions: {
    moon(a, app) {
      const pk = app.pk;
      app.commit({t: 'moon', p: pk.p, r: pk.r, v: Number(a.v), o: Number(a.o)});
      app.closePanel(pk.seq);
    },
  },
};
