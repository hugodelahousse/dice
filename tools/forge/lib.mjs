// Shared plumbing for the forge commands: paths, themes, errors, the local file server and the headless browser.
// Runs on Bun (preferred) and on Node 22+: Bun-only APIs are used behind `isBun`.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { gzipSync } from 'node:zlib';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const docs = path.join(root, 'docs');
export const SITE = 'https://hugodelahousse.github.io/dice/';
export const isBun = typeof Bun !== 'undefined';
export const ALL_DICE = 'd4,d6,d8,d10,d12,d20,d%';

// ---------- errors: exit codes are part of the CLI contract (see `forge help`) ----------
/** Bad arguments or a missing theme: exit 2. `hint` says what to do instead. */
export class UsageError extends Error { constructor(message, hint) { super(message); this.hint = hint; this.exit = 2; } }
/** Something missing on this machine (browser, port): exit 3. */
export class EnvError extends Error { constructor(message, hint) { super(message); this.hint = hint; this.exit = 3; } }
export const usage = (message, hint) => { throw new UsageError(message, hint); };

// ---------- themes ----------
export const readIndex = () => JSON.parse(fs.readFileSync(path.join(docs, 'themes/index.json'), 'utf8'));

/** Resolve a theme id (docs/themes/index.json) or a path to a theme .json → { file, json, id }. */
export function theme(ref) {
  if (!ref) usage('missing <theme>', 'pass a theme id (see `bun forge list`) or a path to a theme .json');
  const entry = readIndex().find((t) => t.id === ref);
  const file = entry ? path.join(docs, 'themes', entry.file) : path.resolve(ref);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) usage(`no theme "${ref}": not an id in docs/themes/index.json, not a .json file`, 'run `bun forge list` for the registered ids');
  let json;
  try { json = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { usage(`${path.relative(process.cwd(), file)} is not valid JSON: ${e.message}`); }
  return { file, json, id: json.id || path.basename(file, '.json') };
}

/** Output path: --out if given, else <--dir or ./forge-out>/<name><ext>; its folder is created. */
export function outFile(opt, name, ext) {
  const f = path.resolve(opt.out || path.join(opt.dir || 'forge-out', name + ext));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  return f;
}

// ---------- local file server ----------
const MIME = { '.wav': 'audio/wav', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.glb': 'model/gltf-binary', '.zip': 'application/zip', '.hdr': 'application/octet-stream', '.woff2': 'font/woff2', '.txt': 'text/plain', '.xml': 'application/xml' };
const LIVE = `<script>new EventSource('/@live').onmessage = () => location.reload();</script>`;

/**
 * Serve docs/ (the previewer). `/@abs/<absolute path>` serves any file: themes and modules outside docs/.
 * restrict: only files inside the repo (for `forge serve`, which may be reachable from other machines).
 * live: HTML pages reload when anything under docs/ changes (server-sent events on /@live).
 * Returns { url, port, stop }.
 */
export async function startServer({ port = 0, hostname = '127.0.0.1', restrict = false, live = false } = {}) {
  const clients = new Set();
  let watcher;
  if (live) {
    let timer;
    watcher = fs.watch(docs, { recursive: true }, () => {
      clearTimeout(timer);
      timer = setTimeout(() => { for (const c of clients) try { c.enqueue('data: reload\n\n'); } catch { clients.delete(c); } }, 120);
    });
  }
  /** @param {Request} req */
  const respond = async (req) => {
    let u;
    try { u = decodeURIComponent(new URL(req.url).pathname); } catch { return new Response('bad path', { status: 400 }); }
    if (live && u === '/@live') {
      let me;
      return new Response(new ReadableStream({ start(c) { me = c; clients.add(c); c.enqueue(': live\n\n'); }, cancel() { clients.delete(me); } }),
        { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } });
    }
    const abs = u.startsWith('/@abs/');
    let f = abs ? path.resolve(u.slice(5)) : path.join(docs, path.normalize(u));
    if (restrict && !f.startsWith(abs ? root : docs)) return new Response('forbidden', { status: 403 });
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) return new Response('not found', { status: 404 });
    const type = MIME[path.extname(f).toLowerCase()] || 'application/octet-stream';
    // CORS on: a live Foundry page can load a freshly built module from here
    const headers = { 'content-type': type, 'cache-control': 'no-store', 'access-control-allow-origin': '*' };
    if (live && !abs) {
      const { size, mtimeMs } = fs.statSync(f);
      headers['cache-control'] = 'no-cache';
      headers.vary = 'Accept-Encoding';
      headers.etag = `W/"${size}-${mtimeMs}"`;
      if (req.headers.get('if-none-match') === headers.etag) return new Response(null, { status: 304, headers });
      const html = type.startsWith('text/html');
      const gzip = size > 1024 && /^(text\/|application\/json|image\/svg)/.test(type)
        && /(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers.get('accept-encoding') || '');
      if (html || gzip) {
        const body = html ? fs.readFileSync(f, 'utf8').replace(/<\/body>/i, LIVE + '</body>') : fs.readFileSync(f);
        if (gzip) headers['content-encoding'] = 'gzip';
        return new Response(gzip ? gzipSync(body, { level: 4 }) : body, { headers });
      }
    }
    return new Response(isBun ? Bun.file(f) : fs.readFileSync(f), { headers });
  };
  const stopLive = () => { watcher?.close(); for (const c of clients) try { c.close(); } catch {} };
  try {
    if (isBun) {
      const s = Bun.serve({ port, hostname, idleTimeout: 0, fetch: respond });
      return { url: `http://${hostname.includes(':') ? `[${hostname}]` : hostname}:${s.port}`, port: s.port, stop: () => { stopLive(); s.stop(true); } };
    }
    const s = http.createServer(async (req, res) => {
      const r = await respond(new Request(`http://x${req.url}`, { headers: req.headers }));
      res.writeHead(r.status, Object.fromEntries(r.headers));
      if (r.body) Readable.fromWeb(r.body).pipe(res); else res.end();
    });
    await new Promise((ok, ko) => { s.once('error', ko); s.listen(port, hostname, ok); });
    const p = s.address().port;
    return { url: `http://${hostname.includes(':') ? `[${hostname}]` : hostname}:${p}`, port: p, stop: () => { stopLive(); s.closeAllConnections?.(); s.close(); } };
  } catch (e) {
    if (/EADDRINUSE|in use/i.test(String(e.code || e.message))) throw new EnvError(`port ${port} is already in use`, 'pass --port <n>, or stop the other server');
    throw e;
  }
}

