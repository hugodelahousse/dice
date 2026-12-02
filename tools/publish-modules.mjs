#!/usr/bin/env node
// Builds every theme's Dice So Nice module plus the combined party pack into dist/foundry/ (not committed), and with
// --release publishes them as assets of a new GitHub release (needs the gh CLI, logged in with push access):
//   <module-id>.zip    the module (Foundry wants its files at the root of the zip)
//   <module-id>.json   its manifest. Installs point at releases/latest/download/<module-id>.json, so Foundry
//                      finds every new release by itself.
// Also writes the install page, docs/foundry/index.html. Versions are date-based, so Foundry offers the update.
//   node tools/publish-modules.mjs [--only id,id] [--release]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('playwright-core'); } // playwright-core in CI
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'hugodelahousse/dice';
const SITE = 'https://hugodelahousse.github.io/dice/';
const LATEST = `https://github.com/${REPO}/releases/latest/download/`;
const outDir = path.join(root, 'dist/foundry');
const now = new Date();
const version = `${now.getUTCFullYear()}.${now.getUTCMonth() + 1}.${now.getUTCDate()}.${now.getUTCHours() * 100 + now.getUTCMinutes()}`;
const TAG = `v${version}`;
const RELEASE = process.argv.includes('--release');

// Foundry wants module files at the root of the download zip; point the manifest at the release
const REZIP = `
import zipfile, sys, json
src, dst, prefix, mout, murl, durl = sys.argv[1], sys.argv[2], sys.argv[3] + '/', sys.argv[4], sys.argv[5], sys.argv[6]
with zipfile.ZipFile(src) as zi, zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as zo:
    for n in zi.namelist():
        if n.endswith('/') or not n.startswith(prefix): continue
        data = zi.read(n)
        if n == prefix + 'module.json':
            m = json.loads(data); m['url'] = '${SITE}'; m['manifest'] = murl; m['download'] = durl
            data = json.dumps(m, indent=2).encode(); open(mout, 'wb').write(data)
        zo.writestr(n[len(prefix):], data)
`;
const pack = (tmp, id) => {
  execFileSync('python3', ['-c', REZIP, tmp, path.join(outDir, `${id}.zip`), id, path.join(outDir, `${id}.json`),
    `${LATEST}${id}.json`, `https://github.com/${REPO}/releases/download/${TAG}/${id}.zip`]);
  fs.rmSync(tmp);
};
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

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
// PW_CHANNEL=chrome uses an installed Chrome (CI) instead of Playwright's own download
const browser = await pw.chromium.launch({ channel: process.env.PW_CHANNEL || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const published = [];
// build several themes at once (each in its own page)
let nextTheme = 0;
const built = [];
await Promise.all(Array.from({ length: Math.min(4, themes.length) }, async () => { while (nextTheme < themes.length) { const n = nextTheme++; built[n] = await buildTheme(themes[n]); } }));
published.push(...built);
async function buildTheme(t) {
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
  }, { hostBase: SITE, version });
  await page.close();
  if (errors.length) throw new Error(`${t.id}: ${errors.join(' | ')}`);
  const tmp = path.join(outDir, `${res.id}.tmp.zip`);
  fs.writeFileSync(tmp, Buffer.from(res.b64, 'base64'));
  pack(tmp, res.id);
  console.log('built', res.id, version);
  return { ...res, group: t.group, manifest: `${LATEST}${res.id}.json` };
}
// combined pack: every party member + the DM in one module
const BUNDLES = [{
  id: 'puck-offs-dice',
  title: 'The Puck offs — party dice',
  description: 'Every Puck off in one module: Fenwick, Legoless, Yashid, Marxim, Elandar and the DM, with their alternate sets. Each player picks their own set and crit / fumble effects in Dice So Nice.',
  themes: ['fenwick-midnight-fireworks', 'fenwick-firebrand', 'fenwick-midnight-glass', 'legoless-night-veil', 'legoless-moonstone', 'yashid-illumination', 'yashid-pearl', 'marxim-oath', 'elandar-wind', 'elandar-gale', 'yashid-codex', 'marxim-oni-bane', 'legoless-starlit', 'fenwick-dunamancy', 'fenwick-grimoire', 'baptiste-gryphons-gold'],
}, {
  id: 'forge-damage-dice',
  title: 'Dice Forge — Elemental damage',
  description: 'Damage dice made of their element: Acid (caustic ooze that drips and leaks), Frost (glacial ice furred with freezer-burn frost), Necrotic (dead bone with pulsing green veins), Fire (living flame), Lightning (storm glass with live arcs for edges), Thunder (a violent stormcloud), Force (solid force with a shimmering lattice), Radiant (alabaster panels in gold frames, light pouring from the seams) and Psychic (a mind firing inside rose glass). Each claims its Dice So Nice damage role, and max damage on any die sets off the element.',
  themes: ['damage-acid', 'damage-frost', 'damage-necrotic', 'damage-fire', 'damage-lightning', 'damage-thunder', 'damage-force', 'damage-radiant', 'damage-psychic'],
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
  }, { b, files, hostBase: SITE, version });
  await page.close();
  if (errors.length) throw new Error(`${b.id}: ${errors.join(' | ')}`);
  const tmp = path.join(outDir, `${res.id}.tmp.zip`);
  fs.writeFileSync(tmp, Buffer.from(res.b64, 'base64'));
  pack(tmp, res.id);
  published.unshift({ ...res, bundle: true, manifest: `${LATEST}${res.id}.json` });
  console.log('published bundle', res.id, version);
}

await browser.close();
server.close();

if (RELEASE) {
  // a GitHub release holding every module zip and manifest
  const gh = (args, input) => JSON.parse(execFileSync('gh', ['api', ...args], { input, maxBuffer: 1 << 26 }).toString() || '{}');
  const notes = `Dice So Nice! modules built by Dice Forge.\n\nInstall in Foundry: Setup → Add-on Modules → Install Module → paste a manifest URL from ${SITE}foundry/`;
  const rel = gh(['-X', 'POST', `repos/${REPO}/releases`, '-f', `tag_name=${TAG}`, '-f', 'target_commitish=main', '-f', `name=Dice modules ${version}`, '-f', `body=${notes}`]);
  for (const f of fs.readdirSync(outDir).sort()) {
    const type = f.endsWith('.zip') ? 'application/zip' : 'application/json';
    gh(['-X', 'POST', `https://uploads.github.com/repos/${REPO}/releases/${rel.id}/assets?name=${encodeURIComponent(f)}`, '-H', `Content-Type: ${type}`, '--input', path.join(outDir, f)]);
    console.log('uploaded', f);
  }
  console.log('release', rel.html_url);
}

// install page
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rows = published.map((p) => `<li${p.bundle ? ' class="bundle"' : ''}><h2>${p.bundle ? '★ ' : ''}${esc(p.name)}</h2><p>${esc(p.description)}</p>
  <div class="row"><input readonly value="${p.manifest}" onclick="this.select()"><button data-url="${p.manifest}">Copy</button></div></li>`).join('\n');
fs.mkdirSync(path.join(root, 'docs/foundry'), { recursive: true });
fs.writeFileSync(path.join(root, 'docs/foundry/index.html'), `<!doctype html>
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
<h1>Install in Foundry</h1><p class="muted">Dice So Nice! dice made with <a href="../">Dice Forge</a>. Every <a href="https://github.com/${REPO}/releases">release</a> reaches Foundry as an update.</p>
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
console.log(`\n${published.length} modules → dist/foundry/${RELEASE ? ` → release ${TAG}` : ' (not released: add --release)'}; install page: ${SITE}foundry/`);
