// Theme commands: list, new, kind, export, link.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { SITE, docs, exportModule, outFile, readIndex, reportErrors, session, theme, usage } from './lib.mjs';
import { sculptKinds } from './checks.mjs';
import { open } from './views.mjs';

export async function list({ log }) {
  const index = readIndex();
  for (const t of index) log(`${t.id.padEnd(30)} ${String(t.name).padEnd(28)} ${t.file}`);
  return index.map(({ id, name, file, group }) => ({ id, name, group: group ?? null, file: path.join('docs/themes', file) }));
}

export async function exportCmd({ pos, opt, log }) {
  const t = theme(pos[0]);
  const s = await session();
  try {
    const { ctx, page, errors } = await open(s, { ...opt, transparent: false, closeup: null }, t, { dice: 'd20' });
    const m = await exportModule(page);
    reportErrors(errors); await ctx.close();
    const file = outFile(opt, m.filename.replace(/\.zip$/, ''), '.zip');
    fs.writeFileSync(file, m.zip);
    log(file);
    return { file, module: m.id, bytes: m.zip.length, pageErrors: [...new Set(errors)] };
  } finally { await s.close(); }
}

/** The theme with every local asset inlined as a data: URL (for links and sharing). */
function inline(t) {
  const j = JSON.parse(JSON.stringify(t.json)), dir = path.dirname(t.file);
  const data = (src) => {
    if (/^(data:|https?:)/.test(src)) return src;
    const f = path.resolve(dir, src), ext = path.extname(f).slice(1).toLowerCase();
    const mime = { svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' }[ext] || 'application/octet-stream';
    return `data:${mime};base64,${fs.readFileSync(f).toString('base64')}`;
  };
  if (j.texture?.src) j.texture.src = data(j.texture.src);
  for (const m of Object.values(j.labels || {})) for (const l of Object.values(m)) if (l.src) l.src = data(l.src);
  return j;
}

export async function link({ pos, log }) {
  const t = theme(pos[0]);
  const packed = zlib.deflateRawSync(Buffer.from(JSON.stringify(inline(t))), { level: 9 }).toString('base64url');
  const url = `${SITE}#t=${packed}`;
  log(url);
  if (url.length > 60000) console.warn(`(long link: ${Math.round(url.length / 1024)} KB; some chat apps truncate links this size — simplify the SVG assets if it doesn't open)`);
  return { url, length: url.length };
}

export async function newTheme({ pos, opt, log }) {
  const id = pos[0];
  if (!id || !/^[a-z0-9-]+$/.test(id)) usage(id ? `bad theme id "${id}"` : 'missing <id>', 'ids are lowercase letters, digits and dashes, e.g. fenwick-ember');
  const from = theme(opt.from || 'fenwick-midnight-fireworks');
  const dir = path.resolve(opt.dir || path.join(docs, 'themes', id.split('-')[0]));
  const file = path.join(dir, `${id}.json`);
  if (fs.existsSync(file)) usage(`${file} exists`, 'pick another id, or edit that file');
  const json = { ...from.json, id, name: id.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) };
  // keep the source theme's assets reachable from the new folder
  const rel = (src) => (/^(data:|https?:)/.test(src) ? src : path.relative(dir, path.resolve(path.dirname(from.file), src)).split(path.sep).join('/'));
  if (json.texture?.src) json.texture = { ...json.texture, src: rel(json.texture.src) };
  if (json.labels) json.labels = Object.fromEntries(Object.entries(json.labels).map(([d, m]) => [d, Object.fromEntries(Object.entries(m).map(([v, l]) => [v, l.src ? { ...l, src: rel(l.src) } : l]))]));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  const indexFile = path.relative(path.join(docs, 'themes'), file).split(path.sep).join('/');
  log(`${file}\n(not in the site's picker yet: add { "id": "${id}", "name": …, "file": "${indexFile}", "group": … } to docs/themes/index.json)`);
  return { file, from: from.id, indexEntry: { id, file: indexFile } };
}

