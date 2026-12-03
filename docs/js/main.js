import { DiceScene } from './scene.js';
import { normalizeTheme, loadThemeAssets } from './faces.js';
import { buildDsnModule, moduleIdFor } from './export-dsn.js';
import { installFpsMeter } from './fps.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
if (params.get('ui') === '0') document.body.classList.add('noui');

const POOL_TYPES = [
  ['d4', 'd4'], ['d6', 'd6'], ['d8', 'd8'], ['d10', 'd10'],
  ['d12', 'd12'], ['d20', 'd20'], ['d%', 'd%'],
];
const FULL_SET = { d4: 1, d6: 1, d8: 1, d10: 1, d12: 1, d20: 1, 'd%': 1 };

// a page built by `forge site` opens on its own theme
const DEFAULT_THEME_ID = globalThis.FORGE_SITE?.theme || 'fenwick-dunamancy';

const state = {
  pool: { ...FULL_SET },
  theme: null,
  themeBase: null,
  themes: [],
};

const scene = new DiceScene($('#canvas-host'), { onResults: showResults });
installFpsMeter(scene);
if (new URLSearchParams(location.search).get('glow') === 'dsn') scene.glowMode = 'dsn'; // render the glow exactly like Dice So Nice
window.diceScene = scene; // for automation / screenshots

// ---------- dice pool ----------
function poolTypes() {
  const out = [];
  for (const [key] of POOL_TYPES) {
    for (let i = 0; i < (state.pool[key] || 0); i++) {
      if (key === 'd%') out.push('d100', 'd10');
      else out.push(key);
    }
  }
  return out;
}
function poolGroups() {
  // group ids for percentile pairs
  const groups = [];
  let g = 0;
  for (const [key] of POOL_TYPES) for (let i = 0; i < (state.pool[key] || 0); i++) {
    if (key === 'd%') { groups.push(++g, g); } else groups.push(undefined);
  }
  return groups;
}
function applyPool() {
  const types = poolTypes();
  scene.setDice(types);
  const groups = poolGroups();
  scene.dice.forEach((d, i) => (d.group = groups[i]));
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
        + `<span class="die-name" aria-hidden="true">${label}</span><output class="die-n" aria-live="polite"></output>`
        + `<button type="button" class="step plus" aria-label="Add a ${label}">+</button>`;
      g.querySelector('.minus').onclick = () => step(-1);
      g.querySelector('.plus').onclick = () => step(1);
      host.appendChild(g);
    }
  }
  for (const g of host.children) {
    const n = state.pool[g.dataset.key] || 0;
    g.classList.toggle('has', n > 0);
    g.querySelector('.die-n').textContent = n ? `×${n}` : '';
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
      g[r.type] = r.value;
      groups.set(r.group, g);
      continue;
    }
    total += r.value;
    chips.push({ label: r.type, value: r.value, crit: r.value === sides(r.type) && r.type === 'd20', fumble: r.type === 'd20' && r.value === 1 });
  }
  for (const g of groups.values()) {
    const tens = g.d100 === 10 ? 0 : g.d100 * 10;
    const units = g.d10 === 10 ? 0 : g.d10;
    const v = tens + units === 0 ? 100 : tens + units;
    total += v;
    chips.push({ label: 'd%', value: v });
  }
  for (const c of chips) {
    const el = document.createElement('span');
    el.className = 'chip' + (c.crit ? ' crit' : '');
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

function renderThemeSelect() {
  const sel = $('#theme-select');
  sel.innerHTML = '';
  const groups = {};
  for (const t of state.themes) (groups[t.group || 'Themes'] ||= []).push(t);
  for (const [g, list] of Object.entries(groups)) {
    const og = document.createElement('optgroup');
    og.label = g;
    for (const t of list) {
      const o = document.createElement('option');
      o.value = t.id;
      o.textContent = t.name;
      og.appendChild(o);
    }
    sel.appendChild(og);
  }
}

async function selectTheme(id) {
  const entry = state.themes.find((t) => t.id === id) || state.themes[0];
  if (!entry) return;
  if (entry.theme) {
    await useTheme(entry.theme, document.baseURI); // imported from a Dice So Nice pack
  } else {
    const url = new URL(`themes/${entry.file}`, document.baseURI).href;
    const theme = await (await fetch(url, { cache: 'no-cache' })).json();
    await useTheme(theme, url);
    // registered sets ship in the repo's GitHub releases: Foundry installs (and updates) them from a manifest URL
    if (entry.released !== false) showManifest(`${RELEASES}${moduleIdFor(state.theme)}.json`);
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
}

async function useTheme(theme, baseUrl) {
  showManifest(null);
  state.theme = normalizeTheme(theme);
  state.themeBase = baseUrl;
  window.__themeBase = baseUrl; // for automation (forge publish, tools/forge/)
  await scene.setTheme(state.theme, baseUrl);
  if (theme.stageBackground) scene.setBackground(theme.stageBackground);
  else scene.setBackground('#1d1a24');
  renderFxButtons();
}

// ---------- effects ----------
const FX_LABELS = { crit: 'Crit', fumble: 'Fumble' };
function renderFxButtons() {
  const fx = state.theme.effects || {};
  const kinds = Object.keys(FX_LABELS).filter((k) => fx[k]);
  $('#fx-section').hidden = !kinds.length;
  const host = $('#fx-buttons');
  host.innerHTML = '';
  for (const k of kinds) {
    const b = document.createElement('button');
    b.className = 'small';
    b.textContent = FX_LABELS[k];
    b.title = `Preview the ${FX_LABELS[k].toLowerCase()} effect`;
    b.onclick = () => scene.previewEffect(k);
    host.appendChild(b);
  }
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
  $('#theme-select').onchange = (e) => selectTheme(e.target.value);
  $('#btn-roll').onclick = () => { $('#results').innerHTML = ''; scene.roll(); };
  $('#btn-preview').onclick = () => { scene.layoutPreview(); $('#results').innerHTML = ''; };
  $('#btn-set').onclick = () => { state.pool = { ...FULL_SET }; applyPool(); };
  $('#btn-clear').onclick = () => { state.pool = {}; applyPool(); };
  $('#spin').onchange = (e) => (scene.spin = e.target.checked);
  $('#btn-export').onclick = exportModule;
  $('#btn-shot').onclick = async () => {
    const bin = atob(scene.snapshot().split(',')[1]); // a data: URL (no fetch: artifact pages may not fetch data:)
    const png = new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], { type: 'image/png' });
    await saveFile(png, `${state.theme.id}.png`);
  };
  $('#panel-toggle').onclick = () => $('#panel').classList.toggle('collapsed');
  $('#manifest-url').onfocus = (e) => e.target.select();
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
    $('#btn-export').hidden = $('#btn-shot').hidden = true;
    artifactDownloads().then((d) => {
      if (d) { $('#btn-export').hidden = !site.exportable; $('#btn-shot').hidden = false; }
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
  applyPool();
  await scene.looksReady().catch((e) => console.error('could not build the dice', e));
  if (params.get('mode') === 'roll') setTimeout(() => scene.roll(), 300);
  document.body.dataset.ready = '1';
}
start();