// ---------- headless Chromium (Playwright) ----------
/**
 * Start the file server and Chromium. gpu: the machine's real GPU (fast; frame times are real) instead of the
 * SwiftShader software renderer (deterministic pixels, runs anywhere; what screenshots use).
 * PW_CHANNEL=chrome uses an installed Google Chrome instead of Playwright's own download (CI does this);
 * PW_EXECUTABLE=/path/to/chromium uses that binary (e.g. a sandbox's preinstalled browser).
 */
export async function session({ gpu = false } = {}) {
  const pw = await import('playwright').catch(() => import('playwright-core')).catch(() => {
    throw new EnvError('Playwright is not installed', 'run `bun install` in the repo (CI: `bun install` then PW_CHANNEL=chrome)');
  });
  const chromium = pw.chromium || pw.default?.chromium;
  const server = await startServer();
  const args = gpu ? ['--use-angle=' + (process.platform === 'darwin' ? 'metal' : 'default'), '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined, executablePath: process.env.PW_EXECUTABLE || undefined, args });
  } catch (e) {
    server.stop();
    if (/Executable doesn't exist|playwright install|is not found at|Chromium distribution/i.test(e.message)) {
      throw new EnvError(`no Chromium for Playwright${process.env.PW_CHANNEL ? ` (channel ${process.env.PW_CHANNEL})` : ''}`, 'run `bunx playwright install chromium`, or set PW_CHANNEL=chrome to use an installed Google Chrome');
    }
    throw e;
  }
  return { browser, base: server.url, close: async () => { await browser.close().catch(() => {}); server.stop(); } };
}

/** Collect a page's uncaught errors and console errors (minus driver noise). */
export function collectErrors(page, ignore = /GL Driver|favicon|404/) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !ignore.test(m.text())) errors.push(m.text()); });
  return errors;
}

/** Previewer URL for a theme file (or a Dice So Nice module zip with `pack`). */
export const previewUrl = (base, params) => `${base}/index.html?${new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== false))}`;

/** Wait for the previewer to have built the dice; on timeout, say why. */
export async function ready(page, errors, timeout = 120000) {
  try { await page.waitForSelector('body[data-ready="1"]', { timeout }); }
  catch { throw new Error(`the previewer never became ready${errors.length ? ': ' + [...new Set(errors)].slice(0, 3).join(' | ') : ` in ${timeout / 1000} s`}`); }
}

/** Export the theme shown in `page` through the site's own exporter → { id, filename, name, description, zip }. */
export async function exportModule(page, options = {}) {
  const r = await page.evaluate(async (o) => {
    const { buildDsnModule } = await import('./js/export-dsn.js');
    const { loadThemeAssets } = await import('./js/faces.js');
    const s = window.diceScene;
    const { blob, filename, id } = await buildDsnModule(s.theme, await loadThemeAssets(s.theme, window.__themeBase || location.href), { labelMode: 'text', ...o });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { filename, id, name: s.theme.name, description: s.theme.description || '', b64: btoa(bin) };
  }, options);
  const { b64, ...rest } = r;
  return { ...rest, zip: Buffer.from(b64, 'base64') };
}

/** Print page errors (stderr) once a page is done. */
export const reportErrors = (errors) => { if (errors.length) console.warn('page errors:\n  ' + [...new Set(errors)].slice(0, 8).join('\n  ')); };
