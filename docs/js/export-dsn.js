// Export a theme as a Foundry VTT module for Dice So Nice!
import { getDieGeometry } from './geometry.js';
import { renderLabelImage, renderTextureImage, shapeOf, labelText, DIE_TYPES, bodyOpacity } from './faces.js';
import { MATERIAL_PRESETS } from './materials.js';

// files copied into the module so effects run inside Dice So Nice (paths relative to docs/js/)
const RUNTIME_FILES = {
  'scripts/js/forge-runtime.js': './forge-runtime.js',
  'scripts/js/fx3d.js': './fx3d.js',
  'scripts/js/particles.js': './particles.js',
  'scripts/vendor/three.module.js': '../vendor/export-three/three.module.js',
  'scripts/vendor/three.core.js': '../vendor/export-three/three.core.js',
  'scripts/vendor/GLTFLoader.js': '../vendor/export-three/GLTFLoader.js',
  'scripts/vendor/utils/BufferGeometryUtils.js': '../vendor/export-three/utils/BufferGeometryUtils.js',
  'scripts/vendor/utils/SkeletonUtils.js': '../vendor/export-three/utils/SkeletonUtils.js',
  'scripts/vendor/LICENSE-three.txt': '../vendor/export-three/LICENSE',
  'scripts/models/fist.glb': '../models/fist.glb',
};

