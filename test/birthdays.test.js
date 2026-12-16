import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {cleanBirthdays, birthdaysOn, birthdayThemeId, previewBirthday} from '../src/birthdays.js';
import {resolveTheme} from '../src/themes.js';
import {compileTheme} from '../src/ipad/theme-css.js';

// Fake people only: the real list lives on the home server, never in this repo.
const list = cleanBirthdays([
  {month: 1, day: 15, person: 'Sam', theme: 'astronomy', message: 'Happy birthday Sam!'},
  {month: 6, day: 2, person: 'Robin', theme: 'no-such-pack', message: ''},
  {month: 2, day: 29, person: 'Leap', theme: 'party', message: 'Hi'},
  {month: 13, day: 1, person: 'Bad'},
  {month: 3, day: 3, person: ''},
  'junk',
]);
const dir = new URL('../src/ipad/themes/', import.meta.url);
const themes = readdirSync(dir).map((id) => compileTheme(id, JSON.parse(readFileSync(new URL(`${id}/theme.json`, dir), 'utf8')), (f) => readFileSync(new URL(`${id}/${f}`, dir), 'utf8')).meta);

test('cleanBirthdays keeps good entries and fills a missing message', () => {
  assert.deepEqual(list.map((b) => b.person), ['Sam', 'Robin', 'Leap']);
  assert.equal(list[1].message, 'Happy birthday Robin!');
  assert.deepEqual(cleanBirthdays(null), []);
});

test('birthdaysOn matches the local date; Feb 29 shows on Feb 28 in other years', () => {
  assert.deepEqual(birthdaysOn(list, new Date(2027, 0, 15, 23, 59)).map((b) => b.person), ['Sam']);
  assert.deepEqual(birthdaysOn(list, new Date(2027, 0, 16)), []);
  assert.deepEqual(birthdaysOn(list, new Date(2027, 1, 28)).map((b) => b.person), ['Leap']);
  assert.deepEqual(birthdaysOn(list, new Date(2028, 1, 28)), []);
  assert.deepEqual(birthdaysOn(list, new Date(2028, 1, 29)).map((b) => b.person), ['Leap']);
});

test('birthday packs: chosen by name, unknown falls back to party, never pickable', () => {
  assert.equal(birthdayThemeId(list[0], themes), 'birthday-astronomy');
  assert.equal(birthdayThemeId(list[1], themes), 'birthday-party');
  for (const id of ['birthday-astronomy', 'birthday-western', 'birthday-blocks', 'birthday-case-file', 'birthday-hollywood', 'birthday-party']) {
    const t = themes.find((x) => x.id === id);
    assert.ok(t?.birthday, id);
    assert.ok(!t.season && !t.isDefault);
  }
  // A saved choice of a birthday pack is ignored: Automatic instead.
  assert.equal(resolveTheme('birthday-western', themes, new Date(2027, 2, 15)), 'emerald-city');
  // Automatic never lands on one.
  for (let d = 0; d < 366; d += 3) assert.ok(!resolveTheme('auto', themes, new Date(2027, 0, 1 + d))?.startsWith('birthday-'));
});

test('preview by person or by pack name', () => {
  assert.equal(previewBirthday('sam', list, themes).person, 'Sam');
  assert.equal(previewBirthday('Western', list, themes).theme, 'western');
  assert.equal(previewBirthday('birthday-blocks', list, themes).theme, 'blocks');
  assert.equal(previewBirthday('nobody', list, themes), null);
  assert.equal(previewBirthday('', list, themes), null);
});

test('birthday packs are folders named birthday-<pack> with a birthday block', () => {
  const base = {name: 'X', light: {accent: '#123456'}, dark: {accent: '#654321'}};
  assert.throws(() => compileTheme('birthday-x', base, () => ''), /birthday packs/);
  assert.throws(() => compileTheme('x', {...base, birthday: {}}, () => ''), /birthday packs/);
  assert.throws(() => compileTheme('birthday-x', {...base, birthday: {confetti: 'fireworks'}}, () => ''), /confetti/);
  assert.throws(() => compileTheme('birthday-x', {...base, birthday: {}, season: {from: '01-01', to: '01-02'}}, () => ''), /season/);
  assert.equal(compileTheme('birthday-x', {...base, birthday: {}}, () => '').meta.confetti, 'paper');
});
