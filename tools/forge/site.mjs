// forge site: the whole previewer as ONE self-contained HTML file — code, themes, images, models, environment map and
// the Foundry export's runtime all inside. It opens from disk (file://) or as a static page anywhere (a claude.ai
// artifact, a gist, an email attachment): no server, no build step, no network except Google Fonts.
//
// How it works:
// - the previewer's modules (docs/js/main.js and everything it imports) are bundled into one ES module by Bun's
//   bundler; each file's `import.meta.url` becomes a fixed virtual URL (VBASE + its path under docs/), so the code's
//   own `new URL('../env/…', import.meta.url)` keeps pointing where it always did
// - every other file the page reads at runtime (themes, the HDR, the .glb models, the export runtime) goes into one
//   gzipped archive inside the page; a fetch() shim answers requests for VBASE/… or <page folder>/… from it
// - theme images are inlined into the theme JSON as data: URLs (images load through <img>, not fetch)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { docs, isBun, outFile, readIndex, theme as resolveTheme, usage, EnvError } from './lib.mjs';
const VBASE = 'https://dice-forge.site/';
const MIME = { '.wav': 'audio/wav', '.json': 'application/json', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream' };
const IMAGE = /\.(svg|png|webp|jpe?g)$/i;
const rel = (f) => path.relative(docs, f).split(path.sep).join('/');

/** A theme's JSON with every local image it names (labels, texture, emblems…) inlined as a data: URL. */
function inlineTheme(t) {
  const dir = path.dirname(t.file);
  const walk = (v) => {
    if (typeof v === 'string') {
      if (!IMAGE.test(v) || /^(data:|https?:)/.test(v)) return v;
      const f = [path.resolve(dir, v), path.resolve(docs, v.replace(/^\//, ''))].find((p) => fs.existsSync(p));
      return f ? `data:${MIME[path.extname(f).toLowerCase()]};base64,${fs.readFileSync(f).toString('base64')}` : v;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(t.json);
}

/**
 * The themes' web fonts (Google Fonts stylesheets) as inline @font-face rules with the font files as data: URLs, so
 * the numerals are right with no network. A font that can't be fetched now stays a link (it loads when online).
 */
async function inlineFonts(urls) {
  const css = [], missed = [];
  const UA = { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36' };
  for (const url of urls) {
    try {
      // loadThemeAssets skips a font that already has <style data-font="<its url>">
      const tag = (t) => `<style data-font="${url.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">${t}</style>`;
      const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(res.status);
      let text = await res.text();
      for (const [m, src] of [...text.matchAll(/url\((https:[^)]+)\)/g)]) {
        const f = await fetch(src, { signal: AbortSignal.timeout(8000) });
        if (!f.ok) throw new Error(f.status);
        text = text.replace(m, `url(data:font/woff2;base64,${Buffer.from(await f.arrayBuffer()).toString('base64')})`);
      }
      css.push(tag(text));
    } catch { missed.push(url); }
  }
  return { css: css.join('\n'), missed };
}

/** Files the export copies into a Foundry module (RUNTIME_FILES in export-dsn.js), as paths under docs/. */
function runtimeFiles() {
  const src = fs.readFileSync(path.join(docs, 'js/export-dsn.js'), 'utf8');
  const block = src.match(/const RUNTIME_FILES = \{([\s\S]*?)\n\};/)?.[1] || '';
  return [...block.matchAll(/:\s*'([^']+)'/g)].map((m) => rel(path.resolve(docs, 'js', m[1])));
}

// --artifact: the vendored libraries load from jsDelivr instead (same releases; docs/vendor only rewrites their
// import paths), so the published files are only this repo's own code
const CDN = {
  three: 'https://cdn.jsdelivr.net/npm/three@0.184.0/build/three.module.js',
  'three/addons/': 'https://cdn.jsdelivr.net/npm/three@0.184.0/examples/jsm/',
  'cannon-es': 'https://cdn.jsdelivr.net/npm/cannon-es@0.20.0/dist/cannon-es.js',
};
/** A file under docs/vendor as the bare specifier the CDN import map answers. */
function cdnSpecifier(file) {
  const v = path.relative(path.join(docs, 'vendor'), file).split(path.sep).join('/');
  if (v === 'three.module.js') return 'three';
  if (v === 'cannon-es.js') return 'cannon-es';
  if (v === 'OrbitControls.js') return 'three/addons/controls/OrbitControls.js';
  if (v === 'GLTFLoader.js') return 'three/addons/loaders/GLTFLoader.js';
  if (v.startsWith('utils/')) return 'three/addons/' + v;
  if (v.startsWith('jsm/')) return 'three/addons/' + v.slice(4);
  throw new Error(`no CDN copy known for docs/vendor/${v}: add it to cdnSpecifier in tools/forge/site.mjs`);
}

/**
 * The kind modules (docs/js/matter-<kind>.js, sculpt-<group>.js, fx-<kind>.js) the given themes don't use, so an
 * artifact can leave them out. Kept: the module registering a sculpt kind a theme names (matter.js and sculpt.js
 * import each kind by name), the fx module defining a crit / fumble preset a theme plays (`_<preset>(` method), and
 * then, to a fixpoint, every kind module that kept code imports or whose set piece it calls (`._<name>(`).
 */
function unusedKindModules(themes) {
  const js = path.join(docs, 'js');
  const read = (f) => fs.readFileSync(path.join(js, f), 'utf8');
  const isKind = (f) => /^(matter|sculpt|fx)-[\w-]+\.js$/.test(f);
  const all = fs.readdirSync(js).filter((f) => f.endsWith('.js'));
  const kinds = new Set(themes.flatMap((t) => (t.json.sculpt || []).map((s) => s.kind)));
  const presets = new Set(themes.flatMap((t) => Object.values(t.json.effects || {})).flatMap((e) => [].concat(e ?? []).flatMap((l) => [].concat(l?.preset ?? []))));
  const pieces = new Map(all.filter((f) => f.startsWith('fx-')).map((f) => [f, [...read(f).matchAll(/^ {2}(?:async )?_(\w+)\s*\(/gm)].map((m) => m[1])]));
  const keep = new Set();
  for (const reg of ['matter.js', 'sculpt.js']) {
    for (const m of read(reg).matchAll(/import \{([^}]+)\} from '\.\/((?:matter|sculpt)-[\w-]+\.js)'/g)) {
      if (m[1].split(',').some((n) => kinds.has(n.trim()))) keep.add(m[2]);
    }
  }
  for (const [f, names] of pieces) if (names.some((n) => presets.has(n))) keep.add(f);
  for (let grew = true; grew;) {
    grew = false;
    // the registries (matter.js, sculpt.js, fx3d.js) import every kind module: only kept kind modules' imports count
    const kept = [...keep].map(read).join('\n');
    const need = [...kept.matchAll(/from '\.\/((?:matter|sculpt|fx)-[\w-]+\.js)'/g)].map((m) => m[1]);
    const code = all.filter((f) => !isKind(f) || keep.has(f)).map(read).join('\n');
    const calls = new Set([...code.matchAll(/\._(\w+)\s*\(/g)].map((m) => m[1]));
    for (const [f, names] of pieces) if (names.some((n) => calls.has(n))) need.push(f);
    for (const f of need) if (!keep.has(f)) { keep.add(f); grew = true; }
  }
  return all.filter((f) => isKind(f) && !keep.has(f));
}

/**
 * What an unused kind module bundles as: the same export names, empty (a set-piece class with no methods, anything
 * else undefined, which the registries skip).
 */
function stubOf(file) {
  const src = fs.readFileSync(file, 'utf8');
  const names = [
    ...[...src.matchAll(/^export\s+(?:async\s+)?(?:const|let|var|function\*?|class)\s+([\w$]+)/gm)].map((m) => m[1]),
    ...[...src.matchAll(/^export\s*\{([^}]+)\}/gm)].flatMap((m) => m[1].split(',').map((s) => s.trim().split(/\s+as\s+/).pop())),
  ];
  return `// ${rel(file)}: not used by the sets in this page\n` +
    names.map((n) => (/^export class /m.test(src) && new RegExp(`^export class ${n}\\b`, 'm').test(src) ? `export class ${n} {}` : `export const ${n} = undefined;`)).join('\n');
}

/**
 * The previewer's modules as one ES module. The single-file page pins each file's import.meta.url to VBASE + its
 * path and resolves 'three' like the import map. With `artifact`, the result is readable (not minified): vendor
 * imports stay external (the page's import map points them at the CDN), import.meta.url resolves against the
 * page's folder, unused kind modules (`stub`) and the Dice So Nice pack loader are left out.
 */
async function bundle({ artifact = false, stub = [] } = {}) {
  const map = {
    three: 'vendor/three.module.js',
    'three/addons/loaders/GLTFLoader.js': 'vendor/GLTFLoader.js',
    'three/examples/jsm/loaders/GLTFLoader.js': 'vendor/GLTFLoader.js',
  };
  const vendor = path.join(docs, 'vendor') + path.sep;
  const stubs = new Set(stub.map((f) => path.join(docs, 'js', f)));
  const result = await Bun.build({
    entrypoints: [path.join(docs, 'js/main.js')],
    target: 'browser', format: 'esm', minify: !artifact, splitting: false,
    plugins: [{
      name: 'forge-site',
      setup(b) {
        b.onResolve({ filter: /^(three(\/.*)?|cannon-es)$/ }, (a) => (artifact ? { path: a.path, external: true } : map[a.path] ? { path: path.join(docs, map[a.path]) } : undefined));
        // our own files, exactly as named: package.json's "browser" map (for apps embedding the renderer) would swap
        // docs/vendor for an installed three.js
        b.onResolve({ filter: /^\.\.?\// }, (a) => ({ path: path.resolve(path.dirname(a.importer), a.path) }));
        b.onLoad({ filter: /\.js$/ }, (a) => {
          if (artifact && a.path.startsWith(docs) && !a.path.startsWith(vendor)) {
            // vendor imports become the bare names the page's import map sends to the CDN (Bun keeps an external's
            // original specifier, so it's rewritten here rather than in onResolve)
            const src = fs.readFileSync(a.path, 'utf8').replace(/(from\s*|import\s*\(\s*)(['"])(\.[^'"]*\/vendor\/[^'"]+)\2/g,
              (_, pre, q, p) => pre + q + cdnSpecifier(path.resolve(path.dirname(a.path), p)) + q);
            return load(a.path, src);
          }
          return load(a.path, fs.readFileSync(a.path, 'utf8'));
        });
        function load(file, code) {
          if (stubs.has(file)) return { contents: stubOf(file), loader: 'js' };
          // an artifact has no Foundry export and doesn't open Dice So Nice packs: leave out both (imported lazily)
          if (artifact && file === path.join(docs, 'js/dsn/host.js')) {
            return { contents: 'export async function loadPack() { throw new Error(\'opening Dice So Nice packs is not in this page\'); }', loader: 'js' };
          }
          if (artifact && file === path.join(docs, 'js/export-dsn.js')) {
            return { contents: 'export async function buildDsnModule() { throw new Error(\'the Foundry export is not in this page\'); }', loader: 'js' };
          }
          if (!file.startsWith(docs) || !code.includes('import.meta.url')) return { contents: code, loader: 'js' };
          const url = artifact ? `new URL(${JSON.stringify(rel(file))}, document.baseURI).href` : JSON.stringify(VBASE + rel(file));
          return { contents: code.replaceAll('import.meta.url', url), loader: 'js' };
        }
      },
    }],
  });
  if (!result.success) throw new Error('bundling failed:\n' + result.logs.map(String).join('\n'));
  return await result.outputs[0].text();
}

/** One gzipped archive: [4-byte header length][JSON header { path: [offset, length, mime] }][file bytes…]. */
function archive(files) {
  const header = {}, parts = [];
  let off = 0;
  for (const [p, buf] of Object.entries(files)) {
    header[p] = [off, buf.length, MIME[path.extname(p).toLowerCase()] || 'application/octet-stream'];
    parts.push(buf); off += buf.length;
  }
  const h = Buffer.from(JSON.stringify(header)), len = Buffer.alloc(4);
  len.writeUInt32LE(h.length);
  return zlib.gzipSync(Buffer.concat([len, h, ...parts]), { level: 9 });
}

// Runs in the page before the previewer: unpack the archive, then answer fetch() for its files.
const BOOT = (vbase) => `
(() => {
  const VBASE = ${JSON.stringify(vbase)};
  // the archive answers for the virtual site and for the page's own folder (file://, a claude.ai frame, any host).
  // Only a page with no folder of its own (about:srcdoc) gets a <base>: hosts' CSPs may forbid one (base-uri)
  const dirOf = (u) => { try { const x = new URL('.', u); return /^(https?|file):$/.test(x.protocol) ? x.href : null; } catch { return null; } };
  if (!dirOf(document.baseURI)) { const b = document.createElement('base'); b.href = VBASE; document.head.prepend(b); }
  const ready = (async () => {
    const b64 = document.getElementById('forge-archive').textContent.trim();
    const gz = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const buf = new Uint8Array(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
    const n = new DataView(buf.buffer).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + n)));
    const files = new Map();
    for (const [p, [off, len, mime]] of Object.entries(header)) files.set(p, { body: buf.subarray(4 + n + off, 4 + n + off + len), mime });
    return files;
  })();
  const realFetch = window.fetch.bind(window);
  const lookup = (url) => {
    const u = url.replace(/[?#].*$/, '');
    const dir = dirOf(document.baseURI);
    const p = u.startsWith(VBASE) ? u.slice(VBASE.length) : dir && u.startsWith(dir) ? u.slice(dir.length) : null;
    return p == null ? null : decodeURIComponent(p);
  };
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, document.baseURI).href;
    const p = lookup(url);
    if (p != null) {
      const f = (await ready).get(p);
      return f ? new Response(f.body, { status: 200, headers: { 'content-type': f.mime } }) : new Response('not in this page: ' + p, { status: 404 });
    }
    return realFetch(input, init);
  };
})();
`;

export async function site({ pos, opt, log }) {
  if (!isBun) throw new EnvError('forge site needs Bun (it bundles with Bun.build)', 'run it as `bun forge site …`');
  const index = readIndex();
  const refs = pos.length ? pos : index.map((t) => t.id);
  let themes = refs.map(resolveTheme);
  if (!themes.length) usage('no themes to put in the page');
  // --fumbles a,b / --crits a,b: one entry per preset (same theme, that effect forced), so the user can compare
  // effects side by side in one page; the theme's own entry (its real preset or list) stays first
  for (const slot of ['crit', 'fumble']) {
    const list = opt[slot + 's'] ? String(opt[slot + 's']).split(',').map((s) => s.trim()).filter(Boolean) : [];
    if (!list.length) continue;
    themes = themes.flatMap((t) => [t, ...list.map((p) => {
      const json = structuredClone(t.json);
      json.effects = { ...json.effects, [slot]: { ...(json.effects?.[slot] || {}), preset: p } };
      json.id = `${t.id}--${slot}-${p}`;
      json.name = `${t.json.name || t.id} · ${slot} “${p}”`;
      return { ...t, json, id: json.id };
    })]);
  }
  if (opt.artifact) return artifactFolder({ themes, index, opt, log });

  const files = {};
  const entries = themes.map((t) => {
    const reg = index.find((e) => e.id === t.id);
    const file = `site/${t.id}.json`;
    files[`themes/${file}`] = Buffer.from(JSON.stringify(inlineTheme(t)));
    return { id: t.id, name: t.json.name || t.id, group: reg?.group || t.json.group || 'This page', file };
  });
  files['themes/index.json'] = Buffer.from(JSON.stringify(entries));
  for (const p of ['audio/dice.wav', 'env/shanghai_bund_1k.hdr', ...fs.readdirSync(path.join(docs, 'models')).filter((f) => f.endsWith('.glb')).map((f) => 'models/' + f)]) files[p] = fs.readFileSync(path.join(docs, p));
  const withExport = !opt['no-export'];
  if (withExport) for (const p of runtimeFiles()) files[p] = fs.readFileSync(path.join(docs, p));

  const code = (await bundle()).replace(/<\/(script)/gi, '<\\/$1');
  const css = fs.readFileSync(path.join(docs, 'css/style.css'), 'utf8');
  const jszip = withExport ? fs.readFileSync(path.join(docs, 'vendor/jszip.min.js'), 'utf8').replace(/<\/(script)/gi, '<\\/$1') : '';
  const arch = archive(files).toString('base64');
  // the previewer's own fonts (Google Fonts links in docs/index.html) and every theme's
  const page = fs.readFileSync(path.join(docs, 'index.html'), 'utf8');
  const uiFonts = [...page.matchAll(/<link rel="stylesheet" href="(https:\/\/fonts\.googleapis\.com\/[^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  const fonts = await inlineFonts([...new Set([...uiFonts, ...themes.map((t) => t.json.font?.url).filter(Boolean)])]);
  if (fonts.missed.length) console.warn(`could not embed ${fonts.missed.length} font(s) (offline?): the page loads them from Google Fonts when online\n  ${fonts.missed.join('\n  ')}`);
  const first = themes[0];
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const title = opt.title || (themes.length === 1 ? `${first.json.name || first.id} dice` : 'Dice Forge sets');
  const config = { theme: first.id, built: new Date().toISOString(), artifact: false, exportable: withExport };

  const body = page.slice(page.indexOf('>', page.indexOf('<body')) + 1, page.lastIndexOf('</body>')).replace(/<script type="module" src="js\/main\.js"><\/script>/, '');
  const head = `<title>${esc(title)}</title>
<meta name="description" content="Dice Forge previewer: ${esc(themes.map((t) => t.json.name || t.id).join(', '))}. Roll the dice and play their crit and fumble." />
<style>:root { color-scheme: dark; }
${css}</style>
${fonts.css}`;
  const scripts = `<script type="application/octet-stream" id="forge-archive">${arch}</script>
<script>window.FORGE_SITE = ${JSON.stringify(config)};${BOOT(VBASE)}</script>
${jszip ? `<script>${jszip}</script>` : ''}
<script type="module">${code}</script>`;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(fs.readFileSync(path.join(docs, 'icons/favicon.svg'), 'utf8'))}" />
${head}
</head>
<body>
${body}
${scripts}
</body>
</html>
`;
  const file = outFile(opt, `${themes.length === 1 ? first.id : 'dice-forge'}-site`, '.html');
  fs.writeFileSync(file, html);
  const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
  log(file);
  log(`${themes.length} theme${themes.length > 1 ? 's' : ''}, ${mb(html.length)} (code ${mb(code.length)}, archive ${mb(arch.length)})`);
  return { file, bytes: html.length, themes: themes.map((t) => t.id), defaultTheme: first.id };
}

/**
 * --artifact: a folder to publish as a multi-file claude.ai artifact. The publishing agent has to read every file it
 * didn't write, and the artifact server refuses packed archives, so everything is plain and as small as it can be:
 * index.html (the page markup, this repo's CSS, an import map to the CDN), app.js (this repo's previewer code, not
 * minified, without the kinds these sets don't use), each theme's JSON with its images beside it, the environment
 * map and the models the kept code loads. No Foundry export: its runtime is vendor code nobody can read in a session.
 */
async function artifactFolder({ themes, index, opt, log }) {
  const first = themes[0];
  const dir = path.resolve(opt.out || path.join(opt.dir || 'forge-out', `${themes.length === 1 ? first.id : 'dice-forge'}-artifact`));
  fs.rmSync(dir, { recursive: true, force: true });
  const files = {};

  // themes: the JSON as written, with each local image copied beside it. Two path styles, both kept working: relative
  // to the theme file (labels, textures: copied next to the page's copy of the theme) and relative to docs/ (effect
  // emblems, resolved against the page: copied to the same path, since the folder mirrors docs/)
  const entries = themes.map((t) => {
    const src = path.dirname(t.file);
    const walk = (v) => {
      if (typeof v === 'string') {
        if (!IMAGE.test(v) || /^(data:|https?:)/.test(v)) return v;
        const local = path.resolve(src, v), root = path.resolve(docs, v.replace(/^\//, ''));
        if (fs.existsSync(local) && !path.relative(src, local).startsWith('..')) {
          const name = `${t.id}/${path.relative(src, local).split(path.sep).join('/')}`;
          files[`themes/site/${name}`] = fs.readFileSync(local);
          return name;
        }
        if (fs.existsSync(root) && root.startsWith(docs + path.sep)) files[rel(root)] = fs.readFileSync(root);
        return v;
      }
      if (Array.isArray(v)) return v.map(walk);
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
      return v;
    };
    files[`themes/site/${t.id}.json`] = Buffer.from(JSON.stringify(walk(t.json), null, 2) + '\n');
    const reg = index.find((e) => e.id === t.id);
    return { id: t.id, name: t.json.name || t.id, group: reg?.group || t.json.group || 'This page', file: `site/${t.id}.json` };
  });
  files['themes/index.json'] = Buffer.from(JSON.stringify(entries, null, 2) + '\n');

  const stub = unusedKindModules(themes);
  const code = await bundle({ artifact: true, stub });
  files['app.js'] = Buffer.from(code);
  files['audio/dice.wav'] = fs.readFileSync(path.join(docs, 'audio/dice.wav'));
  files['env/shanghai_bund_1k.hdr'] = fs.readFileSync(path.join(docs, 'env/shanghai_bund_1k.hdr'));
  // the models the code loads (SetPieces preloads them all)
  for (const m of new Set([...code.matchAll(/['"]\.\.\/models\/([\w-]+\.glb)['"]/g)].map((x) => x[1]))) files[`models/${m}`] = fs.readFileSync(path.join(docs, 'models', m));

  const page = fs.readFileSync(path.join(docs, 'index.html'), 'utf8');
  const uiFonts = [...page.matchAll(/<link rel="stylesheet" href="(https:\/\/fonts\.googleapis\.com\/[^"]+)"/g)].map((m) => m[1]);
  const body = page.slice(page.indexOf('>', page.indexOf('<body')) + 1, page.lastIndexOf('</body>')).replace(/<script type="module" src="js\/main\.js"><\/script>/, '').trim();
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const title = opt.title || (themes.length === 1 ? `${first.json.name || first.id} dice` : 'Dice Forge sets');
  const config = { theme: first.id, built: new Date().toISOString(), artifact: true, exportable: false };
  const html = `<title>${esc(title)}</title>
${uiFonts.map((u) => `<link rel="stylesheet" href="${u}" />`).join('\n')}
<style>:root { color-scheme: dark; }
${fs.readFileSync(path.join(docs, 'css/style.css'), 'utf8')}</style>
${body}
<script type="importmap">${JSON.stringify({ imports: CDN })}</script>
<script>window.FORGE_SITE = ${JSON.stringify(config)};</script>
<script type="module" src="app.js"></script>
`;
  files['index.html'] = Buffer.from(html);

  for (const [p, buf] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
    fs.writeFileSync(path.join(dir, p), buf);
  }
  const text = Object.entries(files).filter(([p]) => /\.(html|js|json|svg)$/.test(p));
  const lines = text.reduce((n, [, b]) => n + b.toString('utf8').split('\n').length, 0);
  const kb = (n) => Math.round(n / 1024) + ' KB';
  log(dir);
  log(`${themes.length} theme${themes.length > 1 ? 's' : ''}, ${Object.keys(files).length} files, ${kb(Object.values(files).reduce((n, b) => n + b.length, 0))}; ` +
    `${lines} lines of text to read before publishing (app.js ${code.split('\n').length}); left out ${stub.length} unused kind modules`);
  log('publish: Artifact file_path index.html, files = every other path in the folder (same relative path)');
  return { dir, files: Object.keys(files).filter((p) => p !== 'index.html'), lines, left: stub, themes: themes.map((t) => t.id), defaultTheme: first.id };
}
