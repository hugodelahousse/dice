#!/usr/bin/env node
// Dice Forge CLI: design dice and their animations from the command line (made for agents iterating on themes).
// Everything renders with the real Dice Forge renderer in headless Chromium, so what you see is what ships.
//
//   forge render <theme> [--dice d20,d12,d6] [--show 20] [--closeup 0.7] [--size 1100x520] [--out file.png]
//   forge sheet  <theme> [<theme> …] [--dice …] [--cols 3] [--out file.png]   one labelled cell per theme
//   forge film   <theme> [--effect crit|fumble|idle] [--times 300,800,1500,2500] [--dice d20] [--out file.png]
//                one contact sheet of an effect over time (idle = the dice's own animation, e.g. fireworks). Time is
//                stepped, so each frame shows exactly its label's moment (--realtime: wall clock, --step ms: tick size)
//   forge clip   <theme> [--effect idle|crit|fumble] [--transparent] [--size 360x360] [--fps 20] [--duration ms]
//                a looping animated WebP (shows inline on GitHub): idle turns the dice once round, effects play out
//   forge check  <theme> [<theme> …]         validate, export as a Dice So Nice module, load it back, play effects
//   forge perf   <theme> [<theme> …] [--profile] [--size 1440x900] [--budget 16.7] [--try '<js run first>']
//                frame time on the REAL GPU (not the software renderer): a full set of dice, idle and during the
//                crit. Fails (exit 1) over budget: every theme must hold 60 fps. --profile: ms saved by hiding each
//                kind of piece, the bloom pass, glass transmission, shadows (GPU timer queries are unreliable on
//                ANGLE/Metal, so cost is measured by switching things off and timing GPU-synced frames)
//   forge export <theme> [--out file.zip]    the Foundry module for one theme
//   forge link   <theme>                     a previewer URL with the whole theme in it (share with a human)
//   forge new    <id> [--from <theme>] [--dir docs/themes/<folder>]    start a theme from another one
//   forge kind   <name>                      scaffold a new sculpt kind: docs/js/matter-<name>.js (the die's build) and
//                fx-<name>.js (its crit / fumble set pieces), registered in matter.js, fx3d.js and the exporter
//   forge list                               themes registered in docs/themes/index.json
//
// <theme> is a theme id from docs/themes/index.json or a path to a theme .json file.
// --transparent (render, sheet, film): no backdrop, PNG with alpha, for docs. Crits are additive light, so film them
// on the stage (without it).
// Outputs default to ./forge-out/. Images are PNG at 2x unless --scale 1.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://hugodelahousse.github.io/dice/';
const [cmd, ...rest] = process.argv.slice(2);
const pos = [], opt = {};
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) { const k = rest[i].slice(2); opt[k] = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : true; }
  else pos.push(rest[i]);
}
const outDir = path.resolve(opt.dir && cmd !== 'new' ? opt.dir : 'forge-out');
const die = (msg) => { console.error(msg); process.exit(1); };
const index = JSON.parse(fs.readFileSync(path.join(root, 'docs/themes/index.json'), 'utf8'));

/** Resolve a theme id or path to { file, json, id }. */
function theme(ref) {
  if (!ref) die('missing <theme>: an id from docs/themes/index.json or a path to a theme .json');
  const entry = index.find((t) => t.id === ref);
  const file = entry ? path.join(root, 'docs/themes', entry.file) : path.resolve(ref);
  if (!fs.existsSync(file)) die(`no theme "${ref}" (not an id in docs/themes/index.json, not a file)`);
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { file, json, id: json.id || path.basename(file, '.json') };
}
const out = (name, ext) => { fs.mkdirSync(path.dirname(path.resolve(opt.out || path.join(outDir, name + ext))), { recursive: true }); return path.resolve(opt.out || path.join(outDir, name + ext)); };

