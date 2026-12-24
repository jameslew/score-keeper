// Build-time only (used by build-ipad.js and tests): turns theme files into CSS and the
// small list the app's theme picker needs. Each theme is a folder under src/ipad/themes/
// with a theme.json and, optionally, SVG art beside it. Values are checked strictly
// (colors, sizes, known keys only) so a theme file can't inject arbitrary CSS.
//
// theme.json:
// {
//   "name": "Christmas",
//   "description": "One line for the picker",
//   "season": {"until": "11-thu-4", "days": 14},  // optional: the 14 days up to a holiday (here
//                                                 // the 4th Thursday of November), every year,
//          or {"from": "12-01", "to": "12-31", "day": "12-25"}   // a range; see src/events.js
//   "default": true,                              // optional, one theme at most: Automatic
//                                                 // shows it when no season is on
//   "gameDay": true,                              // optional, one theme at most: Automatic
//                                                 // shows it on game days (src/gamedays.js)
//   "light": {"bg": "#...", "accent": "#...", ...}, // any of COLOR_KEYS
//   "dark":  {...},                                 // same keys as light
//   "header": {"light": {...}, "dark": {...}, "border": {"width": 4, "light": "#..", "dark": "#.."}},
//   "titles": {"font": "sans" | "serif", "weight": 400-900, "soft": 0-100, "wonk": true},
//   "pattern": {"file": "snow.svg", "size": 240, "light": "#..", "dark": "#.."},
//   "ornament": {"file": "holly.svg", "width": 64, "height": 40},
//   "backdrop": {"file": "tree.svg", "size": 460, "light": "#..", "dark": "#.."},
//   "birthday": {"confetti": "paper" | "stars" | "squares"}  // birthday packs only, see below
// }
// pattern: small art tiled behind the page; it scrolls with it.
// backdrop: one large picture fixed in the lower right corner, behind everything. Keep its
// colors close to the background (low contrast) so scores stay easy to read.
// In pattern and backdrop SVGs, currentColor is replaced by the light / dark color.
//
// Birthday packs: a folder named birthday-<pack> with a "birthday" block. They are never in
// the picker or Automatic; the app shows one only for a birthday or event from the server's list
// (src/events.js). Their ornament sits beside every screen title and on the banner.

export const COLOR_KEYS = ['bg', 'paper', 'ink', 'muted', 'faint', 'line', 'rule', 'accent', 'accent-ink', 'accent-soft', 'open', 'win', 'danger', 'p0', 'p1', 'p2', 'p3'];
// What the header (.top) uses; a theme can give the header its own palette.
export const HEADER_KEYS = ['bg', 'ink', 'muted', 'faint', 'line', 'rule', 'paper', 'accent', 'accent-ink', 'accent-soft'];

const COLOR = /^(#[0-9a-f]{3}|#[0-9a-f]{4}|#[0-9a-f]{6}|#[0-9a-f]{8}|rgb\(\s*\d{1,3}\s+\d{1,3}\s+\d{1,3}(\s*\/\s*(0|1|0?\.\d+))?\s*\))$/i;
const ID = /^[a-z0-9][a-z0-9-]{0,30}$/;
const MONTH_DAY = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const HOLIDAY = /^(0[1-9]|1[0-2])-((0[1-9]|[12]\d|3[01])|(sun|mon|tue|wed|thu|fri|sat)-[1-5])$/;

function fail(id, msg) {
  throw new Error(`theme ${id}: ${msg}`);
}
const color = (id, where, v) => (typeof v === 'string' && COLOR.test(v) ? v : fail(id, `${where} is not a color: ${JSON.stringify(v)}`));
const int = (id, where, v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : fail(id, `${where} must be a whole number ${lo}-${hi}`));
const text = (id, where, v, max) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : fail(id, `${where} must be text, at most ${max} characters`));

function palette(id, where, light, dark, keys) {
  if (!light || !dark) fail(id, `${where} needs both light and dark`);
  const lk = Object.keys(light).sort().join();
  if (lk !== Object.keys(dark).sort().join()) fail(id, `${where}: light and dark must set the same keys`);
  return Object.keys(light).map((k) => {
    if (!keys.includes(k)) fail(id, `${where}: unknown key ${k}`);
    return `--${k}: light-dark(${color(id, `${where}.light.${k}`, light[k])}, ${color(id, `${where}.dark.${k}`, dark[k])});`;
  });
}

