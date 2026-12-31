// Export a theme as a Foundry VTT module for Dice So Nice!
import { getDieGeometry, getRenderGeometry, bevelFor } from './geometry.js';
import { hasVoice, impactAudio, impactClips } from './impacts.js';
import { energyProfile } from './energy.js';
import { S as PREVIEW_S, packPictures } from './scene.js';
import { renderLabelImage, renderTextureImage, shapeOf, labelText, DIE_TYPES, bodyOpacity, roomOnFace, FACE_FILL } from './faces.js';
import { MATERIAL_PRESETS } from './materials.js';
import { DSN_FONT_SCALE } from './dsn/factory.js';
import { slug, moduleIdFor, effectLabel, isDualityCrit, DUALITY, outcomeEffect, dualityLook } from './naming.js';

// files copied into the module so effects run inside Dice So Nice (paths relative to docs/js/)
const RUNTIME_FILES = {
  'scripts/js/energy.js': './energy.js',
  'scripts/js/intensity.js': './intensity.js',
  'scripts/js/animated-ink.js': './animated-ink.js',
  'scripts/js/roll-player.js': './roll-player.js',
  'scripts/js/roll-fx.js': './roll-fx.js',
  'scripts/js/forge-runtime.js': './forge-runtime.js',
  'scripts/js/fx3d.js': './fx3d.js',
  'scripts/js/particles.js': './particles.js',
  'scripts/js/sculpt.js': './sculpt.js',
  'scripts/js/sculpt-elements.js': './sculpt-elements.js',
  'scripts/js/matter.js': './matter.js',
  'scripts/js/matter-acid.js': './matter-acid.js',
  'scripts/js/matter-frost.js': './matter-frost.js',
  'scripts/js/matter-necrotic.js': './matter-necrotic.js',
  'scripts/js/matter-fire.js': './matter-fire.js',
  'scripts/js/matter-arc.js': './matter-arc.js',
  'scripts/js/matter-stormcloud.js': './matter-stormcloud.js',
  'scripts/js/matter-force.js': './matter-force.js',
  'scripts/js/fx-classic.js': './fx-classic.js',
  'scripts/js/fx-aodhan.js': './fx-aodhan.js',
  'scripts/js/fx-gryphon.js': './fx-gryphon.js',
  'scripts/js/fx-fire.js': './fx-fire.js',
  'scripts/js/fx-arc.js': './fx-arc.js',
  'scripts/js/fx-stormcloud.js': './fx-stormcloud.js',
  'scripts/js/fx-force.js': './fx-force.js',
  'scripts/js/fx-panels.js': './fx-panels.js',
  'scripts/js/fx-acid.js': './fx-acid.js',
  'scripts/js/fx-frost.js': './fx-frost.js',
  'scripts/js/fx-necrotic.js': './fx-necrotic.js',
  'scripts/js/fx-psyche.js': './fx-psyche.js',
  'scripts/js/matter-psyche.js': './matter-psyche.js',
  'scripts/js/matter-panels.js': './matter-panels.js',
  'scripts/js/matter-elandar.js': './matter-elandar.js',
  'scripts/js/fx-elandar.js': './fx-elandar.js',
  'scripts/js/matter-yashid.js': './matter-yashid.js',
  'scripts/js/fx-yashid.js': './fx-yashid.js',
  'scripts/js/matter-marxim.js': './matter-marxim.js',
  'scripts/js/fx-marxim.js': './fx-marxim.js',
  'scripts/js/matter-legoless.js': './matter-legoless.js',
  'scripts/js/fx-legoless.js': './fx-legoless.js',
  'scripts/js/matter-dunamancy.js': './matter-dunamancy.js',
  'scripts/js/fx-dunamancy.js': './fx-dunamancy.js',
  'scripts/js/matter-fireworkglass.js': './matter-fireworkglass.js',
  'scripts/js/fx-fireworkglass.js': './fx-fireworkglass.js',
  'scripts/js/matter-firebrand.js': './matter-firebrand.js',
  'scripts/js/fx-firebrand.js': './fx-firebrand.js',
  'scripts/js/matter-deathward.js': './matter-deathward.js',
  'scripts/js/fx-deathward.js': './fx-deathward.js',
  'scripts/js/matter-gravitywell.js': './matter-gravitywell.js',
  'scripts/js/fx-gravitywell.js': './fx-gravitywell.js',
  'scripts/js/matter-hades.js': './matter-hades.js',
  'scripts/js/fx-hades.js': './fx-hades.js',
  'scripts/js/hades-fracture.js': './hades-fracture.js',
  'scripts/vendor/GLTFLoader.js': '../vendor/export-three/GLTFLoader.js',
  'scripts/vendor/utils/BufferGeometryUtils.js': '../vendor/export-three/utils/BufferGeometryUtils.js',
  'scripts/vendor/utils/SkeletonUtils.js': '../vendor/export-three/utils/SkeletonUtils.js',
  'scripts/vendor/LICENSE-three.txt': '../vendor/export-three/LICENSE',
  'scripts/models/fist.glb': '../models/fist.glb',
  'scripts/models/ferret.glb': '../models/ferret.glb',
};

