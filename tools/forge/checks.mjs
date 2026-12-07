// Verification commands: check (one theme, deep), perf (frame time on the real GPU), test (every theme round-trip).
import fs from 'node:fs';
import path from 'node:path';
import { ALL_DICE, collectErrors, docs, exportModule, previewUrl, readIndex, ready, reportErrors, root, session, theme, usage } from './lib.mjs';
import { open } from './views.mjs';

/** Run async jobs at most `n` at a time. */
export function limiter(n) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= n || !queue.length) return;
    active++;
    const [fn, ok, ko] = queue.shift();
    fn().then(ok, ko).finally(() => { active--; next(); });
  };
  return (fn) => new Promise((ok, ko) => { queue.push([fn, ok, ko]); next(); });
}

/** The sculpt kinds the renderer knows, read from sculpt.js's BUILDERS and matter.js's MATTER (no list to keep in sync). */
export function sculptKinds() {
  const names = (file, re) => (fs.readFileSync(path.join(docs, 'js', file), 'utf8').match(re)?.[1] || '').split(',').map((s) => s.trim()).filter((s) => /^\w+$/.test(s));
  return new Set([...names('sculpt.js', /const BUILDERS = \{([^}]*)\}/), ...names('matter.js', /export const MATTER = \{([^}]*)\}/)]);
}

/** Static checks: required fields, files that exist, numeral contrast, known sculpt kinds. */
export function validate(t) {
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
  for (const s of j.sculpt || []) if (!kinds.has(s.kind)) p.push(`unknown sculpt kind "${s.kind}" (known: ${[...kinds].join(', ')}; new ones: forge kind <name>)`);
  return p;
}

// ---------- Foundry parity ----------
/**
 * Compare a theme's dice as Dice Forge draws them with the same dice built from the exported module by the stand-in
 * Dice So Nice factory (docs/js/dsn/factory.js: world-size geometry, Dice So Nice's base material, the module's own
 * processMaterial callbacks and DiceFactory.create wrapper). Both reports come from DiceScene.materialReport(), in
 * size-independent terms (glass depth in die radii), so a unit or conversion slip in the exporter shows up here.
 * Returns a list of problems.
 */
export function compareParity(preview, pack) {
  const problems = [];
  const near = (a, b, rel) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= Math.max(0.02, rel * Math.max(Math.abs(a), Math.abs(b))));
  const KEYS = { roughness: 0.05, metalness: 0.05, clearcoat: 0.05, clearcoatRoughness: 0.05, sheen: 0.05, iridescence: 0.05, transmission: 0.02, ior: 0.02, thicknessInRadii: 0.1, attenuationInRadii: 0.1, transmissionMap: 0, sculpted: 0, numeralAlpha: 0.1, bodyAlpha: 0.1 };
  for (const [type, p] of Object.entries(pack || {})) {
    const f = preview?.[type];
    if (!f) continue;
    if (p.built !== 'dice-so-nice factory') { problems.push(`${type}: the module's dice were not built by the Dice So Nice factory (${p.built})`); continue; }
    for (const [k, rel] of Object.entries(KEYS)) if (!near(f[k], p[k], rel)) problems.push(`Foundry parity, ${type} ${k}: Dice Forge ${f[k]}, in Dice So Nice ${p[k]}`);
  }
  return problems;
}

