import { DiceScene } from './scene.js';
import { normalizeTheme, loadThemeAssets } from './faces.js';
import { moduleIdFor, effectLabel, dualityOutcome, isDualityCrit } from './naming.js';
import { installFpsMeter } from './fps.js';
import { levels, range } from './intensity.js';
import { hasVoice } from './impacts.js';
import { installShake } from './shake.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
if (params.get('ui') === '0') document.body.classList.add('noui');

const POOL_TYPES = [
  ['d4', 'd4'], ['d6', 'd6'], ['d8', 'd8'], ['d10', 'd10'],
  ['d12', 'd12'], ['d20', 'd20'], ['d%', 'd%'], ['dual', 'Duality'],
];
const FULL_SET = { d4: 1, d6: 1, d8: 1, d10: 1, d12: 1, d20: 1, 'd%': 1 };
// pairs of dice read together: d% (tens d100 + units d10) and Daggerheart's duality roll (a Hope and a Fear d12)
const PAIRS = { 'd%': [['d100'], ['d10']], dual: [['d12', 'hope'], ['d12', 'fear']] };

// a page built by `forge site` opens on its own theme
const DEFAULT_THEME_ID = globalThis.FORGE_SITE?.theme || 'fenwick-dunamancy';

const state = {
  pool: { ...FULL_SET },
  theme: null,
  themeBase: null,
  themes: [],
};

// ?spin=0 keeps the scene still (automation). ?transparent=1 mimics Dice So Nice: a see-through canvas over the Foundry
// board, for testing effects (2: non-premultiplied canvas alpha)
const transparent = ['1', '2'].includes(params.get('transparent'));
if (transparent) $('#canvas-host').style.background = 'linear-gradient(135deg,#7a2c0e,#e0742a 55%,#3a1a10)';
const scene = new DiceScene($('#canvas-host'), {
  onResults: showResults,
  animate: params.get('spin') !== '0',
  transparent,
  premultipliedAlpha: params.get('transparent') !== '2',
  textureSize: Math.min(window.innerWidth, window.innerHeight) < 700 ? 256 : 384, // smaller on phones
});
installFpsMeter(scene);
if (new URLSearchParams(location.search).get('glow') === 'dsn') scene.glowMode = 'dsn'; // render the glow exactly like Dice So Nice
window.diceScene = scene; // for automation / screenshots

// ---------- dice pool ----------
/** The pool's dice in order: { type, group (pairs share one), duality ('hope' | 'fear') }. */
function poolDice() {
  const out = [];
  let g = 0;
  for (const [key] of POOL_TYPES) for (let i = 0; i < (state.pool[key] || 0); i++) {
    if (PAIRS[key]) { g++; for (const [type, duality] of PAIRS[key]) out.push({ type, group: g, duality }); }
    else out.push({ type: key });
  }
  return out;
}
let poolReady = false;
function applyPool() {
  poolReady = true;
  scene.setDice(poolDice());
  renderPool();
  $('#results').innerHTML = '';
}
// one stepper per die type: − / name and count / +. Built once and updated in place, so keyboard focus stays put
const POOL_MAX = 12;
function renderPool() {
  const host = $('#pool');
  if (!host.childElementCount) {
    for (const [key, label] of POOL_TYPES) {
      const step = (delta) => { state.pool[key] = Math.max(0, Math.min(POOL_MAX, (state.pool[key] || 0) + delta)); applyPool(); };
      const g = document.createElement('div');
      g.className = 'die-step';
      g.dataset.key = key;
      g.setAttribute('role', 'group');
      g.setAttribute('aria-label', label);
      g.innerHTML = `<button type="button" class="step minus" aria-label="Remove a ${label}">−</button>`
        + `<span class="die-label"><span class="die-name" aria-hidden="true">${label}</span><output class="die-n" aria-live="polite"></output></span>`
        + `<button type="button" class="step plus" aria-label="Add a ${label}">+</button>`;
      g.querySelector('.minus').onclick = () => step(-1);
      g.querySelector('.plus').onclick = () => step(1);
      host.appendChild(g);
    }
  }
  for (const g of host.children) {
    const n = state.pool[g.dataset.key] || 0;
    g.classList.toggle('has', n > 0);
    g.querySelector('.die-n').textContent = n ? String(n) : '';
    g.querySelector('.die-n').setAttribute('aria-label', `${n} ${g.getAttribute('aria-label')}`);
    g.querySelector('.minus').disabled = n === 0;
    g.querySelector('.plus').disabled = n >= POOL_MAX;
  }
}