function triggerResults(cfg, fallback) {
  const rule = Array.isArray(cfg) ? cfg[0] : cfg;
  const dice = rule.dice || ['d20'];
  const v = rule.value ?? fallback;
  return { diceType: dice.length === 1 ? dice[0] : dice, onResult: [].concat(v).map(String) };
}

export { moduleIdFor, effectLabel };

// toDataURL is synchronous; toBlob can stall while a WebGL loop is running.
function png(c) {
  return c.toDataURL('image/png').split(',')[1];
}
const B64 = { base64: true };

/** Labels in Dice So Nice order: index i is the face showing value i+1. */
// Every other die Dice So Nice knows (labels/shapes as in its DiceDefaultPresets.js). These export as text labels
// in the theme's font and colours; Dice So Nice draws (and carves) them itself.
const seq = (n) => Array.from({ length: n }, (_, i) => String(i + 1));
const EXTRA_DICE = [
  { type: 'd2', shape: 'd2', labels: seq(2) },
  { type: 'd3', shape: 'd6', labels: seq(3) },
  { type: 'df', shape: 'd6', labels: ['\u2212', ' ', '+'] },
  { type: 'd5', shape: 'd10', labels: seq(5) },
  { type: 'd7', shape: 'd14', labels: seq(7) },
  { type: 'd14', shape: 'd14', labels: seq(14) },
  { type: 'd16', shape: 'd16', labels: seq(16) },
  { type: 'd24', shape: 'd24', labels: seq(24) },
  { type: 'd30', shape: 'd30', labels: seq(30) },
  { type: 'd1000', shape: 'd10', labels: [...seq(9).map((v) => v + '00'), '000'], fontScale: 0.55 },
  { type: 'd10000', shape: 'd10', labels: [...seq(9).map((v) => v + '000'), '0000'], fontScale: 0.45 },
];

function valuesInOrder(type) {
  const n = { d4: 4, d6: 6, d8: 8, d10: 10, d12: 12, d20: 20, d100: 10 }[type];
  return Array.from({ length: n }, (_, i) => i + 1);
}

async function ensureJSZip() {
  if (!window.JSZip) {
    // loaded on demand: only needed when exporting
    await new Promise((resolve, reject) => {
      const sc = document.createElement('script');
      sc.src = new URL('../vendor/jszip.min.js', import.meta.url).href;
      sc.onload = resolve;
      sc.onerror = () => reject(new Error('Could not load JSZip'));
      document.head.appendChild(sc);
    });
  }
  return window.JSZip;
}

/**
 * Render one dice set's files into `root` (under `folder`) and return its registration data.
 * setId is the Dice So Nice system / colorset id.
 */
// A face inside its texture tile on Dice So Nice's own dice (0–1, y down), measured from its published UV layout: the
// d10 kite has its apex at the top and is widest 77% of the way down; its own numerals sit just above that line.
const DSN_TILE = {
  d10: { poly: [[0.508, 0], [0.871, 0.773], [0.508, 0.953], [0.145, 0.773]], labelY: 0.6 },
};

// A theme's fontScale is relative to Dice Forge's sizes, so it multiplies Dice So Nice's own (DSN_FONT_SCALE) rather
// than standing in for them. Passed as is, "d100": 0.95 drew d% numerals 27% larger than Dice So Nice's own, and
// "d6": 0.85 a third smaller.

/**
 * The colorset's fontScale for text numerals. Dice So Nice draws d10 and d% numerals a third of the face tile tall,
 * centred 65% of the way down its kite; two-digit d% numerals in a wide font reach the kite's sloping sides there,
 * so their scale is capped where the widest of them still leaves the same margin as in Dice Forge.
 */
function dsnFontScale(theme) {
  const out = {};
  for (const t of DIE_TYPES) out[t] = DSN_FONT_SCALE[t] * (theme.fontScale?.[t] ?? 1);
  const ts = 256, ctx = document.createElement('canvas').getContext('2d');
  const stroke = theme.outline && theme.outline !== 'none' ? 5 : 0; // its outline is a 5 px stroke
  const poly = DSN_TILE.d10.poly.map(([u, v]) => [u * ts, v * ts]);
  for (const type of ['d10', 'd100']) {
    ctx.font = `${theme.font.weight} ${ts / 3}px "${theme.font.family}", Georgia, serif`;
    let w = 0, h = 0;
    for (const v of valuesInOrder(type)) {
      const m = ctx.measureText(labelText(type, v));
      w = Math.max(w, m.width);
      h = Math.max(h, (m.actualBoundingBoxAscent || 0) + (m.actualBoundingBoxDescent || 0));
    }
    if (!w) continue;
    let s = out[type];
    for (let i = 0; i < 8; i++) s = Math.min(out[type], (roomOnFace(poly, ts / 2, ts * 0.65, s * h + stroke) * FACE_FILL - stroke) / w);
    out[type] = +Math.max(0.3, s).toFixed(3);
  }
  for (const t of DIE_TYPES) out[t] = +out[t].toFixed(3);
  return out;
}

