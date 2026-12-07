// Favorite dice sets, and dice for particular rolls (Foundry only: every Dice Forge module ships this file, and the
// module that owns the shared coordinator in its dice.js runs it, so packs and single sets agree on one copy).
//
// - Favorites: named snapshots of a player's Dice So Nice look (dice set, colours, the per-die tabs). The favorites
//   window (module settings), a chat command (/dice <name>), a key or a macro (DiceForge.favorites.use('name')) puts
//   one back on. "Effects follow my dice set" then swaps the crit and fumble to match, as if they'd picked it by hand.
// - Rules: dice for particular rolls (Dexterity checks, saving throws, the Longsword, Fireball, any spell…). The rolled
//   dice carry the favorite's look in the chat message (term.options.appearance, which Dice So Nice reads before the
//   player's own look), so every player sees them; the player's own dice settings are not touched. Damage dice of an
//   element a Dice Forge set claims (fire, acid…) keep their elemental dice.
//
// Stored in the player's user flags under Dice So Nice's scope, not a Dice Forge module's: which Dice Forge module owns
// the coordinator depends on which ones are enabled, while Dice So Nice is always there.
//
// The top half is plain logic with no Foundry globals (tools/forge/checks.mjs tests it); the glue is installFavorites.

export const FLAG_SCOPE = 'dice-so-nice';
export const FLAG_KEY = 'forgeFavorites';

/** What a rule can match. detail: what narrows it ('ability', 'skill', or 'name': an item name, blank = any). */
export const RULE_KINDS = {
  check: { label: 'Ability check', detail: 'ability' },
  skill: { label: 'Skill check', detail: 'skill' },
  save: { label: 'Saving throw', detail: 'ability' },
  initiative: { label: 'Initiative', detail: null },
  death: { label: 'Death saving throw', detail: null },
  weapon: { label: 'Weapon', detail: 'name' },
  spell: { label: 'Spell', detail: 'name' },
  item: { label: 'Any item or feature', detail: 'name' },
};

const lower = (s) => String(s ?? '').trim().toLowerCase();

/** The stored data, always well formed. */
export function normalize(data) {
  const d = data && typeof data === 'object' ? data : {};
  const favorites = (Array.isArray(d.favorites) ? d.favorites : []).filter((f) => f && f.id && f.name && f.appearance);
  const ids = new Set(favorites.map((f) => f.id));
  const rules = (Array.isArray(d.rules) ? d.rules : []).filter((r) => r && r.id && RULE_KINDS[r.when]).map((r) => ({ ...r, detail: r.detail ?? '', favorite: ids.has(r.favorite) ? r.favorite : '' }));
  return { favorites, rules };
}

/** A favorite by name (exact first, then the first one starting with it, case-insensitive) or id. */
export function findFavorite(data, query) {
  const q = lower(query);
  if (!q) return null;
  return data.favorites.find((f) => f.id === query) || data.favorites.find((f) => lower(f.name) === q) || data.favorites.find((f) => lower(f.name).startsWith(q)) || null;
}

/**
 * What a chat message's roll is, from the flags dnd5e puts on it (v3: flags.dnd5e.roll { type, abilityId, skillId,
 * itemId }; v4 and later: flags.dnd5e.roll { type, ability, skill } and flags.dnd5e.item { type, uuid }) and the
 * core initiative flag. item: { type, name } as resolved by the caller, or null.
 */
export function rollContext(flags = {}, item = null) {
  const roll = flags?.dnd5e?.roll || {};
  let kind = roll.type || null;
  if (kind === 'ability') kind = 'check'; // dnd5e 3 calls ability checks 'ability'
  if (kind === 'deathSave') kind = 'death';
  if (flags?.core?.initiativeRoll) kind = 'initiative';
  return {
    kind,
    ability: roll.ability ?? roll.abilityId ?? null,
    skill: roll.skill ?? roll.skillId ?? null,
    item: item ? { type: item.type ?? null, name: item.name ?? '' } : null,
  };
}