// ---------- headless renderer ----------
let browser, server, base;
async function start({ gpu = false } = {}) {
  let pw; try { pw = require('playwright'); } catch { pw = require('playwright-core'); }
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.zip': 'application/zip', '.hdr': 'application/octet-stream' };
  server = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let f = u.startsWith('/@abs/') ? u.slice(5) : path.join(root, 'docs', u);
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
  // screenshots use the software renderer (deterministic, runs anywhere); perf needs the machine's real GPU
  const args = gpu ? ['--use-angle=' + (process.platform === 'darwin' ? 'metal' : 'default'), '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  browser = await pw.chromium.launch({ channel: process.env.PW_CHANNEL || undefined, args });
}
async function stop() { await browser?.close(); server?.close(); }
const [W, H] = String(opt.size || '1100x520').split('x').map(Number);
const scale = +(opt.scale || 2);

/** A page showing a theme; errors are collected and reported. */
async function open(t, { dice = opt.dice || 'd4,d6,d8,d10,d12,d20,d%', spin = false, w = W, h = H, virtualClock = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale, acceptDownloads: true });
  const page = await ctx.newPage();
  // a clock the caller can freeze and step (films): performance.now() and requestAnimationFrame run in real time until
  // window.__vt is set, then time only moves when the caller advances it, so a frame's label is its true effect time
  if (virtualClock) await page.addInitScript(() => {
    const real = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window);
    window.__vt = null;
    performance.now = () => (window.__vt == null ? real() : window.__vt);
    window.requestAnimationFrame = (cb) => raf((t) => { if (window.__vt == null) cb(t); });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/GL Driver|favicon|404/.test(m.text())) errors.push(m.text()); });
  const q = new URLSearchParams({ themeUrl: '/@abs' + t.file, dice, ui: '0' });
  if (!spin) q.set('spin', '0');
  if (opt.glow) q.set('glow', opt.glow); // --glow dsn: render the glow exactly like Dice So Nice (slower)
  if (opt.show) q.set('show', opt.show);
  if (opt.transparent) q.set('transparent', '1'); // --transparent: no backdrop, PNGs with alpha (for docs)
  await page.goto(`${base}/index.html?${q}`);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 120000 });
  if (opt.transparent) await page.evaluate(() => {
    for (let e = window.diceScene.renderer.domElement; e; e = e.parentElement) e.style.background = 'transparent';
  });
  if (opt.try) await page.evaluate((js) => new Function('scene', 'THREE', js)(window.diceScene, window.THREE), opt.try);
  if (opt.closeup) await page.evaluate((k) => { const s = window.diceScene; s.camera.position.multiplyScalar(+k); s.controls.update(); s.invalidate(); }, opt.closeup);
  await page.waitForTimeout(400);
  return { ctx, page, errors };
}
const report = (errors) => { if (errors.length) console.warn('page errors:\n  ' + [...new Set(errors)].slice(0, 8).join('\n  ')); };

/** Lay labelled images out in a grid and screenshot it. */
async function contact(cells, cols, file, title) {
  const ctx = await browser.newContext({ deviceScaleFactor: 1, viewport: { width: 200, height: 100 } }); // fullPage grows to fit
  const page = await ctx.newPage();
  // transparent sheets get a mid-grey text that reads on light and dark pages
  const [bg, fg, cap] = opt.transparent ? ['transparent', '#8a8498', '#8a8498'] : ['#121019', '#d6cdee', '#a49cb6'];
  const html = `<html style="background:${bg}"><body style="margin:0;background:${bg};font:600 22px system-ui,sans-serif;color:${fg}">
    ${title ? `<div style="padding:14px 18px 0;white-space:nowrap">${title}</div>` : ''}
    <div style="display:grid;grid-template-columns:repeat(${cols},auto);gap:10px;padding:14px;width:max-content">
    ${cells.map((c) => `<figure style="margin:0;width:${c.w}px"><img src="data:image/png;base64,${c.png.toString('base64')}" style="display:block;width:${c.w}px">
      <figcaption style="padding:6px 4px 0;font-size:18px;color:${cap}">${c.label}</figcaption></figure>`).join('')}</div></body></html>`;
  await page.setContent(html);
  await page.waitForTimeout(100);
  await page.screenshot({ path: file, fullPage: true, omitBackground: !!opt.transparent });
  await ctx.close();
}