function buildSet(root, base, theme, assets, setId, labelMode, folder) {
  labelMode = theme.labelMode || (theme.foundry?.labelInk || theme.foundry?.animatedInk ? 'text' : labelMode); // a theme can insist on image labels (lettering effects, special fonts)
  const name = theme.name || setId;
  const dir = folder ? `${folder}/` : '';
  let texture = null;
  const texCanvas = renderTextureImage(assets, 256, theme);
  if (texCanvas) {
    const path = `${dir}textures/texture.png`;
    root.file(path, png(texCanvas), B64);
    texture = { id: `${setId}-texture`, name: name + ' texture', composite: theme.texture.composite || 'source-over', source: `${base}/${path}` };
  }
  const presets = [];
  for (const type of DIE_TYPES) {
    const geo = getDieGeometry(shapeOf(type));
    const preset = { type };
    // Dice So Nice stretches each label image over the face's whole texture tile, laid out by its own models: so the
    // label sits where its face is in that tile, fitted inside that face's outline (where we've measured it)
    const tile = DSN_TILE[shapeOf(type)];
    const centredFace = (faceIndex) => ({ ...geo, faces: geo.faces.map((f, i) => (i === faceIndex ? { ...f, labelCenter: { x: 0.5, y: tile?.labelY ?? 0.5 }, poly: tile?.poly || null } : f)) });
    if (labelMode === 'image' && type !== 'd4') {
      preset.labels = [];
      if (theme.emissive) preset.emissiveMaps = [];
      if (theme.engrave) preset.bumpMaps = [];
      for (const v of valuesInOrder(type)) {
        const faceIndex = geo.faces.findIndex((f) => f.value === v);
        // centred label (Dice So Nice positions labels on the face itself)
        const centred = centredFace(faceIndex);
        const path = `${dir}labels/${type}/${v}.png`;
        root.file(path, png(renderLabelImage(theme, assets, centred, type, faceIndex, 256, 'color')), B64);
        preset.labels.push(`${base}/${path}`);
        if (theme.engrave) {
          const bpath = `${dir}labels/${type}/${v}-bump.png`;
          root.file(bpath, png(renderLabelImage(theme, assets, centred, type, faceIndex, 256, 'bump')), B64);
          preset.bumpMaps.push(`${base}/${bpath}`);
        }
        if (theme.emissive) {
          const epath = `${dir}labels/${type}/${v}-emissive.png`;
          root.file(epath, png(renderLabelImage(theme, assets, centred, type, faceIndex, 256, 'mask')), B64);
          preset.emissiveMaps.push(`${base}/${epath}`);
        }
      }
    } else {
      preset.labels = valuesInOrder(type).map((v) => labelText(type, v));
      // custom images still win on text mode
      for (const val of Object.keys(theme.labels?.[type] || {})) {
        if (type === 'd4') continue;
        const v = Number(val);
        const faceIndex = geo.faces.findIndex((f) => f.value === v);
        if (faceIndex < 0) continue;
        const path = `${dir}labels/${type}/${v}.png`;
        root.file(path, png(renderLabelImage(theme, assets, centredFace(faceIndex), type, faceIndex, 256, 'color')), B64);
        preset.labels[v - 1] = `${base}/${path}`;
        // the image's own carve and glow maps; text faces leave theirs empty and Dice So Nice draws the numeral itself
        for (const [on, key, mode, suffix] of [[theme.engrave, 'bumpMaps', 'bump', '-bump'], [theme.emissive, 'emissiveMaps', 'mask', '-emissive']]) {
          if (!on) continue;
          preset[key] ||= preset.labels.map(() => '');
          const mpath = `${dir}labels/${type}/${v}${suffix}.png`;
          let map = renderLabelImage(theme, assets, centredFace(faceIndex), type, faceIndex, 256, mode);
          if (mode === 'mask') {
            // Dice So Nice draws text numerals into the glow map at 60% grey: match it, so art and numerals glow alike
            const dim = document.createElement('canvas'); dim.width = map.width; dim.height = map.height;
            const dx = dim.getContext('2d'); dx.fillStyle = '#000'; dx.fillRect(0, 0, dim.width, dim.height); dx.globalAlpha = 0.6; dx.drawImage(map, 0, 0);
            map = dim;
          }
          root.file(mpath, png(map), B64);
          preset[key][v - 1] = `${base}/${mpath}`;
        }
      }
    }
    if (theme.emissive && (preset.emissiveMaps || labelMode !== 'image')) {
      preset.emissive = theme.emissive.color || '#ffffff';
      preset.emissiveIntensity = theme.emissive.intensity ?? 1;
    }
    presets.push(preset);
  }
  for (const x of EXTRA_DICE) presets.push({ type: x.type, shape: x.shape, labels: x.labels, ...(x.fontScale ? { fontScale: x.fontScale } : {}) });
  const surface = { ...(MATERIAL_PRESETS[theme.material] || MATERIAL_PRESETS.plastic), ...(theme.surface || {}) };
  // effects: crit / fumble become Dice So Nice special effects
  const effects = [];
  for (const [kind, fallback] of [['crit', 'max'], ['fumble', 'min']]) {
    const cfg = theme.effects?.[kind];
    if (cfg) effects.push({ kind, id: `${setId}-${kind}`, name: `${name}: ${effectLabel(cfg, kind).toLowerCase()}`, cfg: JSON.parse(JSON.stringify(cfg)), trigger: triggerResults(cfg, fallback), duality: kind === 'crit' && isDualityCrit(theme) });
  }
  const colorset = {
    name: setId,
    description: name,
    ...(theme.foundry?.labelInk && { labelInk: theme.foundry.labelInk }),
    category: theme.category || 'Custom',
    foreground: theme.foreground,
    background: theme.background,
    outline: theme.outline || 'none',
    // 'none' draws dark edge lines in Dice So Nice: use the body colour for a seamless edge
    edge: theme.edge && theme.edge !== 'none' ? theme.edge : (Array.isArray(theme.background) ? theme.background[0] : theme.background),
    texture: texture ? texture.id : 'none',
    material: `${base.slice('modules/'.length)}.${setId}.surface`,
    font: theme.font?.family || 'Arial',
    fontScale: dsnFontScale(theme),
    visibility: 'visible',
  };
  if (theme.texture) colorset.textureComposite = theme.texture.composite || 'source-over';
  // Dice So Nice dice roles (damage types…) this set claims by default: the GM's Dice Roles table can still override
  const roles = [].concat(theme.role || []);
  const { trail, collision } = theme.effects || {};
  // Glass is authored in units of the visible die, which varies with bevel.
  const radii = surface.transmission && Object.fromEntries(DIE_TYPES.map(type =>
    [type, getRenderGeometry(shapeOf(type), bevelFor(theme)).boundingSphere.radius]));
  return { id: setId, name, roles, radii, trail, collision, animatedInk: theme.foundry?.animatedInk, mesh: theme.foundry?.mesh, impactSounds: theme.foundry?.impactSounds, textGlow: labelMode !== 'image' && !!theme.emissive, texture, colorset, presets, surface, opacity: bodyOpacity(theme), sculpt: theme.sculpt || null, hammered: theme.hammered, gild: theme.gild || null, foreground: theme.foreground, background: Array.isArray(theme.background) ? theme.background[0] : theme.background, effects, outcomes: outcomeEffect(theme, DUALITY.hope) || outcomeEffect(theme, DUALITY.fear) ? { hope: outcomeEffect(theme, DUALITY.hope), fear: outcomeEffect(theme, DUALITY.fear) } : null, font: theme.font?.url ? { family: theme.font.family, weight: theme.font.weight, url: theme.font.url } : null };
}