/** Scaffold a new sculpt kind (a die "made of" something) with its own effects module, registered everywhere. */
export async function kind({ pos, log }) {
  const k = pos[0];
  if (!/^[a-z][a-z0-9]*$/.test(k || '')) usage(k ? `bad kind name "${k}"` : 'missing <name>', 'lowercase letters and digits, starting with a letter, e.g. "dunamancy"');
  if (sculptKinds().has(k)) usage(`sculpt kind "${k}" already exists`);
  const K = k[0].toUpperCase() + k.slice(1), js = path.join(docs, 'js');
  const matterFile = path.join(js, `matter-${k}.js`), fxFile = path.join(js, `fx-${k}.js`);
  for (const f of [matterFile, fxFile]) if (fs.existsSync(f)) usage(`docs/js/${path.basename(f)} already exists`);
  // register first (so a failed registration leaves nothing half-made): matter.js (MATTER), fx3d.js (SetPieces mixin),
  // export-dsn.js (files shipped in the Foundry module)
  const afterLast = (s, re, line) => { const m = [...s.matchAll(re)].pop(); return m ? s.slice(0, m.index + m[0].length) + '\n' + line + s.slice(m.index + m[0].length) : s; };
  const edits = {
    'matter.js': (s) => afterLast(s, /^import \{ \w+ \} from '\.\/matter-[\w-]+\.js';$/gm, `import { ${k} } from './matter-${k}.js';`).replace(/(export const MATTER = \{[^}]*?)\s*\}/, `$1, ${k} }`),
    'fx3d.js': (s) => afterLast(s, /^import \{ fx\w+ \} from '\.\/fx-[\w-]+\.js';$/gm, `import { fx${K} } from './fx-${k}.js';`).replace(/(Object\.assign\(SetPieces\.prototype[^)]*)\)/, `$1, fx${K})`),
    'export-dsn.js': (s) => afterLast(s, /^ {2}'scripts\/js\/fx-[\w-]+\.js': '\.\/fx-[\w-]+\.js',$/gm, `  'scripts/js/matter-${k}.js': './matter-${k}.js',\n  'scripts/js/fx-${k}.js': './fx-${k}.js',`),
  };
  const next = {};
  for (const [file, fn] of Object.entries(edits)) {
    const s = fs.readFileSync(path.join(js, file), 'utf8'), t = fn(s);
    if (t === s) usage(`could not register ${k} in docs/js/${file}: its import list changed shape`, 'add the import and registration by hand, following the existing kinds');
    next[file] = t;
  }
  fs.writeFileSync(matterFile, `// =====================================================================================================
// ${K.toUpperCase()}: the \`${k}\` sculpt kind, a die made of … (describe it). Shared helpers live in matter.js (volume, skin, cloud,
// levelFrame, halo, bloom, shapeUniforms…) and sculpt.js (shaderMaterial, NOISE, clock…).
// matter.js imports this module and we may import matter.js back (a cycle): only touch those imports inside functions,
// never at the top level (they are not initialised yet when this module is evaluated).
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';

/** poly = { planes, verts, edges, inr, R } of this die (planes.length === 20 on the d20); o = the theme's sculpt options. */
export function ${k}(poly, o, geometry) {
  const g = new THREE.Group();
  g.mixer = { update(dt) {} }; // called every frame: animate here
  return g;
}
`);
  fs.writeFileSync(fxFile, `// =====================================================================================================
// ${K.toUpperCase()}: crit / fumble set pieces. Methods here are mixed into SetPieces (fx3d.js): a theme's
// \`effects.crit.preset: "foo"\` calls \`_foo(pos, c)\`, with \`this\` the SetPieces instance (this.task, this.at, this.shake,
// this._dim, this.shockwave, this._floorDisc, this.particles, this.sprite, this.remove, this._dieFrame…).
// Shared helpers come from fx3d.js as \`fxKit\`. fx3d.js imports this file and we import it back (a cycle): only touch
// fxKit inside the methods, never at the top level.
// =====================================================================================================
// eslint-disable-next-line no-unused-vars
import { fxKit } from './fx3d.js';

export const fx${K} = {};
`);
  for (const [file, t] of Object.entries(next)) fs.writeFileSync(path.join(js, file), t);
  log(`created docs/js/matter-${k}.js and docs/js/fx-${k}.js, registered in matter.js, fx3d.js and export-dsn.js
use it in a theme: "sculpt": [{ "kind": "${k}" }]   (then register the theme in docs/themes/index.json)`);
  return { kind: k, created: [`docs/js/matter-${k}.js`, `docs/js/fx-${k}.js`], registered: Object.keys(edits).map((f) => `docs/js/${f}`) };
}