// ---------- results ----------
function showResults(results) {
  const host = $('#results');
  host.innerHTML = '';
  const chips = [];
  let total = 0;
  const groups = new Map();
  for (const r of results) {
    if (r.value == null) continue;
    if (r.group) {
      const g = groups.get(r.group) || {};
      g[r.duality || r.type] = r.value;
      groups.set(r.group, g);
      continue;
    }
    total += r.value;
    chips.push({ label: r.type, value: r.value, crit: r.value === sides(r.type) && r.type === 'd20', fumble: r.type === 'd20' && r.value === 1 });
  }
  for (const g of groups.values()) {
    if ('hope' in g) {
      // Daggerheart: Hope + Fear, "with Hope" / "with Fear" by the higher die, a critical success when they match
      const outcome = dualityOutcome(g.hope, g.fear);
      total += g.hope + g.fear;
      chips.push({ label: 'Hope', value: g.hope, cls: 'hope' }, { label: 'Fear', value: g.fear, cls: 'fear' });
      chips.push({ label: 'Duality', value: outcome === 'critical' ? 'Critical' : outcome === 'hope' ? 'with Hope' : 'with Fear', cls: 'duality ' + outcome, crit: outcome === 'critical' });
      continue;
    }
    const tens = g.d100 === 10 ? 0 : g.d100 * 10;
    const units = g.d10 === 10 ? 0 : g.d10;
    const v = tens + units === 0 ? 100 : tens + units;
    total += v;
    chips.push({ label: 'd%', value: v });
  }
  for (const c of chips) {
    const el = document.createElement('span');
    el.className = 'chip' + (c.crit ? ' crit' : '') + (c.cls ? ' ' + c.cls : '');
    el.innerHTML = `<small>${c.label}</small>${c.value}`;
    host.appendChild(el);
  }
  if (chips.length > 1) {
    const el = document.createElement('span');
    el.className = 'chip total';
    el.textContent = `Total ${total}`;
    host.appendChild(el);
  }
}
const sides = (t) => ({ d4: 4, d6: 6, d8: 8, d10: 10, d12: 12, d20: 20, d100: 100 }[t]);

// ---------- themes ----------
async function loadThemeIndex() {
  try {
    const res = await fetch('themes/index.json', { cache: 'no-cache' });
    state.themes = await res.json();
  } catch {
    state.themes = [];
  }
  renderThemeSelect();
}

/** "Fenwick — Firebrand" in group "Puck offs": the character is a sub-group, "Puck offs · Fenwick", and the set "Firebrand". */
function placeOf(group, name) {
  const m = /^(.+?)\s+[—–]\s+(.+)$/.exec(String(name || ''));
  const g = group || 'Themes';
  return m ? { label: `${g} · ${m[1]}`, set: m[2] } : { label: g, set: name };
}
function renderThemeSelect() {
  const sel = $('#theme-select');
  sel.innerHTML = '';
  const groups = {};
  for (const t of state.themes) (groups[placeOf(t.group, t.name).label] ||= []).push(t);
  for (const [g, list] of Object.entries(groups)) {
    const og = document.createElement('optgroup');
    og.label = g;
    for (const t of list) {
      const o = document.createElement('option');
      o.value = t.id;
      o.textContent = placeOf(t.group, t.name).set;
      og.appendChild(o);
    }
    sel.appendChild(og);
  }
}