function diceScript(title, sets, { runtime = './js/forge-runtime.js', version = '', moduleId = '' }) {
  return `// Generated by Dice Forge — Dice So Nice! dice: ${title.replace(/[\r\n]/g, ' ')}
import { intensity, range } from './js/intensity.js';
import { DiceSystem, DiceSFX, DiceMaterial, DiceLabelInk } from '../../../dice-so-nice/api.js';

// One entry per dice set: system + colorset + presets, material settings and special effects.
const SETS = ${JSON.stringify(sets, null, 1)};
// Effects play this much larger than their size relative to the die in Dice Forge (they read small at the table).
const FX_SCALE = 1.3;
const MODULE = ${JSON.stringify(moduleId)};
const TITLE = ${JSON.stringify(title)};
console.info(${JSON.stringify(`%c${title} — Dice Forge build ${version}`)}, 'color:#b79cff');

let runtime = null;
const loadRuntime = () => (runtime ||= import(${JSON.stringify(runtime)}));
// sculpted pieces (gold frames, glowing cores, fireworks inside the dice); loaded up front when a set uses them
let sculpt = null;

// Keep individually selectable effects for manual lines. Automatic lines follow the
// actual die (including actor overrides), without editing a player's settings.
function makeEffect(id, name, resolve) {
  return class extends DiceSFX {
    // Record when the effect was queued, before the per-die playback delay.
    forgeQueuedAt = performance.now();
    static id = id;
    static group = TITLE;
    static specialEffectName = name;
    static async init() {
      const rt = await loadRuntime();
      await rt.preload();
      return true;
    }
    async play() {
      const effect = resolve(this.dicemesh.die.appearance.system, this.forgeQueuedAt);
      const level = intensity(this.dicemesh, 'result');
      if (!effect || !level) return false;
      const rt = await loadRuntime();
      await rt.warmUp(this.box);
      this.stage = new rt.ForgeStage(this.box, this.dicemesh, effect.cfg, effect.kind, FX_SCALE * level);
      this.renderReady = true;
    }
    render() {
      if (this.stage?.update()) this.destroy();
    }
    destroy() {
      this.stage?.dispose();
      this.destroyed = true;
    }
  };
}

async function registerEffects(dice3d) {
  const groups = new Map();
  for (const set of SETS) for (const effect of set.effects) {
    await dice3d.addSFXMode(makeEffect(effect.id, effect.name, () => effect));
    const rule = { ...effect.trigger };
    if (set.roles.length) rule.roles = set.roles;
    const key = [effect.kind, [].concat(rule.diceType).join('-'), rule.onResult.join('-'), ...set.roles].join('-');
    if (!groups.has(key)) groups.set(key, { rule, effects: new Map() });
    groups.get(key).effects.set(set.id, effect);
  }
  const lines = [];
  for (const [id, { rule, effects }] of groups) {
    const mode = MODULE + '.auto.' + id;
    await dice3d.addSFXMode(makeEffect(mode, TITLE + ' · ' + (rule.roles?.join(', ') || 'Set') + ' ' + id.split('-')[0], system => effects.get(system)));
    lines.push({ id, ...rule, specialEffect: mode });
  }
  const pack = { package: MODULE, picture: SETS[0].picture };
  if (lines.length) dice3d.addSFXPack({ ...pack, id: MODULE + '.results', name: TITLE, enabledByDefault: true, lines });
  const motion = [];
  for (const kind of ['trail', 'collision']) {
    const configs = new Map(SETS.filter(set => set[kind]).map(set => [set.id, set[kind]]));
    if (!configs.size) continue;
    const { rollMode } = await import('./js/roll-player.js');
    const id = MODULE + '.motion.' + kind;
    await dice3d.addSFXMode(rollMode(DiceSFX, id, TITLE, kind, configs));
    motion.push({ id: kind, diceType: '*', onResult: ['*'], specialEffect: id });
  }
  if (motion.length) dice3d.addSFXPack({ ...pack, id: MODULE + '.motion', name: TITLE + ' · Trails and impacts', enabledByDefault: true, lines: motion });
  await registerDuality(dice3d, pack);
  // Dice So Nice owns the particle emitter, throw timing and cleanup. Leave
  // this pack off until a player chooses it and selects dice in the SFX UI.
  const roles = [...new Set(SETS.flatMap(s => s.roles))];
  dice3d.addSFXPack({
    ...pack, id: MODULE + '.trails', name: TITLE + ' · Wisps',
    lines: [{ id: 'wisps', diceType: '*', onResult: ['*'], specialEffect: 'PlayAnimationParticleWisps',
      ...(SETS.every(s => s.roles.length) ? { roles } : {}) }],
  });
}

// ---------- Daggerheart ----------
// Daggerheart marks a duality roll's dice with its own trigger, not a die result: the higher die "hope" or "fear",
// both dice "critical" when they match. One pack (Daggerheart worlds only) puts a line on each, playing the effect of
// the set the die belongs to: its crit on a critical (once per roll: both dice carry it), its small Hope / Fear effect
// on the higher die. A set's own Hope / Fear die (\`<set>-fear\`) plays the set's effects. Other dice play nothing.
const DUALITY = ${JSON.stringify(DUALITY)};
async function registerDuality(dice3d, pack) {
  if (globalThis.game?.system?.id !== DUALITY.system) return;
  const fx = new Map(); // dice set id → { critical, hope, fear }
  for (const set of SETS) {
    if (set.of) continue;
    const crit = set.effects.find(e => e.duality);
    const own = {
      [DUALITY.critical]: crit,
      [DUALITY.hope]: set.outcomes?.hope && { id: set.id + '-hope', kind: 'crit', cfg: set.outcomes.hope },
      [DUALITY.fear]: set.outcomes?.fear && { id: set.id + '-fear', kind: 'crit', cfg: set.outcomes.fear },
    };
    if (Object.values(own).some(Boolean)) fx.set(set.id, own);
  }
  for (const set of SETS) if (set.of && fx.has(set.of)) fx.set(set.id, fx.get(set.of));
  const played = new Map(); // unmatched critical by effect, independent of playback order
  const lines = [];
  for (const [result, label] of [[DUALITY.critical, 'critical'], [DUALITY.hope, 'with Hope'], [DUALITY.fear, 'with Fear']]) {
    if (![...fx.values()].some(f => f[result])) continue;
    const mode = MODULE + '.duality.' + result;
    await dice3d.addSFXMode(makeEffect(mode, TITLE + ' · Daggerheart ' + label, (system, queuedAt) => {
      const effect = fx.get(system)?.[result];
      if (!effect || result !== DUALITY.critical) return effect;
      const last = played.get(effect.id);
      if (last !== undefined && Math.abs(queuedAt - last) < 2500) {
        played.delete(effect.id);
        return null;
      }
      played.set(effect.id, queuedAt);
      return { ...effect, cfg: [].concat(effect.cfg).map(layer => ({ ...layer, dualityCritical: true })) };
    }));
    lines.push({ id: 'duality-' + result, diceType: DUALITY.trigger, onResult: [result], specialEffect: mode });
  }
  if (lines.length) dice3d.addSFXPack({ ...pack, id: MODULE + '.daggerheart', name: TITLE + ' · Daggerheart', enabledByDefault: true, lines });
}

function surfaceCallback(set) {
  return (diceType, material) => {
    if (set.hammered) sculpt.applyHammered(material, set.hammered, diceType);
    // gilded numerals: polished metal on a body that keeps its own finish (same map as Dice Forge)
    if (set.gild && sculpt?.metalMask && material.map && 'metalnessMap' in material) {
      const mm = sculpt.metalMask(material.map, set.background, set.foreground, set.surface.roughness ?? 0.5, set.gild.roughness ?? 0.22);
      if (mm) { material.metalnessMap = material.roughnessMap = mm; material.metalness = 1; material.roughness = 1; }
    }
    // see-through body: also draw the inside faces (2 = DoubleSide; three.js draws back then front), so the far side
    // and its numerals show through like in Dice Forge. Without them the die only looks faded, not transparent.
    // The numerals stay solid: Dice So Nice paints them into the body's texture, so material.opacity alone would fade
    // them with it (an alpha map takes the body to set.opacity instead, as Dice Forge's atlas does).
    if (set.opacity < 1) {
      material.transparent = true; material.side = 2;
      const solid = [set.foreground, set.colorset.outline !== 'none' && set.colorset.outline];
      const am = sculpt && material.map ? sculpt.opacityMask(material.map, set.background, solid, set.opacity) : null;
      if (am) { material.alphaMap = am; material.opacity = 1; } else material.opacity = set.opacity;
    }
    // glass depth: three.js reads thickness in the die's object units and attenuationDistance in world units. Themes
    // are tuned in Dice Forge, where a die is ~1.25 units across, scaled down by PREVIEW_S; Dice So Nice bakes its dice
    // at ~0.04 units with no scale. Taken as is, the glass is ~30x too deep there: refraction samples far outside the
    // die (the inside vanishes from every face not facing the camera) and the tint floods the body. Convert them per
    // die from its real size, the first time it is drawn.
    if (material.transmission > 0 && ('thickness' in set.surface || 'attenuationDistance' in set.surface)) {
      const base = set.radii?.[diceType] || 1.25, th = set.surface.thickness, ad = set.surface.attenuationDistance;
      let done = false;
      const prev = material.onBeforeRender;
      material.onBeforeRender = function (renderer, scene, camera, geometry, object, group) {
        prev?.call(this, renderer, scene, camera, geometry, object, group);
        if (done || !geometry || !object) return;
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        const r = geometry.boundingSphere?.radius;
        if (!(r > 0)) return;
        const e = object.matrixWorld.elements, ws = Math.hypot(e[0], e[1], e[2]);   // the die's world scale
        if (typeof th === 'number') this.thickness = th * r / base;                  // same depth, in die radii
        if (typeof ad === 'number') this.attenuationDistance = ad * (r * ws) / (base * PREVIEW_S);
        done = true;
      };
    }
    material.needsUpdate = true;
  };
}
const PREVIEW_S = ${PREVIEW_S};

Hooks.once('diceSoNiceReady', async (dice3d) => {
  const SHAPES = { d4: 'd4', d6: 'd6', d8: 'd8', d10: 'd10', d12: 'd12', d20: 'd20', d100: 'd10' };
  // web fonts used by text labels (styles/fonts.css imports them): wait until they're usable before Dice So Nice draws
  await Promise.all(SETS.filter((s) => s.font).map((s) => document.fonts?.load(\`\${s.font.weight || 400} 64px "\${s.font.family}"\`).catch(() => {})));
  if (SETS.some(s => s.sculpt || s.gild || s.hammered || s.opacity < 1)) sculpt = await import(${JSON.stringify(runtime.replace('forge-runtime.js', 'sculpt.js'))});
  const registered = new Set();
  for (const set of SETS) {
    const system = new DiceSystem(set.id, set.name, 'default', 'Dice Forge');
    if (set.animatedInk) {
      const { registerInk } = await import('./js/animated-ink.js');
      set.colorset.labelInk = registerInk(dice3d, DiceLabelInk, MODULE + '.' + set.id + '.ink', set.name, set.animatedInk);
    }
    if (set.mesh) system.setMesh(set.mesh);
    system.setPicture(set.picture);
    if (set.samples && !registered.has(set.impactSounds)) {
      await dice3d.addImpactSounds({ id: set.impactSounds, dice: set.samples });
      registered.add(set.impactSounds);
    }
    if (set.impactSounds) system.setImpactSounds(set.impactSounds);
    if (set.energy) {
      const { bindEnergy } = await import('./js/energy.js');
      bindEnergy(system, DiceSystem.DICE_EVENT_TYPE, set.energy);
    }
    const channels = [set.trail && 'trail', set.collision && 'collision', (set.effects.length || set.outcomes || set.of) && 'result', set.energy && 'energy'].filter(Boolean);
    for (const kind of channels) system.addSettingRange(range(kind));
    if (channels.length) system.registerProcessMaterialCallback((type, material, appearance) => {
      material.userData.forgeLevels = appearance?.systemSettings;
    });
    if (set.sculpt) {
      if (sculpt.isAnimated(set.sculpt)) system.setAnimated();
      const dressed = new WeakSet();
      system.on(DiceSystem.DICE_EVENT_TYPE.SPAWN, ({ dice }) => {
        if (dressed.has(dice)) return;
        sculpt.decorate(dice, set.sculpt);
        dressed.add(dice);
      });
    }
    const surface = new DiceMaterial(set.colorset.material, set.name, TITLE)
      .setBase('physical', set.surface);
    if (set.surface.transmission) surface.setTranslucent().setFallback('glass');
    await dice3d.addMaterial(surface);
    if (set.hammered || set.gild || set.opacity < 1 || set.surface.transmission) system.registerProcessMaterialCallback(surfaceCallback(set));
    if (set.hammered) system.registerBeforeShaderCompileCallback(sculpt.engraveHammered);
    // the roles it claims (e.g. the "fire" damage type): dice of that role use this set unless the GM picks another
    // (the scope is per die slot, { global: {...}, d20: {...} }: Dice So Nice writes the system into each slot)
    for (const role of set.roles || []) system.setRoleDefaults?.(role, { global: { colorset: set.colorset.name } });
    dice3d.addSystem(system, 'default');
    if (set.texture) await dice3d.addTexture(set.texture.id, { name: set.texture.name, composite: set.texture.composite, source: set.texture.source });
    await dice3d.addColorset(set.colorset, 'default');
    for (const p of set.presets) {
      const preset = { ...p, system: set.id, colorset: set.colorset.name };
      if (preset.emissive) preset.emissive = parseInt(String(preset.emissive).replace('#', ''), 16);
      // Text numerals reach the glow map at 60% grey (and darker still under "Realistic lighting", which reads the map
      // as sRGB): raise the intensity so they glow as brightly as our full-white image numerals did.
      if (set.textGlow && preset.emissiveIntensity) preset.emissiveIntensity *= dice3d.getQuality().bumpMapping ? 3.1 : 1.67;
      const shape = p.shape || SHAPES[p.type];
      delete preset.shape;
      dice3d.addDicePreset(preset, shape);
    }
  }
  await registerEffects(dice3d);
  // recommended by Dice So Nice: load the images now so the first roll with a set doesn't stall
  for (const set of SETS) await dice3d.preloadPresets?.(set.id);
});
`;
}

