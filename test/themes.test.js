import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {builtinHoliday, describeShown, eventDate, eventOn, resolveDay} from '../src/events.js';
import {compileTheme} from '../src/ipad/theme-css.js';

const inSeason = (season, date) => !!eventOn(builtinHoliday({id: 'x', name: 'X', season}), date);
const resolveTheme = (choice, themes, date) => resolveDay({choice, themes, events: [], date}).theme;
const day = (m, d) => new Date(2026, m - 1, d);
const xmas = {id: 'christmas', season: {from: '12-01', to: '12-31'}};
const football = {id: 'football', season: {from: '09-01', to: '02-10'}};
const plain = {id: 'plain'};

test('seasons repeat every year and can wrap past New Year', () => {
  assert.ok(inSeason(xmas.season, day(12, 1)));
  assert.ok(inSeason(xmas.season, day(12, 31)));
  assert.ok(!inSeason(xmas.season, day(11, 30)));
  assert.ok(inSeason(football.season, day(1, 15)));
  assert.ok(inSeason(football.season, day(10, 1)));
  assert.ok(!inSeason(football.season, day(6, 1)));
});

test('Automatic picks the shorter season when two overlap', () => {
  const themes = [football, xmas, plain];
  assert.equal(resolveTheme('auto', themes, day(12, 14)), 'christmas');
  assert.equal(resolveTheme('auto', themes, day(1, 3)), 'football');
  assert.equal(resolveTheme('auto', themes, day(6, 1)), null);
});

test('resolveTheme: classic, a fixed theme, auto, and a removed theme', () => {
  const themes = [xmas, plain];
  assert.equal(resolveTheme('classic', themes, day(12, 14)), null);
  assert.equal(resolveTheme('plain', themes, day(12, 14)), 'plain');
  assert.equal(resolveTheme('auto', themes, day(12, 14)), 'christmas');
  assert.equal(resolveTheme(undefined, themes, day(7, 4)), null);
  assert.equal(resolveTheme('gone', themes, day(12, 14)), 'christmas');
});

test('every theme in src/ipad/themes compiles', () => {
  const dir = new URL('../src/ipad/themes/', import.meta.url);
  const ids = readdirSync(dir, {withFileTypes: true}).filter((d) => d.isDirectory()).map((d) => d.name);
  assert.ok(ids.length >= 2);
  for (const id of ids) {
    const t = JSON.parse(readFileSync(new URL(`${id}/theme.json`, dir), 'utf8'));
    const {css, meta} = compileTheme(id, t, (f) => readFileSync(new URL(`${id}/${f}`, dir), 'utf8'));
    assert.equal(meta.id, id);
    assert.match(css, new RegExp(`\\[data-theme="${id}"\\]`));
    // Player colors are always set, so they stay distinct in every theme.
    for (const k of ['p0', 'p1', 'p2', 'p3']) assert.ok(new Set(['p0', 'p1', 'p2', 'p3'].map((p) => t.light[p])).size === 4 && t.dark[k]);
  }
});

test('theme files are checked strictly', () => {
  const base = {name: 'X', light: {accent: '#123456'}, dark: {accent: '#654321'}};
  assert.doesNotThrow(() => compileTheme('x', base, () => ''));
  assert.throws(() => compileTheme('x', {...base, light: {accent: 'red; } body { display:none'}}, () => ''), /not a color/);
  assert.throws(() => compileTheme('x', {...base, light: {nope: '#fff'}, dark: {nope: '#fff'}}, () => ''), /unknown key/);
  assert.throws(() => compileTheme('x', {...base, dark: {}}, () => ''), /same keys/);
  assert.throws(() => compileTheme('x', {...base, season: {from: '13-01', to: '01-01'}}, () => ''), /MM-DD/);
  assert.throws(() => compileTheme('x', {...base, season: {until: '11-xyz-4', days: 14}}, () => ''), /until/);
  assert.throws(() => compileTheme('x', {...base, season: {from: '12-01', to: '12-31', day: '12-99'}}, () => ''), /season.day/);
  assert.throws(() => compileTheme('x', {...base, season: {until: '11-thu-4'}}, () => ''), /days/);
  assert.throws(() => compileTheme('Bad Id', base, () => ''), /folder name/);
  assert.throws(() => compileTheme('x', {...base, ornament: {file: 'a.svg', width: 10, height: 10}}, () => '<svg><script>alert(1)</script></svg>'), /plain shapes/);
});

test('holiday windows: the days up to a fixed or moving holiday', () => {
  const val = {until: '02-14', days: 14};
  assert.ok(inSeason(val, day(2, 1)));
  assert.ok(inSeason(val, day(2, 14)));
  assert.ok(!inSeason(val, day(1, 31)));
  assert.ok(!inSeason(val, day(2, 15)));
  // Thanksgiving: 4th Thursday of November (Nov 26 in 2026, Nov 25 in 2027).
  const tg = {until: '11-thu-4', days: 14};
  const {when} = builtinHoliday({id: 'x', name: 'X', season: tg});
  assert.equal(eventDate(when, 2026).getDate(), 26);
  assert.equal(eventDate(when, 2027).getDate(), 25);
  assert.ok(inSeason(tg, new Date(2026, 10, 13)));
  assert.ok(!inSeason(tg, new Date(2026, 10, 12)));
  assert.ok(inSeason(tg, new Date(2026, 10, 26, 22, 0)));
  assert.ok(!inSeason(tg, new Date(2026, 10, 27)));
  assert.ok(inSeason(tg, new Date(2027, 10, 12)));
  // A window that starts in the previous year.
  const ny = {until: '01-03', days: 7};
  assert.ok(inSeason(ny, new Date(2026, 11, 29)));
  assert.ok(inSeason(ny, new Date(2027, 0, 2)));
  assert.ok(!inSeason(ny, new Date(2026, 11, 27)));
  assert.equal(describeShown(builtinHoliday({id: 'x', name: 'X', season: val})), 'Feb 1 to Feb 14');
});

test('Automatic falls back to the default theme when no holiday is on', () => {
  const themes = [{id: 'home', isDefault: true}, xmas, {id: 'val', season: {until: '02-14', days: 14}}];
  assert.equal(resolveTheme('auto', themes, day(6, 1)), 'home');
  assert.equal(resolveTheme('auto', themes, day(2, 10)), 'val');
  assert.equal(resolveTheme('auto', themes, day(12, 25)), 'christmas');
  assert.equal(resolveTheme('classic', themes, day(6, 1)), null);
});

test('the shipped themes: Emerald City by default, holidays in their windows', () => {
  const dir = new URL('../src/ipad/themes/', import.meta.url);
  const themes = readdirSync(dir).map((id) => compileTheme(id, JSON.parse(readFileSync(new URL(`${id}/theme.json`, dir), 'utf8')), (f) => readFileSync(new URL(`${id}/${f}`, dir), 'utf8')).meta);
  const on = (y, m, d) => resolveTheme('auto', themes, new Date(y, m - 1, d));
  assert.equal(on(2027, 3, 15), 'emerald-city');
  assert.equal(on(2027, 2, 10), 'valentines');
  assert.equal(on(2027, 7, 1), 'fourth-of-july');
  assert.equal(on(2027, 10, 25), 'halloween');
  assert.equal(on(2027, 11, 20), 'thanksgiving');
  assert.equal(on(2027, 12, 10), 'christmas');
  assert.equal(on(2027, 11, 28), 'emerald-city');
});
