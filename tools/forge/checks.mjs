// Verification commands: check (one theme, deep), perf (frame time on the real GPU), test (every theme round-trip).
import fs from 'node:fs';
import path from 'node:path';
import { ALL_DICE, collectErrors, docs, exportModule, previewUrl, readIndex, ready, reportErrors, root, session, theme, usage } from './lib.mjs';
import { open } from './views.mjs';
import { embedChecks } from './embed.mjs';
import { DUALITY, isDualityCrit } from '../../docs/js/naming.js';
import { THEME_FORMAT } from '../../docs/js/faces.js';

/** A set made for Daggerheart: it has its own with Hope / with Fear effects. */
const hasOutcomes = (theme) => !!(theme?.effects?.hope || theme?.effects?.fear);
/** The duality dice that have a look of their own in a set (theme.duality): ['fear'], ['hope', 'fear']… */
const dualityLooks = (theme) => [DUALITY.hope, DUALITY.fear].filter((s) => theme?.duality?.[s]);
const dhLabel = (crit, outcomes, looks = []) => 'Daggerheart ' + [crit && 'critical', outcomes && 'Hope, Fear', looks.length && looks.join(' / ') + ' die look'].filter(Boolean).join(', ');

/** Outside Daggerheart the module must not add lines on its trigger (they'd sit in every player's list, inert). */
const strayDualityLines = (page) => page.evaluate((D) => (window.diceScene.dsn?.sfxDefaults || []).some((l) => l.diceType === D.trigger), DUALITY)
  .then((stray) => (stray ? [`a line on Daggerheart's ${DUALITY.trigger} although the world isn't Daggerheart`] : []));

/**
 * Daggerheart: load the exported module in a Daggerheart world (the stand-in registers the system's effect triggers),
 * with a Hope and a Fear d12, and roll a duality critical the way Daggerheart marks it (both dice carry it). The set's
 * crit must sit on that trigger and play exactly once per roll. Returns problems.
 */
async function dualityPass(browser, base, zip, { crit = true, outcomes = false, looks = [] } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 700, height: 460 } });
  const p = await ctx.newPage();
  const errors = collectErrors(p, /GL Driver|favicon|404/);
  try {
    await p.goto(previewUrl(base, { ui: '0', spin: '0', dice: 'dual', system: DUALITY.system, pack: '/@abs' + zip }));
    await ready(p, errors, 60000);
    const problems = [];
    // a set's own Hope / Fear die look: a dice set of its own, `<set>-<side>`, that the duality die is built in (and
    // that the effects below then have to find, since they look up the die's set)
    for (const side of looks) {
      const r = await p.evaluate((side) => {
        const s = window.diceScene, sys = s.theme.dsn?.system, want = `${sys}-${side}`;
        const look = s.dsn.systems.get(want), own = s.dsn.systems.get(sys);
        // (and is shown as itself in Dice So Nice's set picker, not as the set's picture)
        return { want, registered: !!look, built: s.dice.find((d) => d.duality === side)?.mesh.userData.system, samePicture: !!look?.picture && look.picture === own?.picture };
      }, side);
      if (!r.registered) problems.push(`Daggerheart: the ${side} die look isn't registered as dice set ${r.want}`);
      else if (r.built !== r.want) problems.push(`Daggerheart: the ${side} die was built in ${r.built}, not its look ${r.want}`);
      else if (r.samePicture) problems.push(`Daggerheart: the ${side} die look ${r.want} shares the set's picture file (one overwrites the other)`);
      // The preview uses a bump atlas and a separate ink mask. Live DSN 7
      // instead keeps label coverage in its normal atlas's alpha channel.
      if (r.registered && r.built === r.want) {
        const kept = await p.evaluate(async (side) => {
          const die = window.diceScene.dice.find(d => d.duality === side);
          const body = [die.mesh.material].flat()[0];
          if (!body.normalMap) return true;
          const { DataTexture } = await import('./vendor/three.module.js');
          const atlas = new DataTexture(new Uint8Array([128,128,255,0, 128,128,255,211]), 2, 1);
          const probe = body.clone();
          probe.normalMap = atlas;
          probe.normalScale.setScalar(.8);
          die.system.processMaterial(die.type, probe, die.mesh.die.appearance);
          const ok = probe.normalMap === atlas && probe.normalScale.x === .8 &&
            atlas.image.data[3] === 0 && atlas.image.data[7] === 211;
          probe.dispose();
          atlas.dispose();
          return ok;
        }, side);
        if (!kept) problems.push(`Daggerheart: the ${side} finish overwrote the normal atlas or its label coverage`);
      }
    }
    // sets made for Daggerheart: with Hope / with Fear play their effect once; other sets add no line there at all
    if (!outcomes) {
      const stray = await p.evaluate((D) => window.diceScene.dsn.sfxDefaults.filter((l) => l.diceType === D.trigger && [].concat(l.onResult).map(String).some((r) => r === D.hope || r === D.fear)).length, DUALITY);
      if (stray) problems.push(`Daggerheart: ${stray} Hope / Fear line(s) although no set here has effects.hope / effects.fear`);
    }
    const play = { ...(outcomes ? { [DUALITY.hope]: 'with Hope', [DUALITY.fear]: 'with Fear' } : {}), ...(crit ? { [DUALITY.critical]: 'a duality critical' } : {}) };
    for (const [result, name] of Object.entries(play)) {
      const r = await p.evaluate(async ([D, result]) => {
        const d3d = window.diceScene.dsn;
        const lines = d3d.sfxDefaults.filter((l) => l.diceType === D.trigger && [].concat(l.onResult).map(String).includes(result));
        return { lines: lines.length, unknown: lines.filter((l) => !d3d.sfxModes[l.specialEffect]).map((l) => l.specialEffect), played: await window.diceScene.previewDuality(result) };
      }, [DUALITY, result]);
      await p.waitForTimeout(result === DUALITY.critical ? 1500 : 900); // let it run: errors in its frames count too
      const n = r.played.filter(Boolean).length;
      if (!r.lines) problems.push(`Daggerheart: nothing plays ${name} (no line on ${DUALITY.trigger} = ${result})`);
      else if (r.unknown.length) problems.push(`Daggerheart: the ${result} line names an effect that isn't registered: ${r.unknown.join(', ')}`);
      else if (n !== 1) problems.push(`Daggerheart: ${name} played ${n} effects (one per roll expected)`);
    }
    for (const e of new Set(errors)) problems.push('Daggerheart page error: ' + e);
    return problems;
  } finally { await ctx.close(); }
}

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