/** Does a rule match this roll? flavor: the message's label, for systems that leave no flags (named item rules only). */
export function ruleMatches(rule, ctx, flavor = '') {
  const detail = lower(rule.detail);
  switch (rule.when) {
    case 'check':
    case 'save':
      return ctx.kind === rule.when && (!detail || lower(ctx.ability) === detail);
    case 'skill':
      return ctx.kind === 'skill' && (!detail || lower(ctx.skill) === detail);
    case 'initiative':
    case 'death':
      return ctx.kind === rule.when;
    case 'weapon':
    case 'spell':
    case 'item':
      if (ctx.item) return (rule.when === 'item' || ctx.item.type === rule.when) && (!detail || lower(ctx.item.name).includes(detail));
      return !!detail && lower(flavor.replace(/<[^>]*>/g, ' ')).includes(detail);
    default:
      return false;
  }
}

/** The favorite for this roll: the most specific matching rule wins (a named weapon over "any weapon"), then the first. */
export function pickFavorite(data, ctx, flavor = '') {
  let best = null, bestScore = -1;
  for (const rule of data.rules) {
    const fav = data.favorites.find((f) => f.id === rule.favorite);
    if (!fav || !ruleMatches(rule, ctx, flavor)) continue;
    const score = (lower(rule.detail) ? 2 : 0) + (rule.when === 'item' ? 0 : 1);
    if (score > bestScore) { best = fav; bestScore = score; }
  }
  return best;
}

/** A favorite's look for one die (Dice So Nice keeps a global look and optional per-die tabs: d20, d6…). */
export function appearanceFor(fav, faces) {
  const a = fav.appearance || {};
  const look = { ...(a.global || {}), ...(a['d' + faces] || {}) };
  return Object.keys(look).length ? look : null;
}

/**
 * Put a favorite's look on every die of these rolls (Roll objects or their JSON: { options, dice | terms }). Dice that
 * already have a look (a colorset or appearance from another module, a [fire] flavour's colorset) and damage dice of an
 * element in `claimed` (lower-case damage types a Dice Forge set dresses) are left alone. Returns how many changed.
 */
export function dressRolls(rolls, fav, claimed = new Set()) {
  let n = 0;
  const isClaimed = (v) => [].concat(v ?? []).some((t) => claimed.has(lower(t)));
  for (const roll of rolls || []) {
    if (isClaimed(roll?.options?.type) || isClaimed(roll?.options?.types)) continue;
    for (const die of diceOf(roll)) {
      const o = die.options || {};
      if (o.appearance || o.colorset || isClaimed(o.flavor)) continue;
      const look = appearanceFor(fav, die.faces);
      if (!look) continue;
      die.options = { ...o, appearance: look };
      n++;
    }
  }
  return n;
}

/** Every die of a roll, nested ones included (Roll#dice, or the JSON's terms). */
function diceOf(roll) {
  if (Array.isArray(roll?.dice)) return roll.dice;
  const out = [];
  const walk = (terms) => {
    for (const t of terms || []) {
      if (typeof t?.faces === 'number' && Array.isArray(t.results)) out.push(t);
      if (t?.roll) walk(t.roll.terms);
      for (const r of t?.rolls || []) walk(r.terms);
      if (Array.isArray(t?.terms)) walk(t.terms);
    }
  };
  walk(roll?.terms);
  return out;
}

/** How a look reads in the window: its dice set's name, else its colorset. */
export function describeLook(appearance, names = new Map()) {
  const one = (g = {}) => (g.system && g.system !== 'standard' ? names.get(g.system) || g.system : null)
    || (g.colorset && g.colorset !== 'custom' ? names.get(g.colorset) || g.colorset : null)
    || (g.colorset === 'custom' ? 'custom colours' : 'standard dice');
  const tabs = Object.entries(appearance || {}).filter(([k]) => k !== 'global').map(([k, g]) => `${k}: ${one(g)}`);
  return [one(appearance?.global), ...tabs].join(', ');
}

// ---------------------------------------------------------------- Foundry glue

const ABILITIES = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const labelOf = (v, k) => (typeof v === 'string' ? v : v?.label) || k;
const localize = (s) => { try { return game.i18n.localize(s); } catch { return s; } };

/**
 * Wire favorites into Foundry. swap: the shared coordinator (globalThis.__diceForgeSwap): owner (the module id that owns
 * the settings), names (dice set id -> name), roles (damage types our sets claim).
 */