function definition(entry) {
  if (entry.theme) return entry.theme;
  entry.definition ??= fetch(`themes/${entry.file}`, { cache: 'no-cache' })
    .then(res => res.json())
    .catch(err => { delete entry.definition; throw err; });
  return entry.definition;
}

let selection = 0;
async function selectTheme(id) {
  const entry = state.themes.find((t) => t.id === id) || state.themes[0];
  if (!entry) throw new Error('No sets available');
  const request = ++selection;
  $('#theme-select').value = entry.id;
  $('#btn-export').disabled = true;
  $('#loading').textContent = `Loading ${entry.name}…`;
  try {
    await loadSelection(entry, request);
  } catch (error) {
    if (request !== selection) return;
    loadFailed(error, () => selectTheme(entry.id));
  }
}

function loadFailed(error, retry) {
  console.warn(error);
  const button = document.createElement('button');
  button.textContent = 'Retry';
  button.onclick = retry;
  $('#loading').replaceChildren('Couldn’t load dice. ', button);
}

async function loadSelection(entry, request) {
  const url = entry.theme ? document.baseURI : new URL(`themes/${entry.file}`, document.baseURI).href;
  const theme = await definition(entry);
  if (request !== selection || !(await useTheme(theme, url, request))) return;
  if (!entry.theme) {
    // registered sets ship in the repo's GitHub releases: Foundry installs (and updates) them from a manifest URL.
    // Only on the public site, which deploys from the same commit as the release: a `forge site` page is built from
    // a checkout that may be ahead of it, so its own zip is the only module that matches what it shows
    if (!globalThis.FORGE_SITE) showManifest(`${RELEASES}${moduleIdFor(state.theme)}.json`);
  }
  $('#theme-select').value = entry.id;
  const p = new URLSearchParams(location.search);
  p.set('theme', entry.id);
  try { history.replaceState(null, '', '?' + p.toString()); } catch {} // not allowed in some sandboxed frames
}

const RELEASES = 'https://github.com/hugodelahousse/dice/releases/latest/download/';
function showManifest(url) {
  $('#manifest').hidden = !url;
  $('#manifest-url').value = url || '';
  $('#btn-export').classList.toggle('primary', !url); // with a manifest, the zip is the secondary way in
  $('#zip-title').textContent = url ? 'Or with the .zip' : 'With the .zip';
}

async function useTheme(theme, baseUrl, request = ++selection) {
  const next = normalizeTheme(theme);
  const pending = loadThemeAssets(next, baseUrl);
  // Skip the extra material build on fast connections and cache hits.
  if (!next.dsn && !document.body.classList.contains('noui')) {
    let timer;
    const delay = new Promise(resolve => { timer = setTimeout(resolve, 300); });
    let loaded;
    try { loaded = await Promise.race([pending, delay]); }
    finally { clearTimeout(timer); }
    if (!loaded) {
      if (scene.compiling) await scene.compiling;
      if (request !== selection) return false;
      $('#loading').textContent = `Adding artwork and lettering for ${next.name}…`;
      $('#btn-export').disabled = true;
      showManifest(null);
      $('#fx-section').hidden = true;
      renderSetCard(next);
      scene.setBackground(next.stageBackground || '#1d1a24');
      const { background, name } = next;
      const bg = rgb(Array.isArray(background) ? background[0] : background);
      const foreground = bg && lum(bg) > 0.18 ? '#17151d' : '#ffffff';
      await scene.setTheme({ background, foreground, name }, baseUrl, { texture: null, labels: {} });
      if (request !== selection) return false;
      if (!poolReady) applyPool();
    }
  }
  const assets = await pending;
  // Never dispose a material while Three.js is polling its shader program.
  if (scene.compiling) await scene.compiling;
  if (request !== selection) return false;
  await scene.setTheme(next, baseUrl, assets);
  if (request !== selection) return false;
  showManifest(null);
  $('#loading').textContent = '';
  $('#btn-export').disabled = false;
  state.theme = next;
  state.themeBase = baseUrl;
  window.__themeBase = baseUrl; // for automation (forge publish, tools/forge/)
  if (theme.stageBackground) scene.setBackground(theme.stageBackground);
  else scene.setBackground('#1d1a24');
  renderFxButtons();
  renderLevels(next);
  renderSetCard(next);
  return true;
}

