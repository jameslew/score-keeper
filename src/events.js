// Special days: family birthdays, calendar events, and the built-in holidays. This works
// out what the app shows on a date. Pure, no DOM.
//
// Birthdays and events are NOT in this repo (it's a public repo). They are edited on the
// sync server's admin page (src/admin/) and read at runtime from GET /api/events; the app
// keeps a copy, so the days still work offline. server/events.py documents an entry.
//
// The built-in holidays come from the themes (theme.json "season"). An entry of kind
// 'holiday' with the id holiday-<theme id> replaces a holiday's settings, or turns it off.
//
// What wins on a day, highest first. The words in quotes are an entry's priority:
//   'all'      beats everything (birthdays, unless changed)
//              a theme picked by hand on this device
//   'gameday'  beats game days and holidays
//              a Seahawks game day
//   'holiday'  beats holidays (events, unless changed)
//   'season'   the built-in holidays' own level
//   'default'  beats nothing but the everyday theme
//              the everyday theme

export const BIRTHDAY_PREFIX = 'birthday-';
export const BIRTHDAY_FALLBACK = 'birthday-party';
export const HOLIDAY_PREFIX = 'holiday-';
const PRIORITIES = ['all', 'gameday', 'holiday', 'season', 'default'];
const EVENT_KINDS = ['birthday', 'event', 'holiday'];
const PICTURE = /^[\w][\w .-]{0,80}$/;
const DAY_NAME = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const clip = (v, n) => String(v ?? '').trim().slice(0, n);

function cleanWhen(w) {
  if (w?.type === 'yearly' && whole(w.month, 1, 12) && whole(w.day, 1, 31)) return {type: 'yearly', month: w.month, day: w.day};
  if (w?.type === 'weekday' && whole(w.month, 1, 12) && whole(w.weekday, 0, 6) && whole(w.nth, 1, 5)) return {type: 'weekday', month: w.month, weekday: w.weekday, nth: w.nth};
  if (w?.type === 'once' && /^\d{4}-\d\d-\d\d$/.test(w.date) && !Number.isNaN(Date.parse(w.date))) return {type: 'once', date: w.date};
  return null;
}

// Keep only entries that look right; trim text to sane lengths.
export function cleanEvents(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const e of list) {
    const when = cleanWhen(e?.when);
    const name = clip(e?.name, 40);
    if (!when || !name || !EVENT_KINDS.includes(e.kind) || typeof e.id !== 'string') continue;
    out.push({
      id: e.id,
      kind: e.kind,
      name,
      when,
      before: whole(e.before, 0, 60) ? e.before : 0,
      after: whole(e.after, 0, 60) ? e.after : 0,
      theme: clip(e.theme, 31),
      message: clip(e.message, 80),
      priority: PRIORITIES.includes(e.priority) ? e.priority : e.kind === 'birthday' ? 'all' : 'holiday',
      pictures: Array.isArray(e.pictures) ? e.pictures.filter((n) => typeof n === 'string' && PICTURE.test(n)).slice(0, 50) : [],
      ...(e.off === true && {off: true}),
    });
  }
  return out;
}

// The birthday list an older version of the app saved, as events.
export function eventsFromBirthdays(list) {
  if (!Array.isArray(list)) return [];
  return cleanEvents(list.map((b, i) => ({
    id: `saved-${i}`, kind: 'birthday', name: b?.person, when: {type: 'yearly', month: b?.month, day: b?.day},
    theme: BIRTHDAY_PREFIX + b?.theme, message: b?.message, priority: 'all', pictures: b?.backgrounds,
  })));
}

// ---- Dates ----
const dayNumber = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;

// The day itself in a given year, or null. Feb 29 is Feb 28 in other years.
export function eventDate(when, year) {
  if (when.type === 'once') {
    const [y, m, d] = when.date.split('-').map(Number);
    return y === year ? new Date(y, m - 1, d) : null;
  }
  const last = new Date(year, when.month, 0).getDate();
  if (when.type === 'yearly') return new Date(year, when.month - 1, Math.min(when.day, last));
  const first = new Date(year, when.month - 1, 1).getDay();
  const day = 1 + ((when.weekday - first + 7) % 7) + (when.nth - 1) * 7;
  // The 5th one means the last one: some months have only four.
  return new Date(year, when.month - 1, day > last ? day - 7 : day);
}