// ---------- commands ----------
const commands = {
  async render() {
    const t = theme(pos[0]);
    await start();
    const { ctx, page, errors } = await open(t);
    const file = out(`${t.id}`, '.png');
    await page.screenshot({ path: file, omitBackground: !!opt.transparent });
    report(errors); await ctx.close();
    console.log(file);
  },

  async sheet() {
    if (!pos.length) die('forge sheet <theme> [<theme> …]');
    await start();
    const cells = [];
    for (const ref of pos) {
      const t = theme(ref);
      const { ctx, page, errors } = await open(t);
      cells.push({ png: await page.screenshot({ omitBackground: !!opt.transparent }), w: W, label: `${t.json.name || t.id} · ${t.id}` });
      report(errors); await ctx.close();
    }
    const file = out(`sheet-${pos.length}`, '.png');
    await contact(cells, Math.max(1, +(opt.cols || 1)), file);
    console.log(file);
  },

  async film() {
    const t = theme(pos[0]);
    const kind = opt.effect || 'crit';
    const times = String(opt.times || (kind === 'idle' ? '500,2000,4000,6000,8000,10000' : '250,600,1000,1500,2200,3000')).split(',').map(Number);
    await start();
    opt.closeup ??= 0.6; // effects read better close
    const real = !!opt.realtime; // --realtime: wall-clock frames (the old way: labels drift on the slow software renderer)
    const { ctx, page, errors } = await open(t, { dice: opt.dice || 'd20', w: opt.size ? W : 640, h: opt.size ? H : 460, spin: kind === 'idle', virtualClock: !real });
    // stepped clock: freeze time, then run the app's own tick in fixed steps up to each frame's time
    const step = +(opt.step || 33);
    const advance = (ms) => page.evaluate(([ms, step]) => { const s = window.diceScene; for (let t = 0; t < ms; t += step) { window.__vt += step; s._tick(); } }, [ms, step]);
    if (!real) { await page.evaluate(() => { window.__vt = performance.now(); }); await advance(100); }
    const start0 = Date.now();
    if (kind === 'idle') await page.evaluate(() => { const s = window.diceScene; s.spin = false; s.scene.traverse((o) => o.userData.restart?.()); });
    else if (!(await page.evaluate((k) => window.diceScene.previewEffect(k), kind))) die(`${t.id} has no ${kind} effect`);
    const cells = [];
    let at0 = 0;
    for (const ms of times) {
      if (real) await page.waitForTimeout(Math.max(0, ms - (Date.now() - start0)));
      else { await advance(ms - at0); at0 = ms; }
      const at = real ? Date.now() - start0 : ms;
      cells.push({ png: await page.screenshot({ omitBackground: !!opt.transparent }), w: opt.size ? W : 640, label: `${ms} ms${at - ms > 150 ? ` (taken at ${at})` : ''}` });
    }
    report(errors); await ctx.close();
    const file = out(`${t.id}-${kind}`, '.png');
    await contact(cells, Math.min(3, cells.length), file, `${t.json.name || t.id} · ${kind}`);
    console.log(file);
  },

  /** An animated WebP (loops, alpha with --transparent, shows inline on GitHub): the dice turning, or an effect. */
  async clip() {
    const t = theme(pos[0]);
    const kind = opt.effect || 'idle';
    const fps = +(opt.fps || 20), ms = +(opt.duration || (kind === 'idle' ? 6000 : 4000)), n = Math.round((ms / 1000) * fps);
    const [w, h] = String(opt.size || '360x360').split('x').map(Number);
    opt.closeup ??= 0.5;
    await start();
    const { ctx, page, errors } = await open(t, { dice: opt.dice || 'd20', w, h, virtualClock: true });
    const step = 1000 / fps / Math.ceil(1000 / fps / 33); // ticks of at most 33 ms, a whole number per frame
    const advance = (ms) => page.evaluate(([ms, step]) => { const s = window.diceScene; for (let t = 0; t < ms - 1e-6; t += step) { window.__vt += step; s._tick(); } }, [ms, step]);
    await page.evaluate(() => { window.__vt = performance.now(); window.diceScene.spin = false; });
    await advance(200);
    if (kind === 'idle') await page.evaluate(() => window.diceScene.scene.traverse((o) => o.userData.restart?.()));
    else if (!(await page.evaluate((k) => window.diceScene.previewEffect(k), kind))) die(`${t.id} has no ${kind} effect`);
    // idle clips turn the dice once round (--turn 0 to hold still), so the loop closes
    const turn = +(opt.turn ?? (kind === 'idle' ? 1 : 0));
    const frames = [];
    for (let i = 0; i < n; i++) {
      if (turn) await page.evaluate((a) => { const s = window.diceScene; for (const d of s.dice) d.root.rotateOnWorldAxis(new d.root.position.constructor(0, 1, 0), a); s.dirty = true; }, (turn * Math.PI * 2) / n);
      await advance(1000 / fps);
      frames.push(await page.screenshot({ omitBackground: !!opt.transparent }));
    }
    report(errors); await ctx.close();
    const file = out(`${t.id}-${kind}`, '.webp');
    fs.writeFileSync(file, await animatedWebp(frames, w * scale, h * scale, Math.round(1000 / fps), +(opt.quality || 0.85)));
    console.log(`${file}  (${n} frames, ${(fs.statSync(file).size / 1024).toFixed(0)} KB)`);
  },

  async check() {
    if (!pos.length) die('forge check <theme> [<theme> …]');
    await start({ gpu: process.platform === 'darwin' }); // no screenshots here, so the real GPU is fine and much faster
    // one browser, a few themes at a time (the software renderer runs on the CPU, so they overlap well)
    const queue = pos.map(theme), jobs = Math.max(1, +(opt.jobs || 4));
    let failed = 0;
    await Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, async () => {
      for (let t; (t = queue.shift()); ) if (!(await checkOne(t))) failed++;
    }));
    process.exitCode = failed ? 1 : 0;
  },

  async export() {
    const t = theme(pos[0]);
    await start();
    const { ctx, page, errors } = await open(t, { dice: 'd20' });
    const res = await page.evaluate(async () => {
      const { buildDsnModule } = await import('./js/export-dsn.js');
      const { loadThemeAssets } = await import('./js/faces.js');
      const s = window.diceScene;
      const { blob, filename } = await buildDsnModule(s.theme, await loadThemeAssets(s.theme, window.__themeBase || location.href), { labelMode: 'text' });
      const buf = new Uint8Array(await blob.arrayBuffer()); let bin = '';
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return { filename, b64: btoa(bin) };
    });
    report(errors); await ctx.close();
    const file = out(res.filename.replace(/\.zip$/, ''), '.zip');
    fs.writeFileSync(file, Buffer.from(res.b64, 'base64'));
    console.log(file);
  },

  async link() {
    const t = theme(pos[0]);
    const json = inline(t);
    const packed = zlib.deflateRawSync(Buffer.from(JSON.stringify(json)), { level: 9 }).toString('base64url');
    const url = `${SITE}#t=${packed}`;
    console.log(url);
    if (url.length > 60000) console.warn(`(long link: ${Math.round(url.length / 1024)} KB; some chat apps truncate links this size — simplify the SVG assets if it doesn't open)`);
  },

  async new() {
    const id = pos[0];
    if (!id || !/^[a-z0-9-]+$/.test(id)) die('forge new <id> (lowercase letters, digits and dashes) [--from <theme>] [--dir docs/themes/<folder>]');
    const from = theme(opt.from || 'fenwick-midnight-fireworks');
    const dir = path.resolve(opt.dir || path.join(root, 'docs/themes', id.split('-')[0]));
    const file = path.join(dir, `${id}.json`);
    if (fs.existsSync(file)) die(`${file} exists`);
    const json = { ...from.json, id, name: id.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) };
    // keep the source theme's assets reachable from the new folder
    const rel = (src) => (/^(data:|https?:)/.test(src) ? src : path.relative(dir, path.resolve(path.dirname(from.file), src)).split(path.sep).join('/'));
    if (json.texture?.src) json.texture = { ...json.texture, src: rel(json.texture.src) };
    if (json.labels) json.labels = Object.fromEntries(Object.entries(json.labels).map(([d, m]) => [d, Object.fromEntries(Object.entries(m).map(([v, l]) => [v, l.src ? { ...l, src: rel(l.src) } : l]))]));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
    console.log(`${file}\n(not in the site's picker yet: add { "id": "${id}", "name": …, "file": "${path.relative(path.join(root, 'docs/themes'), file).split(path.sep).join('/')}", "group": … } to docs/themes/index.json)`);
  },

  async perf() {
    if (!pos.length) die('forge perf <theme> [<theme> …] [--profile] [--size 1440x900] [--budget 16.7]');
    const budget = +(opt.budget || 16.7);
    const [pw_, ph_] = String(opt.size || '1440x900').split('x').map(Number);
    await start({ gpu: true });
    let failed = false;
    for (const ref of pos) {
      const t = theme(ref);
      // a laptop-sized window at retina density, a full set of dice, animated (what players see)
      const ctx = await browser.newContext({ viewport: { width: pw_, height: ph_ }, deviceScaleFactor: +(opt.scale || 2) });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const q = new URLSearchParams({ themeUrl: '/@abs' + t.file, dice: opt.dice || 'd4,d6,d8,d10,d12,d20,d%', ui: '0' });
      if (opt.glow) q.set('glow', opt.glow);
      await page.goto(`${base}/index.html?${q}`);
      await page.waitForSelector('body[data-ready="1"]', { timeout: 120000 });
      if (opt.try) await page.evaluate((js) => new Function('scene', 'THREE', js)(window.diceScene, window.THREE), opt.try);
      await page.waitForTimeout(1500); // shaders compiled, textures up
      const r = await page.evaluate(async ({ profile }) => {
        const s = window.diceScene, gl = s.renderer.getContext(), px = new Uint8Array(4);
        const gpu = (() => { const d = gl.getExtension('WEBGL_debug_renderer_info'); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : '?'; })();
        // a frame = the app's own tick (animation, effects, physics, render), then wait for the GPU to finish it
        const frame = () => { s.dirty = true; const t0 = performance.now(); s._tick(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t0; };
        const run = (n) => { for (let i = 0; i < 5; i++) frame(); const ts = Array.from({ length: n }, frame).sort((a, b) => a - b); return { med: ts[n >> 1], p95: ts[Math.floor(n * 0.95)] }; };
        const out = { gpu, px: [s.renderer.domElement.width, s.renderer.domElement.height], idle: run(60) };
        if (profile) {
          // what each kind of piece costs: hide it, measure again
          const sig = (o) => {
            const m = o.material, u = m?.uniforms || {};
            if (u.uS && u.uSoot) return 'fire envelope'; if (u.uS && u.uPeriod) return 'cloud envelope';
            if (m?.side === 1 && u.uIntensity) return 'interior volume';
            if (u.uPl) return 'skin / shell';
            if (o.isInstancedMesh) return 'instanced geometry';
            if (o.isPoints) return 'particles';
            return null;
          };
          const groups = new Map();
          s.scene.traverse((o) => { const k = o.material && o.visible && sig(o); if (k) (groups.get(k) || groups.set(k, []).get(k)).push(o); });
          out.pieces = {};
          for (const [k, list] of groups) { list.forEach((o) => (o.visible = false)); out.pieces[`${k} ×${list.length}`] = out.idle.med - run(20).med; list.forEach((o) => (o.visible = true)); }
          const th = s.theme.emissive; s.theme.emissive = null; out.pieces['bloom pass (emissive glow)'] = out.idle.med - run(20).med; s.theme.emissive = th;
          const mats = new Set(); s.scene.traverse((o) => [o.material].flat().forEach((m) => m?.transmission > 0 && mats.add(m)));
          if (mats.size) { mats.forEach((m) => (m.transmission = 0)); out.pieces[`glass transmission (${mats.size} materials)`] = out.idle.med - run(20).med; mats.forEach((m) => (m.transmission = 1)); }
          if (s.renderer.shadowMap.enabled) { s.renderer.shadowMap.enabled = false; out.pieces['shadow map (all casters)'] = out.idle.med - run(20).med; s.renderer.shadowMap.enabled = true; }
        }
        // the crit, on every die at once (worst case: everything rolled max)
        if (s.previewEffect && s.previewEffect('crit')) { const ts = []; const t0 = performance.now(); while (performance.now() - t0 < 2500) ts.push(frame()); ts.sort((a, b) => a - b); out.crit = { med: ts[ts.length >> 1], p95: ts[Math.floor(ts.length * 0.95)] }; }
        return out;
      }, { profile: !!opt.profile });
      const fps = (ms) => Math.round(1000 / ms);
      const worst = Math.max(r.idle.p95, r.crit?.p95 ?? 0);
      const ok = worst <= budget;
      failed ||= !ok;
      console.log(`${ok ? '✓' : '✗'} ${t.id.padEnd(22)} idle ${r.idle.med.toFixed(1)} ms (p95 ${r.idle.p95.toFixed(1)}, ~${fps(r.idle.p95)} fps)` +
        (r.crit ? `   crit ${r.crit.med.toFixed(1)} ms (p95 ${r.crit.p95.toFixed(1)}, ~${fps(r.crit.p95)} fps)` : '') + `   budget ${budget} ms`);
      if (r.pieces) for (const [k, v] of Object.entries(r.pieces).sort((a, b) => b[1] - a[1])) console.log(`    ${v.toFixed(1).padStart(5)} ms  ${k}`);
      report(errors); await ctx.close();
      if (ref === pos[0]) console.log(`    (${r.gpu}, ${r.px.join('x')} px)`);
    }
    if (failed) process.exitCode = 1;
  },

  /** Scaffold a new sculpt kind (a die "made of" something) with its own effects module, registered everywhere. */
  async kind() {
    const k = pos[0];
    if (!/^[a-z][a-z0-9]*$/.test(k || '')) die('forge kind <name>   (lowercase letters and digits, e.g. "dunamancy")');
    if (sculptKinds().has(k)) die(`sculpt kind "${k}" already exists`);
    const K = k[0].toUpperCase() + k.slice(1), js = path.join(root, 'docs/js');
    const matterFile = path.join(js, `matter-${k}.js`), fxFile = path.join(js, `fx-${k}.js`);
    for (const f of [matterFile, fxFile]) if (fs.existsSync(f)) die(`${path.relative(root, f)} already exists`);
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
    // register: matter.js (MATTER), fx3d.js (SetPieces mixin), export-dsn.js (files shipped in the Foundry module)
    const edit = (file, fn) => { const f = path.join(js, file), s = fs.readFileSync(f, 'utf8'), t = fn(s); if (t === s) die(`could not register ${k} in ${file}: add it by hand`); fs.writeFileSync(f, t); };
    const afterLast = (s, re, line) => { const m = [...s.matchAll(re)].pop(); return m ? s.slice(0, m.index + m[0].length) + '\n' + line + s.slice(m.index + m[0].length) : s; };
    edit('matter.js', (s) => afterLast(s, /^import \{ \w+ \} from '\.\/matter-[\w-]+\.js';$/gm, `import { ${k} } from './matter-${k}.js';`).replace(/(export const MATTER = \{[^}]*?)\s*\}/, `$1, ${k} }`));
    edit('fx3d.js', (s) => afterLast(s, /^import \{ fx\w+ \} from '\.\/fx-[\w-]+\.js';$/gm, `import { fx${K} } from './fx-${k}.js';`).replace(/(Object\.assign\(SetPieces\.prototype[^)]*)\)/, `$1, fx${K})`));
    edit('export-dsn.js', (s) => afterLast(s, /^ {2}'scripts\/js\/fx-[\w-]+\.js': '\.\/fx-[\w-]+\.js',$/gm, `  'scripts/js/matter-${k}.js': './matter-${k}.js',\n  'scripts/js/fx-${k}.js': './fx-${k}.js',`));
    console.log(`created docs/js/matter-${k}.js and docs/js/fx-${k}.js, registered in matter.js, fx3d.js and export-dsn.js
use it in a theme: "sculpt": [{ "kind": "${k}" }]   (then register the theme in docs/themes/index.json)`);
  },

  async list() {
    for (const t of index) console.log(`${t.id.padEnd(30)} ${t.name.padEnd(28)} ${t.file}`);
  },
};