// ---------- the panel wears the set ----------
// Its accent is the set's most saturated colour, lightened until it reads on the panel; the panel itself is the
// stage's colour, a little darker, so the whole window is one scene.
const rgb = (c) => { const m = String(c || '').match(/^#([0-9a-f]{6})/i); return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255) : null; };
const hex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const lum = (c) => { const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const saturation = (c) => { const hi = Math.max(...c), lo = Math.min(...c); return hi ? (hi - lo) / hi : 0; };
function lighten([r, g, b], dl) {
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b), l = (hi + lo) / 2, d = hi - lo;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const L = Math.min(1, l + dl), c = (1 - Math.abs(2 * L - 1)) * s, x = c * (1 - Math.abs((h % 2) - 1)), m = L - c / 2;
  const [p, q, t] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h) % 6];
  return [p + m, q + m, t + m];
}
const WHITE = [1, 1, 1], INK = [0.925, 0.91, 0.957], NIGHT = [0.06, 0.055, 0.075];

function applyPalette(theme) {
  let panel = rgb(theme.stageBackground) || rgb('#1d1a24');
  panel = mixc(panel, NIGHT, 0.3);
  while (lum(panel) > 0.025) panel = mixc(panel, NIGHT, 0.25); // keep it a dark ground whatever the stage
  const bgs = Array.isArray(theme.background) ? theme.background : [theme.background];
  const candidates = [theme.emissive?.color, theme.foreground, theme.edge, theme.outline, ...bgs].map(rgb).filter(Boolean);
  let accent = candidates.sort((a, b) => saturation(b) - saturation(a))[0] || rgb('#b79cff');
  if (saturation(accent) < 0.12) accent = rgb('#b79cff'); // a set with no colour to lend keeps the forge's own
  // lighten in HSL (mixing in white would wash jade to sage, crimson to pink)
  for (let i = 0; i < 20 && contrast(accent, panel) < 5; i++) accent = lighten(accent, 0.04);
  const s = document.documentElement.style;
  s.setProperty('--panel', hex(panel));
  s.setProperty('--panel-2', hex(mixc(panel, INK, 0.07)));
  s.setProperty('--panel-3', hex(mixc(panel, INK, 0.12)));
  s.setProperty('--border', hex(mixc(mixc(panel, INK, 0.14), accent, 0.18)));
  s.setProperty('--muted', hex(mixc(INK, panel, 0.36)));
  s.setProperty('--accent', hex(accent));
  s.setProperty('--accent-soft', hex(mixc(panel, accent, 0.16)));
  s.setProperty('--accent-ink', hex(contrast(accent, NIGHT) >= contrast(accent, WHITE) ? NIGHT : WHITE));
}

function renderSetCard(t) {
  applyPalette(t);
  const entry = state.themes.find((e) => e.id === t.id);
  // "Fenwick — Firebrand" in Puck offs: the eyebrow says "Puck offs · Fenwick", the title "Firebrand"
  const place = placeOf(entry?.group, t.name);
  $('#set-group').textContent = entry ? place.label : '';
  const name = $('#set-name');
  name.textContent = place.set || t.id || 'Untitled set';
  name.style.fontFamily = t.font?.family ? `"${t.font.family}", var(--display)` : '';
  name.style.fontWeight = t.font?.weight || '';
  const desc = $('#set-desc'), more = $('#set-more');
  desc.textContent = t.description || '';
  desc.classList.remove('open');
  more.setAttribute('aria-expanded', 'false');
  more.textContent = 'More';
  requestAnimationFrame(() => (more.hidden = desc.scrollHeight <= desc.clientHeight + 1));
}

