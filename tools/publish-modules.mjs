#!/usr/bin/env node
// Builds every theme's Dice So Nice module and publishes it on the site so Foundry can install it from a
// manifest URL (Setup → Add-on Modules → Install Module → Manifest URL):
//   docs/foundry/<module-id>/module.json   (manifest, with "manifest" + "download" links)
//   docs/foundry/<module-id>/<module-id>.zip
//   docs/foundry/index.html                (list of install links)
// Re-run after changing themes; the version is date-based so Foundry offers an update.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pw = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://hugodelahousse.github.io/dice/';
const HOST = SITE + 'foundry/';
const outDir = path.join(root, 'docs/foundry');
const now = new Date();
const version = `${now.getUTCFullYear()}.${now.getUTCMonth() + 1}.${now.getUTCDate()}.${now.getUTCHours() * 100 + now.getUTCMinutes()}`;

// Foundry wants module files at the root of the download zip
const REZIP = `
import zipfile, sys
src, dst, prefix = sys.argv[1], sys.argv[2], sys.argv[3] + '/'
with zipfile.ZipFile(src) as zi, zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as zo:
    for n in zi.namelist():
        if n.endswith('/') or not n.startswith(prefix): continue
        zo.writestr(n[len(prefix):], zi.read(n))
        if n == prefix + 'module.json': open(sys.argv[4], 'wb').write(zi.read(n))
`;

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

const index = JSON.parse(fs.readFileSync(path.join(root, 'docs/themes/index.json'), 'utf8'));
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;
const themes = index.filter((t) => !only || only.includes(t.id));
const browser = await pw.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const published = [];
for (const t of themes) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/index.html?theme=${t.id}&spin=0&ui=0`);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60000 });
  const res = await page.evaluate(async ({ hostBase, version }) => {
    const { buildDsnModule } = await import('./js/export-dsn.js');
    const { loadThemeAssets } = await import('./js/faces.js');
    const s = window.diceScene;
    const assets = await loadThemeAssets(s.theme, window.__themeBase || location.href);
    const { blob, id } = await buildDsnModule(s.theme, assets, { labelMode: 'text', hostBase, version });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { id, name: s.theme.name, description: s.theme.description || '', b64: btoa(bin) };
  }, { hostBase: HOST, version });
  await page.close();
  if (errors.length) throw new Error(`${t.id}: ${errors.join(' | ')}`);
  // Foundry wants module files at the root of the download zip
  const dir = path.join(outDir, res.id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, 'tmp.zip');
  fs.writeFileSync(tmp, Buffer.from(res.b64, 'base64'));
  execFileSync('python3', ['-c', REZIP, tmp, path.join(dir, `${res.id}.zip`), res.id, path.join(dir, 'module.json')]);
  fs.rmSync(tmp);
  published.push({ ...res, group: t.group, manifest: `${HOST}${res.id}/module.json` });
  console.log('published', res.id, version);
}
// combined pack: every party member + the DM in one module
const BUNDLES = [{
  id: 'puck-offs-dice',
  title: 'The Puck offs — party dice',
  description: 'Every Puck off in one module: Fenwick, Legoless, Yashid, Marxim, Elandar and the DM. Each player picks their own set and crit / fumble effects in Dice So Nice.',
  themes: ['fenwick-midnight-fireworks', 'fenwick-firebrand', 'legoless-night-veil', 'yashid-illumination', 'marxim-oath', 'elandar-wind', 'baptiste-gryphons-gold'],
}];
for (const b of only ? [] : BUNDLES) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/index.html?spin=0&ui=0&dice=d6`);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 60000 });
  const files = Object.fromEntries(index.map((t) => [t.id, t.file]));
  const res = await page.evaluate(async ({ b, files, hostBase, version }) => {
    const { buildDsnBundle } = await import('./js/export-dsn.js');
    const { loadThemeAssets, normalizeTheme } = await import('./js/faces.js');
    const sets = [];
    for (const id of b.themes) {
      const url = new URL('themes/' + files[id], location.href).href;
      const theme = normalizeTheme(await (await fetch(url)).json());
      sets.push({ theme, assets: await loadThemeAssets(theme, url) });
    }
    const { blob } = await buildDsnBundle(sets, { moduleId: b.id, title: b.title, description: b.description, hostBase, version, labelMode: 'text' });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { id: b.id, name: b.title, description: b.description, b64: btoa(bin) };
  }, { b, files, hostBase: HOST, version });
  await page.close();
  if (errors.length) throw new Error(`${b.id}: ${errors.join(' | ')}`);
  const dir = path.join(outDir, res.id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, 'tmp.zip');
  fs.writeFileSync(tmp, Buffer.from(res.b64, 'base64'));
  execFileSync('python3', ['-c', REZIP, tmp, path.join(dir, `${res.id}.zip`), res.id, path.join(dir, 'module.json')]);
  fs.rmSync(tmp);
  published.unshift({ ...res, bundle: true, manifest: `${HOST}${res.id}/module.json` });
  console.log('published bundle', res.id, version);
}

