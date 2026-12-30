// The renderer as another web app gets it (docs/js/embed.js, docs/EMBEDDING.md), on a page with nothing of the previewer
// around it: part of `forge test`. Each check runs in the page and returns its problems.
import fs from 'node:fs';
import path from 'node:path';
import { collectErrors, ready, root } from './lib.mjs';
import { embedModules } from './pack.mjs';

const FIRST_LIGHT = 'aodhan/first-light.json'; // Hope and Fear effects, a Fear die look, a crit, a fumble, a web font

const CHECKS = {
  'options come from the caller, not the page': async (page) => page.evaluate(async () => {
    // (the page's URL has ?spin=0&transparent=1, and its window is over 700 px)
    const s = new forge.DiceScene(box), problems = [];
    if (!s.animateSculpt || s.transparent) problems.push('the scene read its options from the page URL');
    if (s.textureSize !== 256) problems.push(`textures sized ${s.textureSize} in a 420 px container`);
    s.dispose();
    const still = new forge.DiceScene(box, { interactive: false, animate: false, transparent: true });
    still.setDice(['d6']);
    if (box.style.background || still.renderer.domElement.style.touchAction === 'none') problems.push('interactive: false took the page\'s touches, or the container was painted');
    if (still.animateSculpt || still.scene.background) problems.push('options ignored');
    still.dispose();
    return problems;
  }),

  'dispose stops everything, twice, and lets go of the renderer': async (page) => {
    const problems = await page.evaluate(async (file) => {
      const problems = [];
      const s = new forge.DiceScene(box);
      s.setDice(['d20', { type: 'd12', group: 1, duality: 'hope' }, { type: 'd12', group: 1, duality: 'fear' }]);
      await s.setTheme(await themeAt(file), themeUrl(file));
      await wait(300);
      s.previewEffect('crit');
      s.roll();
      await wait(300);
      const gl = s.renderer.getContext();
      let ticks = 0;
      const tick = s._tick;
      s._tick = function () { ticks++; return tick.call(this); };
      for (let i = 0; !ticks && i < 100; i++) await wait(100); // (a frame can take a while in software)
      if (!ticks) problems.push('the loop was not running');
      s.dispose();
      s.dispose();
      ticks = 0;
      box.style.width = '300px';
      s.setDice(['d6']); s.roll(); s.roll(null, { values: [1] }); s.pause(); s.resume(); s.snapshot(); s.previewEffect('crit');
      await s.setTheme({ name: 'late' });
      await wait(300);
      if (ticks) problems.push(`${ticks} frames after dispose`);
      if (s.dice.length) problems.push('dice added after dispose');
      if (box.childElementCount) problems.push('the canvas is still in the page');
      if (!gl.isContextLost()) problems.push('the GPU context is still alive');
      window.gone = [new WeakRef(s), new WeakRef(s.renderer)];
      return problems;
    }, FIRST_LIGHT);
    const cdp = await page.context().newCDPSession(page);
    for (let i = 0; i < 5; i++) { await page.waitForTimeout(200); await cdp.send('HeapProfiler.collectGarbage'); }
    if (await page.evaluate(() => gone.some((ref) => ref.deref()))) problems.push('something still holds the disposed scene');
    return problems;
  },

  'dispose while a theme loads or compiles; the last setTheme wins': async (page) => page.evaluate(async (file) => {
    const problems = [], theme = await themeAt(file);
    const start = () => { const s = new forge.DiceScene(box); s.setDice(['d20', 'd6']); return { s, done: s.setTheme(theme, themeUrl(file)) }; };
    const settled = (p) => Promise.race([p.then(() => true, (e) => { problems.push('setTheme threw: ' + e.message); return true; }), wait(20000)]);
    const loading = start();
    loading.s.dispose();
    if (!(await settled(loading.done))) problems.push('setTheme never resolved after a dispose while loading');
    const compiling = start();
    while (!compiling.s.compiling) await wait(1);
    compiling.s.dispose();
    if (!(await settled(compiling.done))) problems.push('setTheme never resolved after a dispose while compiling');
    await wait(100);
    if (!compiling.s.renderer.getContext().isContextLost()) problems.push('the GPU was not freed after compiling');
    const { s, done } = start();
    while (!s.compiling) await wait(1);
    s.setDice(['d12']);
    const last = [s.setTheme({ name: 'second', background: '#aa0000' }), s.setTheme({ name: 'third', background: '#00aa00' })];
    await Promise.all([done, ...last]);
    if (s.theme.name !== 'third') problems.push(`"${s.theme.name}" is showing, not the last theme set`);
    s.dispose();
    return problems;
  }, FIRST_LIGHT),

  'pause freezes a roll, resume finishes it': async (page) => page.evaluate(async () => {
    const problems = [];
    let landed = 0;
    box.style.cssText = 'width:160px;height:120px'; // real time, so quick frames
    const s = new forge.DiceScene(box, { onResults: () => landed++ });
    s.setDice(['d6', 'd20']);
    for (const how of [undefined, { values: [3, 14] }]) {
      landed = 0;
      s.roll(null, how);
      await wait(200);
      s.pause();
      const at = () => JSON.stringify(s.dice.map((d) => d.root.position.toArray())), before = at();
      s.pausedAt -= 10000; // as if paused for longer than the 7 s cut-off
      await wait(200);
      if (at() !== before) problems.push('the dice moved while paused');
      s.resume();
      await wait(50);
      if (landed || !s.rolling) problems.push('the pause counted against the roll');
      for (const t = performance.now(); !landed && performance.now() - t < 60000;) await wait(50);
      if (landed !== 1) problems.push(`${landed} results`);
    }
    if (JSON.stringify(s.results().map((r) => r.value)) !== '[3,14]') problems.push('wrong results after a pause');
    s.dispose();
    return problems;
  }),

  'chosen results: every face of every die type, without a snap': async (page) => page.evaluate(async () => {
    const problems = [], types = ['d4', 'd6', 'd8', 'd10', 'd12', 'd20', 'd100', 'd20'];
    let reported = null;
    const s = new forge.DiceScene(box, { onResults: (r) => { reported = r; } });
    s.setDice(types);
    s.pause(); // the poses are checked one physics step at a time
    const faces =(d) => d.geo.faces.length;
    for (let n = 1; n <= 20; n++) {
      const values = s.dice.map((d, i) => (i === 7 ? null : ((n - 1) % faces(d)) + 1)); // the last d20 is left to chance
      s.roll(null, { values });
      const start = s.dice.map((d) => d.root.quaternion.clone());
      const paths = s.replay.paths;
      paths.forEach((path, i) => {
        if (path[0].q.angleTo(start[i]) > 1e-4) problems.push(`${types[i]}: does not start where the roll does`);
        for (let k = 1; k < path.length; k++) {
          const turn = path[k].q.angleTo(path[k - 1].q), move = path[k].p.distanceTo(path[k - 1].p);
          if (turn > 0.8 || move > 1) { problems.push(`${types[i]}: jumps by ${turn.toFixed(2)} rad, ${move.toFixed(2)} units in one step`); break; }
        }
      });
      reported = null;
      for (let k = 0; s.replay && k < 2000; k++) s._playBack(1 / 60);
      s.dice.forEach((d, i) => {
        // what the drawn mesh shows, read without the renderer's own readTopValue
        d.root.updateMatrixWorld(true);
        const up = (v) => v.clone().transformDirection(d.mesh.matrixWorld).y;
        const top = d.type === 'd4'
          ? d.geo.vertexValues[d.geo.vertices.map(up).reduce((b, y, j, a) => (y > a[b] ? j : b), 0)]
          : d.geo.faces.reduce((b, f) => (up(f.normal) > up(b.normal) ? f : b)).value;
        const want = values[i] ?? top;
        if (top !== want || reported?.[i].value !== want) problems.push(`${d.type}: asked ${want}, shows ${top}, reports ${reported?.[i].value}`);
        // not sunk in the table (it may lie on another die)
        const low = Math.min(...d.geo.vertices.map((v) => v.clone().applyQuaternion(d.root.quaternion).y + d.pos.y));
        if (low < -0.1) problems.push(`${d.type}: ${-low.toFixed(2)} units into the table`);
      });
    }
    // dice that never lie flat (a pile) are read at the 7 s cut-off all the same
    s._topAlignment = () => 0;
    s.roll(null, { values: types.map(() => 2) });
    while (s.replay) s._playBack(1);
    if (reported.some((r) => r.value !== 2)) problems.push(`cocked dice at the cut-off: ${reported.map((r) => r.value)}`);
    delete s._topAlignment;
    for (const bad of [0, 21, 2.5]) {
      let threw = false;
      try { s.roll(null, { values: [null, null, null, null, null, bad] }); } catch { threw = true; }
      if (!threw) problems.push(`a d20 accepted ${bad}`);
    }
    s.dispose();
    return [...new Set(problems)].slice(0, 8);
  }),

  'chosen results play their effects': async (page) => page.evaluate(async (file) => {
    const problems = [], theme = await themeAt(file);
    const s = new forge.DiceScene(box);
    const pair = [{ type: 'd12', group: 1, duality: 'hope' }, { type: 'd12', group: 1, duality: 'fear' }];
    s.setDice(['d20', ...pair, 'd100', 'd10']);
    // d% too: a crit on the 00, a fumble on the 10 (its values are 1–10)
    const { crit, fumble } = theme.effects, dice = ['d20', 'd100'];
    await s.setTheme({ ...theme, effects: { ...theme.effects, crit: { ...crit, dice }, fumble: { ...fumble, dice } } }, themeUrl(file));
    s.pause();
    const played = [];
    s._playEffect = (kind, cfg, pos, d) => played.push(`${cfg === s.theme.effects.hope ? 'hope' : cfg === s.theme.effects.fear ? 'fear' : kind} ${d.duality || d.type}`);
    const cases = [
      [[20, 9, 4, 5, 5], ['crit d20', 'hope hope']],
      [[1, 4, 9, 5, 5], ['fumble d20', 'fear fear']],
      [[10, 12, 1, 10, 10], ['crit d100', 'hope hope']],
      [[10, 1, 12, 1, 1], ['fumble d100', 'fear fear']],
    ];
    for (const [values, want] of cases) {
      played.length = 0;
      s.roll(null, { values });
      while (s.replay) s._playBack(0.1);
      if (played.join() !== want.join()) problems.push(`${values}: played [${played}], expected [${want}]`);
    }
    // doubles: a duality critical plays the set's character crit, once (it has to be the d20's alone)
    await s.setTheme(theme, themeUrl(file));
    played.length = 0;
    s.roll(null, { values: [10, 7, 7, 5, 5] });
    while (s.replay) s._playBack(0.1);
    if (played.join() !== 'crit hope') problems.push(`doubles: played [${played}], expected one crit`);
    s.dispose();
    return problems;
  }, FIRST_LIGHT),

  'no third-party request when the host supplies the fonts': async (page, base) => {
    const asked = [];
    page.on('request', (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) asked.push(r.url()); });
    await page.route((url) => /^https?:/.test(url.href) && !url.href.startsWith(base), (r) => r.abort());
    const load = (own) => page.evaluate(async ([file, own]) => {
      const fonts = [], s = new forge.DiceScene(box, own ? { loadFont: (font) => { fonts.push(font.family); } } : {});
      s.setDice(['d20', { type: 'd12', group: 1, duality: 'fear' }]);
      await s.setTheme(await themeAt(file), themeUrl(file));
      await wait(500);
      s.dispose();
      return fonts;
    }, [FIRST_LIGHT, own]);
    const problems = [], fonts = await load(true);
    if (asked.length) problems.push('requested ' + asked.join(', '));
    if (!fonts.includes('Cinzel')) problems.push(`loadFont was asked for [${fonts}]`);
    await load(false);
    if (!asked.some((u) => u.startsWith('https://fonts.googleapis.com/'))) problems.push('without loadFont the theme\'s stylesheet was not requested: this check proves nothing');
    return problems;
  },

  'a host\'s own effect, sculpt kind and material; the format version': async (page) => page.evaluate(async () => {
    const problems = [], { fxKit, registerEffect, registerSculpt, registerMaterial, THEME_FORMAT } = forge, { THREE } = fxKit;
    const { inBloom } = await import('/js/particles.js');
    let effect = 0, inGlow = 0, outOfGlow = 0;
    registerEffect('testPop', function (pos, c) { effect += c.amount; this.shockwave(pos, '#ffffff'); });
    registerSculpt('testRing', (poly, o) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(poly.R * o.size, 0.05), new THREE.MeshStandardMaterial({ color: '#111111', emissive: '#ffffff' }));
      m.layers.enableAll();
      m.onBeforeRender = () => { if (inBloom()) inGlow++; else outOfGlow++; };
      return m;
    });
    registerMaterial('testMatte', { roughness: 0.91, metalness: 0 });
    for (const again of [() => registerEffect('testPop', () => {}), () => registerEffect('dim', () => {}), () => registerEffect('sparks', () => {}), () => registerSculpt('rope', () => {}), () => registerMaterial('glass', {})]) {
      let threw = false;
      try { again(); } catch { threw = true; }
      if (!threw) problems.push('an existing name was replaced');
    }
    const s = new forge.DiceScene(box);
    s.setDice(['d20']);
    const theme = { formatVersion: THEME_FORMAT, name: 'Host', material: 'testMatte', sculpt: [{ kind: 'testRing', size: 1.2 }], effects: { crit: { preset: 'testPop', amount: 3 } } };
    await s.setTheme(theme);
    if (s.materialReport().d20.roughness !== 0.91 || !s.materialReport().d20.sculpted) problems.push('the material or the sculpt kind is not on the die');
    s.roll(null, { values: [20] });
    while (s.replay) await wait(50);
    await wait(100);
    if (effect !== 3) problems.push('the effect did not play');
    if (!inGlow || !outOfGlow) problems.push(`pieces can't tell the glow pass (drawn ${inGlow} times in it, ${outOfGlow} outside)`);
    const refused = await s.setTheme({ ...theme, formatVersion: THEME_FORMAT + 1 }).then(() => false, () => true);
    if (!refused || s.theme.formatVersion !== THEME_FORMAT) problems.push('a theme in a newer format was accepted');
    s.dispose();
    return problems;
  }),
};

