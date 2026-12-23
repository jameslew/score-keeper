// Scoring engine: pure functions, no DOM, no storage, no clock.
// Design principle: like a paper sheet, the engine does not enforce game rules. Any
// whole number 0..MAX_SCORE can go in any box; it only provides the slots and does
// the arithmetic (totals, threshold bonuses, counters). Choices are suggestions.
// A game is a data definition; a game in progress is {def, players, events}.
// State is always derived by folding the event log, so undo = drop the last event,
// and the log is the only thing that needs persisting (small enough for ESP32 NVS/flash).
//
// This file is the front door: apps and tests import everything from here.
//   engine/core.js            what every game shares (players, sides, winners, undo)
//   engine/sheet.js           'sheet' games: fixed boxes per player (Yahtzee)
//   engine/rounds.js          'rounds' games: rows of numbers with running totals
//   games/<game>/game.js      one game: its definition, plus any scoring of its own
// To add a game, see "Adding a game" in the README.
import {isEnded, withVariant} from './engine/core.js';
import {applySheet, deriveSheet} from './engine/sheet.js';
import {applyRounds, deriveRounds} from './engine/rounds.js';
import {YAHTZEE} from './games/yahtzee/game.js';
import {RUMMY} from './games/rummy/game.js';
import {FARKLE} from './games/farkle/game.js';
import {HEARTS} from './games/hearts/game.js';
import {SPADES} from './games/spades/game.js';
import {CANASTA} from './games/canasta/game.js';
import {PINOCHLE} from './games/pinochle/game.js';

export * from './engine/core.js';
export * from './engine/sheet.js';
export * from './engine/rounds.js';
export {YAHTZEE, RUMMY, FARKLE, HEARTS, SPADES, CANASTA, PINOCHLE};

// Every game, in menu order.
export const GAMES = {yahtzee: YAHTZEE, rummy: RUMMY, farkle: FARKLE, hearts: HEARTS, spades: SPADES, canasta: CANASTA, pinochle: PINOCHLE};

// Add an event to a game: validates and returns a new game (the same one if nothing would
// change), or throws. Games are never mutated. {t:'end'} works in any game: the players
// call it over (Undo reopens it, and scores can still be corrected). The other events are
// listed in engine/sheet.js and engine/rounds.js.
export function apply(base, game, event) {
  const def = withVariant(base, game.variant);
  if (event.t === 'end') return isEnded(game) ? game : {...game, events: [...game.events, {t: 'end'}]};
  return def.type === 'rounds' ? applyRounds(def, game, event) : applySheet(def, game, event);
}

// The state after all events: scores, totals, whose turn, winners.
export function deriveState(base, game) {
  const def = withVariant(base, game.variant);
  return def.type === 'rounds' ? deriveRounds(def, game) : deriveSheet(def, game);
}
