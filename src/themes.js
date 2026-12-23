// Seasonal themes: which theme "Automatic" picks on a given date. Pure, no DOM.
// A season repeats every year, in one of two forms:
//   {from: '12-01', to: '12-31'}   a month-day range; may wrap past New Year
//   {until: '02-14', days: 14}     the `days` days ending on a holiday (holiday included).
//                                  The holiday is a month-day, or month-weekday-n for one
//                                  that moves: '11-thu-4' is the 4th Thursday of November.
// One theme may be the default (`isDefault`): Automatic shows it when no season is on.

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY = 86400000;
const midnight = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

// The holiday's date in a given year.
export function holidayDate(spec, year) {
  const [m, a, b] = spec.split('-');
  const month = Number(m) - 1;
  if (b === undefined) return new Date(year, month, Number(a));
  const first = new Date(year, month, 1).getDay();
  const offset = (WEEKDAYS.indexOf(a) - first + 7) % 7;
  return new Date(year, month, 1 + offset + (Number(b) - 1) * 7);
}

const md = (s) => {
  const [m, d] = s.split('-').map(Number);
  return m * 100 + d; // 12-01 -> 1201
};

export function inSeason(season, date) {
  if (!season) return false;
  if (season.until) {
    const day = midnight(date).getTime();
    // A window can start in the previous year (a holiday in early January).
    return [date.getFullYear(), date.getFullYear() + 1].some((y) => {
      const end = holidayDate(season.until, y).getTime();
      return day <= end && day > end - season.days * DAY;
    });
  }
  const from = md(season.from);
  const to = md(season.to);
  const d = (date.getMonth() + 1) * 100 + date.getDate();
  return from <= to ? d >= from && d <= to : d >= from || d <= to;
}

// Length of a season in days (approximate for month-day ranges: only used to rank overlaps).
function seasonDays(season) {
  if (season.until) return season.days;
  const n = (v) => Math.floor(v / 100) * 31 + (v % 100);
  const span = n(md(season.to)) - n(md(season.from));
  return span >= 0 ? span : span + 12 * 31;
}

// The seasonal theme in effect on `date`, or null. When seasons overlap, the shorter one wins.
export function seasonalTheme(themes, date) {
  let best = null;
  for (const t of themes) {
    if (!inSeason(t.season, date)) continue;
    if (!best || seasonDays(t.season) < seasonDays(best.season)) best = t;
  }
  return best?.id ?? null;
}

// The theme to show for a saved choice: 'auto' (default), 'classic' or a theme id.
// Returns a theme id, or null for Classic. An unknown id (theme removed) falls back to auto,
// and so does a birthday pack (those only show on a birthday; see src/birthdays.js).
// On a game day (src/gamedays.js) auto is the game day theme, whatever season is on.
export function resolveTheme(choice, themes, date, gameDay = false) {
  if (choice === 'classic') return null;
  if (choice && choice !== 'auto' && themes.some((t) => t.id === choice && !t.birthday)) return choice;
  const game = gameDay && themes.find((t) => t.gameDay);
  if (game) return game.id;
  return seasonalTheme(themes, date) ?? themes.find((t) => t.isDefault)?.id ?? null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ORD = ['', '1st', '2nd', '3rd', '4th', '5th'];
const DAY_NAMES = {sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday'};
const monthDay = (s) => {
  const [m, d] = s.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}`;
};

// For the picker: "Dec 1 to Dec 31", "the 2 weeks up to Feb 14",
// "the 2 weeks up to the 4th Thursday of November".
export function describeSeason(season) {
  if (!season) return '';
  if (!season.until) return `${monthDay(season.from)} to ${monthDay(season.to)}`;
  const span = season.days % 7 === 0 ? `${season.days / 7} week${season.days === 7 ? '' : 's'}` : `${season.days} days`;
  const [m, a, b] = season.until.split('-');
  const end = b === undefined ? monthDay(season.until) : `the ${ORD[Number(b)]} ${DAY_NAMES[a]} of ${MONTHS_LONG[Number(m) - 1]}`;
  return `the ${span} up to ${end}`;
}
