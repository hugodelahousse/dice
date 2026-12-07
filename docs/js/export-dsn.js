// Export a theme as a Foundry VTT module for Dice So Nice!
import { getDieGeometry } from './geometry.js';
import { S as PREVIEW_S } from './scene.js';
import { renderLabelImage, renderTextureImage, shapeOf, labelText, DIE_TYPES, bodyOpacity, roomOnFace, FACE_FILL } from './faces.js';
import { MATERIAL_PRESETS } from './materials.js';
import { DSN_FONT_SCALE } from './dsn/factory.js';
import { slug, moduleIdFor, effectLabel } from './naming.js';

// files copied into the module so effects run inside Dice So Nice (paths relative to docs/js/)
const RUNTIME_FILES = {
  'scripts/js/foundry-favorites.js': './foundry-favorites.js', // every module: favorite dice and dice per roll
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
  'scripts/vendor/three.module.js': '../vendor/export-three/three.module.js',
  'scripts/vendor/three.core.js': '../vendor/export-three/three.core.js',
  'scripts/vendor/GLTFLoader.js': '../vendor/export-three/GLTFLoader.js',
  'scripts/vendor/utils/BufferGeometryUtils.js': '../vendor/export-three/utils/BufferGeometryUtils.js',
  'scripts/vendor/utils/SkeletonUtils.js': '../vendor/export-three/utils/SkeletonUtils.js',
  'scripts/vendor/LICENSE-three.txt': '../vendor/export-three/LICENSE',
  'scripts/models/fist.glb': '../models/fist.glb',
  'scripts/models/ferret.glb': '../models/ferret.glb',
};

/** Which d20 results trigger a slot ('max' -> 20, 'min' -> 1, or a list). */
function triggerResults(cfg, fallback) {
  const rule = Array.isArray(cfg) ? cfg[0] : cfg;
  const dice = rule.dice || ['d20'];
  const v = rule.value ?? fallback;
  const sides = { d4: 4, d6: 6, d8: 8, d10: 10, d12: 12, d20: 20, d100: 100 };
  return dice.map((d) => ({ diceType: d, onResult: (v === 'max' ? [sides[d]] : v === 'min' ? [1] : v).map(String) }));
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
  labelMode = theme.labelMode || labelMode; // a theme can insist on image labels (lettering effects, special fonts)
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
  // materials: Dice So Nice's "pristine" is a physical material, so our hook can set everything we use
  // Every value Dice So Nice's pristine base sets is written out, so nothing of that base survives that Dice Forge's
  // own material doesn't have: pristine is clear-coated (clearcoat 1, roughness 0.1), so a preset without a clear coat
  // (wood, metal, frosted…) came out glossy in Foundry. `forge check` compares the two (Foundry parity).
  const surface = { clearcoat: 0, clearcoatRoughness: 0, ...(MATERIAL_PRESETS[theme.material] || MATERIAL_PRESETS.plastic), ...(theme.surface || {}) };
  // effects: crit / fumble become Dice So Nice special effects
  const effects = [];
  for (const [kind, fallback] of [['crit', 'max'], ['fumble', 'min']]) {
    const cfg = theme.effects?.[kind];
    if (cfg) effects.push({ kind, id: `${setId}-${kind}`, name: `${name}: ${effectLabel(cfg, kind).toLowerCase()}`, cfg: JSON.parse(JSON.stringify(cfg)), triggers: triggerResults(cfg, fallback) });
  }
  const colorset = {
    name: setId,
    description: name,
    category: theme.category || 'Custom',
    foreground: theme.foreground,
    background: theme.background,
    outline: theme.outline || 'none',
    // 'none' draws dark edge lines in Dice So Nice: use the body colour for a seamless edge
    edge: theme.edge && theme.edge !== 'none' ? theme.edge : (Array.isArray(theme.background) ? theme.background[0] : theme.background),
    texture: texture ? texture.id : 'none',
    material: 'pristine', // base for our material hook (see surface)
    font: theme.font?.family || 'Arial',
    fontScale: dsnFontScale(theme),
    visibility: 'visible',
  };
  if (theme.texture) colorset.textureComposite = theme.texture.composite || 'source-over';
  // Dice So Nice 6 dice roles (damage types…) this set claims by default: the GM's Dice Roles table can still override
  const roles = [].concat(theme.role || []);
  return { id: setId, name, roles, textGlow: labelMode !== 'image' && !!theme.emissive, texture, colorset, presets, surface, opacity: bodyOpacity(theme), sculpt: theme.sculpt || null, gild: theme.gild || null, foreground: theme.foreground, background: Array.isArray(theme.background) ? theme.background[0] : theme.background, effects, font: theme.font?.url ? { family: theme.font.family, weight: theme.font.weight, url: theme.font.url } : null };
}

