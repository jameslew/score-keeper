import {MAX_SCORE} from '../../engine/core.js';

// Rummy: every hand is a custom number per player (negative allowed for variants that
// subtract cards left in hand), summed into running totals. No target or winner rules.
export const RUMMY = {
  id: 'rummy',
  type: 'rounds',
  name: 'Rummy',
  roundLabel: 'Hand',
  minPlayers: 1,
  maxPlayers: 4,
  minScore: -MAX_SCORE,
  maxScore: MAX_SCORE,
  maxRounds: 200,
  // Optional target score: shown and flagged when reached, never enforced.
  targetPresets: [100, 250, 500, 1000],
  dealer: true, // track who deals (display only): rotates to the next player each hand
  defaultTarget: 500, // new games start with this target; "None" removes it
  maxTarget: 99999,
};
