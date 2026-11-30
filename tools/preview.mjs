#!/usr/bin/env node
// Screenshot dice with the real renderer.
// Usage: node tools/preview.mjs --theme docs/themes/foo.json [--dice d20,d6] [--out out.png]
//        [--mode preview|roll] [--topdown] [--show 1] [--closeup 0.6]
//        [--width 1200 --height 800] [--scale 2] [--ui 1]
//   --themeId <id>   use a theme registered in docs/themes/index.json instead of --theme
//   --noshadow       no floor shadow
//   --bg <colour>    backdrop colour (e.g. '#00ff00' for chroma-key)
//   --pack <zip>     load a Dice So Nice pack (Foundry module zip) and show its first dice set
//   --show <n>       face value turned toward the camera in preview mode (default: highest)
//   --closeup <k>    multiply camera distance by k (<1 = closer)
//   --effect <kind>  play a theme effect (crit|fumble), screenshot after --effectWait ms
//   --frames a,b,c   with --effect: one screenshot per time (ms) → <out>-<ms>.png (filmstrip)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = await import('playwright'); }

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : '1']);
  return acc;
}, []));

const MIME = { '.zip': 'application/zip', '.glb': 'model/gltf-binary', '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let f = path.join(root, u.startsWith('/@root/') ? u.slice(6) : path.join('docs', u));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;

const q = new URLSearchParams({ ui: args.ui === '1' ? '1' : '0', spin: args.spin || '0' });
if (args.theme) {
  const abs = path.resolve(args.theme);
  q.set('themeUrl', '/@root/' + path.relative(root, abs).split(path.sep).join('/'));
}
if (args.themeId) q.set('theme', args.themeId);
if (args.pack) q.set('pack', '/@root/' + path.relative(root, path.resolve(args.pack)).split(path.sep).join('/')); // --pack some.zip
if (args.dice) q.set('dice', args.dice);
if (args.show) q.set('show', args.show);
if (args.transparent) q.set('transparent', args.transparent === '2' ? '2' : '1'); // --transparent: Foundry-like see-through canvas
const width = +(args.width || 1200), height = +(args.height || 800);
const browser = await playwright.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: +(args.scale || 1) });
page.on('console', (m) => { if (m.type() === 'error') console.error('[page]', m.text()); });
page.on('pageerror', (e) => console.error('[page error]', e.message));
await page.goto(`http://localhost:${port}/index.html?${q}`);
await page.waitForSelector('body[data-ready="1"]', { timeout: 30000 });
if (args.mode === 'roll' && args.midroll) {
  // --midroll <ms>: screenshot while the dice are still tumbling
  await page.evaluate(() => window.diceScene.roll());
  await page.waitForTimeout(+args.midroll);
} else if (args.mode === 'roll') {
  await page.evaluate(() => window.diceScene.roll());
  const tRoll = Date.now();
  await page.waitForFunction(() => !window.diceScene.rolling, null, { timeout: 20000 });
  console.log('roll settled in', Date.now() - tRoll, 'ms; simulated', await page.evaluate(() => (window.diceScene.world.time - window.diceScene.rollWorldStart).toFixed(2)), 's');
  const res = await page.evaluate(() => window.diceScene.results());
  console.log('results', JSON.stringify(res));
}
if (args.bg) {
  // --bg '#00ff00': solid backdrop colour (chroma-key cut-outs)
  await page.evaluate((c) => { window.diceScene.setBackground(c); }, args.bg);
}
if (args.noshadow) {
  // --noshadow: hide the floor shadow (clean cut-outs for promo images)
  await page.evaluate(() => { window.diceScene.floorMat.opacity = 0; window.diceScene.invalidate(); });
}
if (args.topdown) {
  await page.evaluate(() => { const s = window.diceScene; s.camera.position.set(0, 26, 0.01); s.controls.target.set(0, 0, 0); s.controls.update(); });
}
if (args.closeup) {
  // zoom the camera toward the dice
  await page.evaluate((k) => { const s = window.diceScene; s.camera.position.multiplyScalar(+k); s.controls.update(); }, args.closeup);
}
if (args.effect && args.frames) {
  // --frames 150,400,900: screenshots at those ms after the effect starts -> out-150.png, out-400.png, …
  const t0 = Date.now();
  await page.evaluate((k) => window.diceScene.previewEffect(k), args.effect);
  for (const ms of args.frames.split(',').map(Number)) {
    await page.waitForTimeout(Math.max(0, ms - (Date.now() - t0)));
    const f = (args.out || 'preview.png').replace(/\.png$/, `-${ms}.png`);
    await page.screenshot({ path: f });
    console.log('wrote', f);
  }
  await browser.close();
  server.close();
  process.exit(0);
}
if (args.effect) {
  // --effect crit|fumble  [--effectWait ms]
  await page.evaluate((k) => window.diceScene.previewEffect(k), args.effect);
  await page.waitForTimeout(+(args.effectWait || 900));
}
await page.waitForTimeout(+(args.wait || 600));
const out = args.out || 'preview.png';
await page.screenshot({ path: out });
console.log('wrote', out);
await browser.close();
server.close();
