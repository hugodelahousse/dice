// Runs Dice So Nice packs (Foundry modules) inside Dice Forge.
// - a service worker (sw.js) serves the pack's files at modules/<id>/...
// - Foundry-ish globals (Hooks, game, foundry, CONFIG, ui) and a game.dice3d stand-in collect what the pack registers
// - registrations are converted into Dice Forge themes; special effects (DiceSFX classes) are kept to run in our scene
import { DiceSystem } from './api.js';

const SITE = new URL('../../', import.meta.url); // site root (where index.html and sw.js live)
const CACHE = 'dsn-packs-v1';
const MIME = { js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', css: 'text/css', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', glb: 'model/gltf-binary', gltf: 'model/gltf+json', bin: 'application/octet-stream', ogg: 'audio/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf' };
const IMG = /\.(png|jpe?g|webp|gif|svg)(\?.*)?$/i;

// ---------------------------------------------------------------- Foundry-ish globals
function mergeObject(original, other = {}, opts = {}) {
  const out = opts.inplace === false || opts.inplace === undefined ? structuredCloneSafe(original) : original;
  for (const [k, v] of Object.entries(other || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object') out[k] = mergeObject(out[k], v, { inplace: true });
    else out[k] = v;
  }
  return out;
}
function structuredCloneSafe(o) {
  try { return structuredClone(o); } catch { return { ...o }; }
}

class HooksImpl {
  constructor() { this.events = new Map(); this.onceIds = new Set(); this.nextId = 1; }
  on(name, fn) { const id = this.nextId++; (this.events.get(name) || this.events.set(name, []).get(name)).push({ id, fn }); return id; }
  once(name, fn) { const id = this.on(name, fn); this.onceIds.add(id); return id; }
  off(name, fnOrId) { const l = this.events.get(name) || []; this.events.set(name, l.filter((h) => h.fn !== fnOrId && h.id !== fnOrId)); }
  async callAllAsync(name, ...args) {
    for (const h of [...(this.events.get(name) || [])]) {
      if (this.onceIds.has(h.id)) this.off(name, h.id);
      await h.fn(...args);
    }
  }
  callAll(name, ...args) { for (const h of [...(this.events.get(name) || [])]) { if (this.onceIds.has(h.id)) this.off(name, h.id); h.fn(...args); } return true; }
  call(name, ...args) { for (const h of [...(this.events.get(name) || [])]) { if (this.onceIds.has(h.id)) this.off(name, h.id); if (h.fn(...args) === false) return false; } return true; }
}

class Dice3DStandIn {
  constructor() {
    this.systems = new Map();
    this.colorsets = {};
    this.textures = {};
    this.presets = [];
    this.shapes = {};
    this.sfxModes = {};
    this.sfxDefaults = [];
    this.sfxTriggers = {};
    this.pending = [];
    this.uniforms = { time: { value: 0 } };
    this.DiceFactory = { baseScale: 0.016, systems: this.systems };
  }
  isEnabled() { return true; }
  addSystem(system) {
    const s = system instanceof DiceSystem || system?.processMaterial ? system : new DiceSystem(system.id, system.name, 'default', system.group);
    this.systems.set(s.id, s);
  }
  addColorset(colorset) { this.colorsets[colorset.name] = { ...colorset }; return Promise.resolve(); }
  addTexture(id, data) { this.textures[id] = { ...data }; return Promise.resolve(); }
  addDicePreset(preset, shape) {
    this.presets.push({ ...preset, shape: shape || preset.shape });
    this.systems.get(preset.system)?.dice.set(preset.type, preset);
  }
  addDiceShape(bundle) { this.shapes[bundle?.name] = bundle; return true; }
  addSFXMode(cls) {
    if (!cls?.id) return Promise.resolve();
    this.sfxModes[cls.id] = cls;
    const p = Promise.resolve(cls.init?.()).catch((e) => console.warn('SFX init failed', cls.id, e));
    this.pending.push(p);
    return p;
  }
  addSFXDefaults(lines) { this.sfxDefaults.push(...(lines || [])); }
  addSFXTrigger(id, name, results) { this.sfxTriggers[id] = { name, results }; }
  getSFXModes() { return Object.fromEntries(Object.values(this.sfxModes).map((c) => [c.id, game.i18n.localize(c.specialEffectName || c.id)])); }
  preloadPresets() { return Promise.resolve(); }
  showExtraDiceByDefault() {}
  showForRoll() { return Promise.resolve(true); }
  animateRoll() { return Promise.resolve(true); }
}

let i18n = {};
function installGlobals(dice3d) {
  const g = globalThis;
  g.Hooks = new HooksImpl();
  g.game = {
    dice3d,
    user: { id: 'preview', isGM: true, name: 'Preview', color: '#ffffff' },
    i18n: { localize: (k) => i18n[k] ?? k, format: (k, d) => (i18n[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => d?.[x] ?? '') },
    settings: { register() {}, registerMenu() {}, get: () => undefined, set: () => Promise.resolve() },
    modules: new Map(),
    audio: { pending: [] },
    system: { id: 'dnd5e' },
    ready: true,
  };
  g.foundry = {
    utils: { mergeObject, deepClone: structuredCloneSafe, duplicate: (o) => JSON.parse(JSON.stringify(o)), randomID: () => Math.random().toString(36).slice(2, 18) },
    audio: { AudioHelper: { play: ({ src, volume = 0.5 } = {}) => { try { const a = new Audio(new URL(src, SITE)); a.volume = Math.min(1, volume); a.play().catch(() => {}); } catch {} }, preloadSound: () => Promise.resolve() } },
    dice: { terms: { Die: class Die {}, DiceTerm: class DiceTerm {} } },
  };
  g.CONFIG = { Dice: { terms: {}, types: [] } };
  g.Die = g.Die || g.foundry.dice.terms.Die;
  g.ui = { notifications: { info: console.info, warn: console.warn, error: console.error } };
}

// ---------------------------------------------------------------- service worker
let swReady = null;
export function ensureServiceWorker() {
  if (swReady) return swReady;
  swReady = (async () => {
    if (!('serviceWorker' in navigator)) throw new Error('This browser cannot load packs (no service worker support).');
    await navigator.serviceWorker.register(new URL('sw.js', SITE), { scope: SITE.pathname });
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
    }
  })();
  return swReady;
}

async function loadJSZip() {
  if (window.JSZip) return window.JSZip;
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('vendor/jszip.min.js', SITE).href;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Could not load JSZip'));
    document.head.appendChild(s);
  });
  return window.JSZip;
}