function diceScript(title, sets, { defaults, runtime = './js/forge-runtime.js', version = '', moduleId = '' }) {
  return `// Generated by Dice Forge — Dice So Nice! dice: ${title.replace(/[\r\n]/g, ' ')}
import { DiceSystem, DiceSFX } from '../../../dice-so-nice/api.js';
import { installFavorites } from ${JSON.stringify(runtime.replace('forge-runtime.js', 'foundry-favorites.js'))};

// One entry per dice set: system + colorset + presets, material settings and special effects.
const SETS = ${JSON.stringify(sets, null, 1)};
// Effects play this much larger than their size relative to the die in Dice Forge (they read small at the table).
const FX_SCALE = 1.3;
// Register effects as Dice So Nice defaults (d20 = 20 / 1)? Off for multi-set packs: each player picks their own.
const SET_DEFAULTS = ${defaults};

console.info(${JSON.stringify(`%c${title} — Dice Forge build ${version}`)}, 'color:#b79cff');

// ---------- effects follow the dice set ----------
// When a player switches their d20 to one of our character sets and saves Dice So Nice's settings, the set they were
// following loses its crit and fumble lines, and the new set's take their place. Overrides always win: a crit or fumble
// slot the player filled with anything else (another set's effect, another module's) is left alone, and nothing changes
// until they switch sets again (also across reloads: the set being followed is kept in a user flag). Each player can
// turn it off ("Effects follow my dice set"). Every Dice Forge module shares one coordinator (the first one loaded
// owns the setting and the hooks), so packs and single sets agree.
const SWAP = (globalThis.__diceForgeSwap ||= { owner: ${JSON.stringify(moduleId)}, sets: new Map(), effects: new Set() });
SWAP.roleFx ||= new Map(); // elemental sets' crits, by dice set id (see makeMaxDamage)
SWAP.names ||= new Map();  // dice set id -> name, for the favorites window
SWAP.roles ||= new Set();  // damage types our sets claim: rules for particular rolls leave those dice elemental
if (SWAP.owner === ${JSON.stringify(moduleId)}) {
  // favorite dice sets and dice for particular rolls (foundry-favorites.js)
  installFavorites(SWAP);
  const SETTING = 'followSet';
  const enabled = () => { try { return game.settings.get(SWAP.owner, SETTING) !== false; } catch { return true; } };
  const flag = (k) => game.user.getFlag('dice-so-nice', k);
  // the dice set on the player's d20 (its own tab, else the global one)
  const d20System = () => { const a = flag('appearance') || {}; return a.d20?.system || a.global?.system || null; };
  let lastSystem;
  // Dice So Nice keeps the packages' default lines private (bundled), so record them as they are registered: modules
  // add them from diceSoNiceReady, which comes after diceSoNiceInit. Cleaned the way Dice So Nice cleans them.
  const defaults = [];
  Hooks.once('diceSoNiceInit', (dice3d) => {
    const add = dice3d?.addSFXDefaults;
    if (typeof add !== 'function') return;
    dice3d.addSFXDefaults = function (lines) {
      for (const line of lines || []) {
        const clean = foundry.utils.deepClone(line);
        clean.options = { ...(clean.options ?? {}) };
        delete clean.options.isGlobal;
        defaults.push(clean);
      }
      return add.call(this, lines);
    };
  });
  async function currentList() {
    if (flag('saved')?.sfx) return foundry.utils.deepClone(flag('sfxList') || []);
    // never saved: they're on the packages' default lines, so start from those
    return foundry.utils.deepClone(defaults);
  }
  // two lines fire on the same roll (same die type, a shared result)
  const sameSlot = (a, b) => a.mode !== 'advanced' && a.diceType === b.diceType && [].concat(a.onResult).some((r) => [].concat(b.onResult).map(String).includes(String(r)));
  // the list as it was before the latest save: a line that wasn't in it was just picked by the player
  // (Dice So Nice's form saves basic lines with mode 'basic', packages register them without a mode: the same line)
  const lineKey = (l) => l.mode === 'advanced' ? ['advanced', l.formula, l.specialEffect].join('/') : [l.diceType, [].concat(l.onResult).join('|'), l.specialEffect].join('/');
  let known = null;
  async function follow() {
    if (typeof game.user?.getFlag !== 'function') return; // not in Foundry (Dice Forge's previewer)
    const system = d20System();
    let list = await currentList();
    if (!Array.isArray(list)) list = Object.values(list);
    const before = known;
    known = new Set(list.map(lineKey));
    if (system === lastSystem) return;           // only a change of dice set does anything
    lastSystem = system;
    if (!enabled()) return;
    const set = SWAP.sets.get(system);
    if (!set?.effects.length) return;            // not one of our character sets: leave everything as it is
    const followed = game.user.getFlag(SWAP.owner, 'followed');
    if (followed === system) return;             // already following it: whatever they changed since is theirs
    // drop the lines the set we were following put there (only those, and not ones re-picked in this very save)
    const prevIds = new Set((SWAP.sets.get(followed)?.effects || []).map((e) => e.id));
    const next = list.filter((l) => !(prevIds.has(l.specialEffect) && (!before || before.has(lineKey(l)))));
    // the new set fills its slots (nat 20, nat 1) unless the player already put something there
    let added = 0;
    for (const e of set.effects) for (const t of e.triggers) {
      // (the max-damage line shares the d20 = 20 slot without competing: it only plays on elemental dice)
      if (next.some((l) => l.specialEffect !== MAX_ID && sameSlot(l, t))) continue;
      next.push({ mode: 'basic', ...t, specialEffect: e.id, options: {} });
      added++;
    }
    await game.user.setFlag(SWAP.owner, 'followed', system);
    known = new Set(next.map(lineKey));
    if (JSON.stringify(next) === JSON.stringify(list)) return;
    await game.user.unsetFlag('dice-so-nice', 'sfxList');
    await game.user.setFlag('dice-so-nice', 'sfxList', next);
    await game.user.setFlag('dice-so-nice', 'saved', { ...(flag('saved') || {}), sfx: true });
    if (added) ui.notifications?.info(set.name + ': its ' + (added > 1 ? 'critical and fumble effects are' : 'effect is') + ' now on your d20 (change it any time in Dice So Nice\\'s settings).');
  }
  // Max damage on elemental dice: on by default. The lines are added once (a user flag remembers it), so a player who
  // deletes them in Dice So Nice's settings keeps them deleted; the setting adds or removes them on demand.
  const MAX_SETTING = 'maxDamage';
  const maxEnabled = () => { try { return game.settings.get(SWAP.owner, MAX_SETTING) !== false; } catch { return true; } };
  async function maxDamage(changed) {
    if (typeof game.user?.getFlag !== 'function' || !SWAP.roleFx.size) return;
    const on = maxEnabled();
    if (!changed && game.user.getFlag(SWAP.owner, 'maxDamage') === on) return; // already applied: their list is theirs
    let list = await currentList();
    if (!Array.isArray(list)) list = Object.values(list);
    const next = list.filter((l) => l.specialEffect !== MAX_ID);
    if (on) {
      // the max of every die type an elemental set covers (d4…d20)
      const lines = new Map();
      for (const { effect } of SWAP.roleFx.values()) for (const t of effect.triggers) lines.set(t.diceType + '/' + t.onResult, t);
      for (const t of lines.values()) next.push({ mode: 'basic', ...t, specialEffect: MAX_ID, options: {} });
    }
    await game.user.setFlag(SWAP.owner, 'maxDamage', on);
    if (JSON.stringify(next) === JSON.stringify(list)) return;
    await game.user.unsetFlag('dice-so-nice', 'sfxList');
    await game.user.setFlag('dice-so-nice', 'sfxList', next);
    await game.user.setFlag('dice-so-nice', 'saved', { ...(flag('saved') || {}), sfx: true });
    if (on && !changed) ui.notifications?.info("Elemental dice: rolling max damage now sets off the element (turn it off in Dice Forge's module settings).");
  }
  Hooks.once('init', () => {
    game.settings?.register?.(SWAP.owner, SETTING, {
      name: 'Effects follow my dice set',
      hint: "When you switch your d20 to one of these character dice sets, its critical and fumble effects replace the previous set's. Effects you picked yourself are never changed.",
      scope: 'client', config: true, type: Boolean, default: true,
    });
    game.settings?.register?.(SWAP.owner, MAX_SETTING, {
      name: 'Max damage effects on elemental dice',
      hint: "When an elemental damage die (fire, acid, frost…) rolls its highest face, it sets off its element. Only elemental dice: your other dice and effects are untouched. Adds or removes the lines in Dice So Nice's special effects.",
      scope: 'client', config: true, type: Boolean, default: true,
      onChange: () => maxDamage(true).catch((e) => console.warn('Dice Forge: max damage', e)),
    });
  });
  // Dice So Nice saves the look first and the effects list after it: act once its save has settled
  let timer = null;
  Hooks.on('updateUser', (user, changes) => {
    if (user.id !== game.user?.id || !changes.flags?.['dice-so-nice']) return;
    clearTimeout(timer);
    timer = setTimeout(() => follow().catch((e) => console.warn('Dice Forge: effects swap', e)), 800);
  });
  // each module calls kick() once its sets are registered; the first check runs after the last of them
  let kickTimer = null;
  SWAP.kick = () => { clearTimeout(kickTimer); kickTimer = setTimeout(() => follow().catch((e) => console.warn('Dice Forge: effects swap', e)).then(() => maxDamage(false)).catch((e) => console.warn('Dice Forge: max damage', e)), 500); };
}

let runtime = null;
const loadRuntime = () => (runtime ||= import(${JSON.stringify(runtime)}));
// sculpted pieces (gold frames, glowing cores, fireworks inside the dice); loaded up front when a set uses them
let sculpt = null;

/** Start one of our effects on a Dice So Nice special effect instance (load: the runtime of the module that owns it). */
async function startStage(sfx, effect, load) {
  const rt = await load();
  await rt.preload();
  await rt.warmUp(sfx.box); // first time only: compile shaders before animating
  sfx.stage = new rt.ForgeStage(sfx.box, sfx.dicemesh, effect.cfg, effect.kind, FX_SCALE);
  sfx.renderReady = true;
}

/** One Dice So Nice special effect per crit/fumble; the animation itself is Dice Forge's effect code. */
function makeEffect(effect) {
  return class extends DiceSFX {
    static id = effect.id;
    static specialEffectName = effect.name;
    static async init() {
      const rt = await loadRuntime();
      await rt.preload();
      return true;
    }
    async play() { await startStage(this, effect, loadRuntime); }
    render() {
      if (!this.renderReady) return;
      if (this.stage.update()) this.destroy();
    }
    destroy() {
      this.stage?.dispose();
      this.destroyed = true;
    }
  };
}

// ---------- max damage on elemental dice ----------
// Dice So Nice's effect lines only know a die type and a result ("d6 shows 6"), not the die's damage type, so one line
// per element would fire on every 6. Instead one shared effect sits on each die type's max: it looks up the set of the
// die that rolled it (Dice So Nice tags each die with its dice set) and plays that element's crit, or nothing at all
// for a die that isn't elemental. Sets register their crit in SWAP.roleFx; the first module to need it adds the effect.
const MAX_ID = 'dice-forge-max-damage';
function makeMaxDamage() {
  return class extends DiceSFX {
    static id = MAX_ID;
    static specialEffectName = 'Dice Forge: elemental dice, max damage (only plays on elemental dice)';
    static async init() { return true; }
    async play() {
      const fx = SWAP.roleFx.get(this.dicemesh?.userData?.system);
      if (!fx) return false; // not an elemental die: Dice So Nice drops an effect whose play() returns false
      await startStage(this, fx.effect, fx.load);
    }
    render() {
      if (!this.renderReady) return;
      if (this.stage.update()) this.destroy();
    }
    destroy() {
      this.stage?.dispose();
      this.destroyed = true;
    }
  };
}

function surfaceCallback(set) {
  return (diceType, material) => {
    for (const [k, v] of Object.entries(set.surface)) {
      if (!(k in material) || material[k] === undefined) continue;
      if (Array.isArray(v) && Array.isArray(material[k])) material[k] = [...v];
      else if (typeof v === 'number' || typeof v === 'boolean') material[k] = v;
      else if (typeof v === 'string' && material[k]?.isColor) material[k].set(v);
    }
    // glass bodies (transmission): keep the numerals solid
    if (set.surface.transmission && sculpt && material.map) material.transmissionMap = sculpt.numeralMask(material.map, set.background, set.foreground) || null;
    // our values replace Dice So Nice's own roughness/metalness textures
    if ('roughness' in set.surface && 'roughnessMap' in material) material.roughnessMap = null;
    if ('metalness' in set.surface && 'metalnessMap' in material) material.metalnessMap = null;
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
      const base = PREVIEW_R[diceType] || 1.25, th = set.surface.thickness, ad = set.surface.attenuationDistance;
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
// Dice Forge's die sizes (geometry.js) and its world scale (scene.js S), for the conversion above
const PREVIEW_R = ${JSON.stringify(Object.fromEntries(DIE_TYPES.map((t) => [t, getDieGeometry(shapeOf(t)).radius])))};
const PREVIEW_S = ${PREVIEW_S};

Hooks.once('diceSoNiceReady', async (dice3d) => {
  const SHAPES = { d4: 'd4', d6: 'd6', d8: 'd8', d10: 'd10', d12: 'd12', d20: 'd20', d100: 'd10' };
  // web fonts used by text labels (styles/fonts.css imports them): wait until they're usable before Dice So Nice draws
  await Promise.all(SETS.filter((s) => s.font).map((s) => document.fonts?.load(\`\${s.font.weight || 400} 64px "\${s.font.family}"\`).catch(() => {})));
  const defaults = [];
  if (SETS.some((s) => s.sculpt || s.gild || s.surface.transmission || s.opacity < 1)) {
    sculpt = await import(${JSON.stringify(runtime.replace('forge-runtime.js', 'sculpt.js'))});
    // dress our dice as Dice So Nice builds them (board, showcase and settings previews alike)
    // on the class, not the instance: Dice So Nice 6.4 builds a new DiceFactory after diceSoNiceReady, which would drop
    // an instance wrapper (and every set's sculpted insides with it). Each Dice Forge module adds its own link.
    const factory = dice3d.DiceFactory, target = factory && Object.getPrototypeOf(factory), create = target?.create;
    if (create) target.create = async function (cache, type, appearance, ...rest) {
      const mesh = await create.call(this, cache, type, appearance, ...rest);
      const set = SETS.find((s) => s.id === appearance?.system);
      if (set?.sculpt && mesh && !mesh.userData.forgeSculpted) { // once, even if the same pack is loaded twice
        try {
          mesh.userData.forgeSculpted = true;
          sculpt.decorate(mesh, set.sculpt);
          if (sculpt.isAnimated(set.sculpt) && game.dice3d?.box?.diceScene) game.dice3d.box.diceScene.animatedDiceDetected = true;
        } catch (e) { console.warn('Dice Forge: could not sculpt', type, e); }
      }
      return mesh;
    };
  }
  for (const set of SETS) {
    const system = new DiceSystem(set.id, set.name, 'default', 'Dice Forge');
    SWAP.names.set(set.id, set.name);
    for (const role of set.roles || []) SWAP.roles.add(role);
    system.registerProcessMaterialCallback(surfaceCallback(set));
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
      if (set.textGlow && preset.emissiveIntensity) preset.emissiveIntensity *= dice3d.DiceFactory?.realisticLighting ? 3.1 : 1.67;
      const shape = p.shape || SHAPES[p.type];
      delete preset.shape;
      dice3d.addDicePreset(preset, shape);
    }
    for (const effect of set.effects) {
      await dice3d.addSFXMode(makeEffect(effect));
      // an elemental set's crit goes through the shared max-damage effect instead: as a plain line ("d6 shows 6") it
      // would fire on every die. It stays on the list for players who want to pick it by hand.
      if (set.roles?.length && effect.kind === 'crit') { SWAP.roleFx.set(set.id, { effect, load: loadRuntime }); continue; }
      for (const t of effect.triggers) defaults.push({ ...t, specialEffect: effect.id });
    }
    // character sets (no damage role) take part in "effects follow my dice set"
    if (!set.roles?.length && set.effects.length) {
      SWAP.sets.set(set.id, { name: set.name, effects: set.effects.map((e) => ({ id: e.id, triggers: e.triggers })) });
      for (const e of set.effects) SWAP.effects.add(e.id);
    }
  }
  if (SWAP.roleFx.size && !SWAP.maxDamage) { SWAP.maxDamage = makeMaxDamage(); await dice3d.addSFXMode(SWAP.maxDamage); }
  // players who already customised their effects pick them in Dice So Nice's settings
  if (SET_DEFAULTS && defaults.length) dice3d.addSFXDefaults(defaults);
  // recommended by Dice So Nice: load the images now so the first roll with a set doesn't stall
  for (const set of SETS) await dice3d.preloadPresets?.(set.id);
  SWAP.kick?.();
});
`;
}