// ---------- effects ----------
function renderLevels(theme) {
  const host = $('#level-controls');
  host.replaceChildren();
  const fx = theme.effects || {};
  const enabled = { trail: fx.trail, collision: fx.collision, result: fx.crit || fx.fumble,
    energy: theme.dsn ? theme.dsn.energy : fx.crit || fx.trail,
    ink: theme.foundry?.animatedInk || theme.dsn?.inkShader, sound: hasVoice(theme.foundry?.impactSounds) };
  for (const [kind, name] of Object.entries({ ...levels, sound: 'Roll volume' })) {
    if (!enabled[kind]) continue;
    const { id, min, max, step, defaultValue } = range(kind);
    const label = document.createElement('label');
    const slider = document.createElement('input'), value = document.createElement('output');
    Object.assign(slider, { type: 'range', id, min, max, step, value: kind === 'sound' ? 35 : defaultValue });
    try { slider.value = localStorage.getItem(id) ?? slider.value; } catch {}
    const update = () => {
      value.value = slider.value + '%';
      if (kind === 'sound') scene.sounds.volume = slider.valueAsNumber / 100;
      else scene.settings[id] = slider.valueAsNumber;
      scene.dirty = true;
    };
    slider.oninput = update;
    slider.onchange = () => { try { localStorage.setItem(id, slider.value); } catch {} };
    update();
    label.append(name, slider, value);
    host.append(label);
  }
  $('#levels').hidden = !host.childElementCount;
  $('#reaction-hint').hidden = !enabled.energy;
}

const FX_LABELS = { crit: 'Crit', fumble: 'Fumble', hope: 'Hope', fear: 'Fear' };
function renderFxButtons() {
  const fx = state.theme.effects || {};
  const kinds = Object.keys(FX_LABELS).filter((k) => fx[k]);
  $('#fx-section').hidden = !kinds.length;
  const host = $('#fx-buttons');
  host.innerHTML = '';
  for (const k of kinds) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'fx-tile ' + k;
    const dual = k === 'hope' || k === 'fear';
    const when = dual ? `${FX_LABELS[k]} die rolls higher`
      : triggerText(fx[k], k) + (k === 'crit' && isDualityCrit(state.theme) ? ' · Daggerheart critical' : '');
    const label = dual ? FX_LABELS[k] : effectLabel(fx[k], k);
    b.innerHTML = `<span class="fx-name">${label}</span><span class="fx-when"></span>`;
    b.querySelector('.fx-when').textContent = when;
    b.setAttribute('aria-label', `Play the ${label.toLowerCase()} effect (${when})`);
    b.onclick = () => scene.previewEffect(k);
    host.appendChild(b);
  }
}
/** When an effect fires, in table terms: "Natural 20", "Max on d6, d8". */
function triggerText(cfg, kind) {
  const dice = cfg?.dice || ['d20'];
  const v = cfg?.value ?? (kind === 'crit' ? 'max' : 'min');
  if (dice.length === 1 && dice[0] === 'd20' && (v === 'max' || v === 20)) return 'Natural 20';
  if (dice.length === 1 && dice[0] === 'd20' && (v === 'min' || v === 1)) return 'Natural 1';
  if (v === 'max') return ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'].every((d) => dice.includes(d)) ? 'Top face, any die' : `Top face on ${dice.join(', ')}`;
  return `${v === 'min' ? 'A 1' : `A ${v}`} on ${dice.join(', ')}`;
}

