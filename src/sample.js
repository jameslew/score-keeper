// Testing aid: event logs for plausible sample games, so layouts can be checked
// without entering every score by hand. Not part of the product.
// Each is (def, number of players, rng, target?) -> events, in src/games/<game>/sample.js.
import {sampleYahtzee} from './games/yahtzee/sample.js';
import {sampleRummy} from './games/rummy/sample.js';
import {sampleFarkle} from './games/farkle/sample.js';
import {sampleHearts} from './games/hearts/sample.js';
import {sampleSpades} from './games/spades/sample.js';
import {sampleCanasta} from './games/canasta/sample.js';
import {samplePinochle} from './games/pinochle/sample.js';

export const SAMPLES = {
  yahtzee: (def, n, rng) => sampleYahtzee(def, n, rng),
  rummy: sampleRummy,
  farkle: sampleFarkle,
  hearts: sampleHearts,
  spades: sampleSpades,
  canasta: sampleCanasta,
  pinochle: samplePinochle,
};