/** Effect presets: the set pieces (`_name(` methods in fx3d.js and fx-*.js) and the particle presets (particles.js). */
function effectPresets() {
  const js = path.join(docs, 'js');
  const files = fs.readdirSync(js).filter((f) => f === 'fx3d.js' || f === 'particles.js' || /^fx-.+\.js$/.test(f));
  return new Set(files.flatMap((f) => [...fs.readFileSync(path.join(js, f), 'utf8').matchAll(/^ {2}(?:async )?_(\w+)\s*\(|prototype\._(\w+)\s*=/gm)].map((m) => m[1] || m[2])));
}

/** Static checks: required fields, files that exist, numeral contrast, known sculpt kinds and effect presets. */
export function validate(t) {
  const p = [], j = t.json, dir = path.dirname(t.file);
  if (j.formatVersion !== undefined && !(Number.isInteger(j.formatVersion) && j.formatVersion >= 1 && j.formatVersion <= THEME_FORMAT)) p.push(`formatVersion must be a whole number from 1 to ${THEME_FORMAT}`);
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
  if (j.foundry?.mesh && !['legacy', 'chamfered', 'rounded'].includes(j.foundry.mesh)) p.push('unknown Foundry mesh');
  const kinds = sculptKinds();
  for (const s of [j.sculpt, ...Object.values(j.duality || {}).map((l) => l?.sculpt)].flatMap((x) => x || [])) if (!kinds.has(s.kind)) p.push(`unknown sculpt kind "${s.kind}" (known: ${[...kinds].join(', ')}; new ones: forge kind <name>)`);
  // a Hope / Fear die look changes the finish, colours and sculpt; images and effects stay the set's
  for (const [side, look] of Object.entries(j.duality || {})) {
    if (side !== DUALITY.hope && side !== DUALITY.fear) p.push(`unknown duality look "${side}" (hope, fear)`);
    if (look?.texture != null) p.push(`duality.${side}: texture can only be cleared with null`);
    for (const k of ['id', 'effects', 'labels', 'texts', 'role', 'duality']) if (look && k in look) p.push(`duality.${side}: "${k}" can't change on a Hope / Fear die look (it stays the set's)`);
  }
  // an unknown preset plays nothing, silently (in Foundry too)
  const presets = effectPresets();
  for (const [slot, cfg] of Object.entries(j.effects || {})) {
    const SLOTS = ['crit', 'fumble', 'hope', 'fear', 'trail', 'collision'];
    if (!SLOTS.includes(slot)) p.push(`unknown effect slot "${slot}" (${SLOTS.join(', ')})`);
    for (const l of [].concat(cfg || [])) for (const name of [].concat(l?.preset ?? [])) if (name !== 'dsn-sfx' && !presets.has(name)) p.push(`effects.${slot}: unknown preset "${name}"`);
  }
  return p;
}

// ---------- Foundry parity ----------
/**
 * Compare a theme's dice as Dice Forge draws them with the same dice built from the exported module by the stand-in
 * Dice So Nice factory (docs/js/dsn/factory.js: world-size geometry, Dice So Nice's base material, the module's own
 * processMaterial callbacks and spawn listener). Both reports come from DiceScene.materialReport(), in
 * size-independent terms (glass depth in die radii), so a unit or conversion slip in the exporter shows up here.
 * Returns a list of problems.
 */
export function compareParity(preview, pack) {
  const problems = [];
  const near = (a, b, rel) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= Math.max(0.02, rel * Math.max(Math.abs(a), Math.abs(b))));
  const KEYS = { roughness: 0.05, metalness: 0.05, clearcoat: 0.05, clearcoatRoughness: 0.05, sheen: 0.05, iridescence: 0.05, transmission: 0.02, ior: 0.02, thicknessInRadii: 0.1, attenuationInRadii: 0.1, transmissionMap: 0, normalStrength: 0.001, sculpted: 0, numeralAlpha: 0.1, bodyAlpha: 0.1 };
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

// Verify registration separately from previewEffect, which can also find a
// manually selectable effect by name when a pack line is missing.
async function checkPacks(page, theme) {
  return page.evaluate(async ({ effects, role, foundry, surface }) => {
    const { dsn, dice } = window.diceScene;
    const problems = [];
    const id = dsn.manifest.id;
    const system = dsn.systems.get(id);
    const colorset = dsn.colorsets[id];
    const material = dsn.materials.get(colorset?.material);
    if (material?.base.type !== 'physical' || !!surface?.transmission !== !!material?.translucent)
      problems.push('incorrect native material or translucency');
    const { hasVoice } = await import('./js/impacts.js');
    const sound = hasVoice(foundry?.impactSounds) ? id + '.' + foundry.impactSounds : foundry?.impactSounds;
    if (system?.mesh !== foundry?.mesh || system?.impactSounds !== sound || (!foundry?.animatedInk && colorset?.labelInk !== foundry?.labelInk))
      problems.push('incorrect Foundry mesh, sound or ink');
    const picture = new Image();
    picture.src = system.picture;
    await picture.decode();
    if (picture.width < 128 || picture.height !== picture.width) problems.push('invalid pack thumbnail');
    if (hasVoice(foundry?.impactSounds)) {
      const samples = dsn.impactSounds.get(sound)?.dice || [];
      if (samples.length !== 3 || new Set(samples.map(s => s.start)).size !== 3) problems.push('missing impact variants');
      const ctx = new OfflineAudioContext(1, 1, 24000);
      const audio = await ctx.decodeAudioData(await (await fetch(samples[0].src)).arrayBuffer());
      for (const sample of samples) {
        if (sample.src !== samples[0].src || !(sample.start >= 0 && sample.end <= audio.duration)) problems.push('invalid impact range');
        const clip = audio.getChannelData(0).subarray(Math.round(sample.start*audio.sampleRate), Math.round(sample.end*audio.sampleRate));
        if (!clip.some(x => Math.abs(x) > .05)) problems.push('silent impact');
      }
    }
    const ink = dsn.labelInks.get(colorset.labelInk);
    if (foundry?.animatedInk && (!ink?.animated || !ink.settings?.some(s => s.uniform === 'forgeInkPercent'))) problems.push('missing animated ink control');
    const defaults = system.getSettingsByDiceType('d20');
    if (effects?.crit || effects?.trail) {
      const mesh = dice.find(d => d.type === 'd20').mesh;
      const event = { dice: mesh, type: 'd20', role: mesh.die.role };
      const skin = () => mesh.getObjectByName('forge-energy');
      if (defaults.forge_energy !== 100) problems.push('missing die reactions control');
      mesh.die.appearance.systemSettings.forge_energy = 0;
      system.fire('click', event);
      if (skin()) problems.push('zero intensity did not mute reactions');
      delete mesh.die.appearance.systemSettings.forge_energy;
      system.fire('result', { ...event, result: null });
      if (skin()) problems.push('a secret result lit up');
      system.fire('click', event);
      system.fire('frame', { ...event, delta: .25 });
      if (!skin() || dice.some(d => d.mesh !== mesh && d.mesh.getObjectByName('forge-energy'))) problems.push('tap was not isolated');
      window.diceScene._render();
      system.fire('frame', { ...event, delta: 1 });
      if (skin()) problems.push('tap did not finish');
      const crit = [].concat(effects.crit || [])[0];
      if (crit && (crit.dice || ['d20']).includes('d20') && (crit.value ?? 'max') === 'max') {
        system.fire('result', { ...event, result: 20 });
        system.fire('frame', { ...event, delta: 3 });
        const retained = skin()?.material.uniforms.charge.value;
        system.fire('click', event);
        system.fire('frame', { ...event, delta: 2 });
        const faded = skin()?.material.uniforms.charge.value;
        if (!(retained > faded && faded > 0)) problems.push('critical energy did not cool gradually');
        system.fire('frame', { ...event, delta: 3 });
        if (skin()) problems.push('critical energy did not expire');
      }
      system.fire('click', event);
      system.fire('despawn', event);
      if (skin()) problems.push('reaction survived despawn');
    }
    const motion = dsn.sfxPacks.get(id + '.motion');
    for (const [kind, moment] of [['trail', 'throw'], ['collision', 'collide']]) {
      if (!effects?.[kind]) continue;
      const line = motion?.lines.find(l => l.id === kind);
      const Mode = dsn.sfxModes[line?.specialEffect];
      if (!motion?.enabledByDefault || !Mode?.moments.includes(moment) || line.diceType !== '*' || line.onResult[0] !== '*') {
        problems.push('missing ' + kind + ' mode');
        continue;
      }
      const mesh = dice[0].mesh;
      const key = 'forge_' + kind;
      if (defaults[key] !== 100) problems.push('incorrect default ' + kind);
      const muted = new Mode(dsn.box, mesh, {});
      muted.hit = { strength: .8 };
      const appearance = mesh.die.appearance;
      appearance.systemSettings[key] = 0;
      if (await muted.play() !== false) problems.push(kind + ' ignored zero intensity');
      delete appearance.systemSettings[key];
      const inst = new Mode(dsn.box, mesh, {});
      inst.moment = moment;
      inst.hit = { strength: 0.8, position: mesh.parent.position.clone() };
      mesh.die.rolling = true;
      if (await inst.play() === false) { problems.push(kind + ' failed to start'); continue; }
      const x = mesh.parent.position.x;
      mesh.parent.position.x += mesh.geometry.boundingSphere.radius * 2;
      inst.render();
      mesh.parent.position.x = x;
      if (!inst.fx?.batch.visible) problems.push('empty ' + kind);
      window.diceScene._render();
      mesh.die.rolling = false;
      for (let i = 0; i < 20 && !inst.destroyed; i++) { inst.last -= 60; inst.render(); }
      if (!inst.destroyed || inst.fx) problems.push(kind + ' did not finish');
    }
    const trails = dsn.sfxPacks.get(id + '.trails');
    const trail = trails?.lines.find(l => l.specialEffect === 'PlayAnimationParticleWisps');
    if (!trail || trails.enabledByDefault || trail.diceType !== '*' || trail.onResult[0] !== '*')
      problems.push('missing or incorrectly enabled Wisps trail pack');
    const results = dsn.sfxPacks.get(id + '.results');
    for (const [kind, fallback] of [['crit', 'max'], ['fumble', 'min']]) {
      const cfg = [].concat(effects?.[kind] || [])[0];
      if (!cfg) continue;
      const line = results?.lines.find(l => l.id.startsWith(kind + '-'));
      const Mode = dsn.sfxModes[line?.specialEffect];
      if (!Mode || !results.enabledByDefault || [].concat(line.diceType).join() !== (cfg.dice || ['d20']).join() ||
          line.onResult.join() !== [].concat(cfg.value ?? fallback).join() ||
          (line.roles || []).join() !== [].concat(role || []).join()) {
        problems.push('incorrect result pack line for ' + kind);
        continue;
      }
      const other = { options: {}, die: { appearance: { system: 'unrelated' } } };
      const muted = { options: {}, die: { appearance: { system: id, systemSettings: { forge_result: 0 } } } };
      if (defaults.forge_result !== 100 || await new Mode(dsn.box, muted, {}).play() !== false) problems.push('incorrect result intensity');
      if (await new Mode(dsn.box, other, {}).play() !== false) problems.push(kind + ' fired on another system');
    }
    for (const { mesh } of dice) {
      const sys = dsn.systems.get(mesh.die.appearance.system);
      sys.fire('spawn', { dice: mesh, type: mesh.die.type });
      if (mesh.children.filter(c => c.name === 'forge-sculpt').length > 1) problems.push('duplicate sculpt on respawn');
    }
    return problems;
  }, theme);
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
  problems.push(...compareParity(preview, pack), ...await checkPacks(p2, t.json));
  const sfx = await p2.evaluate(() => Object.keys(window.diceScene.sfx));
  if (t.json.emissive && !(await p2.evaluate(() => window.diceScene.glowPass))) problems.push(glowOff('for the exported module'));
  for (const k of ['crit', 'fumble']) if (await p2.evaluate((x) => window.diceScene.previewEffect(x), k)) { await p2.evaluate(() => window.diceScene.lastSFX); await p2.waitForTimeout(1200); }
  problems.push(...(await clickReach(p2)), ...(await strayDualityLines(p2)));
  await c2.close();
  {
    const crit = isDualityCrit(t.json), outcomes = hasOutcomes(t.json), looks = dualityLooks(t.json);
    const dh = await dualityPass(s.browser, s.base, zfile, { crit, outcomes, looks });
    problems.push(...dh);
    if (!dh.length && (crit || outcomes || looks.length)) sfx.push(dhLabel(crit, outcomes, looks));
  }
  const fx = Object.keys(t.json.effects || {}).filter((k) => k === 'crit' || k === 'fumble'); // (hope / fear play through the shared Daggerheart lines)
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
      if (colors) errors.push(...await checkPacks(p, colors));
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
      errors.push(...(await clickReach(p)), ...(await strayDualityLines(p)));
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
      let hasFx, preview, colors, duality, outcomes, looks;
      try {
        await p.goto(previewUrl(s.base, { theme: id, spin: '0' }));
        await ready(p, errors, 60000);
        preview = await p.evaluate(() => window.diceScene.materialReport());
        colors = await p.evaluate(() => (({ foreground, background, effects, role, foundry, surface }) => ({ foreground, background, effects, role, foundry, surface }))(window.diceScene.theme));
        await p.click('#install summary'); // the button lives in the closed "Install in Foundry" disclosure
        const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#btn-export')]);
        await dl.saveAs(zip);
        hasFx = await p.evaluate(() => !!(window.diceScene.theme.effects?.crit || window.diceScene.theme.effects?.fumble));
        duality = await p.evaluate(async () => (await import('./js/naming.js')).isDualityCrit(window.diceScene.theme));
        const th = await p.evaluate(() => ({ effects: window.diceScene.theme.effects, duality: window.diceScene.theme.duality }));
        outcomes = hasOutcomes(th);
        looks = dualityLooks(th);
      } finally { await ctx.close(); }
      const r = await pack(id, zip, hasFx, colors);
      const dh = await dualityPass(s.browser, s.base, zip, { crit: duality, outcomes, looks }); // (inside this job's slot: its pages are closed)
      return result(id, { ...r, effects: [...(r.effects || []), ...(dh.length || !(duality || outcomes || looks.length) ? [] : [dhLabel(duality, outcomes, looks)])], errors: [...errors.map((e) => 'export: ' + e), ...r.errors, ...compareParity(preview, r.report), ...dh] });
    }),
    embed: () => embedChecks(s, limit),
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