// ---------- Dice So Nice packs ----------
async function importPack(source, label = 'pack') {
  const status = $('#status');
  status.textContent = `Loading ${label}…`;
  try {
    const { loadPack } = await import('./dsn/host.js');
    const pack = await loadPack(source);
    for (const [id, s] of Object.entries(pack.sfx)) scene.sfx[id] = s.cls;
    scene.attachDsn(pack.dice3d); // the pack's dice are built by its (stand-in) Dice So Nice factory, as in Foundry
    state.themes = state.themes.filter((t) => !t.theme || t.theme.dsn?.pack !== pack.id);
    for (const t of pack.themes) state.themes.push({ id: t.id, name: t.name, group: `Pack: ${pack.title}`, theme: t });
    renderThemeSelect();
    state.lastPack = pack;
    const effects = Object.values(pack.sfx).map((s) => s.name);
    status.textContent = `Loaded ${pack.title}: ${pack.themes.length} dice set(s)` + (effects.length ? `, effects: ${effects.join(', ')}` : '') +
      (pack.warnings.length ? `. Notes: ${pack.warnings.join('; ')}` : '.');
    if (pack.themes[0]) await selectTheme(pack.themes[0].id);
    return pack;
  } catch (e) {
    console.error(e);
    status.textContent = 'Could not load the pack: ' + e.message;
    throw e;
  }
}
window.importPack = importPack; // for automation

// ---------- shared themes ----------
// forge link: the whole theme (assets inlined as data: URLs) deflated into the URL hash, #t=…
async function themeFromHash() {
  const m = location.hash.match(/^#t=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
  const bytes = Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));
  const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  return JSON.parse(text);
}
// drop a theme .json (its assets as data: URLs or absolute URLs) anywhere on the page
function enableDrop() {
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', async (e) => {
    e.preventDefault();
    const f = [...(e.dataTransfer?.files || [])].find((x) => /\.json$/i.test(x.name));
    if (!f) return;
    try { await useTheme(JSON.parse(await f.text()), document.baseURI); $('#status').textContent = `Previewing ${f.name}`; }
    catch (err) { $('#status').textContent = 'Could not load theme: ' + err.message; }
  });
}

// ---------- export ----------
async function exportModule() {
  const status = $('#status');
  try {
    status.textContent = 'Rendering labels…';
    const assets = await loadThemeAssets(state.theme, state.themeBase);
    const { buildDsnModule } = await import('./export-dsn.js'); // only when exporting (pages without the export leave it out)
    const { blob, filename } = await buildDsnModule(state.theme, assets, { labelMode: 'text' });
    status.textContent = (await saveFile(blob, filename))
      ? `Saved ${filename}. Unzip it into Foundry's Data/modules folder, then enable it.`
      : 'Not saved.';
  } catch (e) {
    console.error(e);
    status.textContent = 'Export failed: ' + e.message;
  }
}

