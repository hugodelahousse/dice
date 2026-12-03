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
const MIME = { '.json': 'application/json', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream' };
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

/** The previewer's modules as one ES module (import.meta.url pinned per file, 'three' resolved like the import map). */
async function bundle() {
  const map = {
    three: 'vendor/three.module.js',
    'three/addons/loaders/GLTFLoader.js': 'vendor/GLTFLoader.js',
    'three/examples/jsm/loaders/GLTFLoader.js': 'vendor/GLTFLoader.js',
  };
  const result = await Bun.build({
    entrypoints: [path.join(docs, 'js/main.js')],
    target: 'browser', format: 'esm', minify: true, splitting: false,
    plugins: [{
      name: 'forge-site',
      setup(b) {
        b.onResolve({ filter: /^three(\/.*)?$/ }, (a) => (map[a.path] ? { path: path.join(docs, map[a.path]) } : undefined));
        b.onLoad({ filter: /\.js$/ }, (a) => {
          const code = fs.readFileSync(a.path, 'utf8');
          if (!a.path.startsWith(docs) || !code.includes('import.meta.url')) return { contents: code, loader: 'js' };
          return { contents: code.replaceAll('import.meta.url', JSON.stringify(VBASE + rel(a.path))), loader: 'js' };
        });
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

  const files = {};
  const entries = themes.map((t) => {
    const reg = index.find((e) => e.id === t.id);
    const file = `site/${t.id}.json`;
    files[`themes/${file}`] = Buffer.from(JSON.stringify(inlineTheme(t)));
    return { id: t.id, name: t.json.name || t.id, group: reg?.group || t.json.group || 'This page', file };
  });
  files['themes/index.json'] = Buffer.from(JSON.stringify(entries));
  for (const p of ['env/shanghai_bund_1k.hdr', ...fs.readdirSync(path.join(docs, 'models')).filter((f) => f.endsWith('.glb')).map((f) => 'models/' + f)]) files[p] = fs.readFileSync(path.join(docs, p));
  // a claude.ai artifact: the host wraps the page in its own document (so no document tags), and files reach the
  // viewer through its "downloads" capability (publish with capabilities { downloads: true })
  const artifact = !!opt.artifact;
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
  const config = { theme: first.id, built: new Date().toISOString(), artifact, exportable: withExport };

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
  const html = artifact ? `${head}\n${body}\n${scripts}\n` : `<!doctype html>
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
  const file = outFile(opt, `${themes.length === 1 ? first.id : 'dice-forge'}-${artifact ? 'artifact' : 'site'}`, '.html');
  fs.writeFileSync(file, html);
  const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
  log(file);
  log(`${themes.length} theme${themes.length > 1 ? 's' : ''}, ${mb(html.length)} (code ${mb(code.length)}, archive ${mb(arch.length)})`);
  if (html.length > 15 * 1048576) console.warn('over 15 MB: too big for a claude.ai artifact (16 MB); pass fewer themes (or --no-export)');
  return { file, bytes: html.length, themes: themes.map((t) => t.id), defaultTheme: first.id };
}