/** Wait for a few real frames (a fixed delay isn't enough when many pages share the software renderer). */
export const frames = (page, n = 3) => page.evaluate((n) => new Promise((done) => { let k = 0; const f = () => (++k >= n ? done() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

/**
 * Only the die body takes clicks. Casts rays like Dice So Nice's own picker (a default three.js Raycaster, recursive
 * through the die's children) on rings 1.5 to 8 die radii around each die on screen: any hit means a decoration
 * makes the die grabbable from empty table (Starlit's star field did, from anywhere, in Foundry).
 */
export async function clickReach(page) {
  return page.evaluate(() => {
    const ds = window.diceScene, cam = ds.camera, problems = [];
    for (const d of ds.dice) {
      const m = d.mesh, V = m.position.constructor;
      m.updateMatrixWorld(true);
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const ws = m.getWorldScale(new V()), R = m.geometry.boundingSphere.radius * Math.max(ws.x, ws.y, ws.z);
      const centre = m.localToWorld(m.geometry.boundingSphere.center.clone());
      const c = centre.clone().project(cam), e = centre.clone().addScaledVector(new V().setFromMatrixColumn(cam.matrixWorld, 0).normalize(), R).project(cam);
      const rx = Math.abs(e.x - c.x), ry = rx * cam.aspect;   // the die's radius on screen, in NDC
      const rc = new ds.raycaster.constructor();               // default params, like Dice So Nice's
      for (const ring of [1.5, 2, 3, 5, 8]) for (let a = 0; a < 24; a++) {
        const x = c.x + Math.cos((a / 24) * 2 * Math.PI) * rx * ring, y = c.y + Math.sin((a / 24) * 2 * Math.PI) * ry * ring;
        if (Math.abs(x) > 1 || Math.abs(y) > 1) continue;
        rc.setFromCamera({ x, y }, cam);
        const hit = rc.intersectObject(m, true)[0];
        if (hit) { problems.push(`${d.type || m.name || 'die'}: a click ${ring} die radii away grabs it (hits ${hit.object.type} ${hit.object.userData.piece || hit.object.name || ''})`.trim()); break; }
      }
    }
    return [...new Set(problems)];
  });
}

// ---------- check ----------
/** Validate, export through the real exporter, load the module back like Dice So Nice would, play the effects. */
async function checkOne(s, opt, t) {
  const problems = validate(t);
  const { ctx, page, errors } = await open(s, { ...opt, transparent: false, closeup: null }, t, { dice: 'd20,d6' });
  // a theme with an emissive glow must run the glow pass (its numerals render flat without it)
  const glowOff = (where) => `glow pass not running ${where} although the theme has "emissive"`;
  if (t.json.emissive && !(await page.evaluate(() => window.diceScene.glowPass))) problems.push(glowOff('in the previewer'));
  const preview = await page.evaluate(() => window.diceScene.materialReport());
  const { zip } = await exportModule(page);
  await ctx.close();
  const zfile = path.resolve(opt.dir || 'forge-out', `${t.id}-check.zip`);
  fs.mkdirSync(path.dirname(zfile), { recursive: true });
  fs.writeFileSync(zfile, zip);
  const c2 = await s.browser.newContext({ viewport: { width: 700, height: 460 } });
  const p2 = await c2.newPage();
  const errs2 = collectErrors(p2, /GL Driver|favicon|404/);
  await p2.goto(previewUrl(s.base, { ui: '0', spin: '0', dice: 'd20,d6', pack: '/@abs' + zfile }));
  await ready(p2, errs2);
  await frames(p2); // the module converts glass depth when a die is first drawn
  const pack = await p2.evaluate((c) => window.diceScene.materialReport(c), { foreground: t.json.foreground, background: t.json.background });
  problems.push(...compareParity(preview, pack));
  const sfx = await p2.evaluate(() => Object.keys(window.diceScene.sfx));
  if (t.json.emissive && !(await p2.evaluate(() => window.diceScene.glowPass))) problems.push(glowOff('for the exported module'));
  for (const k of ['crit', 'fumble']) if (await p2.evaluate((x) => window.diceScene.previewEffect(x), k)) { await p2.evaluate(() => window.diceScene.lastSFX); await p2.waitForTimeout(1200); }
  problems.push(...(await clickReach(p2)));
  await c2.close();
  const fx = Object.keys(t.json.effects || {});
  if (fx.length && sfx.length < fx.length) problems.push(`only ${sfx.length} of ${fx.length} effects registered in Dice So Nice`);
  for (const e of [...new Set([...errors, ...errs2])]) problems.push('page error: ' + e);
  return { id: t.id, ok: !problems.length, problems, effects: sfx, zip: zfile };
}

export async function check({ pos, opt, log }) {
  if (!pos.length) usage('missing <theme>', 'forge check <theme> [<theme> …]');
  const themes = pos.map(theme);
  const s = await session({ gpu: process.platform === 'darwin' }); // no screenshots here, so the real GPU is fine and much faster
  try {
    const limit = limiter(Math.max(1, +(opt.jobs || 4)));
    const results = await Promise.all(themes.map((t) => limit(async () => {
      const r = await checkOne(s, opt, t).catch((e) => ({ id: t.id, ok: false, problems: [...validate(t), e.message.split('\n')[0]], effects: [] }));
      log(r.ok ? `✓ ${r.id}: valid, exports, loads back as a Dice So Nice module, effects play (${r.effects.join(', ') || 'none'})` : `✗ ${r.id}\n  - ${r.problems.join('\n  - ')}`);
      return r;
    })));
    const ok = results.every((r) => r.ok);
    return { ok, exitCode: ok ? 0 : 1, themes: results };
  } finally { await s.close(); }
}

// ---------- perf ----------
export async function perf({ pos, opt, log }) {
  if (!pos.length) usage('missing <theme>', 'forge perf <theme> [<theme> …] [--profile] [--size 1440x900] [--budget 16.7]');
  const themes = pos.map(theme);
  const budget = +(opt.budget || 16.7);
  const [pw_, ph_] = String(opt.size || '1440x900').split('x').map(Number);
  const s = await session({ gpu: true });
  const out = { ok: true, budget, gpu: null, px: null, themes: [] };
  try {
    for (const t of themes) {
      // a laptop-sized window at retina density, a full set of dice, animated (what players see)
      const ctx = await s.browser.newContext({ viewport: { width: pw_, height: ph_ }, deviceScaleFactor: +(opt.scale || 2) });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(previewUrl(s.base, { themeUrl: '/@abs' + t.file, dice: opt.dice || ALL_DICE, ui: '0', glow: opt.glow }));
      await ready(page, errors);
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
      out.ok &&= ok;
      out.gpu ??= r.gpu; out.px ??= r.px;
      out.themes.push({ id: t.id, ok, idle: r.idle, crit: r.crit ?? null, worstP95: worst, pieces: r.pieces, pageErrors: [...new Set(errors)] });
      log(`${ok ? '✓' : '✗'} ${t.id.padEnd(22)} idle ${r.idle.med.toFixed(1)} ms (p95 ${r.idle.p95.toFixed(1)}, ~${fps(r.idle.p95)} fps)` +
        (r.crit ? `   crit ${r.crit.med.toFixed(1)} ms (p95 ${r.crit.p95.toFixed(1)}, ~${fps(r.crit.p95)} fps)` : '') + `   budget ${budget} ms`);
      if (r.pieces) for (const [k, v] of Object.entries(r.pieces).sort((a, b) => b[1] - a[1])) log(`    ${v.toFixed(1).padStart(5)} ms  ${k}`);
      reportErrors(errors); await ctx.close();
      if (t === themes[0]) log(`    (${r.gpu}, ${r.px.join('x')} px)`);
    }
  } finally { await s.close(); }
  return { ...out, exitCode: out.ok ? 0 : 1 };
}

// ---------- test: the round-trip ----------
export const FIXTURE = path.join(root, 'tools/test-packs/dsn-test-pack.zip');

/**
 * A round-trip session: export a theme through the previewer's own Export button, load the zip back through the
 * Dice So Nice compatibility layer, play its crit and fumble (screenshots of each), fail on any page error.
 * Pages run `jobs` at a time in one browser (most of each one is waiting for effects to play out). This looks for
 * errors, not pixels, so it uses the real GPU where there is one (macOS); swiftshader forces the software renderer.
 */
export async function roundtrip({ jobs = 6, swiftshader = false, outDir = path.join(root, 'tools/test-packs/out') } = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  const s = await session({ gpu: process.platform === 'darwin' && !swiftshader });
  const limit = limiter(Math.max(1, jobs));
  const newPage = async () => {
    const ctx = await s.browser.newContext({ viewport: { width: 700, height: 460 }, acceptDownloads: true });
    const p = await ctx.newPage();
    return { ctx, p, errors: collectErrors(p, /GL Driver|favicon/) };
  };
  async function pack(label, zip, expectFx, colors) {
    const { ctx, p, errors } = await newPage();
    try {
      await p.goto(previewUrl(s.base, { ui: '0', spin: '0', dice: 'd20,d12,d6', pack: '/@abs' + zip }));
      await ready(p, errors, 60000);
      await frames(p); // the module converts glass depth when a die is first drawn
      const info = await p.evaluate((c) => ({ theme: window.diceScene.theme.name, effects: Object.keys(window.diceScene.sfx), status: document.querySelector('#status').textContent, report: window.diceScene.materialReport(c) }), colors);
      const screenshots = [];
      for (const kind of ['crit', 'fumble']) {
        if (!(await p.evaluate((k) => window.diceScene.previewEffect(k), kind))) continue;
        await p.evaluate(() => window.diceScene.lastSFX); // Dice So Nice starts effects 100–850 ms after the result
        await p.waitForTimeout(kind === 'crit' ? 700 : 600);
        const f = path.join(outDir, `${label}-${kind}.png`);
        await p.screenshot({ path: f });
        screenshots.push(f);
        await p.waitForTimeout(2600);
      }
      if (expectFx && !info.effects.length) errors.push('no effects registered in Dice So Nice');
      errors.push(...(await clickReach(p)));
      return { ...info, errors, screenshots };
    } finally { await ctx.close(); }
  }
  const result = (label, r) => ({ label, ok: !r.errors.length, theme: r.theme ?? null, effects: r.effects ?? [], errors: [...new Set(r.errors)].slice(0, 5), screenshots: r.screenshots ?? [] });
  const guard = (label, fn) => limit(fn).catch((e) => result(label, { errors: [e.message.split('\n')[0]] }));
  return {
    outDir,
    fixture: () => guard('fixture', async () => result('fixture', await pack('fixture', FIXTURE, true))),
    theme: (id) => guard(id, async () => {
      const { ctx, p, errors } = await newPage();
      const zip = path.join(outDir, `${id}.zip`);
      let hasFx, preview, colors;
      try {
        await p.goto(previewUrl(s.base, { theme: id, spin: '0' }));
        await ready(p, errors, 60000);
        preview = await p.evaluate(() => window.diceScene.materialReport());
        colors = await p.evaluate(() => (({ foreground, background }) => ({ foreground, background }))(window.diceScene.theme));
        await p.click('#install summary'); // the button lives in the closed "Install in Foundry" disclosure
        const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#btn-export')]);
        await dl.saveAs(zip);
        hasFx = await p.evaluate(() => !!(window.diceScene.theme.effects?.crit || window.diceScene.theme.effects?.fumble));
      } finally { await ctx.close(); }
      const r = await pack(id, zip, hasFx, colors);
      return result(id, { ...r, errors: [...errors.map((e) => 'export: ' + e), ...r.errors, ...compareParity(preview, r.report)] });
    }),
    close: s.close,
  };
}

/** Effects draw inside a scaled group, so three.js world positions are not effect positions: effect code must use
 * SetPieces.local() instead of getWorldPosition / localToWorld (this put sparks in the wrong place once). */
export function lintEffectSpace() {
  // fx3d.js and the set-piece classes split out of it (`export class Fx…`); the per-set fx-<kind>.js objects feed
  // world positions to their shaders on purpose
  const js = path.join(docs, 'js');
  const files = fs.readdirSync(js).filter((f) => f === 'fx3d.js' || (/^fx-.+\.js$/.test(f) && /^export class Fx/m.test(fs.readFileSync(path.join(js, f), 'utf8'))));
  const bad = files.flatMap((f) => fs.readFileSync(path.join(js, f), 'utf8').split('\n').map((l, i) => [f, i + 1, l]))
    .filter(([, , l]) => /\.(getWorldPosition|localToWorld|getWorldQuaternion)\(/.test(l) && !l.trim().startsWith('*') && !l.trim().startsWith('//'));
  return { label: 'effect coordinate space', ok: !bad.length, theme: null, effects: [], errors: bad.map(([f, n]) => `${f}:${n} uses a world position; use this.local(object, point)`), screenshots: [] };
}

/** Every fx-<kind>.js is mixed into SetPieces.prototype (fx3d.js), so two effect methods with the same
 * name silently replace each other: Firebrand's `_dud` once played its paper rocket on Midnight Glass's nat 1s.
 * Name effect methods (and their helpers) after their kind. */
export function lintEffectNames() {
  const files = fs.readdirSync(path.join(docs, 'js')).filter((f) => f === 'fx3d.js' || /^fx-.+\.js$/.test(f));
  const seen = new Map();
  for (const f of files) {
    fs.readFileSync(path.join(docs, 'js', f), 'utf8').split('\n').forEach((l, i) => {
      const m = l.match(/^ {2}(?:async )?(_[A-Za-z0-9_]+)\s*\(/);
      if (m) (seen.get(m[1]) || seen.set(m[1], []).get(m[1])).push(`${f}:${i + 1}`);
    });
  }
  const dupes = [...seen].filter(([, at]) => at.length > 1);
  return { label: 'effect method names', ok: !dupes.length, theme: null, effects: [], errors: dupes.map(([n, at]) => `${n} is defined in ${at.join(' and ')}: one replaces the other; prefix it with its kind`), screenshots: [] };
}

/**
 * Favorite dice and dice per roll (docs/js/foundry-favorites.js), in a stand-in Foundry: rules pick the right favorite
 * for dnd5e's message flags (v3 and v4 shapes), the preCreateChatMessage hook writes the look into the message's rolls
 * (what Dice So Nice reads on every client), elemental damage dice keep their element, and swapping replaces the
 * player's Dice So Nice look outright (a merge would keep the old set's per-die tabs).
 */
export async function favoritesLogic() {
  const errors = [];
  const expect = (cond, msg) => { if (!cond) errors.push(msg); };
  const saved = Object.fromEntries(['Hooks', 'game', 'ui', 'foundry', 'CONFIG', 'DiceForge', 'fromUuidSync'].map((k) => [k, globalThis[k]]));
  try {
    const fav = await import(path.join(docs, 'js/foundry-favorites.js') + '?t=' + Date.now());
    // ---- stand-in Foundry
    const hooks = new Map();
    const flags = {};
    const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
    globalThis.Hooks = { on: (n, f) => (hooks.get(n) || hooks.set(n, []).get(n)).push(f), once: (n, f) => globalThis.Hooks.on(n, f) };
    globalThis.foundry = { utils: { deepClone: clone, randomID: () => Math.random().toString(36).slice(2, 10) } };
    globalThis.ui = { notifications: { info() {}, warn() {} } };
    const items = { 'Actor.a.Item.sword': { type: 'weapon', name: 'Longsword +1' }, 'Actor.a.Item.fb': { type: 'spell', name: 'Fireball' } };
    globalThis.fromUuidSync = (u) => items[u] || null;
    globalThis.CONFIG = {};
    globalThis.game = {
      user: {
        id: 'me',
        getFlag: (s, k) => clone(flags[s]?.[k]),
        setFlag: async (s, k, v) => { flags[s] ||= {}; const cur = flags[s][k]; flags[s][k] = cur && typeof cur === 'object' && v && typeof v === 'object' ? { ...cur, ...clone(v) } : clone(v); },
        unsetFlag: async (s, k) => { delete flags[s]?.[k]; },
      },
      settings: { registerMenu() {} },
    };
    const swap = { owner: 'test-dice', names: new Map([['fenwick', 'Fenwick']]), roles: new Set(['fire']) };
    const api = fav.installFavorites(swap);
    const fire = async (name, ...args) => { for (const f of hooks.get(name) || []) await f(...args); };

    // ---- favorites: save, swap (replacing per-die tabs), next
    const lookA = { global: { system: 'fenwick', colorset: 'fenwick' }, d20: { system: 'fenwick', colorset: 'gold' } };
    const lookB = { global: { system: 'standard', colorset: 'custom', background: '#123456' } };
    flags['dice-so-nice'] = { appearance: clone(lookA) };
    await api.save('Fenwick');
    flags['dice-so-nice'].appearance = clone(lookB);
    await api.save('Spells');
    expect(JSON.stringify(api.list()) === '["Fenwick","Spells"]', `favorites saved: ${JSON.stringify(api.list())}`);
    await api.use('fen');
    expect(JSON.stringify(flags['dice-so-nice'].appearance) === JSON.stringify(lookA), 'use("fen") puts Fenwick\'s dice on');
    await api.use('Spells');
    expect(!flags['dice-so-nice'].appearance.d20, 'swapping keeps no per-die tab from the previous favorite');
    await api.next();
    expect(flags['dice-so-nice'].appearance.global.system === 'fenwick', 'next() cycles to the next favorite');
    expect(await fire('chatMessage', null, '/dice spells', {}) === undefined && flags['dice-so-nice'].appearance.global.colorset === 'custom', '/dice <name> swaps');

    // ---- rules
    const data = fav.normalize(flags['dice-so-nice'][fav.FLAG_KEY]);
    const [fen, spells] = data.favorites;
    data.rules = [
      { id: 'r1', when: 'spell', detail: '', favorite: spells.id },
      { id: 'r2', when: 'check', detail: 'dex', favorite: fen.id },
      { id: 'r3', when: 'weapon', detail: 'longsword', favorite: fen.id },
      { id: 'r4', when: 'item', detail: '', favorite: spells.id },
      { id: 'r5', when: 'spell', detail: 'fireball', favorite: fen.id },
    ];
    await game.user.setFlag('dice-so-nice', fav.FLAG_KEY, data);
    const d = (faces, options = {}) => ({ faces, options, results: [{ result: 1 }] });
    const message = (flagsIn, rolls, flavor = '') => {
      const m = { flags: flagsIn, flavor, speaker: {}, rolls, updated: null, updateSource(u) { this.updated = u; } };
      return m;
    };
    const lookOf = (m, i = 0, j = 0) => m.updated && JSON.parse(m.updated.rolls[i]).dice[j].options.appearance;
    const roll = (...dice) => ({ options: {}, dice, toJSON() { return { options: this.options, dice: this.dice }; } });
    const cases = [
      ['dnd5e 3 Dexterity check', { dnd5e: { roll: { type: 'ability', abilityId: 'dex' } } }, 'fenwick'],
      ['dnd5e 4 Dexterity check', { dnd5e: { roll: { type: 'check', ability: 'dex' } } }, 'fenwick'],
      ['Strength check (no rule)', { dnd5e: { roll: { type: 'check', ability: 'str' } } }, null],
      ['any spell (v4 item flag)', { dnd5e: { roll: { type: 'attack' }, item: { type: 'spell', uuid: 'x' } } }, 'standard'],
      ['Fireball wins over any spell', { dnd5e: { roll: { type: 'damage' }, item: { uuid: 'Actor.a.Item.fb' } } }, 'fenwick'],
      ['Longsword (v3 itemId via uuid)', { dnd5e: { roll: { type: 'attack', itemUuid: 'Actor.a.Item.sword' } } }, 'fenwick'],
      ['other item: the "any item" rule', { dnd5e: { roll: { type: 'attack' }, item: { type: 'feat', name: 'Second Wind' } } }, 'standard'],
      ['no flags: weapon named in the label', {}, 'fenwick', 'Longsword - Attack Roll'],
    ];
    for (const [label, f, want, flavor] of cases) {
      const m = message(f, [roll(d(20))], flavor);
      await fire('preCreateChatMessage', m, {}, {}, 'me');
      const got = lookOf(m)?.system ?? null;
      expect(got === want, `${label}: dice ${got ?? 'unchanged'}, wanted ${want ?? 'unchanged'}`);
    }
    // per-die tabs, elemental damage, dice that already have a look, other players' messages
    let m = message({ dnd5e: { roll: { type: 'check', ability: 'dex' } } }, [roll(d(20), d(6))]);
    await fire('preCreateChatMessage', m, {}, {}, 'me');
    expect(lookOf(m, 0, 0)?.colorset === 'gold' && lookOf(m, 0, 1)?.colorset === 'fenwick', 'a d20 takes the favorite\'s d20 tab, other dice its global look');
    m = message({ dnd5e: { roll: { type: 'damage' }, item: { uuid: 'Actor.a.Item.fb' } } }, [roll(d(6, { flavor: 'fire' }), d(6, { flavor: 'cold' }))]);
    await fire('preCreateChatMessage', m, {}, {}, 'me');
    expect(!lookOf(m, 0, 0) && lookOf(m, 0, 1)?.system === 'fenwick', 'fire damage dice keep their element; others take the favorite');
    m = message({ dnd5e: { roll: { type: 'damage' }, item: { uuid: 'Actor.a.Item.fb' } } }, [{ ...roll(d(6)), options: { type: 'fire' } }]);
    await fire('preCreateChatMessage', m, {}, {}, 'me');
    expect(!m.updated, 'a fire damage roll (dnd5e roll.options.type) is left elemental');
    m = message({ dnd5e: { roll: { type: 'check', ability: 'dex' } } }, [roll(d(20, { colorset: 'other' }))]);
    await fire('preCreateChatMessage', m, {}, {}, 'me');
    expect(!m.updated, 'dice another module already dressed are left alone');
    m = message({ dnd5e: { roll: { type: 'check', ability: 'dex' } } }, [roll(d(20))]);
    await fire('preCreateChatMessage', m, {}, {}, 'someone-else');
    expect(!m.updated, "other players' messages are not touched");
    // JSON rolls with nested terms (a pool), as stored in a message's source
    const json = { options: {}, terms: [{ rolls: [{ terms: [{ faces: 8, options: {}, results: [] }] }] }] };
    expect(fav.dressRolls([json], fen) === 1 && json.terms[0].rolls[0].terms[0].options.appearance.system === 'fenwick', 'dice nested in pools are dressed');
    // deleting a favorite drops it from its rules
    const after = fav.normalize({ ...data, favorites: [spells] });
    expect(after.rules.every((r) => r.favorite !== fen.id), 'rules forget a deleted favorite');
  } catch (e) {
    errors.push(e.stack?.split('\n').slice(0, 2).join(' ') || String(e));
  } finally {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
  }
  return { label: 'favorite dice and dice per roll', ok: !errors.length, theme: null, effects: [], errors, screenshots: [] };
}

export async function test({ pos, opt, log }) {
  const index = readIndex();
  const ids = pos.length ? pos : opt.only ? String(opt.only).split(',') : index.map((t) => t.id);
  const unknown = ids.filter((id) => !index.some((t) => t.id === id));
  if (unknown.length) usage(`not registered in docs/themes/index.json: ${unknown.join(', ')}`, 'run `bun forge list` for the ids (test only takes registered themes; `forge check` takes paths)');
  const rt = await roundtrip({ jobs: +(opt.jobs || 6), swiftshader: !!opt.swiftshader, outDir: opt.out && path.resolve(opt.out) });
  let results;
  try {
    const t0 = Date.now();
    results = await Promise.all([rt.fixture(), ...ids.map((id) => rt.theme(id))]);
    results.push(lintEffectSpace(), lintEffectNames(), await favoritesLogic());
    for (const r of results) log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.label.padEnd(30)} theme="${r.theme ?? ''}" effects=[${r.effects.join(', ')}]${r.errors.length ? '\n      errors: ' + r.errors.join(' | ') : ''}`);
    const passed = results.filter((r) => r.ok).length;
    log(`\n${passed}/${results.length} passed in ${((Date.now() - t0) / 1000).toFixed(0)} s. Screenshots in ${path.relative(process.cwd(), rt.outDir) || '.'}/`);
    const ok = passed === results.length;
    return { ok, exitCode: ok ? 0 : 1, passed, total: results.length, outDir: rt.outDir, results };
  } finally { await rt.close(); }
}
