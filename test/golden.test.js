// Replays the sample games in test/golden/ and checks the scores (see tools/golden.js).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {GAMES, newGame, apply} from '../src/engine.js';
import {outcome} from '../tools/golden.js';

for (const [id, def] of Object.entries(GAMES)) {
  const file = new URL(`golden/${id}.json`, import.meta.url);
  test(`${def.name}: sample games give the expected scores`, () => {
    assert.ok(existsSync(file), `no sample games yet: node tools/golden.js ${id}`);
    for (const c of JSON.parse(readFileSync(file, 'utf8')).cases) {
      let game = newGame(def, c.players, c.teams, c.variant);
      assert.equal(game.startTarget, c.startTarget);
      for (const e of c.events) {
        const next = apply(def, game, e);
        assert.notEqual(next, game, `${c.name}: event did nothing: ${JSON.stringify(e)}`);
        game = next;
      }
      assert.deepEqual(outcome(def, game), c.expect, c.name);
    }
  });
}