/**
 * Build a Foundry module holding one or more dice sets.
 * sets: [{ theme, assets }]. options: moduleId, title, description, version, hostBase, labelMode.
 * A single set keeps the classic layout and uses the same effect packs as bundles.
 */
export async function buildDsnBundle(sets, options = {}) {
  const JSZip = await ensureJSZip();
  // A named pack can launch with one member. Keep its dice IDs and paths
  // stable when more members join so players retain their role selections.
  const single = sets.length === 1 && (!options.moduleId || options.moduleId === moduleIdFor(sets[0].theme));
  const id = options.moduleId || moduleIdFor(sets[0].theme);
  const title = options.title || sets[0].theme.name || id;
  const labelMode = options.labelMode || 'image';
  const zip = new JSZip();
  const root = zip.folder(id);
  const base = `modules/${id}`;
  // each built set's own look, for its picture (a duality look is the set's theme with its overrides)
  const looksOf = [];
  const built = sets.flatMap(({ theme, assets }) => {
    const setId = single ? id : slug(theme.id || theme.name) + '-dice';
    const folder = single ? '' : `sets/${setId}`;
    const set = buildSet(root, base, theme, assets, setId, labelMode, folder);
    set.energy = energyProfile(theme);
    looksOf.push({ theme, assets });
    // a Daggerheart set's own Hope / Fear die looks: dice sets of their own (`<set>-hope` / `<set>-fear`) that the
    // player picks for Dice So Nice's Hope / Fear dice roles. Their effects are the set's (registered once, under it).
    const looks = [DUALITY.hope, DUALITY.fear].flatMap((side) => {
      const look = dualityLook(theme, side);
      if (!look) return [];
      // it rolls like the set (trails, impacts, die reactions); its result effects are the set's, played from its lines
      const { trail, collision } = theme.effects || {};
      const lookTheme = { ...look, effects: { ...(trail && { trail }), ...(collision && { collision }) } };
      // A metal die may drop the other die's wing pattern. Keep its thumbnail in sync too.
      const lookAssets = look.texture === null ? { ...assets, texture: null } : assets;
      const b = buildSet(root, base, lookTheme, lookAssets, `${setId}-${side}`, labelMode, `${folder ? folder + '/' : ''}${side}`);
      b.energy = set.energy;
      looksOf.push({ theme: lookTheme, assets: lookAssets });
      return [Object.assign(b, { of: setId, side })];
    });
    return [set, ...looks];
  });
  // runtime lives in a version-named folder: browsers cache module scripts by URL, so updates must change the URL
  const rtDir = `scripts/rt-${String(options.version || '1.0.0').replace(/[^0-9a-z]+/gi, '-')}`;
  const fullRuntime = built.some(b => b.effects.length || b.outcomes || b.trail || b.collision || b.animatedInk || b.sculpt || b.gild || b.hammered || b.opacity < 1);
  if (fullRuntime) {
    // Share the renderer's Three.js classes. The adapter lives at modules/<id>/scripts/<version>/vendor/.
    root.file(`${rtDir}/vendor/three.module.js`, "export * from '../../../../dice-so-nice/libs/three.module.min.js';\n");
  }
  for (const [dest, src] of Object.entries(RUNTIME_FILES)) {
    if (!fullRuntime && src !== './intensity.js') continue;
    const res = await fetch(new URL(src, import.meta.url));
    if (!res.ok) throw new Error('Missing runtime file ' + src);
    root.file(dest.replace(/^scripts\//, rtDir + '/'), await res.arrayBuffer());
  }
  // images referenced by effects (e.g. the DM's coin emblem) travel with the module
  for (const b of built) for (const e of b.effects) {
    for (const layer of Array.isArray(e.cfg) ? e.cfg : [e.cfg]) {
      if (!layer.emblem || /^modules\//.test(layer.emblem)) continue;
      const res = await fetch(new URL(layer.emblem, location.href));
      if (!res.ok) throw new Error('Missing effect image ' + layer.emblem);
      const name = layer.emblem.split('/').pop();
      root.file(`${rtDir}/assets/${name}`, await res.arrayBuffer());
      layer.emblem = `${base}/${rtDir}/assets/${name}`;
    }
  }
  // the entry script is versioned too: Foundry re-reads module.json, so a new file name defeats browser caches
  const entry = `${rtDir}/dice.js`;
  const pictures = packPictures(looksOf);
  const audio = 'sounds/dice.wav';
  if (built.some(set => hasVoice(set.impactSounds))) root.file(audio, await impactAudio());
  for (const [i, set] of built.entries()) {
    const ext = pictures[i].startsWith('data:image/webp') ? 'webp' : 'png';
    // (a Hope / Fear die look sits in its set's folder, under its side)
    const path = (single ? '' : 'sets/' + (set.of || set.id) + '/') + (set.of ? set.side + '/' : '') + 'picture.' + ext;
    root.file(path, pictures[i].split(',')[1], B64);
    set.picture = base + '/' + path;
    const voice = set.impactSounds;
    if (!hasVoice(voice)) continue;
    set.samples = impactClips(voice, base + '/' + audio);
    set.impactSounds = id + '.' + voice;
  }
  root.file(entry, diceScript(title, built, { runtime: './js/forge-runtime.js', version: options.version || '1.0.0', moduleId: id }));
  const fonts = [...new Set(built.filter((b) => b.font).map((b) => b.font.url))];
  if (fonts.length) root.file('styles/fonts.css', fonts.map((u) => `@import url("${u}");`).join('\n') + '\n');
  const manifest = {
    id,
    title: `${title} (Dice So Nice!)`,
    description: options.description || (single ? sets[0].theme.description : '') || `Custom dice for Dice So Nice!, made with Dice Forge.`,
    version: options.version || '1.0.0',
    authors: [{ name: sets[0].theme.author || 'Dice Forge' }],
    compatibility: { minimum: '14', verified: '14' },
    esmodules: [entry],
    ...(built.some((b) => b.font) ? { styles: ['styles/fonts.css'] } : {}),
    relationships: { requires: [{ id: 'dice-so-nice', type: 'module', compatibility: { minimum: '7.0.0' } }] },
  };
  // hosted modules: Foundry installs/updates from these links
  if (options.hostBase) {
    manifest.url = options.hostBase;
    manifest.manifest = `${options.hostBase}${id}/module.json`;
    manifest.download = `${options.hostBase}${id}/${id}.zip`;
  }
  root.file('module.json', JSON.stringify(manifest, null, 2));
  if (single) root.file('theme.json', JSON.stringify(sets[0].theme, null, 2));
  else for (const { theme } of sets) root.file(`sets/${slug(theme.id || theme.name)}-dice/theme.json`, JSON.stringify(theme, null, 2));
  const roleName = (side) => (side === DUALITY.hope ? 'Hope' : 'Fear');
  const list = built.map((b) => `- **${b.name}**` + (b.of ? ` — the ${roleName(b.side)} die of ${built.find((m) => m.id === b.of)?.name}: pick it for the ${roleName(b.side)} dice role` : b.effects.length ? ` — effects: ${b.effects.map((e) => e.name).join(', ')}` : '')).join('\n');
  const fxNote = '\n\nRequires Dice So Nice! 7. In Special Effects, manage automatic results or add the optional Wisps trail pack. Disable overlapping old manual lines if effects play twice.';
  const mains = built.filter((b) => !b.of), looks = built.filter((b) => b.of);
  const hasOutcomes = built.some((b) => b.outcomes), hasCrit = built.some((b) => b.effects.some((e) => e.duality));
  const dhNote = hasOutcomes || hasCrit || looks.length ? '\n\n**Daggerheart** (the *' + title + ' · Daggerheart* effects pack):'
    + (hasOutcomes ? ' rolling with Hope or with Fear plays the set\'s own small effect on the higher die.' : '')
    + (hasCrit ? ' A critical success (matching Hope and Fear dice) plays the set\'s crit, once per roll.' : '')
    + (looks.length
      ? ` In *Dice So Nice! settings*, pick ${mains.filter((m) => looks.some((l) => l.of === m.id)).map((m) => `**${m.name}**`).join(' / ')} for the Hope dice role and ${looks.map((l) => `**${l.name}**`).join(' / ')} for the ${[...new Set(looks.map((l) => roleName(l.side)))].join(' / ')} dice role: both play the set's effects.`
      : ' Pick the set for the Hope and Fear dice roles in Dice So Nice!\'s settings: the effects play on dice of the set.') : '';
  root.file('README.md', `# ${title}\n\n${manifest.description}\n\n${list}${fxNote}${dhNote}\n\nInstall: Foundry Setup → Add-on Modules → Install Module (manifest URL), or unzip into \`Data/modules/\`; then enable **${manifest.title}** in your world.\n`);
  const blob = await zip.generateAsync({ type: 'blob' });
  return { blob, filename: `${id}.zip`, id };
}

/** Single-theme module (the "Download Dice So Nice! module" button). */
export function buildDsnModule(theme, assets, options = {}) {
  return buildDsnBundle([{ theme, assets }], options);
}