/** check one theme: validate, export through the real exporter, load it back as a Dice So Nice module, play effects. */
async function checkOne(t) {
  const problems = validate(t);
    // export through the same code the site and the release use, then load the module back like Dice So Nice would
    const { ctx, page, errors } = await open(t, { dice: 'd20,d6' });
    const zip = await page.evaluate(async () => {
      const { buildDsnModule } = await import('./js/export-dsn.js');
      const { loadThemeAssets } = await import('./js/faces.js');
      const s = window.diceScene;
      const { blob } = await buildDsnModule(s.theme, await loadThemeAssets(s.theme, window.__themeBase || location.href), { labelMode: 'text' });
      const buf = new Uint8Array(await blob.arrayBuffer()); let bin = '';
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(bin);
    });
    await ctx.close();
    const zfile = path.join(outDir, `${t.id}-check.zip`);
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(zfile, Buffer.from(zip, 'base64'));
    const c2 = await browser.newContext({ viewport: { width: 700, height: 460 } });
    const p2 = await c2.newPage();
    const errs2 = [];
    p2.on('pageerror', (e) => errs2.push(e.message));
    await p2.goto(`${base}/index.html?ui=0&spin=0&dice=d20,d6&pack=${encodeURIComponent('/@abs' + zfile)}`);
    await p2.waitForSelector('body[data-ready="1"]', { timeout: 120000 });
    const sfx = await p2.evaluate(() => Object.keys(window.diceScene.sfx));
    for (const k of ['crit', 'fumble']) if (await p2.evaluate((x) => window.diceScene.previewEffect(x), k)) await p2.waitForTimeout(1200);
    await c2.close();
    const fx = Object.keys(t.json.effects || {});
    if (fx.length && sfx.length < fx.length) problems.push(`only ${sfx.length} of ${fx.length} effects registered in Dice So Nice`);
    for (const e of [...new Set([...errors, ...errs2])]) problems.push('page error: ' + e);
    console.log(problems.length ? `✗ ${t.id}\n  - ${problems.join('\n  - ')}` : `✓ ${t.id}: valid, exports, loads back as a Dice So Nice module, effects play (${sfx.join(', ') || 'none'})`);
    return !problems.length;
}

