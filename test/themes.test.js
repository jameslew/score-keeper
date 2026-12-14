import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {inSeason, seasonalTheme, resolveTheme, describeSeason} from '../src/themes.js';
import {compileTheme} from '../src/ipad/theme-css.js';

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
  assert.ok(!inSeason(undefined, day(6, 1)));
});

test('Automatic picks the shorter season when two overlap', () => {
  const themes = [football, xmas, plain];
  assert.equal(seasonalTheme(themes, day(12, 14)), 'christmas');
  assert.equal(seasonalTheme(themes, day(1, 3)), 'football');
  assert.equal(seasonalTheme(themes, day(6, 1)), null);
});

test('resolveTheme: classic, a fixed theme, auto, and a removed theme', () => {
  const themes = [xmas, plain];
  assert.equal(resolveTheme('classic', themes, day(12, 14)), null);
  assert.equal(resolveTheme('plain', themes, day(12, 14)), 'plain');
  assert.equal(resolveTheme('auto', themes, day(12, 14)), 'christmas');
  assert.equal(resolveTheme(undefined, themes, day(7, 4)), null);
  assert.equal(resolveTheme('gone', themes, day(12, 14)), 'christmas');
  assert.equal(describeSeason(xmas.season), 'Dec 1 to Dec 31');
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
  assert.throws(() => compileTheme('Bad Id', base, () => ''), /folder name/);
  assert.throws(() => compileTheme('x', {...base, ornament: {file: 'a.svg', width: 10, height: 10}}, () => '<svg><script>alert(1)</script></svg>'), /plain shapes/);
});