export async function test({ pos, opt, log }) {
  const index = readIndex();
  const asked = pos.length ? pos : opt.only ? String(opt.only).split(',') : ['embed', ...index.map((t) => t.id)];
  const embed = asked.includes('embed'), ids = asked.filter((id) => id !== 'embed');
  const unknown = ids.filter((id) => !index.some((t) => t.id === id));
  if (unknown.length) usage(`not registered in docs/themes/index.json: ${unknown.join(', ')}`, 'run `bun forge list` for the ids (test only takes registered themes; `forge check` takes paths)');
  const rt = await roundtrip({ jobs: +(opt.jobs || 6), swiftshader: !!opt.swiftshader, outDir: opt.out && path.resolve(opt.out) });
  let results;
  try {
    const t0 = Date.now();
    results = (await Promise.all([rt.fixture(), ...ids.map((id) => rt.theme(id)), ...(embed ? [rt.embed()] : [])])).flat();
    results.push(lintEffectSpace(), lintEffectNames());
    for (const r of results) log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.label.padEnd(30)} theme="${r.theme ?? ''}" effects=[${r.effects.join(', ')}]${r.errors.length ? '\n      errors: ' + r.errors.join(' | ') : ''}`);
    const passed = results.filter((r) => r.ok).length;
    log(`\n${passed}/${results.length} passed in ${((Date.now() - t0) / 1000).toFixed(0)} s. Screenshots in ${path.relative(process.cwd(), rt.outDir) || '.'}/`);
    const ok = passed === results.length;
    return { ok, exitCode: ok ? 0 : 1, passed, total: results.length, outDir: rt.outDir, results };
  } finally { await rt.close(); }
}
