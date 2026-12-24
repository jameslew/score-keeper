import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {allEvents, bannerFor, builtinHoliday, cleanEvents, describeShown, describeWhen, eventDate, eventOn, eventsFromBirthdays, nextDate, pictureFor, previewEvent, resolveDay} from '../src/events.js';
import {compileTheme} from '../src/ipad/theme-css.js';

// Fake people only: the real list lives on the home server, never in this repo.
const dir = new URL('../src/ipad/themes/', import.meta.url);
const themes = readdirSync(dir).map((id) => compileTheme(id, JSON.parse(readFileSync(new URL(`${id}/theme.json`, dir), 'utf8')), (f) => readFileSync(new URL(`${id}/${f}`, dir), 'utf8')).meta);
const yearly = (month, day) => ({type: 'yearly', month, day});
const make = (e) => cleanEvents([{id: e.name, kind: 'event', theme: 'classic', priority: 'holiday', ...e}])[0];
const birthday = (name, month, day, more) => make({name, kind: 'birthday', when: yearly(month, day), theme: 'birthday-western', priority: 'all', ...more});
const on = (events, date, more) => resolveDay({choice: 'auto', themes, events, date, ...more});
const iso = (d) => d && `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const laborDay = make({name: 'Labor Day', when: {type: 'weekday', month: 9, weekday: 1, nth: 1}, before: 14, theme: 'fourth-of-july', message: 'Rest!'});

test('cleanEvents keeps good entries only', () => {
  const list = cleanEvents([
    {id: 'a', kind: 'birthday', name: 'Sam', when: yearly(1, 15), pictures: ['Sam_001.jpg', '../x', 5], priority: 'nonsense'},
    {id: 'b', kind: 'event', name: 'Bad month', when: yearly(13, 1)},
    {id: 'c', kind: 'event', name: '', when: yearly(1, 1)},
    {id: 'gameday', kind: 'gameday', pictures: []},
    {id: 'd', kind: 'event', name: 'Bad date', when: {type: 'once', date: '2027-99-01'}},
    null,
    'junk',
  ]);
  assert.deepEqual(list.map((e) => e.name), ['Sam']);
  assert.deepEqual(list[0].pictures, ['Sam_001.jpg']);
  assert.equal(list[0].priority, 'all');
  assert.deepEqual(cleanEvents(null), []);
});

test('dates: fixed, Feb 29, weekday rules, the last one, one time only', () => {
  assert.equal(iso(eventDate(yearly(2, 29), 2027)), '2027-2-28');
  assert.equal(iso(eventDate(yearly(2, 29), 2028)), '2028-2-29');
  const labor = laborDay.when;
  assert.deepEqual([2026, 2027, 2028, 2029].map((y) => iso(eventDate(labor, y))), ['2026-9-7', '2027-9-6', '2028-9-4', '2029-9-3']);
  const memorial = {type: 'weekday', month: 5, weekday: 1, nth: 5};
  assert.deepEqual([2026, 2027, 2028].map((y) => iso(eventDate(memorial, y))), ['2026-5-25', '2027-5-31', '2028-5-29']);
  assert.equal(eventDate({type: 'once', date: '2027-03-28'}, 2028), null);
  assert.equal(describeWhen(labor), '1st Monday of September');
  assert.equal(describeWhen(memorial), 'last Monday of May');
});

test('Labor Day with 14 days before: the window starts in August', () => {
  assert.equal(eventOn(laborDay, new Date(2027, 7, 22)), null);
  assert.equal(eventOn(laborDay, new Date(2027, 7, 23)).offset, -14);
  assert.equal(eventOn(laborDay, new Date(2027, 8, 6, 23, 59)).offset, 0);
  assert.equal(eventOn(laborDay, new Date(2027, 8, 7)), null);
  assert.equal(on([laborDay], new Date(2027, 7, 23)).event.name, 'Labor Day');
  // The banner is for the day itself.
  const banner = (date) => bannerFor([laborDay], date, on([laborDay], date)).map((e) => e.message);
  assert.deepEqual(banner(new Date(2027, 7, 30)), []);
  assert.deepEqual(banner(new Date(2027, 8, 6)), ['Rest!']);
});

test('a window can reach into another year', () => {
  const ny = make({name: 'New Year', when: yearly(1, 1), before: 3, after: 2});
  for (const d of [new Date(2026, 11, 29), new Date(2027, 0, 1), new Date(2027, 0, 3)]) assert.ok(eventOn(ny, d), String(d));
  assert.equal(eventOn(ny, new Date(2026, 11, 28)), null);
  const eve = make({name: 'Eve', when: yearly(12, 31), after: 5});
  assert.equal(eventOn(eve, new Date(2027, 0, 5)).offset, 5);
  assert.equal(iso(nextDate(eve, new Date(2027, 0, 5))), '2026-12-31'); // still on
  assert.equal(iso(nextDate(eve, new Date(2027, 0, 6))), '2027-12-31');
  const easter = make({name: 'Easter', when: {type: 'once', date: '2027-03-28'}});
  assert.equal(iso(nextDate(easter, new Date(2026, 5, 1))), '2027-3-28');
  assert.equal(nextDate(easter, new Date(2027, 2, 29)), null);
});

test('what wins: each priority level against a picked theme, a game day and a holiday', () => {
  const day = new Date(2027, 1, 2); // Groundhog Day, inside the Valentine's window
  const hog = (priority) => [make({name: 'Groundhog Day', when: yearly(2, 2), priority, theme: 'thanksgiving'})];
  const wins = (p, more) => on(hog(p), day, more).event?.name === 'Groundhog Day';
  assert.deepEqual(['all', 'gameday', 'holiday', 'default'].map((p) => wins(p)), [true, true, true, false]);
  assert.deepEqual(['all', 'gameday', 'holiday', 'default'].map((p) => wins(p, {gameDay: true})), [true, true, false, false]);
  assert.deepEqual(['all', 'gameday', 'holiday', 'default'].map((p) => wins(p, {choice: 'halloween'})), [true, false, false, false]);
  assert.equal(on(hog('default'), day).theme, 'valentines');
  assert.deepEqual(on(hog('holiday'), day, {gameDay: true}), {theme: 'emerald-city', event: null, offset: 0, gameDay: true});
  // With no holiday on, the lowest level does show.
  assert.ok(on([make({name: 'Pi Day', when: yearly(3, 14), priority: 'default'})], new Date(2027, 2, 14)).event);
});

test('ties: a birthday before an event, then the shorter one', () => {
  const day = new Date(2027, 5, 2);
  const long = make({name: 'Long', when: yearly(6, 5), before: 10, priority: 'all'});
  const short = make({name: 'Short', when: yearly(6, 2), priority: 'all'});
  const robin = birthday('Robin', 6, 2);
  assert.equal(on([long, short], day).event.name, 'Short');
  assert.equal(on([long, short, robin], day).event.name, 'Robin');
});

test('birthdays: the pack, the party fallback, and a banner whatever theme is on', () => {
  const day = new Date(2027, 9, 31);
  const kit = birthday('Kit', 10, 31, {message: ''});
  const sam = birthday('Sam', 10, 31, {priority: 'holiday', message: 'Yo'});
  assert.equal(on([kit], day).theme, 'birthday-western');
  assert.equal(on([{...kit, theme: 'birthday-no-such-pack'}], day).theme, 'birthday-party');
  const shown = on([sam], day, {choice: 'classic'});
  assert.equal(shown.event, null);
  assert.deepEqual(bannerFor([sam, kit], day, shown).map((e) => e.message), ['Yo', 'Happy birthday Kit!']);
  // A saved choice of a birthday pack is ignored, and Automatic never lands on one.
  assert.equal(on([], new Date(2027, 2, 15), {choice: 'birthday-western'}).theme, 'emerald-city');
  for (let d = 0; d < 366; d += 3) assert.ok(!on([], new Date(2027, 0, 1 + d)).theme.startsWith('birthday-'));
});

test('built-in holidays: turned off, moved, given a picture', () => {
  const xmas = builtinHoliday(themes.find((t) => t.id === 'christmas'));
  assert.deepEqual([xmas.when, xmas.before, xmas.after], [yearly(12, 25), 24, 6]);
  assert.equal(describeShown(xmas), 'Dec 1 to Dec 31');
  const thanks = builtinHoliday(themes.find((t) => t.id === 'thanksgiving'));
  assert.equal(describeShown(thanks), '4th Thursday of November and the 13 days before');
  const changed = (more) => cleanEvents([{...xmas, ...more}]);
  const dec20 = new Date(2027, 11, 20);
  assert.equal(on([], dec20).theme, 'christmas');
  assert.equal(on(changed({off: true}), dec20).theme, 'emerald-city');
  assert.equal(on(changed({before: 3}), dec20).theme, 'emerald-city');
  assert.equal(on(changed({pictures: ['event-1.jpg']}), dec20).event.pictures[0], 'event-1.jpg');
  assert.equal(on(changed({priority: 'gameday'}), dec20, {gameDay: true}).theme, 'christmas');
  // A change can't swap its colors, and one for a holiday this version doesn't have is left out.
  assert.equal(on(changed({theme: 'halloween'}), dec20).theme, 'christmas');
  assert.equal(allEvents(changed({id: 'holiday-gone'}), themes).filter((e) => e.kind === 'holiday').length, themes.filter((t) => t.season).length);
});

test('pictures take turns: all of them on a one-day entry, by day for a longer window', () => {
  const pictures = ['a.jpg', 'b.jpg'];
  const kit = birthday('Kit', 6, 2, {pictures});
  const day = new Date(2027, 5, 2);
  assert.equal(pictureFor(kit, day), 'a.jpg');
  assert.equal(pictureFor(kit, day, null, true), 'a.jpg'); // the first one comes first
  assert.equal(pictureFor(kit, day, 'a.jpg'), 'a.jpg'); // stays until asked to move on
  assert.equal(pictureFor(kit, day, 'a.jpg', true), 'b.jpg');
  assert.equal(pictureFor(kit, day, 'b.jpg', true), 'a.jpg');
  assert.equal(pictureFor(kit, day, 'removed.jpg', true), 'a.jpg');
  assert.equal(pictureFor({...kit, pictures: [...pictures, 'c.jpg']}, day, 'b.jpg'), 'b.jpg'); // adding one doesn't change it
  const long = {...laborDay, pictures};
  assert.notEqual(pictureFor(long, new Date(2027, 8, 1)), pictureFor(long, new Date(2027, 8, 2)));
  assert.equal(pictureFor(long, new Date(2027, 8, 1), 'a.jpg', true), pictureFor(long, new Date(2027, 8, 1), 'b.jpg'));
  assert.equal(pictureFor(laborDay, new Date()), null);
  assert.equal(pictureFor(null, new Date()), null);
});

test('the list an older version of the app saved still works', () => {
  const [sam] = eventsFromBirthdays([{month: 1, day: 15, person: 'Sam', theme: 'astronomy', message: 'Hi', backgrounds: ['Sam_001.jpg']}]);
  assert.equal(on([sam], new Date(2027, 0, 15)).theme, 'birthday-astronomy');
  assert.deepEqual(sam.pictures, ['Sam_001.jpg']);
  assert.deepEqual(eventsFromBirthdays(undefined), []);
});

test('preview by name or by pack', () => {
  const list = [birthday('Sam', 1, 15), laborDay];
  assert.equal(previewEvent('sam', list, themes).name, 'Sam');
  assert.equal(previewEvent('labor day', list, themes).name, 'Labor Day');
  assert.equal(previewEvent('Western', list, themes).theme, 'birthday-western');
  assert.equal(previewEvent('birthday-blocks', list, themes).theme, 'birthday-blocks');
  assert.equal(previewEvent('nobody', list, themes), null);
  assert.equal(previewEvent('', list, themes), null);
});

test('birthday packs are folders named birthday-<pack> with a birthday block', () => {
  for (const id of ['astronomy', 'western', 'blocks', 'case-file', 'hollywood', 'party']) {
    const t = themes.find((x) => x.id === `birthday-${id}`);
    assert.ok(t?.birthday && !t.season && !t.isDefault, id);
  }
  const base = {name: 'X', light: {accent: '#123456'}, dark: {accent: '#654321'}};
  assert.throws(() => compileTheme('birthday-x', base, () => ''), /birthday packs/);
  assert.throws(() => compileTheme('x', {...base, birthday: {}}, () => ''), /birthday packs/);
  assert.throws(() => compileTheme('birthday-x', {...base, birthday: {confetti: 'fireworks'}}, () => ''), /confetti/);
  assert.throws(() => compileTheme('birthday-x', {...base, birthday: {}, season: {from: '01-01', to: '01-02'}}, () => ''), /season/);
  assert.equal(compileTheme('birthday-x', {...base, birthday: {}}, () => '').meta.confetti, 'paper');
});