// Whether the entry is on for `date`. {day} is its own date, {offset} the days from it.
export function eventOn(e, date) {
  const y = date.getFullYear();
  for (const year of [y, y + 1, y - 1]) { // the days around it can reach into another year
    const day = eventDate(e.when, year);
    if (!day) continue;
    const offset = dayNumber(date) - dayNumber(day);
    if (offset >= -e.before && offset <= e.after) return {day, offset};
  }
  return null;
}

// The entry's next date from `from` on (today counts, and so does a window still open), or
// null when it's over for good.
export function nextDate(e, from) {
  const now = eventOn(e, from);
  if (now) return now.day;
  for (let y = from.getFullYear(); y <= from.getFullYear() + 1; y++) {
    const day = eventDate(e.when, y);
    if (day && dayNumber(day) >= dayNumber(from)) return day;
  }
  if (e.when.type !== 'once') return null;
  const day = eventDate(e.when, Number(e.when.date.slice(0, 4)));
  return dayNumber(day) >= dayNumber(from) ? day : null;
}

// ---- Built-in holidays ----
// A theme's season as an entry, the way the admin page edits it. A season is one of
//   {until: '02-14', days: 14}     the `days` days ending on a holiday (holiday included).
//                                  The holiday is a month-day, or month-weekday-n for one
//                                  that moves: '11-thu-4' is the 4th Thursday of November.
//   {from: '12-01', to: '12-31', day: '12-25'}   a month-day range, which may wrap past New
//                                  Year; `day` is the holiday itself (the last day if left out)
export function builtinHoliday(theme) {
  const {until, days, from, to, day = to} = theme.season;
  const [month, d, nth] = (until ?? day).split('-');
  const when = nth ? {type: 'weekday', month: Number(month), weekday: DAY_NAME.indexOf(d), nth: Number(nth)} : {type: 'yearly', month: Number(month), day: Number(d)};
  // Days from one month-day to the next time another comes round (in a year without Feb 29).
  const between = (a, b) => {
    const at = (s) => dayNumber(new Date(2027, Number(s.slice(0, 2)) - 1, Number(s.slice(3))));
    return (at(b) - at(a) + 365) % 365;
  };
  return {
    id: HOLIDAY_PREFIX + theme.id, kind: 'holiday', name: theme.name, theme: theme.id, message: '', priority: 'season', pictures: [], when,
    before: until ? days - 1 : between(from, day), after: until ? 0 : between(day, to),
  };
}

// Every entry that can be on: birthdays, events, and each built-in holiday as changed (or
// not) on the admin page. Changes to a holiday this version doesn't have are left out.
export function allEvents(events, themes) {
  const changed = new Map(events.filter((e) => e.kind === 'holiday').map((e) => [e.id, e]));
  return [
    ...events.filter((e) => e.kind !== 'holiday'),
    ...themes.filter((t) => t.season).map((t) => {
      const builtin = builtinHoliday(t);
      const mine = changed.get(builtin.id);
      return mine ? {...mine, theme: t.id} : builtin;
    }),
  ];
}

// ---- What shows ----
const spanOf = (e) => e.before + e.after;

// The entries on at `date`, the one that counts first. On a tie a birthday goes before an
// event before a holiday, then the one that is on for fewer days.
export function eventsOn(events, date) {
  return events
    .map((event) => ({event, ...(event.off ? null : eventOn(event, date))}))
    .filter((x) => x.day)
    .sort(({event: a}, {event: b}) =>
      PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || EVENT_KINDS.indexOf(a.kind) - EVENT_KINDS.indexOf(b.kind) || spanOf(a) - spanOf(b));
}

// The theme for an entry. One this version doesn't have: the party pack for a birthday, the
// everyday theme for anything else.
function themeFor(e, themes) {
  if (e.theme === 'classic') return null;
  if (themes.some((t) => t.id === e.theme)) return e.theme;
  const party = e.kind === 'birthday' && themes.find((t) => t.id === BIRTHDAY_FALLBACK);
  return (party || themes.find((t) => t.isDefault))?.id ?? null;
}