/**
 * Build a Foundry module holding one or more dice sets.
 * sets: [{ theme, assets }]. options: moduleId, title, description, version, hostBase, labelMode.
 * A single set keeps the classic layout and registers its effects as defaults.
 */
export async function buildDsnBundle(sets, options = {}) {
  const JSZip = await ensureJSZip();
  const single = sets.length === 1;
  const id = options.moduleId || moduleIdFor(sets[0].theme);
  const title = options.title || sets[0].theme.name || id;
  const labelMode = options.labelMode || 'image';
  const zip = new JSZip();
  const root = zip.folder(id);
  const base = `modules/${id}`;
  const built = sets.map(({ theme, assets }) => {
    const setId = single ? id : slug(theme.id || theme.name) + '-dice';
    return buildSet(root, base, theme, assets, setId, labelMode, single ? '' : `sets/${setId}`);
  });
  // runtime lives in a version-named folder: browsers cache module scripts by URL, so updates must change the URL
  const rtDir = `scripts/rt-${String(options.version || '1.0.0').replace(/[^0-9a-z]+/gi, '-')}`;
  // the effects runtime when a set needs it; favorites (the coordinator's, see diceScript) in every module
  const needsRuntime = built.some((b) => b.effects.length || b.sculpt || b.surface?.transmission);
  for (const [dest, src] of Object.entries(RUNTIME_FILES)) {
    if (!needsRuntime && src !== './foundry-favorites.js') continue;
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
  root.file(entry, diceScript(title, built, { defaults: single, runtime: './js/forge-runtime.js', version: options.version || '1.0.0', moduleId: id }));
  const fonts = [...new Set(built.filter((b) => b.font).map((b) => b.font.url))];
  if (fonts.length) root.file('styles/fonts.css', fonts.map((u) => `@import url("${u}");`).join('\n') + '\n');
  const manifest = {
    id,
    title: `${title} (Dice So Nice!)`,
    description: options.description || (single ? sets[0].theme.description : '') || `Custom dice for Dice So Nice!, made with Dice Forge.`,
    version: options.version || '1.0.0',
    authors: [{ name: sets[0].theme.author || 'Dice Forge' }],
    compatibility: { minimum: '12', verified: '14' },
    esmodules: [entry],
    ...(built.some((b) => b.font) ? { styles: ['styles/fonts.css'] } : {}),
    relationships: { requires: [{ id: 'dice-so-nice', type: 'module' }] },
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
  const list = built.map((b) => `- **${b.name}**` + (b.effects.length ? ` — effects: ${b.effects.map((e) => e.name).join(', ')}` : '')).join('\n');
  const fxNote = single
    ? (built[0].effects.length ? '\n\nIts special effects are set as defaults for a d20 rolling 20 / 1; if you already customised your Dice So Nice special effects, add them in *Dice So Nice! settings → Special Effects*.' : '')
    : '\n\nEach player picks their dice in *Dice So Nice! settings → Appearance* and adds their crit / fumble under *Special Effects* (d20 = 20 / d20 = 1).';
  const favNote = '\n\n**Favorite dice**: *Module settings → Favorite dice* saves the dice you have on and swaps between them (also `/dice <name>` in chat, a key, or the macro `DiceForge.favorites.use("name")`), and picks dice for particular rolls: an ability check, saving throws, a weapon, a spell, any spell.';
  root.file('README.md', `# ${title}\n\n${manifest.description}\n\n${list}${fxNote}${favNote}\n\nInstall: Foundry Setup → Add-on Modules → Install Module (manifest URL), or unzip into \`Data/modules/\`; then enable **${manifest.title}** in your world.\n`);
  const blob = await zip.generateAsync({ type: 'blob' });
  return { blob, filename: `${id}.zip`, id };
}

/** Single-theme module (the "Download Dice So Nice! module" button). */
export function buildDsnModule(theme, assets, options = {}) {
  return buildDsnBundle([{ theme, assets }], options);
}