/** Which d20 results trigger a slot ('max' -> 20, 'min' -> 1, or a list). */
function triggerResults(cfg, fallback) {
  const rule = Array.isArray(cfg) ? cfg[0] : cfg;
  const dice = rule.dice || ['d20'];
  const v = rule.value ?? fallback;
  const sides = { d4: 4, d6: 6, d8: 8, d10: 10, d12: 12, d20: 20, d100: 100 };
  return dice.map((d) => ({ diceType: d, onResult: (v === 'max' ? [sides[d]] : v === 'min' ? [1] : v).map(String) }));
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom-dice';

// toDataURL is synchronous; toBlob can stall while a WebGL loop is running.
function png(c) {
  return c.toDataURL('image/png').split(',')[1];
}
const B64 = { base64: true };

/** Labels in Dice So Nice order: index i is the face showing value i+1. */
function valuesInOrder(type) {
  const n = { d4: 4, d6: 6, d8: 8, d10: 10, d12: 12, d20: 20, d100: 10 }[type];
  return Array.from({ length: n }, (_, i) => i + 1);
}

/**
 * Build the module.
 * options.labelMode: 'image' (exact match with the preview) | 'text' (font based, lighter)
 */
export async function buildDsnModule(theme, assets, options = {}) {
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
  const JSZip = window.JSZip;
  const id = options.moduleId || slug(theme.id || theme.name) + '-dice';
  const name = theme.name || id;
  const labelMode = options.labelMode || 'image';
  const zip = new JSZip();
  const root = zip.folder(id);
  const base = `modules/${id}`;
  const files = [];

  // texture
  let textureId = 'none';
  const texCanvas = renderTextureImage(assets, 256);
  if (texCanvas) {
    textureId = `${id}-texture`;
    root.file('textures/texture.png', png(texCanvas), B64);
    files.push('textures/texture.png');
  }

  const presets = [];
  for (const type of DIE_TYPES) {
    const geo = getDieGeometry(shapeOf(type));
    const preset = { type };
    const useImages = labelMode === 'image' && type !== 'd4';
    if (useImages) {
      preset.labels = [];
      if (theme.emissive) preset.emissiveMaps = [];
      if (theme.engrave) preset.bumpMaps = [];
      for (const v of valuesInOrder(type)) {
        const faceIndex = geo.faces.findIndex((f) => f.value === v);
        // centred label (Dice So Nice positions labels on the face itself)
        const centred = { ...geo, faces: geo.faces.map((f, i) => (i === faceIndex ? { ...f, labelCenter: { x: 0.5, y: 0.5 } } : f)) };
        const lbl = renderLabelImage(theme, assets, centred, type, faceIndex, 256, 'color');
        const path = `labels/${type}/${v}.png`;
        root.file(path, png(lbl), B64);
        preset.labels.push(`${base}/${path}`);
        if (theme.engrave) {
          const bm = renderLabelImage(theme, assets, centred, type, faceIndex, 256, 'bump');
          const bpath = `labels/${type}/${v}-bump.png`;
          root.file(bpath, png(bm), B64);
          preset.bumpMaps.push(`${base}/${bpath}`);
        }
        if (theme.emissive) {
          const em = renderLabelImage(theme, assets, centred, type, faceIndex, 256, 'mask');
          const epath = `labels/${type}/${v}-emissive.png`;
          root.file(epath, png(em), B64);
          preset.emissiveMaps.push(`${base}/${epath}`);
        }
      }
    } else {
      preset.labels = valuesInOrder(type).map((v) => labelText(type, v));
      // custom images still win on text mode
      const custom = theme.labels?.[type] || {};
      for (const [val, spec] of Object.entries(custom)) {
        if (type === 'd4') continue;
        const v = Number(val);
        const faceIndex = geo.faces.findIndex((f) => f.value === v);
        if (faceIndex < 0) continue;
        const centred = { ...geo, faces: geo.faces.map((f, i) => (i === faceIndex ? { ...f, labelCenter: { x: 0.5, y: 0.5 } } : f)) };
        const lbl = renderLabelImage(theme, assets, centred, type, faceIndex, 256, 'color');
        const path = `labels/${type}/${v}.png`;
        root.file(path, png(lbl), B64);
        preset.labels[v - 1] = `${base}/${path}`;
        void spec;
      }
    }
    if (theme.emissive && preset.emissiveMaps) {
      preset.emissive = theme.emissive.color || '#ffffff';
      preset.emissiveIntensity = theme.emissive.intensity ?? 1;
    }
    presets.push(preset);
  }

  // ---- materials: Dice So Nice's "pristine" is a physical material, so our hook can set everything we use
  const surface = { ...(MATERIAL_PRESETS[theme.material] || MATERIAL_PRESETS.plastic), ...(theme.surface || {}) };
  const opacity = bodyOpacity(theme);

  // ---- effects: crit / fumble become Dice So Nice special effects
  const effects = [];
  for (const [kind, fallback] of [['crit', 'max'], ['fumble', 'min']]) {
    const cfg = theme.effects?.[kind];
    if (cfg) effects.push({ kind, id: `${id}-${kind}`, name: `${name}: ${kind === 'crit' ? 'critical' : 'fumble'}`, cfg, triggers: triggerResults(cfg, fallback) });
  }
  if (effects.length) {
    for (const [dest, src] of Object.entries(RUNTIME_FILES)) {
      const res = await fetch(new URL(src, import.meta.url));
      if (!res.ok) throw new Error('Missing runtime file ' + src);
      root.file(dest, await res.arrayBuffer());
    }
  }

  const colorset = {
    name: id,
    description: name,
    category: theme.category || 'Custom',
    foreground: theme.foreground,
    background: theme.background,
    outline: theme.outline || 'none',
    edge: theme.edge || 'none',
    texture: textureId,
    material: 'pristine', // base for our material hook (see SURFACE below)
    font: theme.font?.family || 'Arial',
    fontScale: theme.fontScale || {},
    visibility: 'visible',
  };
  if (theme.texture) colorset.textureComposite = theme.texture.composite || 'source-over';

  const script = `// Generated by Dice Forge — Dice So Nice! theme "${name.replace(/"/g, '\\"')}"
import { DiceSystem, DiceSFX } from '../../dice-so-nice/api.js';

const MODULE_ID = ${JSON.stringify(id)};
const SYSTEM_NAME = ${JSON.stringify(name)};
const TEXTURE = ${texCanvas ? JSON.stringify({ id: textureId, name: name + ' texture', composite: theme.texture.composite || 'source-over', source: `${base}/textures/texture.png` }) : 'null'};
const COLORSET = ${JSON.stringify(colorset, null, 2)};
const PRESETS = ${JSON.stringify(presets, null, 2)};
// material settings applied on top of Dice So Nice's material (roughness, metalness, clearcoat, opacity…)
const SURFACE = ${JSON.stringify(surface)};
const OPACITY = ${opacity};
const EFFECTS = ${JSON.stringify(effects.map(({ kind, id, name, cfg, triggers }) => ({ kind, id, name, cfg, triggers })), null, 2)};

let runtime = null;
const loadRuntime = () => (runtime ||= import('./js/forge-runtime.js'));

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
    async play() {
      const { ForgeStage } = await loadRuntime();
      this.stage = new ForgeStage(this.box, this.dicemesh, effect.cfg, effect.kind);
      this.renderReady = true;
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

Hooks.once('diceSoNiceReady', async (dice3d) => {
  const system = new DiceSystem(MODULE_ID, SYSTEM_NAME, 'default', 'Dice Forge');
  system.registerProcessMaterialCallback((diceType, material) => {
    for (const [k, v] of Object.entries(SURFACE)) {
      if (!(k in material) || material[k] === undefined) continue;
      if (Array.isArray(v) && Array.isArray(material[k])) material[k] = [...v];
      else if (typeof v === 'number' || typeof v === 'boolean') material[k] = v;
    }
    // our values replace Dice So Nice's own roughness/metalness textures
    if ('roughness' in SURFACE && 'roughnessMap' in material) material.roughnessMap = null;
    if ('metalness' in SURFACE && 'metalnessMap' in material) material.metalnessMap = null;
    if (OPACITY < 1) { material.transparent = true; material.opacity = OPACITY; }
    material.needsUpdate = true;
  });
  dice3d.addSystem(system, 'default');
  if (TEXTURE) await dice3d.addTexture(TEXTURE.id, { name: TEXTURE.name, composite: TEXTURE.composite, source: TEXTURE.source });
  await dice3d.addColorset(COLORSET, 'default');
  const SHAPES = { d4: 'd4', d6: 'd6', d8: 'd8', d10: 'd10', d12: 'd12', d20: 'd20', d100: 'd10' };
  for (const p of PRESETS) {
    const preset = { ...p, system: MODULE_ID, colorset: COLORSET.name };
    if (preset.emissive) preset.emissive = parseInt(String(preset.emissive).replace('#', ''), 16);
    dice3d.addDicePreset(preset, SHAPES[p.type]);
  }
  // special effects + defaults (players who already customised their effects pick them in Dice So Nice's settings)
  const defaults = [];
  for (const effect of EFFECTS) {
    await dice3d.addSFXMode(makeEffect(effect));
    for (const t of effect.triggers) defaults.push({ ...t, specialEffect: effect.id });
  }
  if (defaults.length) dice3d.addSFXDefaults(defaults);
});
`;
  root.file('scripts/dice.js', script);

  const manifest = {
    id,
    title: `${name} (Dice So Nice!)`,
    description: theme.description || `Custom dice for Dice So Nice!, made with Dice Forge.`,
    version: options.version || '1.0.0',
    authors: [{ name: theme.author || 'Dice Forge' }],
    compatibility: { minimum: '12', verified: '14' },
    esmodules: ['scripts/dice.js'],
    relationships: { requires: [{ id: 'dice-so-nice', type: 'module' }] },
  };
  // hosted modules: Foundry installs/updates from these links
  if (options.hostBase) {
    manifest.url = options.hostBase;
    manifest.manifest = `${options.hostBase}${id}/module.json`;
    manifest.download = `${options.hostBase}${id}/${id}.zip`;
  }
  root.file('module.json', JSON.stringify(manifest, null, 2));
  root.file('theme.json', JSON.stringify(theme, null, 2));
  const fxNote = effects.length ? `\n\nSpecial effects: ${effects.map((e) => `**${e.name}**`).join(', ')}. They are set as defaults for a d20 rolling 20 / 1; if you already customised your Dice So Nice special effects, add them in *Dice So Nice! settings → Special Effects*.` : '';
  root.file('README.md', `# ${name}\n\n${theme.description || ''}\n\nInstall: unzip into your Foundry \`Data/modules/\` folder, enable **${manifest.title}** in your world, then in *Dice So Nice! settings* choose the **${name}** dice preset (and the **${name}** colorset).${fxNote}\n`);

  const blob = await zip.generateAsync({ type: 'blob' });
  return { blob, filename: `${id}.zip`, id };
}
