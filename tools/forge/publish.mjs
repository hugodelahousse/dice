// forge publish: every theme's Dice So Nice module plus the combined packs into dist/foundry/ (not committed), and with
// --release a new GitHub release holding them (needs the gh CLI, logged in with push access):
//   <module-id>.zip    the module (Foundry wants its files at the root of the zip)
//   <module-id>.json   its manifest. Installs point at releases/latest/download/<module-id>.json, so Foundry finds every
//                      new release by itself.
//   dice-forge.tgz     the renderer as a package for other web apps (pack.mjs)
// Also writes the install page, docs/foundry/index.html. Versions are date-based, so Foundry offers the update.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { SITE, readIndex, ready, root, session, usage } from './lib.mjs';
import { limiter } from './checks.mjs';
import { packRenderer, releaseVersion } from './pack.mjs';

const REPO = 'hugodelahousse/dice';
const LATEST = `https://github.com/${REPO}/releases/latest/download/`;

// Party and elemental packs, each with a stable Foundry module ID.
export const BUNDLES = [{
  id: 'puck-offs-dice',
  title: 'The Puck offs — party dice',
  description: 'Every Puck off in one module: Fenwick, Legoless, Yashid, Marxim, Elandar and the DM, with their alternate sets. Crit and fumble effects follow each player’s dice.',
  themes: ['fenwick-firebrand', 'fenwick-midnight-glass', 'legoless-night-veil', 'legoless-moonstone', 'yashid-illumination', 'yashid-pearl', 'marxim-oath', 'elandar-wind', 'elandar-gale', 'yashid-codex', 'marxim-oni-bane', 'legoless-starlit', 'fenwick-dunamancy', 'baptiste-gryphons-gold', 'dm-clara-death-ward', 'dm-vorthug-gravity-well', 'dm-hades-erebus'],
}, {
  id: 'forge-damage-dice',
  title: 'Dice Forge — Elemental damage',
  description: 'Damage dice made of their element: Acid (caustic ooze that drips and leaks), Frost (glacial ice furred with freezer-burn frost), Necrotic (dead bone with pulsing green veins), Fire (living flame), Lightning (storm glass with live arcs for edges), Thunder (a violent stormcloud), Force (solid force with a shimmering lattice), Radiant (alabaster panels in gold frames, light pouring from the seams) and Psychic (a mind firing inside rose glass). Each claims its Dice So Nice damage role, and max damage on any die sets off the element.',
  themes: ['damage-acid', 'damage-frost', 'damage-necrotic', 'damage-fire', 'damage-lightning', 'damage-thunder', 'damage-force', 'damage-radiant', 'damage-psychic'],
}, {
  id: 'tu-quoque-fili-dice',
  title: 'Tu quoque fili',
  description: 'Aodhán’s Daggerheart dice. Choose First Light for Hope and First Binding for Fear in Dice So Nice. Matching rolls unfold four wings across the pair.',
  themes: ['aodhan-first-light'],
}];

/**
 * In the page: move the module's files to the root of the zip (Foundry wants them there) and point its manifest at the
 * release. Returns { zip, manifest } as base64 / text.
 */
