// =====================================================================================================
// FENWICK, PYROMANCER'S GRIMOIRE: placeholder sculpt kind `grimoire` (built out by its own set). See matter.js for
// the shared helpers (volume, skin, cloud, levelFrame, halo, bloom…).
// Note: matter.js imports this module and we import matter.js back (a cycle): only touch the imports inside
// functions, never at the top level (they are not initialised yet when this module is evaluated).
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';

export function grimoire(poly, o, geometry) {
  const g = new THREE.Group();
  g.mixer = { update() {} };
  return g;
}
