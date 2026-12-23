// Shared by build.js and build-ipad.js: join ES modules into one script, so the apps open
// from disk with no server. Follows the imports from an entry file, dependencies first.
//
// All modules end up in one block scope, which keeps this small but means every top-level
// name must be unique across src/ and imports can't be renamed (`a as b`, `* as x`). The
// build stops with a message when either is broken.
import {readFileSync} from 'node:fs';
import {Script} from 'node:vm';

const IMPORT = /^(?:import|export)\s(?:[^;'"]*?from\s+)?['"]([^'"]+)['"];?[ \t]*$/gm;
const EXPORT_LIST = /^export\s*\{[^}]*\};?[ \t]*$/gm;
const DECLARED = /^(?:export\s+)?(?:async\s+)?(?:const|let|var|class|function\*?)\s+([\w$]+)/gm;

export function bundle(entry, root) {
  const order = [];
  const seen = new Set();
  const visit = (url) => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const src = readFileSync(url, 'utf8');
    const name = url.href.slice(root.href.length);
    for (const [line, from] of src.matchAll(IMPORT)) {
      if (/\sas\s/.test(line)) throw new Error(`${name}: the build can't rename imports: ${line.trim()}`);
      visit(new URL(from, url));
    }
    order.push({name, src});
  };
  visit(new URL(entry, root));

  const owner = new Map();
  for (const {name, src} of order)
    for (const [, id] of src.matchAll(DECLARED)) {
      if (owner.has(id)) throw new Error(`"${id}" is declared in both ${owner.get(id)} and ${name}; top-level names must be unique`);
      owner.set(id, name);
    }

  const strip = (src) => src.replace(IMPORT, '').replace(EXPORT_LIST, '').replace(/^export\s+(?=(const|let|function|class|async))/gm, '');
  const code = order.map(({name, src}) => `// ---- ${name} ----\n${strip(src)}`).join('\n');
  new Script(`'use strict';{${code}\n}`, {filename: entry}); // throws on a syntax error
  return code;
}
