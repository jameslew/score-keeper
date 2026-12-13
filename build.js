// Bundle the ES modules and bitmap fonts into one self-contained dist/index.html
// (opens from disk or as a hosted page; no server or network needed).
//   node build.js
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';

const root = new URL('./', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

// Order matters: dependencies first. All modules share one block scope.
const modules = [
  'vendor/epaper-playground/src/noise.js',
  'vendor/epaper-playground/src/bitmap.js',
  'vendor/epaper-playground/src/bdf.js',
  'vendor/epaper-playground/src/panel.js',
  'vendor/epaper-playground/src/display.js',
  'vendor/epaper-playground/src/presets.js',
  'src/engine.js',
  'src/profiles.js',
  'src/render.js',
  'src/sample.js',
  'src/app.js',
];
const strip = (src) =>
  src
    .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^export\s+(?=(const|let|function|class|async))/gm, '');
const bundle = modules.map((m) => `// ---- ${m} ----\n${strip(read(m))}`).join('\n');

// Keep ASCII, Latin-1, general punctuation, arrows and geometric shapes.
const keep = (cp) =>
  (cp >= 32 && cp < 127) || (cp >= 160 && cp < 256) || (cp >= 0x2010 && cp < 0x2070) ||
  (cp >= 0x2190 && cp < 0x2200) || cp === 0x2212 || (cp >= 0x25a0 && cp < 0x2600) || cp === 0xfffd;
function trimBdf(text) {
  const out = [];
  let buf = null;
  let cp = -1;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('STARTCHAR')) {
      buf = [line];
      cp = -1;
      continue;
    }
    if (buf) {
      buf.push(line);
      if (line.startsWith('ENCODING')) cp = Number(line.split(/\s+/)[1]);
      if (line === 'ENDCHAR') {
        if (keep(cp)) out.push(...buf);
        buf = null;
      }
      continue;
    }
    if (!line.startsWith('CHARS ')) out.push(line);
  }
  return out.join('\n');
}
const fontIds = ['terminus-12', 'terminus-14', 'terminus-16', 'terminus-16-bold', 'terminus-20-bold', 'terminus-24-bold', 'terminus-24', 'terminus-28', 'terminus-32', 'terminus-32-bold'];
const fonts = Object.fromEntries(fontIds.map((id) => [id, trimBdf(read(`vendor/epaper-playground/fonts/${id}.bdf`))]));

const html = read('src/index.template.html')
  .replace('/*FONTS*/', () => JSON.stringify(fonts))
  .replace('/*BUNDLE*/', () => bundle);
mkdirSync(new URL('dist/', root), {recursive: true});
writeFileSync(new URL('dist/index.html', root), html);
console.log(`dist/index.html ${(html.length / 1024).toFixed(0)} KB`);
