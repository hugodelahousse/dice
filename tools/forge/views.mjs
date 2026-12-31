// Image commands: render, sheet, film, clip, og. Everything renders with the real Dice Forge renderer in headless
// Chromium on the SwiftShader software renderer, so pixels are deterministic and match what players' browsers draw.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ALL_DICE, docs, outFile, previewUrl, ready, reportErrors, session, theme, usage } from './lib.mjs';

const size = (s, d) => String(s || d).split('x').map(Number);

/**
 * A page showing a theme (or a Dice So Nice module with opt.pack), view options applied; page errors are collected.
 * virtualClock: performance.now() and requestAnimationFrame run in real time until window.__vt is set, then time only
 * moves when the caller advances it (see stepper), so a frame's label is its true effect time.
 */
export async function open(s, opt, t, { dice = opt.dice || ALL_DICE, spin = false, w, h, virtualClock = false } = {}) {
  const [W, H] = size(opt.size, '1100x520');
  const ctx = await s.browser.newContext({ viewport: { width: w || W, height: h || H }, deviceScaleFactor: +(opt.scale || 2), acceptDownloads: true });
  const page = await ctx.newPage();
  if (virtualClock) await page.addInitScript(() => {
    const real = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window);
    window.__vt = null;
    performance.now = () => (window.__vt == null ? real() : window.__vt);
    window.requestAnimationFrame = (cb) => raf((t) => { if (window.__vt == null) cb(t); });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/GL Driver|favicon|404/.test(m.text())) errors.push(m.text()); });
  await page.goto(previewUrl(s.base, {
    themeUrl: t && '/@abs' + t.file, pack: opt.pack && '/@abs' + path.resolve(opt.pack), dice, ui: opt.ui ? '1' : '0', spin: spin ? null : '0',
    glow: opt.glow, show: opt.show, transparent: opt.transparent && '1',
  }));
  await ready(page, errors);
  await page.evaluate(({ transparent, bg, noshadow, topdown }) => {
    const s = window.diceScene;
    if (transparent) for (let e = s.renderer.domElement; e; e = e.parentElement) e.style.background = 'transparent';
    if (bg) s.setBackground(bg);
    if (noshadow) s.floorMat.opacity = 0;
    if (topdown) { s.camera.position.set(0, 26, 0.01); s.controls.target.set(0, 0, 0); s.controls.update(); }
    s.invalidate();
  }, { transparent: !!opt.transparent, bg: opt.bg, noshadow: !!opt.noshadow, topdown: !!opt.topdown });
  if (opt.try) await page.evaluate((js) => new Function('scene', 'THREE', js)(window.diceScene, window.THREE), opt.try);
  if (opt.closeup) await page.evaluate((k) => { const s = window.diceScene; s.camera.position.multiplyScalar(+k); s.controls.update(); s.invalidate(); }, opt.closeup);
  await page.waitForTimeout(400);
  return { ctx, page, errors };
}

/** Stepped clock for a page opened with virtualClock: freeze() stops time, advance(ms) runs the app's tick in fixed steps. */
function stepper(page, step) {
  return {
    freeze: () => page.evaluate(() => { window.__vt = performance.now(); }),
    advance: (ms) => page.evaluate(([ms, step]) => { const s = window.diceScene; for (let t = 0; t < ms - 1e-6; t += step) { window.__vt += step; s._tick(); } }, [ms, step]),
  };
}

