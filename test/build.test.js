// The screens and the bundles hang together: every import resolves (the apps themselves
// need a browser), each game has what the apps expect, and both apps build.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GAMES} from '../src/engine.js';
import {SAMPLES} from '../src/sample.js';
import {ipadOf} from '../src/ipad/games.js';
import '../src/ipad/rounds.js';
import '../src/render.js';
import {einkOf} from '../src/eink/games.js';
import {YAHTZEE_STATS} from '../src/games/yahtzee/stats.js';
import {FARKLE_STATS} from '../src/games/farkle/stats.js';
import {HEARTS_STATS} from '../src/games/hearts/stats.js';
import {SPADES_STATS} from '../src/games/spades/stats.js';
import {CANASTA_STATS} from '../src/games/canasta/stats.js';
import {PINOCHLE_STATS} from '../src/games/pinochle/stats.js';
import {GAME_STATS} from '../src/achievements.js';
import {bundle} from '../bundle.js';

const root = new URL('../', import.meta.url);

test('every game is registered with both apps and has a sample', () => {
  for (const [id, def] of Object.entries(GAMES)) {
    assert.equal(def.id, id);
    assert.ok(ipadOf(def)?.art && ipadOf(def).blurb, `${id}: iPad menu button`);
    assert.equal(typeof SAMPLES[id], 'function', `${id}: sample game`);
    if (def.type === 'sheet') assert.ok(ipadOf(def).sheet && einkOf(def).sheet && einkOf(def).pickerSpec, `${id}: a sheet game draws its own sheet`);
  }
});

test("a game's stats don't replace another's", () => {
  for (const stats of [YAHTZEE_STATS, FARKLE_STATS, HEARTS_STATS, SPADES_STATS, CANASTA_STATS, PINOCHLE_STATS])
    for (const [name, stat] of Object.entries(stats)) assert.equal(GAME_STATS[name], stat, name);
});

test('the apps and the admin page bundle', () => {
  assert.match(bundle('src/app.js', root), /const SPADES = /);
  assert.match(bundle('src/ipad/app.js', root), /const SPADES = /);
  assert.match(bundle('src/admin/app.js', root), /function resolveDay/);
});
