// Farkle on the iPad: the shared rounds sheet and entry panel, so just its menu button.
// See src/ipad/games.js for what a game can bring.
import {pip} from '../../ipad/parts.js';

// Three dice showing the scoring faces: 1, 5, 1.
const FARKLE_ART = `<svg viewBox="0 0 96 72" aria-hidden="true">
  <g transform="rotate(-8 22 46)"><rect x="4" y="30" width="34" height="34" rx="7" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>
  <g color="var(--ink)">${pip(21, 47)}</g></g>
  <g transform="rotate(6 48 26)"><rect x="31" y="8" width="34" height="34" rx="7" fill="var(--paper)" stroke="var(--ink)" stroke-width="2.5"/>
  <g color="var(--ink)">${pip(40, 17)}${pip(56, 17)}${pip(48, 25)}${pip(40, 33)}${pip(56, 33)}</g></g>
  <g transform="rotate(14 74 46)"><rect x="57" y="30" width="34" height="34" rx="7" fill="var(--accent)" stroke="var(--accent)" stroke-width="2.5"/>
  <g color="var(--accent-ink)">${pip(74, 47)}</g></g></svg>`;

export const FARKLE_IPAD = {art: FARKLE_ART, blurb: 'Turn by turn, one-tap Farkle, playing to 10,000'};