await browser.close();
server.close();

// install page
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rows = published.map((p) => `<li${p.bundle ? ' class="bundle"' : ''}><h2>${p.bundle ? '★ ' : ''}${esc(p.name)}</h2><p>${esc(p.description)}</p>
  <div class="row"><input readonly value="${p.manifest}" onclick="this.select()"><button data-url="${p.manifest}">Copy</button></div></li>`).join('\n');
fs.writeFileSync(path.join(outDir, 'index.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Dice Forge — Foundry install links</title><meta name="robots" content="noindex">
<link rel="icon" href="../icons/favicon.svg" type="image/svg+xml">
<style>
body{margin:0;background:#15131b;color:#ece8f4;font:15px/1.5 system-ui,sans-serif;padding:24px 16px}
main{max-width:760px;margin:auto} h1{margin:0 0 4px} .muted{color:#a49cb6}
ol.steps{background:#1f1c28;border:1px solid #3a3448;border-radius:10px;padding:14px 14px 14px 34px}
ul{list-style:none;padding:0} li.bundle{border-color:#b79cff} li{background:#1f1c28;border:1px solid #3a3448;border-radius:10px;padding:12px 14px;margin:12px 0}
h2{font-size:17px;margin:0} li p{margin:4px 0 10px;color:#a49cb6;font-size:14px}
.row{display:flex;gap:8px} input{flex:1;min-width:0;background:#2a2635;color:#ece8f4;border:1px solid #3a3448;border-radius:8px;padding:8px;font:13px monospace}
button{background:#b79cff;color:#1a1326;border:0;border-radius:8px;padding:8px 14px;font-weight:600;cursor:pointer}
a{color:#b79cff}
</style></head><body><main>
<h1>Install in Foundry</h1><p class="muted">Dice So Nice! dice made with <a href="../">Dice Forge</a>. Version ${version}.</p>
<ol class="steps">
<li>Open Foundry's <b>Setup</b> screen (needs the server's admin key) → <b>Add-on Modules</b> → <b>Install Module</b>.</li>
<li>Paste a link below into <b>Manifest URL</b> at the bottom → <b>Install</b>. The ★ party pack has everyone; the others are single sets.</li>
<li>In your world: <b>Game Settings → Manage Modules</b> → enable <i>Dice So Nice!</i> and the dice modules.</li>
<li>Each player: <b>Dice So Nice! settings</b> → pick their dice, turn on <b>bump mapping</b>, and add the crit / fumble effects under <b>Special Effects</b>.</li>
</ol>
<ul>
${rows}
</ul></main>
<script>document.querySelectorAll('button[data-url]').forEach(b=>b.onclick=async()=>{await navigator.clipboard.writeText(b.dataset.url);b.textContent='Copied';setTimeout(()=>b.textContent='Copy',1500)});</script>
</body></html>
`);
console.log(`\n${published.length} modules → docs/foundry/ (install page: ${HOST})`);
