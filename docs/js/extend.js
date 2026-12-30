// A host page's own effects, sculpt kinds and materials, added to the registries the built-in ones live in. They draw in
// a DiceScene only: a Foundry export ships this repo's modules, so a set meant for Foundry needs `forge kind` instead.
import { SetPieces } from './fx3d.js';
import { ParticleSystem } from './particles.js';
import { BUILDERS } from './sculpt.js';
import { MATTER } from './matter.js';
import { MATERIAL_PRESETS } from './materials.js';

const claim = (what, name, taken) => {
  if (!/^[a-z]\w*$/i.test(name)) throw new Error(`bad ${what} name "${name}": letters, digits and _, starting with a letter`);
  if (taken) throw new Error(`${what} "${name}" already exists`);
};

/**
 * A crit / fumble / hope / fear set piece, for themes naming it as `"preset": "<name>"`. Called as play(pos, c), like
 * the `_<name>` methods in fx-<kind>.js: `this` is the SetPieces (task, at, shake, sprite, particles, scene, remove…),
 * so it can't be an arrow function. pos: the die, in effect units. c: the theme's settings for the effect.
 */
export function registerEffect(name, play) {
  const method = '_' + name;
  claim('effect', name, method in SetPieces.prototype || method in ParticleSystem.prototype);
  SetPieces.prototype[method] = play;
}

/**
 * A sculpt kind, for themes naming it as `"sculpt": [{ "kind": "<name>", … }]`: build(poly, o, geometry) returns an
 * Object3D placed on the die, as in matter-<kind>.js (poly: see polyhedron() in sculpt.js; o: the theme's options).
 * animated: false when it never moves, so that a still die needs no redraw.
 */
export function registerSculpt(name, build, { animated = true } = {}) {
  claim('sculpt kind', name, name in BUILDERS);
  BUILDERS[name] = build;
  if (animated) MATTER[name] = build; // (isAnimated: every MATTER kind is)
}

/** A `"material"`: MeshPhysicalMaterial settings, as in materials.js. */
export function registerMaterial(name, settings) {
  claim('material', name, name in MATERIAL_PRESETS);
  MATERIAL_PRESETS[name] = settings;
}