/**
 * An app's bundler swaps our copies of three.js for the app's own through package.json's "browser" map: every file
 * under docs/vendor that the renderer imports must be in it (cannon-es is ours alone), or the app ships two.
 */
function lintVendorMap() {
  const { browser } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const { files, vendor } = embedModules(), errors = [];
  for (const [f, by] of vendor) if (!browser['./' + f] && !f.endsWith('/cannon-es.js')) errors.push(`${f} (imported by ${by}) is missing from package.json's "browser" map`);
  for (const f of ['main.js', 'export-dsn.js']) if (files.includes('docs/js/' + f)) errors.push(`docs/js/embed.js reaches ${f}`);
  return errors;
}

const result = (name, errors) => ({ label: 'embed: ' + name, ok: !errors.length, theme: null, effects: [], errors: [...new Set(errors)].slice(0, 5), screenshots: [] });

/** Every check, as `forge test` results. s: a session (lib.mjs); limit: how many pages at once. */
export async function embedChecks(s, limit) {
  const runs = Object.entries(CHECKS).map(([name, check]) => limit(async () => {
    const ctx = await s.browser.newContext({ viewport: { width: 1000, height: 800 } });
    const page = await ctx.newPage();
    const errors = collectErrors(page, /GL Driver|favicon|404|ERR_FAILED/);
    try {
      await page.goto(`${s.base}/@abs${path.join(root, 'tools/forge/embed.html')}?spin=0&transparent=1`);
      await ready(page, errors, 60000);
      const problems = await check(page, s.base);
      return result(name, [...problems, ...errors]);
    } catch (e) {
      return result(name, [e.message.split('\n')[0], ...errors]);
    } finally { await ctx.close(); }
  }));
  return [...await Promise.all(runs), result('one copy of three.js in an app', lintVendorMap())];
}