export function installFavorites(swap) {
  if (swap.favorites) return swap.favorites;
  const user = () => game.user;
  const inFoundry = () => typeof game.user?.getFlag === 'function';
  const load = () => normalize(inFoundry() ? user().getFlag(FLAG_SCOPE, FLAG_KEY) : null);
  async function store(data) {
    await user().unsetFlag(FLAG_SCOPE, FLAG_KEY);
    await user().setFlag(FLAG_SCOPE, FLAG_KEY, normalize(data));
    for (const app of apps) app.render?.();
  }
  const current = () => (inFoundry() ? foundry.utils.deepClone(user().getFlag('dice-so-nice', 'appearance') || null) : null);
  const names = () => {
    const m = new Map(swap.names || []);
    const systems = game.dice3d?.DiceFactory?.systems; // Dice So Nice's own (a Map), for sets from other modules
    if (systems instanceof Map) for (const [id, s] of systems) if (!m.has(id) && s?.name) m.set(id, localize(s.name));
    return m;
  };
  const sameLook = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const newId = () => foundry.utils.randomID?.() || Math.random().toString(36).slice(2, 18);
  const apps = new Set();

  const api = {
    list: () => load().favorites.map((f) => f.name),
    /** Save the dice the player has on now (Dice So Nice's settings) as a favorite; same name replaces it. */
    async save(name) {
      name = String(name ?? '').trim();
      const look = current();
      if (!name) return ui.notifications?.warn('Name the favorite first.');
      if (!look) return ui.notifications?.warn("Pick your dice in Dice So Nice's settings first, then save them here.");
      const data = load();
      const same = data.favorites.find((f) => lower(f.name) === lower(name));
      if (same) same.appearance = look;
      else data.favorites.push({ id: newId(), name, appearance: look });
      await store(data);
      ui.notifications?.info(`Favorite dice saved: ${name}.`);
    },
    /** Put a favorite's dice on (by name, a name's start, or id). */
    async use(query) {
      const fav = findFavorite(load(), query);
      if (!fav) return ui.notifications?.warn(`No favorite dice called "${query}". Yours: ${api.list().join(', ') || 'none yet'}.`), false;
      // replace the whole look (a merge would keep per-die tabs the favorite doesn't have)
      await user().unsetFlag('dice-so-nice', 'appearance');
      await user().setFlag('dice-so-nice', 'appearance', foundry.utils.deepClone(fav.appearance));
      ui.notifications?.info(`Dice: ${fav.name}.`);
      for (const app of apps) app.render?.();
      return true;
    },
    /** The next favorite after the one on now (the keybinding). */
    async next() {
      const { favorites } = load();
      if (!favorites.length) return ui.notifications?.warn('No favorite dice yet: save some in Dice Forge\'s module settings ("Favorite dice").');
      const at = favorites.findIndex((f) => sameLook(f.appearance, current()));
      return api.use(favorites[(at + 1) % favorites.length].id);
    },
    open() { const App = appClass(); if (App) new App().render(true); },
  };
  swap.favorites = api;
  (globalThis.DiceForge ||= {}).favorites = api;

  // ---- the window
  let App = null;
  function appClass() {
    const V2 = globalThis.foundry?.applications?.api?.ApplicationV2;
    if (!V2) return null;
    return (App ||= class DiceForgeFavorites extends V2 {
      static DEFAULT_OPTIONS = {
        id: 'dice-forge-favorites',
        classes: ['dice-forge-favorites'],
        window: { title: 'Favorite dice', icon: 'fas fa-dice-d20', resizable: true },
        position: { width: 600, height: 'auto' },
      };
      constructor(...a) { super(...a); apps.add(this); }
      async close(o) { apps.delete(this); return super.close(o); }
      async _renderHTML() { return html(); }
      _replaceHTML(result, content) {
        content.innerHTML = result;
        content.onclick = (ev) => onClick(ev).catch((e) => console.warn('Dice Forge: favorites', e));
        content.onchange = (ev) => onChange(ev).catch((e) => console.warn('Dice Forge: favorites', e));
        content.onkeydown = (ev) => { if (ev.key === 'Enter' && ev.target.name === 'newName') { ev.preventDefault(); api.save(ev.target.value); } };
      }
    });
  }

  function options(entries, selected, blank) {
    return (blank != null ? `<option value="">${esc(blank)}</option>` : '') + entries.map(([v, l]) => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(l)}</option>`).join('');
  }
  function html() {
    const data = load(), look = current(), n = names();
    const cfg = globalThis.CONFIG?.DND5E || {};
    const abilities = Object.entries(cfg.abilities || ABILITIES).map(([k, v]) => [k, localize(labelOf(v, k))]);
    const skills = Object.entries(cfg.skills || {}).map(([k, v]) => [k, localize(labelOf(v, k))]);
    const favs = data.favorites.map((f) => [f.id, f.name]);
    const favRows = data.favorites.map((f) => `
      <li class="flexrow" data-fav="${esc(f.id)}" style="align-items:center;gap:6px;margin:3px 0">
        <span style="flex:2"><b>${esc(f.name)}</b>${sameLook(f.appearance, look) ? ' <i class="fas fa-check" title="On now"></i>' : ''}<br><small>${esc(describeLook(f.appearance, n))}</small></span>
        <button type="button" data-forge="use" style="flex:0 0 auto">Use</button>
        <button type="button" data-forge="update" style="flex:0 0 auto" title="Replace with the dice you have on now">Update</button>
        <button type="button" data-forge="delete" style="flex:0 0 auto" title="Delete"><i class="fas fa-trash"></i></button>
      </li>`).join('');
    const detailField = (r) => {
      const kind = RULE_KINDS[r.when];
      if (kind.detail === 'ability') return `<select data-field="detail" style="flex:2">${options(abilities, r.detail, 'any ability')}</select>`;
      if (kind.detail === 'skill') return skills.length ? `<select data-field="detail" style="flex:2">${options(skills, r.detail, 'any skill')}</select>` : `<input data-field="detail" style="flex:2" value="${esc(r.detail)}" placeholder="skill id (acr, ath…), blank = any">`;
      if (kind.detail === 'name') return `<input data-field="detail" style="flex:2" value="${esc(r.detail)}" placeholder="name contains… (blank = any)">`;
      return '<span style="flex:2"></span>';
    };
    const ruleRows = data.rules.map((r) => `
      <li class="flexrow" data-rule="${esc(r.id)}" style="align-items:center;gap:6px;margin:3px 0">
        <select data-field="when" style="flex:2">${options(Object.entries(RULE_KINDS).map(([k, v]) => [k, v.label]), r.when)}</select>
        ${detailField(r)}
        <span style="flex:0 0 auto">→</span>
        <select data-field="favorite" style="flex:2">${options(favs, r.favorite, '(pick favorite dice)')}</select>
        <button type="button" data-forge="remove-rule" style="flex:0 0 auto" title="Delete"><i class="fas fa-trash"></i></button>
      </li>`).join('');
    return `<section style="padding:4px 2px">
      <p>On now: <b>${look ? esc(describeLook(look, n)) : 'Dice So Nice\'s default dice'}</b>. Change dice from here, with <code>/dice &lt;name&gt;</code> in chat, a key (Configure Controls → Dice Forge), or a macro: <code>DiceForge.favorites.use("name")</code>.</p>
      <h3>Favorites</h3>
      ${favRows ? `<ol style="list-style:none;padding:0;margin:0">${favRows}</ol>` : '<p><i>None yet: pick dice in Dice So Nice\'s settings, then save them here.</i></p>'}
      <div class="flexrow" style="gap:6px;margin:6px 0 12px">
        <input name="newName" placeholder="Name, e.g. Fenwick or Spells" style="flex:2">
        <button type="button" data-forge="save" style="flex:1">Save the dice I have on now</button>
      </div>
      <h3>Dice for particular rolls</h3>
      <p><small>These rolls use the favorite's dice instead of yours, and everyone sees them. A rule naming a weapon or spell wins over a general one. Elemental damage dice (fire, acid…) keep their element.</small></p>
      ${ruleRows ? `<ol style="list-style:none;padding:0;margin:0">${ruleRows}</ol>` : ''}
      <button type="button" data-forge="add-rule"${data.favorites.length ? '' : ' disabled title="Save a favorite first"'}><i class="fas fa-plus"></i> Add a rule</button>
    </section>`;
  }

  async function onClick(ev) {
    const btn = ev.target.closest('[data-forge]');
    if (!btn) return;
    const act = btn.dataset.forge, root = btn.closest('section');
    const favId = btn.closest('[data-fav]')?.dataset.fav, ruleId = btn.closest('[data-rule]')?.dataset.rule;
    const data = load();
    if (act === 'save') return api.save(root.querySelector('[name=newName]')?.value);
    if (act === 'use') return api.use(favId);
    if (act === 'update') {
      const fav = data.favorites.find((f) => f.id === favId), look = current();
      if (!fav || !look) return;
      fav.appearance = look;
      await store(data);
      return ui.notifications?.info(`${fav.name} now holds the dice you have on.`);
    }
    if (act === 'delete') {
      data.favorites = data.favorites.filter((f) => f.id !== favId);
      return store(data);
    }
    if (act === 'add-rule') {
      data.rules.push({ id: newId(), when: 'spell', detail: '', favorite: data.favorites[0]?.id || '' });
      return store(data);
    }
    if (act === 'remove-rule') {
      data.rules = data.rules.filter((r) => r.id !== ruleId);
      return store(data);
    }
  }
  async function onChange(ev) {
    const field = ev.target.dataset?.field, ruleId = ev.target.closest('[data-rule]')?.dataset.rule;
    if (!field || !ruleId) return;
    const data = load();
    const rule = data.rules.find((r) => r.id === ruleId);
    if (!rule) return;
    if (field === 'when' && RULE_KINDS[rule.when].detail !== RULE_KINDS[ev.target.value]?.detail) rule.detail = '';
    rule[field] = ev.target.value;
    await store(data);
  }

  // ---- settings, key, chat command, and the rolls themselves
  Hooks.once('init', () => {
    const App = appClass();
    if (App) game.settings?.registerMenu?.(swap.owner, 'favorites', {
      name: 'Favorite dice',
      label: 'Favorite dice',
      hint: 'Save dice looks you like and swap between them, and pick dice for particular rolls: ability checks, saving throws, a weapon, spells.',
      icon: 'fas fa-dice-d20',
      type: App,
      restricted: false,
    });
    game.keybindings?.register?.(swap.owner, 'nextFavorite', {
      name: 'Next favorite dice',
      hint: 'Switch to your next favorite dice (Dice Forge module settings → Favorite dice).',
      editable: [],
      onDown: () => { api.next(); return true; },
    });
  });

  // /dice: list them; /dice <name>: put them on; /dice save <name>; /dice edit: the window
  Hooks.on('chatMessage', (_log, text) => {
    const m = /^\/dice(?:\s+(.*))?$/i.exec(String(text).trim());
    if (!m) return;
    const arg = (m[1] || '').trim();
    if (!arg) {
      const list = api.list();
      ui.notifications?.info(list.length ? `Favorite dice: ${list.join(', ')}. /dice <name> to use one.` : 'No favorite dice yet: /dice save <name> keeps the dice you have on now.');
    } else if (/^save\s+/i.test(arg)) api.save(arg.replace(/^save\s+/i, ''));
    else if (/^(edit|settings|rules)$/i.test(arg)) api.open();
    else api.use(arg);
    return false;
  });

  // the roller's own messages only (the hook runs on the client creating the message); the look goes into the message
  Hooks.on('preCreateChatMessage', (message, _data, _options, userId) => {
    try {
      if (userId !== game.user?.id || !message.rolls?.length) return;
      const data = load();
      if (!data.rules.length) return;
      const ctx = rollContext(message.flags, resolveItem(message));
      const fav = pickFavorite(data, ctx, message.flavor || '');
      if (!fav) return;
      const rolls = message.rolls;
      if (dressRolls(rolls, fav, new Set([...(swap.roles || [])].map(lower)))) message.updateSource({ rolls: rolls.map((r) => JSON.stringify(r)) });
    } catch (e) { console.warn('Dice Forge: dice for this roll', e); }
  });

  return api;
}

/** The item a dnd5e message rolled for, if any: { type, name }. */
function resolveItem(message) {
  const d = message.flags?.dnd5e || {};
  const uuid = d.item?.uuid || d.use?.itemUuid || d.roll?.itemUuid;
  let item = null;
  if (uuid) try { item = globalThis.fromUuidSync?.(uuid) || null; } catch {}
  if (!item) {
    const id = d.item?.id || d.roll?.itemId || d.use?.itemId;
    const cls = globalThis.CONFIG?.ChatMessage?.documentClass;
    if (id && cls?.getSpeakerActor) try { item = cls.getSpeakerActor(message.speaker)?.items?.get(id) || null; } catch {}
  }
  if (!item && d.item?.type) return { type: d.item.type, name: d.item.name || '' };
  return item ? { type: item.type, name: item.name } : null;
}
