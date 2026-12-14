// Build the iPad app (an installable, offline web app) into dist/ipad/:
//   node build-ipad.js
// index.html is self-contained (engine + UI + fonts inlined), so it also opens straight
// from disk. Installing it on an iPad (Add to Home Screen, offline) needs the folder
// served over https, with sw.js, manifest.webmanifest and icons/ beside it.
import {readFileSync, writeFileSync, mkdirSync, copyFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

const root = new URL('./', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const out = (p) => new URL(`dist/ipad/${p}`, root);

// Same approach as build.js: dependencies first, one shared block scope.
const modules = ['src/engine.js', 'src/session.js', 'src/sync.js', 'src/ipad/app.js'];
const strip = (src) =>
  src
    .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^export\s+(?=(const|let|function|class|async))/gm, '');
const bundle = modules.map((m) => `// ---- ${m} ----\n${strip(read(m))}`).join('\n');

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
  .replace('/*STYLE*/', () => read('src/ipad/style.css'))
  .replace('/*BUNDLE*/', () => bundle);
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
writeFileSync(out('manifest.webmanifest'), JSON.stringify(manifest, null, 2) + '\n');
writeFileSync(out('sw.js'), read('src/ipad/sw.js').replace('/*VERSION*/', version));
for (const f of ['apple-touch-icon.png', 'icon-192.png', 'icon-512.png']) copyFileSync(new URL(`src/ipad/icons/${f}`, root), out(`icons/${f}`));
console.log(`dist/ipad/index.html ${(html.length / 1024).toFixed(0)} KB (version ${version})`);
