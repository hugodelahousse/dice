// Dice Forge's stand-in for Dice So Nice's public API module (modules/dice-so-nice/api.js).
// Packs import { DiceSystem, DiceSFX } from '../../dice-so-nice/api.js'; the service worker serves this file there.
// Only what packs use is implemented; behaviour covers Dice So Nice 6 and 7.

class DiceMap extends Map {
  constructor(system) {
    super();
    this.system = system;
  }
}

export class DiceLabelInk {
  addSettingRange(setting) { (this.settings ||= []).push(setting); return this; }
  constructor(id, name, group) { Object.assign(this, { id, name, group }); }
  setAnimated() { this.animated = true; return this; }
  setShader(glsl) { this.shader = glsl; return this; }
}

export class DiceMaterial {
  constructor(id, name, group) { Object.assign(this, { id, name, group, fallback: 'plastic' }); }
  setBase(type, options) { this.base = { type, options }; return this; }
  setTranslucent() { this.translucent = true; return this; }
  setFallback(id) { this.fallback = id; return this; }
}

export class DiceSystem {
  static DICE_EVENT_TYPE = { SPAWN: 'spawn', CLICK: 'click', RESULT: 'result', FRAME: 'frame', DESPAWN: 'despawn' };
  setMesh(name) { this.mesh = name; return this; }
  setPicture(path) { this.picture = path; return this; }
  setImpactSounds(id) { this.impactSounds = id; return this; }
  setAnimated() { this.animated = true; return this; }
  static SETTING_SCOPE = { LOCAL: 'local', SHARED: 'shared' };
  static SETTING_TYPE = { BOOLEAN: 'boolean', COLOR: 'color', RANGE: 'range', FILE: 'file', SELECT: 'select', STRING: 'string', HTML: 'html', SEPARATOR: 'separator' };

  constructor(id, name, mode = 'default', group = null) {
    this._id = id;
    this._name = name;
    this._mode = mode;
    this._group = group;
    this._dice = new DiceMap(this);
    this._settings = [];
    this._listeners = [];
    this._roleDefaults = {};
    this._registeredProcessMaterialCallbacks = [];
    this._registeredBeforeShaderCompileCallbacks = [];
  }
  get id() { return this._id; }
  get name() { return this._name; }
  get dice() { return this._dice; }
  get mode() { return this._mode; }
  get group() { return this._group; }
  get settings() { return this._settings; }
  get roleDefaults() { return this._roleDefaults; }
  set roleDefaults(v) { this._roleDefaults = v || {}; }
  // as in Dice So Nice 6: the scope is per die slot ({ global: {...}, d20: {...} }) and each slot gets the system id
  // (a flat { colorset } scope throws there: "Cannot create property 'system' on string")
  setRoleDefaults(roleId, scope = {}) {
    const slots = structuredClone(scope);
    if (!Object.keys(slots).length) slots.global = {};
    for (const fields of Object.values(slots)) fields.system = this.id;
    this._roleDefaults[roleId] = { ...(this._roleDefaults[roleId] || {}), ...slots };
    return this;
  }
  includeRoles() { return this; }
  excludeRoles() { return this; }
  isAvailableForRole() { return true; }
  on(type, fn) { this._listeners.push({ type, fn }); }
  off(type, fn) { this._listeners = this._listeners.filter((l) => !(l.type === type && l.fn === fn)); }
  fire(type, event) { for (const l of this._listeners) if (l.type === type) l.fn(event); }
  getCacheString(appearance) { return this._id + JSON.stringify(appearance || {}); }

  // as in Dice So Nice 6: callbacks only run for dice types this system has presets for. The factory then replaces
  // material.onBeforeCompile with its own shader hook, which calls beforeShaderCompile(): a callback that sets
  // onBeforeCompile itself is overwritten there, so the stand-in factory does the same (docs/js/dsn/factory.js).
  processMaterial(diceType, material, appearance) {
    if (this._dice.has(diceType)) {
      for (const cb of this._registeredProcessMaterialCallbacks) cb(diceType, material, appearance);
      material.userData.diceType = diceType;
      material.userData.system = this._id;
      material.userData.appearance = appearance;
    }
    return material;
  }
  beforeShaderCompile(shader, material) {
    for (const cb of this._registeredBeforeShaderCompileCallbacks) cb(shader, material, material.userData.diceType, material.userData.appearance);
  }
  registerProcessMaterialCallback(cb) { this._registeredProcessMaterialCallbacks.push(cb); }
  registerBeforeShaderCompileCallback(cb) { this._registeredBeforeShaderCompileCallbacks.push(cb); }

  // settings UI is not emulated; values fall back to defaults
  _addSetting(type, opts) { this._settings.push({ type, ...opts }); return this; }
  addSettingSeparator(o = {}) { return this._addSetting('separator', o); }
  addSettingHTML(o = {}) { return this._addSetting('html', o); }
  addSettingBoolean(o = {}) { return this._addSetting('boolean', o); }
  addSettingColor(o = {}) { return this._addSetting('color', o); }
  addSettingRange(o = {}) { return this._addSetting('range', o); }
  addSettingFile(o = {}) { return this._addSetting('file', o); }
  addSettingSelect(o = {}) { return this._addSetting('select', o); }
  addSettingString(o = {}) { return this._addSetting('string', o); }
  getSettingsByDiceType() {
    const out = {};
    for (const s of this._settings) if (s.id) out[s.id] = s.defaultValue;
    return out;
  }
  getScopedSettingValue(diceType, id) { return this.getSettingsByDiceType(diceType)[id]; }
  loadSettings() {}
  updateSettings() {}
}

const SHAPE_SCALE = { d2: 1.3, d4: 1.1, d6: 1, d8: 1.1, d10: 1, d12: 1.2, d20: 1.3 };

export class DiceSFX {
  static PLAY_ONLY_ONCE_PER_MESH = false;
  get nameLocalized() { return globalThis.game?.i18n?.localize(this._name) ?? this._name; }

  constructor(box, dicemesh, options) {
    this.options = { isGlobal: false, muteSound: false, ...(options || {}) };
    this.dicemesh = dicemesh;
    this.box = box;
    this.destroyed = false;
    this.enableGC = false;
    this.renderReady = false;
    // (not optional: Dice So Nice reads dicemesh.options.secret, so a die without options throws there too)
    this.volume = (dicemesh.options.secret && box.muteSoundSecretRolls) || this.options.muteSound ? 0 : box.volume;
  }

  static async init() { return true; }

  computeScale() {
    return (this.box.dicefactory.baseScale / 100) * (SHAPE_SCALE[this.dicemesh.shape] ?? 1);
  }

  async play() {}

  static async loadAsset(loader, url) {
    return new Promise((resolve, reject) => loader.load(url, resolve, null, reject));
  }

  static getDialogContent(sfxLine, id) {
    return { content: '', data: { isGlobal: !!sfxLine?.options?.isGlobal, muteSound: !!sfxLine?.options?.muteSound, id } };
  }
}
