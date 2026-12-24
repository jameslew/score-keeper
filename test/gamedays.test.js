import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {BUILTIN_GAMES, cleanGameDays, gameOn} from '../src/gamedays.js';
import {resolveDay} from '../src/events.js';
import {compileTheme} from '../src/ipad/theme-css.js';

const resolveTheme = (choice, themes, date, gameDay) => resolveDay({choice, themes, events: [], date, gameDay}).theme;

const dir = new URL('../src/ipad/themes/', import.meta.url);
const themes = readdirSync(dir).map((id) => compileTheme(id, JSON.parse(readFileSync(new URL(`${id}/theme.json`, dir), 'utf8')), (f) => readFileSync(new URL(`${id}/${f}`, dir), 'utf8')).meta);

test('a game day is the whole day in Seattle, not in UTC', () => {
  const games = ['2026-12-26T01:15Z']; // 5:15 pm on Christmas Day
  assert.equal(gameOn(games, new Date('2026-12-25T07:59Z')), -1); // Dec 24, 11:59 pm
  assert.equal(gameOn(games, new Date('2026-12-25T08:00Z')), 0);
  assert.equal(gameOn(games, new Date('2026-12-26T07:59Z')), 0);
  assert.equal(gameOn(games, new Date('2026-12-26T08:00Z')), -1);
});

test('the built-in schedule is used until there is a server list', () => {
  const xmas = new Date('2026-12-25T20:00Z');
  assert.ok(gameOn(null, xmas) >= 0);
  assert.equal(gameOn([], xmas), -1);
  assert.equal(BUILTIN_GAMES.length, 16);
});

test('Automatic: a game day beats every holiday; a theme picked by hand stays', () => {
  for (const [m, d] of [[12, 25], [11, 26], [10, 31]]) assert.equal(resolveTheme('auto', themes, new Date(2026, m - 1, d), true), 'emerald-city');
  assert.equal(resolveTheme('auto', themes, new Date(2026, 11, 24), false), 'christmas');
  assert.equal(resolveTheme('christmas', themes, new Date(2026, 11, 25), true), 'christmas');
  assert.equal(resolveTheme('classic', themes, new Date(2026, 11, 25), true), null);
});

test('server answers are checked', () => {
  assert.deepEqual(cleanGameDays({games: ['2026-12-26T01:15Z', 'soon', 4], backgrounds: ['Seahawks_001.jpg', '../x']}), {games: ['2026-12-26T01:15Z'], backgrounds: ['Seahawks_001.jpg']});
  assert.deepEqual(cleanGameDays(null), {games: null, backgrounds: []});
});
