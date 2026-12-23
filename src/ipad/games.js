// What each game brings to the iPad app. Every game needs art and blurb (its button on the
// menu); the rest is for games that need more than the shared rounds sheet and entry panel.
//   sheet({def, st, G, pk, entry})     the score sheet's HTML (default: ipad/rounds.js).
//                                      G: the game shown, pk: the open panel, entry: typed digits
//   status(def, st)                    added to the line under the title
//   panels: {kind: ({def, st, game, pk, entry}) -> HTML}   entry panels for ui.panel.kind
//   opens: [data-act names]            boxes that may be tapped while a panel is open
//   noKeypad(def, pk)                  true when the open panel takes no typed digits
//   choose(v, face, app)               a value picked or typed in its panels
//   actions: {act: (a, app)}           handles taps on the game's own data-act elements; a
//                                      name here wins over the shared one in ipad/app.js,
//                                      which still runs if the handler returns false.
//                                      app: {def, game, pk (the open panel), state(),
//                                      commit, openPanel, closePanel, say}
// A game's own styles go in src/games/<game>/ipad.css; the build picks them up.
import {YAHTZEE_IPAD} from '../games/yahtzee/ipad.js';
import {RUMMY_IPAD} from '../games/rummy/ipad.js';
import {FARKLE_IPAD} from '../games/farkle/ipad.js';
import {HEARTS_IPAD} from '../games/hearts/ipad.js';
import {SPADES_IPAD} from '../games/spades/ipad.js';
import {CANASTA_IPAD} from '../games/canasta/ipad.js';
import {PINOCHLE_IPAD} from '../games/pinochle/ipad.js';

const IPAD = {yahtzee: YAHTZEE_IPAD, rummy: RUMMY_IPAD, farkle: FARKLE_IPAD, hearts: HEARTS_IPAD, spades: SPADES_IPAD, canasta: CANASTA_IPAD, pinochle: PINOCHLE_IPAD};
export const ipadOf = (def) => IPAD[def.id];
