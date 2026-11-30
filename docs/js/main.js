import { DiceScene } from './scene.js';
import { MATERIALS, normalizeTheme, loadThemeAssets, bodyOpacity } from './faces.js';
import { buildDsnModule } from './export-dsn.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
if (params.get('ui') === '0') document.body.classList.add('noui');

const POOL_TYPES = [
  ['d4', 'd4'], ['d6', 'd6'], ['d8', 'd8'], ['d10', 'd10'],
  ['d12', 'd12'], ['d20', 'd20'], ['d%', 'd%'],
];
const FULL_SET = { d4: 1, d6: 1, d8: 1, d10: 1, d12: 1, d20: 1, 'd%': 1 };

const DEFAULT_THEME_ID = 'fenwick-midnight-fireworks';

const state = {
  pool: { ...FULL_SET },
  theme: null,
  themeBase: null,
  themes: [],
};

const scene = new DiceScene($('#canvas-host'), { onResults: showResults });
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
function renderPool() {
  const host = $('#pool');
  host.innerHTML = '';
  for (const [key, label] of POOL_TYPES) {
    const n = state.pool[key] || 0;
    const b = document.createElement('button');
    b.className = 'die-btn' + (n ? ' has' : '');
    b.innerHTML = `${label}<span class="count">${n || ''}</span>`;
    b.title = `Add a ${label}`;
    b.onclick = () => { state.pool[key] = Math.min(12, n + 1); applyPool(); };
    const minus = document.createElement('button');
    minus.className = 'minus';
    minus.textContent = '−';
    minus.title = `Remove a ${label}`;
    minus.onclick = (e) => { e.stopPropagation(); state.pool[key] = Math.max(0, n - 1); applyPool(); };
    b.appendChild(minus);
    host.appendChild(b);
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
    await useTheme(entry.theme, location.href); // imported from a Dice So Nice pack
  } else {
    const url = new URL(`themes/${entry.file}`, location.href).href;
    const theme = await (await fetch(url, { cache: 'no-cache' })).json();
    await useTheme(theme, url);
  }
  $('#theme-select').value = entry.id;
  const p = new URLSearchParams(location.search);
  p.set('theme', entry.id);
  history.replaceState(null, '', '?' + p.toString());
}

async function useTheme(theme, baseUrl) {
  state.theme = normalizeTheme(theme);
  state.themeBase = baseUrl;
  window.__themeBase = baseUrl; // for automation (tools/publish-modules.mjs)
  await scene.setTheme(state.theme, baseUrl);
  if (theme.stageBackground) scene.setBackground(theme.stageBackground);
  else scene.setBackground('#1d1a24');
  $('#theme-desc').textContent = state.theme.description || '';
  renderFxButtons();
  syncCustomize();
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
    for (const [id, sys] of pack.systems) scene.dsnSystems.set(id, sys);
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

// ---------- customize ----------
function syncCustomize() {
  const t = state.theme;
  const toHex = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : '#888888');
  $('#c-fg').value = toHex(t.foreground);
  $('#c-bg').value = toHex(Array.isArray(t.background) ? t.background[0] : t.background);
  $('#c-ol').value = toHex(t.outline);
  $('#c-edge').value = toHex(t.edge);
  $('#c-mat').value = t.material;
  $('#c-noout').checked = !t.outline || t.outline === 'none';
  $('#c-noedge').checked = !t.edge || t.edge === 'none';
  $('#c-op').value = bodyOpacity(t);
  $('#c-op-val').textContent = Math.round(bodyOpacity(t) * 100) + '%';
}
let customizeTimer;
function onCustomize() {
  clearTimeout(customizeTimer);
  customizeTimer = setTimeout(async () => {
    const t = { ...state.theme };
    t.foreground = $('#c-fg').value;
    t.background = $('#c-bg').value;
    t.outline = $('#c-noout').checked ? 'none' : $('#c-ol').value;
    t.edge = $('#c-noedge').checked ? 'none' : $('#c-edge').value;
    t.material = $('#c-mat').value;
    t.opacity = +$('#c-op').value;
    $('#c-op-val').textContent = Math.round(t.opacity * 100) + '%';
    t.id = (state.theme.id || 'custom').replace(/-custom$/, '') + '-custom';
    t.name = (state.theme.name || 'Custom').replace(/ \(custom\)$/, '') + ' (custom)';
    state.theme = normalizeTheme(t);
    await scene.setTheme(state.theme, state.themeBase);
  }, 120);
}

// ---------- export ----------
async function exportModule() {
  const status = $('#status');
  try {
    status.textContent = 'Rendering labels…';
    const assets = await loadThemeAssets(state.theme, state.themeBase);
    const { blob, filename } = await buildDsnModule(state.theme, assets, { labelMode: $('#label-mode').value });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    status.textContent = `Saved ${filename}. Unzip it into Foundry's Data/modules folder, then enable it.`;
  } catch (e) {
    console.error(e);
    status.textContent = 'Export failed: ' + e.message;
  }
}

// ---------- wire up ----------
function init() {
  const mat = $('#c-mat');
  for (const m of MATERIALS) mat.add(new Option(m, m));
  ['#c-fg', '#c-bg', '#c-ol', '#c-edge', '#c-mat', '#c-noout', '#c-noedge', '#c-op'].forEach((s) => $(s).addEventListener('input', onCustomize));
  $('#theme-select').onchange = (e) => selectTheme(e.target.value);
  $('#btn-roll').onclick = () => { $('#results').innerHTML = ''; scene.roll(); };
  $('#btn-preview').onclick = () => { scene.layoutPreview(); $('#results').innerHTML = ''; };
  $('#btn-set').onclick = () => { state.pool = { ...FULL_SET }; applyPool(); };
  $('#btn-clear').onclick = () => { state.pool = {}; applyPool(); };
  $('#spin').onchange = (e) => (scene.spin = e.target.checked);
  $('#btn-export').onclick = exportModule;
  $('#btn-json').onclick = async () => {
    await navigator.clipboard.writeText(JSON.stringify(state.theme, null, 2));
    $('#status').textContent = 'Theme JSON copied to clipboard.';
  };
  $('#btn-shot').onclick = () => {
    const a = document.createElement('a');
    a.href = scene.snapshot();
    a.download = `${state.theme.id}.png`;
    a.click();
  };
  $('#file-theme').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      await useTheme(JSON.parse(await f.text()), location.href);
      $('#status').textContent = `Loaded ${f.name}`;
    } catch (err) {
      $('#status').textContent = 'Could not load theme: ' + err.message;
    }
  };
  $('#file-pack').onchange = async (e) => {
    const f = e.target.files[0];
    if (f) await importPack(f, f.name).catch(() => {});
    e.target.value = '';
  };
  $('#panel-toggle').onclick = () => $('#panel').classList.toggle('collapsed');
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
  if (params.get('pack')) {
    await importPack(await (await fetch(params.get('pack'))).blob(), params.get('pack')).catch(() => {});
  } else if (params.get('themeUrl')) {
    const url = new URL(params.get('themeUrl'), location.href).href;
    await useTheme(await (await fetch(url, { cache: 'no-cache' })).json(), url);
  } else {
    await selectTheme(params.get('theme') || DEFAULT_THEME_ID);
  }
  applyPool();
  if (params.get('mode') === 'roll') setTimeout(() => scene.roll(), 300);
  document.body.dataset.ready = '1';
}
start();