/**
 * PNG frames -> one looping animated WebP. Chromium encodes each frame (lossy, with an alpha plane), and we mux them:
 * RIFF WEBP = VP8X (animation, alpha) + ANIM (loop forever) + one ANMF per frame wrapping that frame's ALPH + VP8.
 */
async function animatedWebp(pngs, w, h, frameMs, quality) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const stills = [];
  for (const png of pngs) {
    const b64 = await page.evaluate(async ([src, q]) => {
      const bmp = await createImageBitmap(await (await fetch(src)).blob());
      const c = new OffscreenCanvas(bmp.width, bmp.height); c.getContext('2d').drawImage(bmp, 0, 0);
      const buf = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: q })).arrayBuffer());
      let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    }, ['data:image/png;base64,' + png.toString('base64'), quality]);
    stills.push(Buffer.from(b64, 'base64'));
  }
  await ctx.close();
  const chunk = (id, data) => { const head = Buffer.alloc(8); head.write(id, 0, 'ascii'); head.writeUInt32LE(data.length, 4); return Buffer.concat([head, data, data.length & 1 ? Buffer.alloc(1) : Buffer.alloc(0)]); };
  const u24 = (b, o, v) => { b.writeUIntLE(v, o, 3); };
  const frames = stills.map((webp) => {
    const parts = [];
    for (let o = 12; o + 8 <= webp.length; ) { // the still's chunks: keep the image data (ALPH, VP8 / VP8L)
      const id = webp.toString('ascii', o, o + 4), size = webp.readUInt32LE(o + 4);
      if (id === 'ALPH' || id === 'VP8 ' || id === 'VP8L') parts.push(webp.subarray(o, o + 8 + size + (size & 1)));
      o += 8 + size + (size & 1);
    }
    const head = Buffer.alloc(16);
    u24(head, 0, 0); u24(head, 3, 0); u24(head, 6, w - 1); u24(head, 9, h - 1); u24(head, 12, frameMs);
    head[15] = 0b10; // don't blend onto the previous frame: each frame replaces it (alpha stays right)
    return chunk('ANMF', Buffer.concat([head, ...parts]));
  });
  const vp8x = Buffer.alloc(10); vp8x[0] = 0b10010; u24(vp8x, 4, w - 1); u24(vp8x, 7, h - 1); // alpha + animation
  const anim = Buffer.alloc(6); // background transparent, loop forever
  const body = Buffer.concat([Buffer.from('WEBP'), chunk('VP8X', vp8x), chunk('ANIM', anim), ...frames]);
  const riff = Buffer.alloc(8); riff.write('RIFF', 0, 'ascii'); riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

