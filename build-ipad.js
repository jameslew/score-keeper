// Build the iPad app (an installable, offline web app) into dist/ipad/:
//   node build-ipad.js
// index.html is self-contained (engine + UI + fonts inlined), so it also opens straight
// from disk. Installing it on an iPad (Add to Home Screen, offline) needs the folder
// served over https, with sw.js, manifest.webmanifest and icons/ beside it.
import {readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync, existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {bundle} from './bundle.js';
import {compileTheme} from './src/ipad/theme-css.js';

const root = new URL('./', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const out = (p) => new URL(`dist/ipad/${p}`, root);

// Themes: each folder in src/ipad/themes/ with a theme.json (see src/ipad/theme-css.js).
// Adding a theme = add a folder and rebuild; the picker and Automatic pick it up.
const themeDir = 'src/ipad/themes/';
const themes = readdirSync(new URL(themeDir, root), {withFileTypes: true})
  .filter((d) => d.isDirectory() && existsSync(new URL(`${themeDir}${d.name}/theme.json`, root)))
  .map((d) => d.name)
  .sort()
  .map((id) => {
    const dir = `${themeDir}${id}/`;
    const art = (file) => {
      if (!/^[\w.-]+\.svg$/.test(file)) throw new Error(`theme ${id}: art file must be an .svg in the theme folder`);
      return read(dir + file);
    };
    return compileTheme(id, JSON.parse(read(`${dir}theme.json`)), art);
  });
if (themes.filter((t) => t.meta.isDefault).length > 1) throw new Error('only one theme can be the default');
if (themes.filter((t) => t.meta.gameDay).length > 1) throw new Error('only one theme can be the game day theme');
const themeCss = themes.map((t) => `/* theme: ${t.meta.id} */\n${t.css}`).join('\n');

// Styles only one game needs: src/games/<game>/ipad.css.
const gameCss = readdirSync(new URL('src/games/', root), {withFileTypes: true})
  .filter((d) => d.isDirectory() && existsSync(new URL(`src/games/${d.name}/ipad.css`, root)))
  .map((d) => d.name)
  .sort()
  .map((id) => read(`src/games/${id}/ipad.css`))
  .join('');

// Achievements: the built-in list (the sync server's achievements.json can replace it).
const achievements = JSON.parse(read('src/achievements.json'));
const code = [
  `// ---- themes (generated from ${themeDir}) ----\nconst THEMES = ${JSON.stringify(themes.map((t) => t.meta))};`,
  `// ---- built-in achievements (src/achievements.json) ----\nconst BUILTIN_ACHIEVEMENTS = ${JSON.stringify(achievements)};`,
]
  .concat(bundle('src/ipad/app.js', root))
  .join('\n');

// Fonts (SIL OFL 1.1, unmodified, Latin subsets from Fontsource), inlined so the app
// looks the same offline. Inter: text and numbers (tabular figures). Fraunces: names, titles.
const font = (family, file, weights) =>
  `@font-face{font-family:'${family}';font-style:normal;font-display:swap;font-weight:${weights};` +
  `src:url(data:font/woff2;base64,${readFileSync(new URL(file, root)).toString('base64')}) format('woff2');}`;
const fonts = [
  font('Inter', 'vendor/fonts/inter/inter-latin-wght-normal.woff2', '100 900'),
  font('Fraunces', 'vendor/fonts/fraunces/fraunces-latin-full-normal.woff2', '100 900'),
].join('\n');

const html = read('src/ipad/index.template.html')
  .replace('/*FONTS*/', () => fonts)
  .replace('/*STYLE*/', () => `${read('src/ipad/style.css')}\n${gameCss}${read('src/ipad/phone.css')}
${themeCss}`)
  .replace('/*BUNDLE*/', () => code);
const version = createHash('sha256').update(html).digest('hex').slice(0, 10);

const manifest = {
  name: 'Score Keeper',
  short_name: 'Score Keeper',
  description: 'Score sheets for Yahtzee and Rummy at the table.',
  id: './',
  start_url: './',
  scope: './',
  display: 'standalone',
  background_color: '#fbfaf7',
  theme_color: '#fbfaf7',
  icons: [
    {src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png'},
    {src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png'},
    {src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable'},
  ],
};

mkdirSync(out('icons/'), {recursive: true});
writeFileSync(out('index.html'), html);
// A copy of the built-in list to start a house list from (see README).
writeFileSync(out('achievements.json'), read('src/achievements.json'));
writeFileSync(out('manifest.webmanifest'), JSON.stringify(manifest, null, 2) + '\n');
writeFileSync(out('sw.js'), read('src/ipad/sw.js').replace('/*VERSION*/', version));
for (const f of ['apple-touch-icon.png', 'icon-192.png', 'icon-512.png']) copyFileSync(new URL(`src/ipad/icons/${f}`, root), out(`icons/${f}`));

// The admin page (src/admin/), served by the sync server at /admin/: same fonts, colors and
// themes. Its policy lets it run only its own script and talk only to its own server.
const adminCode = `\n{\nconst THEMES = ${JSON.stringify(themes.map((t) => t.meta))};\n${bundle('src/admin/app.js', root)}\n}\n`;
const policy = [
  "default-src 'none'",
  `script-src 'sha256-${createHash('sha256').update(adminCode).digest('base64')}'`,
  "style-src 'unsafe-inline'",
  "font-src data:",
  "img-src 'self' blob:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');
const adminHtml = read('src/admin/index.template.html')
  .replace('/*CSP*/', () => policy)
  .replace('/*FONTS*/', () => fonts)
  .replace('/*STYLE*/', () => `${read('src/ipad/style.css')}\n${read('src/admin/style.css')}\n${themeCss}`)
  .replace('/*BUNDLE*/', () => adminCode);
mkdirSync(new URL('dist/admin/', root), {recursive: true});
writeFileSync(new URL('dist/admin/index.html', root), adminHtml);
console.log(`dist/admin/index.html ${(adminHtml.length / 1024).toFixed(0)} KB`);
console.log(`dist/ipad/index.html ${(html.length / 1024).toFixed(0)} KB (version ${version}), themes: ${themes.map((t) => t.meta.id).join(', ') || 'none'}`);
