#!/usr/bin/env node
// Builds the share card (docs/og-image.png, 1200×630) from the real renderer: one d20 per theme, 20 face up,
// cut out on a transparent canvas and laid out next to the title. Re-run after changing themes.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const pw = createRequire(import.meta.url)('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// rows of the layout, by theme id
const ROWS = [['fenwick-midnight-fireworks', 'legoless-night-veil'], ['yashid-illumination', 'fenwick-firebrand', 'marxim-oath'], ['elandar-wind', 'baptiste-gryphons-gold']];

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.glb': 'model/gltf-binary' };
const server = http.createServer((req, res) => {
  let f = path.join(root, 'docs', decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;
const browser = await pw.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

const SIZE = 420; // each die is rendered alone, on the card's own backdrop colour, and feathered into it
const BG = '#2a2140';
const dice = {};
for (const id of ROWS.flat()) {
  const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } });
  await page.goto(`${base}/index.html?theme=${id}&dice=d20&show=20&spin=0&ui=0`);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60000 });
  await page.evaluate((bg) => { const s = window.diceScene; s.setBackground(bg); s.camera.position.multiplyScalar(0.47); s.controls?.update?.(); s.invalidate?.(); }, BG);
  await page.waitForTimeout(700);
  dice[id] = await page.evaluate(() => window.diceScene.renderer.domElement.toDataURL('image/png'));
  await page.close();
}

const D = 300, STEP = 190, X0 = 620, W = 560, Y0 = -22; // images overlap: only the die in the middle of each is opaque
let imgs = '';
ROWS.forEach((row, r) => {
  const x0 = X0 + (W - row.length * STEP) / 2 - (D - STEP) / 2;
  row.forEach((id, i) => { imgs += `<img src="${dice[id]}" style="left:${x0 + i * STEP}px;top:${Y0 + r * (STEP + 6)}px">`; });
});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(`<body style="margin:0;width:1200px;height:630px;overflow:hidden;position:relative;
  background:linear-gradient(90deg, #17151d 0%, #1d1a24 30%, ${BG} 56%, ${BG} 100%);font-family:'DejaVu Sans',Verdana,sans-serif">
  <style>img{position:absolute;width:${D}px;height:${D}px;-webkit-mask-image:radial-gradient(circle, #000 33%, transparent 49%);mask-image:radial-gradient(circle, #000 33%, transparent 49%)}</style>
  ${imgs}
  <div style="position:absolute;left:66px;top:186px;color:#efe9ff">
    <div style="font:700 88px 'DejaVu Serif',Georgia,serif;letter-spacing:1px">Dice Forge</div>
    <div style="font-size:30px;line-height:40px;color:#cfc6e6;margin-top:22px">Design, preview &amp; roll<br>custom 3D dice</div>
    <div style="font-size:24px;color:#b79cff;margin-top:22px">Export to Foundry VTT · Dice So Nice!</div>
    <div style="font-size:21px;color:#8f86a6;margin-top:46px">d4 · d6 · d8 · d10 · d12 · d20 · d%</div>
  </div></body>`);
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(root, 'docs/og-image.png') });
await browser.close();
server.close();
console.log('wrote docs/og-image.png');