// SVG art goes into CSS as a data URL. Only plain shapes: no scripts, links or external refs.
function svgUrl(id, svg, fill) {
  if (!/^\s*<svg[\s>]/.test(svg) || /<script|<foreignObject|\bon\w+\s*=|href\s*=|url\((?!\s*#)|@import/i.test(svg)) fail(id, 'SVG art must be plain shapes');
  const s = (fill ? svg.replaceAll('currentColor', fill) : svg).replace(/\s+/g, ' ').trim();
  return `url("data:image/svg+xml,${encodeURIComponent(s).replace(/'/g, '%27')}")`;
}

// theme: parsed theme.json; id: folder name; readArt(file) -> SVG text.
export function compileTheme(id, theme, readArt) {
  if (!ID.test(id) || id === 'classic' || id === 'auto') fail(id, 'folder name must be lowercase letters, digits and dashes');
  const sel = `[data-theme="${id}"]`;
  const meta = {id, name: text(id, 'name', theme.name, 30), description: theme.description ? text(id, 'description', theme.description, 90) : ''};
  if (theme.season) {
    const {from, to, day, until, days} = theme.season;
    if (until !== undefined) {
      if (!HOLIDAY.test(until)) fail(id, 'season.until is MM-DD or MM-weekday-n, e.g. 11-thu-4');
      meta.season = {until, days: int(id, 'season.days', days, 1, 60)};
    } else {
      if (!MONTH_DAY.test(from ?? '') || !MONTH_DAY.test(to ?? '')) fail(id, 'season needs from and to as MM-DD');
      if (day !== undefined && !MONTH_DAY.test(day)) fail(id, 'season.day is MM-DD');
      meta.season = {from, to, ...(day && {day})};
    }
  }
  if (theme.default === true) meta.isDefault = true;
  if (theme.gameDay === true) meta.gameDay = true;
  const bday = id.startsWith('birthday-');
  if (bday !== !!theme.birthday) fail(id, 'birthday packs are folders named birthday-<pack> with a "birthday" block');
  if (bday) {
    if (meta.season || meta.isDefault || meta.gameDay) fail(id, 'a birthday pack has no season and is never the default or the game day theme');
    const confetti = theme.birthday.confetti ?? 'paper';
    if (!['paper', 'stars', 'squares'].includes(confetti)) fail(id, 'birthday.confetti is paper, stars or squares');
    meta.birthday = true;
    meta.confetti = confetti;
  }
  const vars = palette(id, 'colors', theme.light, theme.dark, COLOR_KEYS);
  const t = theme.titles ?? {};
  if (t.font) vars.push(`--serif: ${{sans: 'var(--sans-stack)', serif: 'var(--serif-stack)'}[t.font] ?? fail(id, 'titles.font is sans or serif')};`);
  if (t.weight != null) vars.push(`--title-weight: ${int(id, 'titles.weight', t.weight, 300, 900)};`);
  if (t.soft != null || t.wonk != null) vars.push(`--serif-axes: 'SOFT' ${int(id, 'titles.soft', t.soft ?? 50, 0, 100)}, 'WONK' ${t.wonk ? 1 : 0};`);
  const css = [`${sel} {\n  ${vars.join('\n  ')}\n}`];

  // Swatch colors for the picker, and the browser bar color (theme-color) for each mode.
  const top = theme.header ?? {};
  meta.bar = {light: top.light?.bg ?? theme.light.bg ?? '#fbfaf7', dark: top.dark?.bg ?? theme.dark.bg ?? '#11151c'};

  if (theme.header) {
    const h = palette(id, 'header', top.light, top.dark, HEADER_KEYS);
    if (top.border) {
      const w = int(id, 'header.border.width', top.border.width, 0, 12);
      h.push(`--top-border: ${w}px solid light-dark(${color(id, 'header.border.light', top.border.light)}, ${color(id, 'header.border.dark', top.border.dark)});`);
    }
    css.push(`${sel} .top {\n  ${h.join('\n  ')}\n}`);
  }
  if (theme.pattern) {
    const p = theme.pattern;
    const svg = readArt(text(id, 'pattern.file', p.file, 60));
    const size = int(id, 'pattern.size', p.size, 16, 1200);
    const light = svgUrl(id, svg, color(id, 'pattern.light', p.light));
    const dark = svgUrl(id, svg, color(id, 'pattern.dark', p.dark));
    css.push(`html${sel} main { background-image: ${light}; background-size: ${size}px; background-attachment: local; }`);
    css.push(`@media (prefers-color-scheme: dark) { html${sel} main { background-image: ${dark}; } }`);
  }
  if (theme.backdrop) {
    const b = theme.backdrop;
    const svg = readArt(text(id, 'backdrop.file', b.file, 60));
    const size = int(id, 'backdrop.size', b.size, 100, 1200);
    const light = svgUrl(id, svg, color(id, 'backdrop.light', b.light));
    const dark = svgUrl(id, svg, color(id, 'backdrop.dark', b.dark));
    const place = `background-repeat: no-repeat; background-position: right calc(var(--safe-r) + 16px) bottom calc(var(--safe-b) + 72px); background-size: min(${size}px, 48vw);`;
    css.push(`html${sel} body { background-image: ${light}; ${place} }`);
    css.push(`@media (prefers-color-scheme: dark) { html${sel} body { background-image: ${dark}; } }`);
  }
  if (theme.ornament) {
    const o = theme.ornament;
    const url = svgUrl(id, readArt(text(id, 'ornament.file', o.file, 60)));
    const w = int(id, 'ornament.width', o.width, 8, 200);
    const h = int(id, 'ornament.height', o.height, 8, 120);
    const where = bday ? `html${sel} .top h1::after` : `html${sel} .top h1.brand::after`;
    css.push(`html${sel} .bday .badge { display: block; background-image: ${url}; }`);
    css.push(`${where} { content: ''; display: inline-block; width: ${w}px; height: ${h}px; margin-left: 12px; vertical-align: -6px; background: ${url} center / contain no-repeat; }`);
  }
  return {css: css.join('\n'), meta};
}
