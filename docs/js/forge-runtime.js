// Runs Dice Forge crit/fumble effects inside Dice So Nice's scene (also inside Dice Forge's own compatibility layer).
// Dice So Nice works in meters; our effects work in "units" (d6 edge 1.443), so they live in a group scaled to meters.
import * as THREE from '../vendor/three.module.js';
import { ParticleSystem } from './particles.js';
import { SetPieces, loadFistGeometry, loadFerretGeometry, warmUpGroup, warmTextures } from './fx3d.js';

export const S = 0.016 / ((2 * 1.25) / Math.sqrt(3)); // meters per unit
const DEFAULTS = { crit: 'firework', fumble: 'fizzle' };

export async function preload() {
  await Promise.all([loadFistGeometry(), loadFerretGeometry()]);
}

/**
 * Compile our effect shaders before the first effect plays (non-blocking where the browser supports it), so the
 * first crit doesn't stall while the GPU compiles. Once per renderer.
 */
const warmed = new WeakSet();
export async function warmUp(box) {
  const r = box.renderer;
  if (!r || warmed.has(r) || !box.scene || !box.camera) return;
  warmed.add(r);
  const k = box.camera.position.length() * 0.01 || 0.01;
  const group = warmUpGroup();
  group.scale.setScalar(k);
  const ps = new ParticleSystem(group);
  box.scene.add(group);
  try {
    if (r.compileAsync) await r.compileAsync(group, box.camera, box.scene);
    else r.compile(group, box.camera, box.scene);
  } catch (e) { /* warming is best effort */ }
  box.scene.remove(group);
  void ps;
  // upload the effect textures now rather than mid-animation
  await new Promise((r) => setTimeout(r, 50)); // let the SVG art finish decoding
  for (const t of warmTextures()) { try { r.initTexture(t); } catch (e) { /* best effort */ } }
}

/**
 * Our effects bring their own three.js copy (Dice So Nice doesn't share its own). If Dice So Nice's renderer is a
 * newer version, it may call methods our objects lack; borrow any missing ones from the host's own prototypes.
 */
let adopted = false;
function adoptHostPrototypes(box, dicemesh) {
  if (adopted) return;
  adopted = true;
  const pairs = [];
  const chain = (obj) => { const out = []; for (let p = Object.getPrototypeOf(obj); p && p !== Object.prototype; p = Object.getPrototypeOf(p)) out.push(p); return out; };
  const hostObj = chain(box.scene).find((p) => p.constructor?.name === 'Object3D');
  if (hostObj) pairs.push([THREE.Object3D.prototype, hostObj]);
  const mat = Array.isArray(dicemesh?.material) ? dicemesh.material[0] : dicemesh?.material;
  const hostMat = mat && chain(mat).find((p) => p.constructor?.name === 'Material');
  if (hostMat) pairs.push([THREE.Material.prototype, hostMat]);
  const hostGeo = dicemesh?.geometry && chain(dicemesh.geometry).find((p) => p.constructor?.name === 'BufferGeometry');
  if (hostGeo) pairs.push([THREE.BufferGeometry.prototype, hostGeo]);
  for (const [ours, host] of pairs) {
    for (const key of Object.getOwnPropertyNames(host)) {
      if (key === 'constructor' || key in ours) continue;
      const d = Object.getOwnPropertyDescriptor(host, key);
      if (typeof d.value === 'function') Object.defineProperty(ours, key, d);
    }
  }
}