/** Lay labelled images out in a grid and screenshot it. */
async function contact(s, opt, cells, cols, file, title) {
  const ctx = await s.browser.newContext({ deviceScaleFactor: 1, viewport: { width: 200, height: 100 } }); // fullPage grows to fit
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

async function withSession(fn, gpu = false) {
  const s = await session({ gpu });
  try { return await fn(s); } finally { await s.close(); }
}

export async function render({ pos, opt, log }) {
  if (opt.pack && !fs.existsSync(opt.pack)) usage(`no file ${opt.pack}`, '--pack takes a Dice So Nice module .zip (see `forge export`)');
  const t = opt.pack ? null : theme(pos[0]);
  if (opt.at != null && !opt.effect && !opt.roll) usage('--at needs --effect or --roll');
  return withSession(async (s) => {
    const { ctx, page, errors } = await open(s, opt, t, { virtualClock: !!opt.effect });
    const result = { file: null, theme: t?.id ?? path.basename(opt.pack, '.zip') };
    if (opt.roll) {
      // a real roll with physics (wall clock): screenshot --at ms into it, or once the dice settle
      await page.evaluate(() => window.diceScene.roll());
      if (opt.at != null) await page.waitForTimeout(+opt.at);
      else {
        await page.waitForFunction(() => !window.diceScene.rolling, null, { timeout: 20000 });
        result.results = await page.evaluate(() => window.diceScene.results());
        await page.waitForTimeout(300);
      }
    }
    if (opt.effect) {
      const clock = stepper(page, 33);
      await clock.freeze(); await clock.advance(100);
      if (!(await page.evaluate((k) => window.diceScene.previewEffect(k), opt.effect))) usage(`${result.theme} has no ${opt.effect} effect`);
      // A packed result starts after Dice So Nice's wall-clock delay. Measure --at from playback.
      if (opt.pack) await page.evaluate(() => window.diceScene.lastSFX);
      await clock.advance(+(opt.at ?? 900));
    }
    result.file = outFile(opt, result.theme + (opt.effect ? `-${opt.effect}-${opt.at ?? 900}` : ''), '.png');
    await page.screenshot({ path: result.file, omitBackground: !!opt.transparent });
    result.pageErrors = [...new Set(errors)];
    reportErrors(errors); await ctx.close();
    log(result.file + (result.results ? `\nresults ${JSON.stringify(result.results)}` : ''));
    return result;
  });
}

export async function sheet({ pos, opt, log }) {
  if (!pos.length) usage('missing <theme>', 'forge sheet <theme> [<theme> …]');
  const themes = pos.map(theme);
  const [W] = size(opt.size, '1100x520');
  return withSession(async (s) => {
    const cells = [], pageErrors = {};
    for (const t of themes) {
      const { ctx, page, errors } = await open(s, opt, t);
      cells.push({ png: await page.screenshot({ omitBackground: !!opt.transparent }), w: W, label: `${t.json.name || t.id} · ${t.id}` });
      if (errors.length) pageErrors[t.id] = [...new Set(errors)];
      reportErrors(errors); await ctx.close();
    }
    const file = outFile(opt, `sheet-${themes.length}`, '.png');
    await contact(s, opt, cells, Math.max(1, +(opt.cols || 1)), file);
    log(file);
    return { file, themes: themes.map((t) => t.id), pageErrors };
  });
}

export async function film({ pos, opt, log }) {
  const t = theme(pos[0]);
  const kind = opt.effect || 'crit';
  const times = String(opt.times || (kind === 'idle' ? '500,2000,4000,6000,8000,10000' : '250,600,1000,1500,2200,3000')).split(',').map(Number);
  opt.closeup ??= 0.6; // effects read better close
  const real = !!opt.realtime; // --realtime: wall-clock frames (labels drift on the slow software renderer)
  const [W, H] = opt.size ? size(opt.size) : [640, 460];
  return withSession(async (s) => {
    const { ctx, page, errors } = await open(s, opt, t, { dice: opt.dice || 'd20', w: W, h: H, spin: kind === 'idle', virtualClock: !real });
    const clock = stepper(page, +(opt.step || 33));
    if (!real) { await clock.freeze(); await clock.advance(100); }
    const start0 = Date.now();
    if (kind === 'idle') await page.evaluate(() => { const s = window.diceScene; s.spin = false; s.scene.traverse((o) => o.userData.restart?.()); });
    else if (!(await page.evaluate((k) => window.diceScene.previewEffect(k), kind))) usage(`${t.id} has no ${kind} effect`, 'effects are crit and fumble (see the theme\'s "effects"), or idle for the dice\'s own animation');
    const cells = [], frames = [];
    let at0 = 0;
    for (const ms of times) {
      if (real) await page.waitForTimeout(Math.max(0, ms - (Date.now() - start0)));
      else { await clock.advance(ms - at0); at0 = ms; }
      const at = real ? Date.now() - start0 : ms;
      frames.push({ ms, at });
      cells.push({ png: await page.screenshot({ omitBackground: !!opt.transparent }), w: W, label: `${ms} ms${at - ms > 150 ? ` (taken at ${at})` : ''}` });
    }
    reportErrors(errors); await ctx.close();
    const file = outFile(opt, `${t.id}-${kind}`, '.png');
    await contact(s, opt, cells, Math.min(3, cells.length), file, `${t.json.name || t.id} · ${kind}`);
    log(file);
    return { file, theme: t.id, effect: kind, frames, pageErrors: [...new Set(errors)] };
  });
}

/**
 * An animated WebP (loops, alpha with --transparent, shows inline on GitHub): the dice turning, or an effect.
 * Several themes are filmed on the same clock and tiled into one clip (--cols per row, --captions under each tile),
 * so a row of sets plays in sync and the page loads one image instead of a dozen.
 */
export async function clip({ pos, opt, log }) {
  const ts = pos.map(theme);
  const kind = opt.effect || 'idle';
  // --still: one frame, taken --duration in (default 1.5 s, once the set's own animation is going)
  const still = !!opt.still;
  const fps = +(opt.fps || 20), ms = +(opt.duration || (still ? 1500 : kind === 'idle' ? 6000 : 4000)), n = still ? 1 : Math.round((ms / 1000) * fps);
  const avif = !still && /\.avif$/i.test(opt.out || '');
  if (avif && opt.transparent) usage('--transparent clips need a .webp --out: the AVIF output has no alpha');
  const [w, h] = size(opt.size, '360x360');
  const scale = +(opt.scale || 2);
  // supersampled: drawn at twice the output resolution and averaged down, which anti-aliases edges and smooths the
  // live renderer's noisy soft shadows (grain looks rough in a still frame, and noise is what compresses worst)
  const ss = +(opt.supersample ?? 2);
  opt.closeup ??= 0.5;
  const cols = Math.min(+(opt.cols || ts.length), ts.length), rows = Math.ceil(ts.length / cols);
  const gap = ts.length > 1 ? +(opt.gap ?? 8) : 0, capH = opt.captions ? 24 : 0;
  const W = cols * w + (cols - 1) * gap, H = rows * (h + capH) + (rows - 1) * gap;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-clip-'));
  try {
    return await withSession(async (s) => {
      const errors = [];
      for (const [k, t] of ts.entries()) { // each theme's supersampled frames, on disk (a grid of crits is gigabytes in memory)
        const { ctx, page, errors: errs } = await open(s, { ...opt, scale: scale * ss }, t, { dice: opt.dice || 'd20', w, h, virtualClock: true });
        const clock = stepper(page, 1000 / fps / Math.ceil(1000 / fps / 33)); // ticks of at most 33 ms, a whole number per frame
        await clock.freeze();
        await page.evaluate(() => { window.diceScene.spin = false; });
        await clock.advance(200);
        if (kind === 'idle') await page.evaluate(() => window.diceScene.scene.traverse((o) => o.userData.restart?.()));
        else if (!(await page.evaluate((k) => window.diceScene.previewEffect(k), kind))) usage(`${t.id} has no ${kind} effect`);
        // idle clips turn the dice once round (--turn 0 to hold still), so the loop closes
        const turn = still ? 0 : +(opt.turn ?? (kind === 'idle' ? 1 : 0));
        for (let i = 0; i < n; i++) {
          if (turn) await page.evaluate((a) => { const s = window.diceScene; for (const d of s.dice) d.root.rotateOnWorldAxis(new d.root.position.constructor(0, 1, 0), a); s.dirty = true; }, (turn * Math.PI * 2) / n);
          await clock.advance(still ? ms : 1000 / fps);
          fs.writeFileSync(path.join(tmp, `${k}-${i}.png`), await page.screenshot({ omitBackground: !!opt.transparent }));
        }
        reportErrors(errs); errors.push(...errs); await ctx.close();
      }
      const one = ts.length === 1;
      const frames = one ? Array.from({ length: n }, (_, i) => fs.readFileSync(path.join(tmp, `0-${i}.png`)))
        : await tileFrames(s, tmp, n, ts.map((t) => (t.json.name || t.id).replace(/\s+—\s+/, ' · ')), { w, h, scale, cols, gap, capH });
      const file = outFile(opt, one ? `${ts[0].id}-${kind}` : `clips-${kind}`, '.webp');
      const enc = { w: W * scale, h: H * scale, frameMs: Math.round(1000 / fps), quality: +(opt.quality || 0.85), alpha: +(opt['alpha-quality'] || 0.8) };
      if (avif) avifClip(frames, file, { ...enc, fps, crf: +(opt.crf || 30) });
      else {
        const stills = cwebpFrames(frames, enc) || await chromiumFrames(s, frames, enc);
        fs.writeFileSync(file, still ? stills[0] : muxWebp(stills, enc));
      }
      const bytes = fs.statSync(file).size;
      log(`${file}  (${n} frames, ${W * scale}×${H * scale}, ${(bytes / 1024).toFixed(0)} KB)`);
      return { file, themes: ts.map((t) => t.id), effect: kind, frames: n, bytes, pageErrors: [...new Set(errors)] };
    });
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/**
 * Tiles the themes' supersampled frames into one PNG per frame at the output size: each tile downscaled (high-quality
 * smoothing), its caption underneath in GitHub's muted grey, which reads on both its light and dark pages.
 */
async function tileFrames(s, dir, n, captions, { w, h, scale, cols, gap, capH }) {
  const ctx = await s.browser.newContext();
  const page = await ctx.newPage();
  const frames = [];
  for (let i = 0; i < n; i++) {
    const srcs = captions.map((_, k) => 'data:image/png;base64,' + fs.readFileSync(path.join(dir, `${k}-${i}.png`)).toString('base64'));
    const b64 = await page.evaluate(async ({ srcs, captions, w, h, scale, cols, gap, capH }) => {
      const rows = Math.ceil(srcs.length / cols), W = cols * w + (cols - 1) * gap, H = rows * (h + capH) + (rows - 1) * gap;
      const c = new OffscreenCanvas(W * scale, H * scale), g = c.getContext('2d');
      g.scale(scale, scale);
      for (const [k, src] of srcs.entries()) {
        const x = (k % cols) * (w + gap), y = Math.floor(k / cols) * (h + capH + gap);
        const bmp = await createImageBitmap(await (await fetch(src)).blob(), { resizeWidth: w * scale, resizeHeight: h * scale, resizeQuality: 'high' });
        g.drawImage(bmp, x, y, w, h);
        if (capH) {
          g.font = '12px -apple-system, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif';
          g.fillStyle = '#8b949e'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(captions[k], x + w / 2, y + h + capH / 2);
        }
      }
      const buf = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
      let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    }, { srcs, captions, w, h, scale, cols, gap, capH });
    frames.push(Buffer.from(b64, 'base64'));
  }
  await ctx.close();
  return frames;
}

/**
 * Supersampled PNG frames -> WebP stills at the output size, with libwebp's cwebp when it's installed (`brew install
 * webp`, `apt install webp`): its averaging downscale, the slowest and best compression (-m 6), sharp RGB→YUV (no
 * colour bleed on numerals), auto deblocking strength, and a lossy alpha plane (-alpha_q), which otherwise costs more
 * than the colour on dice with soft shadows. Returns null when cwebp isn't there.
 */
function cwebpFrames(pngs, { w, h, quality, alpha }) {
  let dir;
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-clip-'));
    const args = ['-quiet', '-q', String(Math.round(quality * 100)), '-alpha_q', String(Math.round(alpha * 100)), '-m', '6', '-sharp_yuv', '-af', '-resize', String(w), String(h)];
    return pngs.map((png, i) => {
      const src = path.join(dir, `${i}.png`), out = path.join(dir, `${i}.webp`);
      fs.writeFileSync(src, png);
      execFileSync('cwebp', [...args, src, '-o', out], { stdio: 'ignore' });
      return fs.readFileSync(out);
    });
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return null; // no cwebp: Chromium encodes the frames instead
  } finally { if (dir) fs.rmSync(dir, { recursive: true, force: true }); }
}

/**
 * Frames -> an animated AVIF with ffmpeg's SVT-AV1 (brew install ffmpeg). AV1 codes each frame against its
 * neighbours, so it is several times smaller than the WebP (every WebP frame is a full picture): the README's crits
 * are 1.4 MB at CRF 30 against 7.9 MB, with no visible difference. Opaque only (SVT-AV1 has no alpha).
 */
function avifClip(pngs, file, { w, h, fps, crf }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-avif-'));
  try {
    pngs.forEach((png, i) => fs.writeFileSync(path.join(dir, `${String(i).padStart(4, '0')}.png`), png));
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(fps), '-i', path.join(dir, '%04d.png'),
      '-vf', `scale=${w}:${h}:flags=area`, '-c:v', 'libsvtav1', '-crf', String(crf), '-preset', '4', '-pix_fmt', 'yuv420p', '-f', 'avif', '-loop', '0', file], { stdio: ['ignore', 'ignore', 'inherit'] });
  } catch (e) {
    if (e.code === 'ENOENT') usage('.avif clips need ffmpeg with libsvtav1 (brew install ffmpeg)');
    throw e;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** Fallback: Chromium downscales (high-quality smoothing) and encodes each frame (lossy colour, lossless alpha). */
async function chromiumFrames(s, pngs, { w, h, quality }) {
  const ctx = await s.browser.newContext();
  const page = await ctx.newPage();
  const stills = [];
  for (const png of pngs) {
    const b64 = await page.evaluate(async ([src, q, w, h]) => {
      const bmp = await createImageBitmap(await (await fetch(src)).blob(), { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
      const c = new OffscreenCanvas(w, h); c.getContext('2d').drawImage(bmp, 0, 0);
      const buf = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: q })).arrayBuffer());
      let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return btoa(s);
    }, ['data:image/png;base64,' + png.toString('base64'), quality, w, h]);
    stills.push(Buffer.from(b64, 'base64'));
  }
  await ctx.close();
  return stills;
}

