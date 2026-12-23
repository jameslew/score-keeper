// What each game brings to the e-ink app, beyond the shared rounds sheet and score picker.
// Everything is optional; Rummy and Farkle need nothing.
//   sheet(g, def, game, st, ui, out)      draws the score sheet (default: eink/rounds.js);
//                                         returns {column, extras} for the button cursor
//   pickers: {kind: draw(g, def, game, st, ui, out)}   whole dialogs for ui.picker.kind;
//                                         returns the dialog's rectangle
//   pickerSpec(def, game, st, pk)         what the shared picker offers for a box
//   noKeypad(def, pk)                     true when that picker takes no typed digits
//   nextBox(def, st)                      {col, index} for the button cursor, or null
//   actions: {type: (a, app)}             handles taps on the game's own targets; a type
//                                         here wins over the shared one in src/app.js,
//                                         which still runs if the handler returns false.
//                                         app: {def, game, pk (the open picker), state(),
//                                         commit, openPicker, reopenPicker, closePicker, say}
import {YAHTZEE_EINK} from '../games/yahtzee/eink.js';
import {HEARTS_EINK} from '../games/hearts/eink.js';
import {SPADES_EINK} from '../games/spades/eink.js';
import {CANASTA_EINK} from '../games/canasta/eink.js';
import {PINOCHLE_EINK} from '../games/pinochle/eink.js';

const EINK = {yahtzee: YAHTZEE_EINK, hearts: HEARTS_EINK, spades: SPADES_EINK, canasta: CANASTA_EINK, pinochle: PINOCHLE_EINK};
export const einkOf = (def) => EINK[def.id] ?? {};