// ---------------------------------------------------------------- loading a pack
/**
 * Load a Dice So Nice pack (a Foundry module .zip, File/Blob/ArrayBuffer).
 * Returns { id, title, themes: [...], sfx: { id: { name, cls } }, warnings: [...] }.
 */
export async function loadPack(source) {
  await ensureServiceWorker();
  const JSZip = await loadJSZip();
  const zip = await JSZip.loadAsync(source);
  const manifestPath = Object.keys(zip.files).filter((p) => /(^|\/)module\.json$/.test(p)).sort((a, b) => a.length - b.length)[0];
  if (!manifestPath) throw new Error('No module.json found: is this a Foundry module zip?');
  const prefix = manifestPath.slice(0, -'module.json'.length);
  const manifest = JSON.parse(await zip.file(manifestPath).async('string'));
  const id = manifest.id || manifest.name;
  const base = new URL(`modules/${id}/`, SITE);
  const stamp = Date.now();

  // put every file in the cache the service worker serves from
  const cache = await caches.open(CACHE);
  const entries = Object.values(zip.files).filter((f) => !f.dir && f.name.startsWith(prefix));
  await Promise.all(entries.map(async (f) => {
    const rel = f.name.slice(prefix.length);
    const ext = rel.split('.').pop().toLowerCase();
    const body = await f.async('blob');
    await cache.put(new URL(rel, base).href, new Response(body, { headers: { 'content-type': MIME[ext] || 'application/octet-stream' } }));
  }));

  // language strings (for effect / system names)
  for (const lang of manifest.languages || []) {
    if (lang.lang !== 'en') continue;
    try { flatten(await (await fetch(new URL(lang.path, base))).json(), '', i18n); } catch {}
  }
  // styles (fonts)
  for (const css of manifest.styles || []) {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = new URL(css, base).href;
    document.head.appendChild(l);
  }

  const dice3d = new Dice3DStandIn();
  installGlobals(dice3d);
  game.modules.set(id, { id, active: true, title: manifest.title });
  const warnings = [];
  for (const script of manifest.esmodules || []) {
    try { await import(new URL(script, base).href + `?v=${stamp}`); } catch (e) { warnings.push(`Could not run ${script}: ${e.message}`); console.error(e); }
  }
  for (const script of manifest.scripts || []) {
    await new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = new URL(script, base).href + `?v=${stamp}`;
      s.onload = resolve;
      s.onerror = () => { warnings.push(`Could not run ${script}`); resolve(); };
      document.head.appendChild(s);
    });
  }
  for (const hook of ['init', 'i18nInit', 'setup', 'ready', 'diceSoNiceInit', 'diceSoNiceReady']) {
    try { await Hooks.callAllAsync(hook, hook.startsWith('diceSoNice') ? dice3d : undefined); } catch (e) { warnings.push(`${hook}: ${e.message}`); console.error(e); }
  }
  await Promise.all(dice3d.pending);

  const themes = toThemes(dice3d, id, manifest, warnings);
  const sfx = Object.fromEntries(Object.values(dice3d.sfxModes).map((c) => [c.id, { name: game.i18n.localize(c.specialEffectName || c.id), cls: c }]));
  return { id, title: manifest.title || id, themes, sfx, systems: dice3d.systems, dice3d, warnings };
}