/**
 * WebP stills -> one looping animated WebP:
 * RIFF WEBP = VP8X (animation, alpha) + ANIM (loop forever) + one ANMF per frame wrapping that frame's ALPH + VP8.
 */
function muxWebp(stills, { w, h, frameMs }) {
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

/** The share card (docs/og-image.png, 1200×630): one d20 per theme, 20 face up, feathered next to the title. */
const OG_ROWS = [['fenwick-dunamancy', 'legoless-night-veil'], ['yashid-illumination', 'fenwick-firebrand', 'marxim-oath'], ['elandar-wind', 'baptiste-gryphons-gold']];
export async function og({ opt, log }) {
  const file = opt.out ? path.resolve(opt.out) : path.join(docs, 'og-image.png');
  return withSession(async (s) => {
    const SIZE = 420, BG = '#2a2140'; // each die is rendered alone, on the card's own backdrop colour, and feathered into it
    const dice = {};
    for (const id of OG_ROWS.flat()) {
      const page = await s.browser.newPage({ viewport: { width: SIZE, height: SIZE } });
      await page.goto(`${s.base}/index.html?theme=${id}&dice=d20&show=20&spin=0&ui=0`);
      await ready(page, []);
      await page.evaluate((bg) => { const s = window.diceScene; s.setBackground(bg); s.camera.position.multiplyScalar(0.47); s.controls?.update?.(); s.invalidate?.(); }, BG);
      await page.waitForTimeout(700);
      dice[id] = await page.evaluate(() => window.diceScene.renderer.domElement.toDataURL('image/png'));
      await page.close();
    }
    const D = 300, STEP = 190, X0 = 620, W = 560, Y0 = -22; // images overlap: only the die in the middle of each is opaque
    let imgs = '';
    OG_ROWS.forEach((row, r) => {
      const x0 = X0 + (W - row.length * STEP) / 2 - (D - STEP) / 2;
      row.forEach((id, i) => { imgs += `<img src="${dice[id]}" style="left:${x0 + i * STEP}px;top:${Y0 + r * (STEP + 6)}px">`; });
    });
    const page = await s.browser.newPage({ viewport: { width: 1200, height: 630 } });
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
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await page.screenshot({ path: file });
    log(file);
    return { file };
  });
}
