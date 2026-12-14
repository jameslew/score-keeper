// Seasonal themes: which theme "Automatic" picks on a given date. Pure, no DOM.
// A theme's season is a month-day range that repeats every year, e.g. {from:'12-01', to:'12-31'}.
// A range may wrap past New Year ({from:'12-20', to:'01-05'}).

const md = (s) => {
  const [m, d] = s.split('-').map(Number);
  return m * 100 + d; // 12-01 -> 1201
};
const dayOf = (date) => (date.getMonth() + 1) * 100 + date.getDate();

export function inSeason(season, date) {
  if (!season) return false;
  const from = md(season.from);
  const to = md(season.to);
  const d = dayOf(date);
  return from <= to ? d >= from && d <= to : d >= from || d <= to;
}

// Length of a season in days (approximate months are fine: only used to rank overlaps).
function seasonDays(season) {
  const n = (v) => Math.floor(v / 100) * 31 + (v % 100);
  const span = n(md(season.to)) - n(md(season.from));
  return span >= 0 ? span : span + 12 * 31;
}

// The seasonal theme in effect on `date`, or null. When seasons overlap, the shorter one
// wins, so a holiday inside a longer season (Christmas inside football season) shows.
export function seasonalTheme(themes, date) {
  let best = null;
  for (const t of themes) {
    if (!inSeason(t.season, date)) continue;
    if (!best || seasonDays(t.season) < seasonDays(best.season)) best = t;
  }
  return best?.id ?? null;
}

// The theme to show for a saved choice: 'auto' (default), 'classic' or a theme id.
// Returns a theme id or null for Classic. An unknown id (theme removed) falls back to auto.
export function resolveTheme(choice, themes, date) {
  if (choice === 'classic') return null;
  if (choice && choice !== 'auto' && themes.some((t) => t.id === choice)) return choice;
  return seasonalTheme(themes, date);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function describeSeason(season) {
  if (!season) return '';
  const f = (s) => {
    const [m, d] = s.split('-').map(Number);
    return `${MONTHS[m - 1]} ${d}`;
  };
  return `${f(season.from)} to ${f(season.to)}`;
}