async function repack(blob, id, urls) {
  const zi = await window.JSZip.loadAsync(blob), zo = new window.JSZip(), prefix = id + '/';
  let manifest;
  for (const [n, f] of Object.entries(zi.files)) {
    if (f.dir || !n.startsWith(prefix)) continue;
    let data = await f.async('uint8array');
    if (n === prefix + 'module.json') {
      const m = JSON.parse(new TextDecoder().decode(data));
      Object.assign(m, { url: urls.site, manifest: urls.latest + id + '.json', download: urls.download + id + '.zip' });
      data = manifest = JSON.stringify(m, null, 2);
    }
    zo.file(n.slice(prefix.length), data, { createFolders: false });
  }
  const buf = new Uint8Array(await zo.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' }));
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { zip: btoa(bin), manifest };
}

export async function publish({ opt, log }) {
  const version = releaseVersion();
  const TAG = `v${version}`;
  const outDir = path.join(root, 'dist/foundry');
  const index = readIndex();
  const only = opt.only ? String(opt.only).split(',') : null;
  const unknown = (only || []).filter((id) => !index.some((t) => t.id === id));
  if (unknown.length) usage(`not registered in docs/themes/index.json: ${unknown.join(', ')}`, 'run `bun forge list` for the ids');
  if (opt.release) try { execFileSync('gh', ['auth', 'status'], { stdio: 'ignore' }); } catch { usage('--release needs the gh CLI, logged in with push access to ' + REPO, 'run `gh auth login`, or drop --release to only build'); }
  const themes = index.filter((t) => !only || only.includes(t.id));
  const urls = { site: SITE, latest: LATEST, download: `https://github.com/${REPO}/releases/download/${TAG}/` };
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const s = await session();
  const published = [];
  /** Open a page, build a module in it with `build` (runs in the page, returns a Blob and its id), write zip + manifest. */
  const make = async (url, build, arg, meta) => {
    const page = await s.browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await page.goto(url);
      await ready(page, errors, 180000); // CI draws in software: heavy sets take well over a minute to compile there
      await page.evaluate(`window.__repack = ${repack}`);
      const res = await page.evaluate(`(async () => { const r = await (${build})(${JSON.stringify(arg)}); const { zip, manifest } = await window.__repack(r.blob, r.id, ${JSON.stringify(urls)}); return { ...r, blob: undefined, zip, manifest }; })()`);
      if (errors.length) throw new Error(`${res.id}: ${errors.join(' | ')}`);
      fs.writeFileSync(path.join(outDir, `${res.id}.zip`), Buffer.from(res.zip, 'base64'));
      fs.writeFileSync(path.join(outDir, `${res.id}.json`), res.manifest);
      return { id: res.id, name: res.name, description: res.description, ...meta, manifest: `${LATEST}${res.id}.json` };
    } finally { await page.close(); }
  };
  try {
    const limit = limiter(process.env.CI ? 2 : 4); // several themes at once, each in its own page (fewer on CI's 4 software-rendering cores)
    published.push(...await Promise.all(themes.map((t) => limit(async () => {
      const r = await make(`${s.base}/index.html?theme=${t.id}&spin=0&ui=0`, async ({ hostBase, version }) => {
        const { buildDsnModule } = await import('./js/export-dsn.js');
        const { loadThemeAssets } = await import('./js/faces.js');
        const s = window.diceScene;
        const { blob, id } = await buildDsnModule(s.theme, await loadThemeAssets(s.theme, window.__themeBase || location.href), { labelMode: 'text', hostBase, version });
        return { blob, id, name: s.theme.name, description: s.theme.description || '' };
      }, { hostBase: SITE, version }, { group: t.group });
      log(`built ${r.id} ${version}`);
      return r;
    }))));
    const files = Object.fromEntries(index.map((t) => [t.id, t.file]));
    for (const b of only ? [] : BUNDLES) {
      const r = await make(`${s.base}/index.html?spin=0&ui=0&dice=d6`, async ({ b, files, hostBase, version }) => {
        const { buildDsnBundle } = await import('./js/export-dsn.js');
        const { loadThemeAssets, normalizeTheme } = await import('./js/faces.js');
        const sets = [];
        for (const id of b.themes) {
          const url = new URL('themes/' + files[id], location.href).href;
          const theme = normalizeTheme(await (await fetch(url)).json());
          sets.push({ theme, assets: await loadThemeAssets(theme, url) });
        }
        const { blob } = await buildDsnBundle(sets, { moduleId: b.id, title: b.title, description: b.description, hostBase, version, labelMode: 'text' });
        return { blob, id: b.id, name: b.title, description: b.description };
      }, { b, files, hostBase: SITE, version }, { bundle: true });
      published.unshift(r);
      log(`built bundle ${r.id} ${version}`);
    }
  } finally { await s.close(); }
  if (!only) log(`built the renderer package ${packRenderer(path.join(outDir, 'dice-forge.tgz'), version).version}`);

  let release = null;
  if (opt.release) {
    // a GitHub release holding every module zip and manifest
    const gh = (args) => JSON.parse(execFileSync('gh', ['api', ...args], { maxBuffer: 1 << 26 }).toString() || '{}');
    const notes = `Dice So Nice! modules built by Dice Forge.\n\nInstall in Foundry: Setup → Add-on Modules → Install Module → paste a manifest URL from ${SITE}foundry/\n\nThe renderer, for web apps: \`npm install https://github.com/${REPO}/releases/download/${TAG}/dice-forge.tgz\` (docs/EMBEDDING.md)`;
    const rel = gh(['-X', 'POST', `repos/${REPO}/releases`, '-f', `tag_name=${TAG}`, '-f', 'target_commitish=main', '-f', `name=Dice modules ${version}`, '-f', `body=${notes}`]);
    for (const f of fs.readdirSync(outDir).sort()) {
      const type = { '.zip': 'application/zip', '.tgz': 'application/gzip' }[path.extname(f)] || 'application/json';
      gh(['-X', 'POST', `https://uploads.github.com/repos/${REPO}/releases/${rel.id}/assets?name=${encodeURIComponent(f)}`, '-H', `Content-Type: ${type}`, '--input', path.join(outDir, f)]);
      log(`uploaded ${f}`);
    }
    release = rel.html_url;
    log(`release ${release}`);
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
<li>Paste a link below into <b>Manifest URL</b> at the bottom → <b>Install</b>. A ★ marks a pack. Install either the pack or its individual sets.</li>
<li>In your world: <b>Game Settings → Manage Modules</b> → enable <i>Dice So Nice! 7</i> on Foundry 14 and the dice modules.</li>
<li>Each player: <b>Dice So Nice! settings</b> → pick their dice, turn on <b>bump mapping</b>, and manage automatic results, trails and impacts under <b>Special Effects</b>.</li>
</ol>
<ul>
${rows}
</ul></main>
<script>document.querySelectorAll('button[data-url]').forEach(b=>b.onclick=async()=>{await navigator.clipboard.writeText(b.dataset.url);b.textContent='Copied';setTimeout(()=>b.textContent='Copy',1500)});</script>
</body></html>
`);
  log(`\n${published.length} modules → dist/foundry/${opt.release ? ` → release ${TAG}` : ' (not released: add --release)'}; install page: ${SITE}foundry/`);
  return { version, dir: outDir, modules: published.map(({ id, name, bundle, manifest }) => ({ id, name, bundle: !!bundle, manifest })), release };
}
