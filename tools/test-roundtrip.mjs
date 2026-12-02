#!/usr/bin/env node
// Round-trip test: export every theme as a Dice So Nice module, load each zip back into Dice Forge through the
// Dice So Nice compatibility layer, play its crit and fumble, and fail on any page error.
// Also loads the hand-written fixture pack (tools/test-packs/dsn-test-pack.zip).
// Usage: node tools/test-roundtrip.mjs [--out dir] [--only id1,id2] [--jobs 6]
// Themes run several at a time in one browser (most of each one is waiting for effects to play out).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pw = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const out = path.resolve(args.out || path.join(root, 'tools/test-packs/out'));
fs.mkdirSync(out, { recursive: true });

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.glb': 'model/gltf-binary', '.zip': 'application/zip' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let f = u.startsWith('/@out/') ? path.join(out, u.slice(6)) : u.startsWith('/@root/') ? path.join(root, u.slice(6)) : path.join(root, 'docs', u);
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;

const index = JSON.parse(fs.readFileSync(path.join(root, 'docs/themes/index.json'), 'utf8'));
const ids = args.only ? args.only.split(',') : index.map((t) => t.id);
// This test looks for errors, not pixels, so it uses the real GPU where there is one (the software renderer draws every
// animation frame on the CPU, which made parallel runs crawl). --swiftshader forces the software renderer.
const gpu = process.platform === 'darwin' && !('swiftshader' in args);
const browser = await pw.chromium.launch({ args: gpu ? ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];

async function page() {
  const ctx = await browser.newContext({ viewport: { width: 700, height: 460 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/GL Driver|favicon/.test(m.text())) errors.push(m.text()); });
  return { ctx, p, errors };
}

async function checkPack(label, packUrl, expectFx) {
  const { ctx, p, errors } = await page();
  await p.goto(`${base}/index.html?ui=0&spin=0&dice=d20,d12,d6&pack=${encodeURIComponent(packUrl)}`);
  await p.waitForSelector('body[data-ready="1"]', { timeout: 60000 });
  const info = await p.evaluate(() => ({
    theme: window.diceScene.theme.name,
    sfx: Object.keys(window.diceScene.sfx),
    status: document.querySelector('#status').textContent,
  }));
  const shots = [];
  for (const kind of ['crit', 'fumble']) {
    const played = await p.evaluate((k) => window.diceScene.previewEffect(k), kind);
    if (!played) continue;
    await p.waitForTimeout(kind === 'crit' ? 700 : 600);
    const f = path.join(out, `${label}-${kind}.png`);
    await p.screenshot({ path: f });
    shots.push(f);
    await p.waitForTimeout(2600);
  }
  const ok = errors.length === 0 && (!expectFx || info.sfx.length > 0);
  results.push({ label, ok, theme: info.theme, effects: info.sfx, errors: [...new Set(errors)].slice(0, 5), status: info.status });
  await ctx.close();
  return shots;
}

// 1) fixture pack written like a third-party pack, 2) every Dice Forge theme: export, then load the export back
async function checkTheme(id) {
  const t0 = Date.now();
  const { ctx, p, errors } = await page();
  await p.goto(`${base}/index.html?theme=${id}&spin=0`);
  await p.waitForSelector('body[data-ready="1"]', { timeout: 60000 });
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#btn-export')]);
  const zipName = `${id}.zip`;
  await dl.saveAs(path.join(out, zipName));
  const hasFx = await p.evaluate(() => !!(window.diceScene.theme.effects?.crit || window.diceScene.theme.effects?.fumble));
  if (errors.length) results.push({ label: `${id} (export)`, ok: false, errors });
  await ctx.close();
  const t1 = Date.now();
  await checkPack(id, `/@out/${zipName}`, hasFx);
  if (process.env.TIMING) console.log(`${id}: export ${t1 - t0} ms, pack ${Date.now() - t1} ms`);
}
const queue = [() => checkPack('fixture', '/@root/tools/test-packs/dsn-test-pack.zip', true), ...ids.map((id) => () => checkTheme(id))];
const jobs = Math.max(1, +(args.jobs || 6));
await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => { for (let job; (job = queue.shift()); ) await job(); }));
const order = ['fixture', ...ids];
results.sort((a, b) => order.indexOf(a.label.split(' ')[0]) - order.indexOf(b.label.split(' ')[0]));

await browser.close();
server.close();
let failed = 0;
// Effects draw inside a scaled group, so three.js world positions are not effect positions: effect code must use
// SetPieces.local() instead of getWorldPosition / localToWorld (this put sparks in the wrong place once).
{
  const src = fs.readFileSync(path.join(root, 'docs/js/fx3d.js'), 'utf8').split('\n');
  const bad = src.map((l, i) => [i + 1, l]).filter(([, l]) => /\.(getWorldPosition|localToWorld|getWorldQuaternion)\(/.test(l) && !l.trim().startsWith('*') && !l.trim().startsWith('//'));
  results.push({ ok: !bad.length, label: 'effect coordinate space', errors: bad.map(([n]) => `fx3d.js:${n} uses a world position; use this.local(object, point)`) });
}
for (const r of results) {
  if (!r.ok) failed++;
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.label.padEnd(30)} theme="${r.theme ?? ''}" effects=[${(r.effects || []).join(', ')}]${r.errors?.length ? '\n      errors: ' + r.errors.join(' | ') : ''}`);
}
console.log(`\n${results.length - failed}/${results.length} passed. Screenshots in ${path.relative(root, out)}/`);
process.exit(failed ? 1 : 0);