/** The sculpt kinds the renderer knows, read from sculpt.js's BUILDERS and matter.js's MATTER (no list to keep in sync). */
function sculptKinds() {
  const names = (file, re) => (fs.readFileSync(path.join(root, 'docs/js', file), 'utf8').match(re)?.[1] || '').split(',').map((s) => s.trim()).filter((s) => /^\w+$/.test(s));
  return new Set([...names('sculpt.js', /const BUILDERS = \{([^}]*)\}/), ...names('matter.js', /export const MATTER = \{([^}]*)\}/)]);
}

/** Static checks: required fields, files that exist, numeral contrast. */
function validate(t) {
  const p = [], j = t.json, dir = path.dirname(t.file);
  for (const k of ['id', 'name', 'foreground', 'background']) if (!j[k]) p.push(`missing "${k}"`);
  const srcs = [j.texture?.src, ...Object.values(j.labels || {}).flatMap((m) => Object.values(m).map((l) => l.src))].filter(Boolean);
  for (const s of srcs) if (!/^(data:|https?:)/.test(s) && !fs.existsSync(path.resolve(dir, s))) p.push(`asset not found: ${s}`);
  const lum = (hex) => { const n = parseInt(String(hex).slice(1, 7), 16); const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const bg = Array.isArray(j.background) ? j.background[0] : j.background;
  if (/^#[0-9a-f]{6}/i.test(j.foreground) && /^#[0-9a-f]{6}/i.test(bg)) {
    const [a, b] = [lum(j.foreground), lum(bg)].sort((x, y) => y - x), ratio = (a + 0.05) / (b + 0.05);
    // only flag numerals that are truly lost: carved, glowing or outlined numerals read by their relief or light, and a
    // see-through body shows its interior, not its base colour, so the ratio says little there
    const seeThrough = (j.surface?.transmission ?? 0) > 0 || (j.opacity ?? 1) < 0.8;
    if (ratio < 1.6 && !j.emissive && !j.engrave && !seeThrough && (!j.outline || j.outline === 'none')) p.push(`numerals hard to read: contrast ${ratio.toFixed(1)}:1 (add an outline, a glow or "engrave", or change a colour)`);
  }
  const kinds = sculptKinds();
  for (const s of j.sculpt || []) if (!kinds.has(s.kind)) p.push(`unknown sculpt kind "${s.kind}"`);
  return p;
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

if (!commands[cmd]) {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 20).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(cmd ? 1 : 0);
}
try { await commands[cmd](); } finally { await stop(); }
