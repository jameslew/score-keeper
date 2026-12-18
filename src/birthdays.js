// Family birthdays: on someone's birthday the app dresses up for them (theme, banner,
// confetti). Pure, no DOM, like themes.js.
//
// The list is NOT in this repo (it's a public repo): it lives in birthdays.csv in the sync
// server's data folder and the app reads it at runtime from GET /api/birthdays, then keeps
// a copy so it still works offline. See birthdays.example.csv for the format.
//
// An entry, as the server sends it: {month: 2, day: 4, person: 'Sam', theme: 'hollywood',
// message: 'Happy birthday Sam!'}. theme is a birthday theme pack (a folder
// src/ipad/themes/birthday-<theme>/); an unknown one gets the generic 'party' pack.

export const BIRTHDAY_PREFIX = 'birthday-';
export const BIRTHDAY_FALLBACK = 'party';

// Keep only entries that look right; trim text to sane lengths.
export function cleanBirthdays(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const b of list) {
    if (!b || typeof b !== 'object') continue;
    const month = Number(b.month);
    const day = Number(b.day);
    if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 || day > 31) continue;
    const person = String(b.person ?? '').trim().slice(0, 40);
    if (!person) continue;
    const theme = String(b.theme ?? '').trim().toLowerCase().slice(0, 30);
    const message = String(b.message ?? '').trim().slice(0, 80) || `Happy birthday ${person}!`;
    const entry = {month, day, person, theme, message};
    // Background pictures the server found for this person (file names in its Media folder).
    const pics = Array.isArray(b.backgrounds) ? b.backgrounds.filter((n) => typeof n === 'string' && /^[\w][\w .-]{0,80}$/.test(n)).slice(0, 50) : [];
    if (pics.length) entry.backgrounds = pics;
    out.push(entry);
  }
  return out;
}

// Entries whose birthday is `date` (local date). A Feb 29 birthday shows on Feb 28 in
// other years.
export function birthdaysOn(list, date) {
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const leap = new Date(date.getFullYear(), 1, 29).getMonth() === 1;
  return list.filter((b) => b.month === m && (b.day === d || (!leap && m === 2 && d === 28 && b.day === 29)));
}

// The theme id (a compiled theme in `themes`) for a birthday entry.
export function birthdayThemeId(entry, themes) {
  const want = BIRTHDAY_PREFIX + entry.theme;
  if (themes.some((t) => t.id === want && t.birthday)) return want;
  const fallback = BIRTHDAY_PREFIX + BIRTHDAY_FALLBACK;
  return themes.some((t) => t.id === fallback) ? fallback : null;
}

// One-off preview (?birthday=...): a person's name from the list, or a theme pack name.
// Returns an entry, or null when nothing matches.
export function previewBirthday(query, list, themes) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return null;
  const hit = list.find((b) => b.person.toLowerCase() === q);
  if (hit) return hit;
  const pack = q.startsWith(BIRTHDAY_PREFIX) ? q.slice(BIRTHDAY_PREFIX.length) : q;
  if (themes.some((t) => t.id === BIRTHDAY_PREFIX + pack && t.birthday)) return {month: 0, day: 0, person: 'Preview', theme: pack, message: 'Happy birthday!'};
  return null;
}

// Which of a person's background pictures to show on `date`: the same one all day, the
// next one next year, so a set of pictures takes turns.
export function backgroundFor(entry, date) {
  const list = entry?.backgrounds ?? [];
  return list.length ? list[date.getFullYear() % list.length] : null;
}