// ---------- wire up ----------
function init() {
  enableDrop();
  $('#btn-export').disabled = true;
  $('#theme-select').onchange = (e) => selectTheme(e.target.value);
  const roll = stroke => { $('#results').innerHTML = ''; scene.sounds.enable(); scene.roll(stroke); };
  $('#btn-roll').onclick = () => roll();
  installShake(scene, roll);
  $('#canvas-host').addEventListener('pointerdown', () => scene.sounds.enable());
  $('#btn-preview').onclick = () => { scene.layoutPreview(); $('#results').innerHTML = ''; };
  $('#btn-set').onclick = () => { state.pool = { ...FULL_SET }; applyPool(); };
  $('#btn-clear').onclick = () => { state.pool = {}; applyPool(); };
  $('#spin').onchange = (e) => (scene.spin = e.target.checked);
  $('#btn-export').onclick = exportModule;
  const setPanel = (open) => {
    $('#app').classList.toggle('panel-closed', !open);
    const t = $('#panel-toggle'), label = open ? 'Hide panel' : 'Show panel';
    t.setAttribute('aria-expanded', String(open)); t.setAttribute('aria-label', label); t.title = label;
    try { localStorage.setItem('forge.panel', open ? 'open' : 'closed'); } catch {}
  };
  $('#panel-toggle').onclick = () => setPanel($('#app').classList.contains('panel-closed'));
  try { if (localStorage.getItem('forge.panel') === 'closed') setPanel(false); } catch {}
  $('#manifest-url').onfocus = (e) => e.target.select();
  $('#set-more').onclick = (e) => {
    const open = $('#set-desc').classList.toggle('open');
    e.target.setAttribute('aria-expanded', String(open));
    e.target.textContent = open ? 'Less' : 'More';
  };
  $('#btn-copy-manifest').onclick = async (e) => {
    const input = $('#manifest-url');
    try { await navigator.clipboard.writeText(input.value); e.target.textContent = 'Copied'; setTimeout(() => (e.target.textContent = 'Copy'), 1500); }
    catch { input.focus(); input.select(); } // clipboard refused (some app views): leave it selected to copy by hand
  };
  // a page built by `forge site` without the export runtime: say where the module comes from instead
  const site = globalThis.FORGE_SITE;
  if (site && !site.exportable) {
    $('#btn-export').hidden = true;
    $('#status').textContent = 'Preview only. To get the Foundry module, ask for this set\'s Dice So Nice zip (bun forge export).';
  }
  // a claude.ai artifact: its frame can't start downloads itself, the viewer's "downloads" capability saves files
  if (site?.artifact) {
    $('#btn-export').hidden = true;
    artifactDownloads().then((d) => {
      if (d) $('#btn-export').hidden = !site.exportable;
      else $('#status').textContent = 'Downloads aren\'t available in this view. Open the page in claude.ai to save the Foundry module.';
    });
  }
}

let downloadsNs;
const artifactDownloads = () => (downloadsNs ||= Promise.resolve(globalThis.claude?.use?.('downloads')).catch(() => null).then((d) => d || null));
/** Hand the viewer a file: a download link, or the artifact viewer's save prompt. Resolves false when not saved. */
async function saveFile(data, filename) {
  if (globalThis.FORGE_SITE?.artifact) {
    const d = await artifactDownloads();
    if (!d) return false;
    try { await d.save({ filename, data }); return true; } catch (e) { if (e?.code !== 'declined') console.warn('save failed', e); return false; }
  }
  const a = document.createElement('a');
  a.href = typeof data === 'string' ? data : URL.createObjectURL(data);
  a.download = filename;
  a.click();
  if (typeof data !== 'string') setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return true;
}

async function start() {
  init();
  // dice from URL: ?dice=d20,d20,d%  or default full set
  const diceParam = params.get('dice');
  if (diceParam) {
    state.pool = {};
    for (const d of diceParam.split(',')) state.pool[d] = (state.pool[d] || 0) + 1;
  }
  if (params.get('show')) scene.showValue = +params.get('show');
  if (params.get('spin') === '0') { scene.spin = false; $('#spin').checked = false; }
  await loadThemeIndex();
  const shared = await themeFromHash().catch((e) => { console.error(e); return null; });
  if (shared) {
    await useTheme(shared, document.baseURI);
    const sel = $('#theme-select');
    sel.add(new Option(`Shared: ${shared.name || 'theme'}`, '__shared'), 0);
    sel.value = '__shared';
  } else if (params.get('pack')) {
    await importPack(await (await fetch(params.get('pack'))).blob(), params.get('pack')).catch(() => {});
  } else if (params.get('themeUrl')) {
    const url = new URL(params.get('themeUrl'), document.baseURI).href;
    await useTheme(await (await fetch(url, { cache: 'no-cache' })).json(), url);
  } else {
    await selectTheme(params.get('theme') || DEFAULT_THEME_ID);
  }
  if (!poolReady) applyPool();
  await scene.looksReady().catch((e) => console.error('could not build the dice', e));
  if (params.get('mode') === 'roll') setTimeout(() => scene.roll(), 300);
  document.body.dataset.ready = '1';
}
start().catch(error => loadFailed(error, () => location.reload()));