// What to show on `date`: {theme: a theme id or null for Classic, event: the winning entry
// or null, offset: days from the event's own date, gameDay: whether the game day won}.
// `choice` is the theme picked on this device: 'auto' (default), 'classic' or a theme id;
// one that no longer exists counts as 'auto', and so does a birthday pack.
export function resolveDay({choice, themes, events, date, gameDay = false}) {
  const [top] = eventsOn(allEvents(events, themes), date);
  const show = () => ({theme: themeFor(top.event, themes), event: top.event, offset: top.offset, gameDay: false});
  const plain = (theme, game = false) => ({theme, event: null, offset: 0, gameDay: game});
  if (top?.event.priority === 'all') return show();
  if (choice === 'classic') return plain(null);
  if (choice && choice !== 'auto' && themes.some((t) => t.id === choice && !t.birthday)) return plain(choice);
  if (top?.event.priority === 'gameday') return show();
  const game = gameDay && themes.find((t) => t.gameDay);
  if (game) return plain(game.id, true);
  if (top) return show();
  return plain(themes.find((t) => t.isDefault)?.id ?? null);
}

// What the banner says today: every birthday, whatever theme is on, and the winning entry's
// message. Only on the day itself, not in the days around it.
export function bannerFor(events, date, shown) {
  const birthdays = events.filter((e) => e.kind === 'birthday' && eventOn(e, date)?.offset === 0);
  const e = shown.event;
  const own = e && e.kind !== 'birthday' && shown.offset === 0 && e.message ? [e] : [];
  return [...birthdays.map((b) => (b.message ? b : {...b, message: `Happy birthday ${b.name}!`})), ...own];
}

// Which of an entry's pictures to show. One that is on for several days takes turns day by
// day. A one-day entry goes through them all on the day, first one first: `last` is the
// picture shown so far today, and `next` moves on to the one after it.
export function pictureFor(e, date, last = null, next = false) {
  const list = e?.pictures ?? [];
  if (!list.length) return null;
  if (spanOf(e)) return list[dayNumber(date) % list.length];
  const i = list.indexOf(last);
  return list[i < 0 ? 0 : (i + (next ? 1 : 0)) % list.length];
}

// One-off preview (?birthday=... or ?event=...): a name from the list, or a birthday pack.
export function previewEvent(query, list, themes) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return null;
  const hit = list.find((e) => e.name.toLowerCase() === q);
  if (hit) return hit;
  const pack = q.startsWith(BIRTHDAY_PREFIX) ? q : BIRTHDAY_PREFIX + q;
  if (!themes.some((t) => t.id === pack && t.birthday)) return null;
  return {id: 'preview', kind: 'birthday', name: '', when: {type: 'yearly', month: 1, day: 1}, before: 0, after: 0, theme: pack, message: 'Happy birthday!', priority: 'all', pictures: []};
}

// ---- In words ----
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const NTH = ['', '1st', '2nd', '3rd', '4th', 'last'];
export function describeWhen(when) {
  if (when.type === 'yearly') return `${MONTH[when.month - 1]} ${when.day}`;
  if (when.type === 'weekday') return `${NTH[when.nth]} ${WEEKDAY[when.weekday]} of ${MONTH[when.month - 1]}`;
  const [y, m, d] = when.date.split('-').map(Number);
  return `${MONTH[m - 1]} ${d}, ${y}`;
}
// The days an entry shows on: "Dec 1 to Dec 31", "4th Thursday of November and the 13 days
// before". Feb 29 is left out of the count.
export function describeShown(e) {
  if (!spanOf(e)) return describeWhen(e.when);
  if (e.when.type === 'weekday') {
    const days = (n, side) => n && `${n === 1 ? 'the day' : `the ${n} days`} ${side}`;
    return `${describeWhen(e.when)} and ${[days(e.before, 'before'), days(e.after, 'after')].filter(Boolean).join(' and ')}`;
  }
  const day = eventDate(e.when, e.when.type === 'once' ? Number(e.when.date.slice(0, 4)) : 2027);
  const text = (n) => {
    const d = new Date(day.getFullYear(), day.getMonth(), day.getDate() + n);
    return `${MONTH[d.getMonth()].slice(0, 3)} ${d.getDate()}`;
  };
  return `${text(-e.before)} to ${text(e.after)}`;
}