function flatten(obj, pre, out) {
  for (const [k, v] of Object.entries(obj || {})) {
    if (v && typeof v === 'object') flatten(v, pre + k + '.', out);
    else out[pre + k] = v;
  }
}

// ---------------------------------------------------------------- registrations -> themes
const DIE_COUNT = { d4: 4, d6: 6, d8: 8, d10: 10, d12: 12, d20: 20, d100: 10 };
const DEFAULT_TEXT = (type, v) => (type === 'd100' ? (v === 10 ? '00' : String(v * 10)) : type === 'd10' && v === 10 ? '0' : String(v));
const asset = (p) => (p ? new URL(String(p).replace(/^\//, ''), SITE).href : null);
const hex = (n) => (typeof n === 'number' ? '#' + n.toString(16).padStart(6, '0') : n);
const first = (v) => (Array.isArray(v) ? v[0] : v);

function toThemes(dice3d, packId, manifest, warnings) {
  const themes = [];
  const colorsets = Object.values(dice3d.colorsets);
  for (const system of dice3d.systems.values()) {
    const presets = dice3d.presets.filter((p) => p.system === system.id);
    if (!presets.length) continue;
    const csName = presets.find((p) => p.colorset)?.colorset;
    const cs = dice3d.colorsets[csName] || colorsets[0] || {};
    const theme = {
      id: `${packId}--${system.id}`,
      name: game.i18n.localize(system.name || system.id),
      description: `${manifest.title || packId} — imported Dice So Nice pack`,
      category: cs.category || 'Imported',
      foreground: first(cs.foreground) || '#ffffff',
      background: cs.background || '#444444',
      outline: first(cs.outline) || 'none',
      edge: cs.edge && cs.edge !== 'none' ? first(cs.edge) : 'none',
      material: !cs.material || cs.material === 'auto' ? 'plastic' : cs.material,
      font: { family: presets.find((p) => p.font)?.font || cs.font || 'Arial', weight: 'normal' },
      fontScale: cs.fontScale || {},
      labels: {},
      texts: {},
      dsn: { pack: packId, system: system.id },
    };
    const tex = dice3d.textures[first(cs.texture)];
    if (tex?.source) theme.texture = { src: asset(tex.source), composite: tex.composite || 'source-over' };
    for (const p of presets) {
      const type = p.type;
      if (!DIE_COUNT[type]) { (theme.otherDice ||= []).push(type); continue; } // d2, d3, dF, d24…: Foundry-only
      if (p.modelFile) warnings.push(`${system.id} ${type}: uses a 3D model file, previewed with standard dice`);
      (p.labels || []).forEach((label, i) => {
        const v = i + 1;
        if (typeof label !== 'string') return;
        if (IMG.test(label)) (theme.labels[type] ||= {})[v] = { src: asset(label) };
        else if (label !== DEFAULT_TEXT(type, v)) (theme.texts[type] ||= [])[i] = label;
      });
      if (p.emissiveMaps?.length || p.emissive) theme.emissive = { color: hex(p.emissive) || '#ffffff', intensity: p.emissiveIntensity ?? 1 };
      if (p.bumpMaps?.length) theme.engrave = { depth: 1.5 };
    }
    if (theme.otherDice) warnings.push(`${theme.name}: ${theme.otherDice.join(', ')} show in Foundry only`);
    // default special effects for nat 20 / nat 1 on a d20
    const line = (r) => dice3d.sfxDefaults.find((l) => l.diceType === 'd20' && (l.onResult || []).map(String).includes(r) && dice3d.sfxModes[l.specialEffect]);
    // no default line? pair effects named after the system (e.g. <system>-crit / <system>-fumble)
    const named = (re) => Object.keys(dice3d.sfxModes).find((k) => k.startsWith(system.id) && re.test(k.slice(system.id.length)));
    const crit = line('20') || (named(/crit/i) && { specialEffect: named(/crit/i) });
    const fumble = line('1') || (named(/fumble|fail/i) && { specialEffect: named(/fumble|fail/i) });
    if (crit || fumble) theme.effects = {};
    if (crit) theme.effects.crit = { preset: 'dsn-sfx', id: crit.specialEffect, options: crit.options || {} };
    if (fumble) theme.effects.fumble = { preset: 'dsn-sfx', id: fumble.specialEffect, options: fumble.options || {} };
    themes.push(theme);
  }
  return themes;
}