/** One effect playing on one die. Call update() every frame until it returns true, then dispose(). */
export class ForgeStage {
  constructor(box, dicemesh, cfg, kind = 'crit', scale = 1) {
    adoptHostPrototypes(box, dicemesh);
    this.box = box;
    // Size everything from the die itself. (Dice So Nice's baseScale is a screen-size factor, ~170 at 1080p,
    // not the die size, so it can't be used for this.) Our dice have a circumradius of ~R units for each shape.
    const R = { d2: 1.2, d4: 1.45, d6: 1.25, d8: 1.15, d10: 1.1, d12: 1.2, d14: 1.2, d16: 1.2, d20: 1.25, d24: 1.25, d30: 1.3 };
    const size = new THREE.Box3().setFromObject(dicemesh).getSize(new THREE.Vector3());
    const half = Math.max(size.x, size.y, size.z) / 2;
    const k = (half > 0 && Number.isFinite(half) ? half / (0.88 * (R[dicemesh.shape] || 1.25)) : S) * scale;
    this.k = k;
    this.units = new THREE.Group();
    this.units.scale.setScalar(k);
    box.scene.add(this.units);
    this.particles = new ParticleSystem(this.units);
    const canvas = box.renderer?.domElement;
    const h = canvas?.height || window.innerHeight * (window.devicePixelRatio || 1);
    const fov = box.camera?.fov ?? 45;
    this.particles.setScale((k * h) / (2 * Math.tan((fov * Math.PI) / 360)));
    if (box.camera) this.particles.setScreenUp(box.camera);
    // share Dice So Nice's "rendering the glow pass" flag so particles tone down inside bloom
    const gb = (this.globalBloom = globalThis.game?.dice3d?.uniforms?.globalBloom || box.globalBloom);
    if (gb) for (const pool of [this.particles.glow, this.particles.smoke]) pool.material.uniforms.uBloom = gb;
    // draw the light effects over the dice: Dice So Nice's top-down view otherwise hides bursts behind the die
    this.units.renderOrder = 1000;
    this.fx = new SetPieces(this.units, box.camera, this.particles, box.renderer || { toneMappingExposure: 1 }, k);
    this.fx.die = dicemesh; // set pieces can take the die's own shape
    // where the die is, in units
    const root = dicemesh.parent || dicemesh;
    root.updateMatrixWorld?.(true);
    const pos = new THREE.Vector3().setFromMatrixPosition(root.matrixWorld).divideScalar(k);
    for (const layer of Array.isArray(cfg) ? cfg : [cfg]) {
      // a list of presets: one at random each time it fires (e.g. two fumbles taking turns on nat 1s)
      const preset = (Array.isArray(layer.preset) ? layer.preset[(Math.random() * layer.preset.length) | 0] : layer.preset) || DEFAULTS[kind];
      if (!this.fx.play(preset, pos, layer)) this.particles.play(preset, pos, layer, { strength: 1.2 });
    }
    this.shake = new THREE.Vector3();
    this.last = performance.now();
    this.start = this.last;
  }

  /** Advance one frame. Returns true when the effect has finished. */
  update() {
    // glows (points, sprites, additive meshes) ignore depth so the die never hides them; ghost 3D models keep it
    const gb = this.globalBloom;
    this.units.traverse((o) => {
      if (o.userData.fg || !o.material) return;
      o.userData.fg = true;
      // In Dice So Nice's glow pass (globalBloom = 1) everything we draw would bloom into a white blob: draw it
      // nearly invisible there (particles handle this in their own shader).
      const ghost = !!o.material.uniforms?.uOpacity;
      if (ghost) o.renderOrder = 1001;
      if (!o.isPoints) {
        o.onBeforeRender = (renderer) => {
          // 3D props (hammer, fists, coin…) always draw above the dice: clear depth once per frame before them
          if (ghost && renderer.info.render.frame !== this.lastDepthClear) {
            this.lastDepthClear = renderer.info.render.frame;
            renderer.clearDepth();
          }
          if (!gb || gb.value < 0.5) return;
          const m = o.material;
          o.userData.saved = [m.opacity, m.uniforms?.uOpacity?.value, m.uniforms?.uAlpha?.value];
          m.opacity *= 0.08;
          if (m.uniforms?.uOpacity) m.uniforms.uOpacity.value *= 0.08;
          if (m.uniforms?.uAlpha) m.uniforms.uAlpha.value *= 0.08;
        };
        o.onAfterRender = () => {
          const sv = o.userData.saved;
          if (!gb) return;
          if (!sv) return;
          const m = o.material;
          m.opacity = sv[0];
          if (m.uniforms?.uOpacity) m.uniforms.uOpacity.value = sv[1];
          if (m.uniforms?.uAlpha) m.uniforms.uAlpha.value = sv[2];
          o.userData.saved = null;
        };
      }
      const m = o.material;
      if (!m.uniforms?.uOpacity && (o.isPoints || o.isSprite || m.transparent)) m.depthTest = false;
    });
    const now = performance.now();
    const dt = Math.min((now - this.last) / 1000, 1 / 15);
    this.last = now;
    this.particles.update(dt);
    this.fx.update(dt);
    // screen shake: undo last frame's offset, apply this frame's
    const cam = this.box.camera;
    if (cam) {
      cam.position.sub(this.shake);
      this.shake.copy(this.fx.shakeOffset()).multiplyScalar(this.k);
      cam.position.add(this.shake);
    }
    return now - this.start > 200 && !this.fx.active && !this.particles.active;
  }

  dispose() {
    this.box.camera?.position.sub(this.shake);
    this.shake.set(0, 0, 0);
    this.box.scene.remove(this.units);
    this.units.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
  }
}
