// =====================================================================================================
// GRAVITYWELL (Vorthug): crit / fumble set pieces. Methods here are mixed into SetPieces (fx3d.js): a theme's
// `effects.crit.preset: "foo"` calls `_foo(pos, c)`, with `this` the SetPieces instance (this.task, this.at, this.shake,
// this._dim, this.shockwave, this._floorDisc, this.particles, this.sprite, this.remove, this._dieFrame…).
// Shared helpers come from fx3d.js as `fxKit`. fx3d.js imports this file and we import it back (a cycle): only touch
// fxKit inside the methods, never at the top level.
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { fxKit } from './fx3d.js';
import { nineDoorTexture } from './matter-gravitywell.js';

function wellHook(die, name, ...args) {
  die?.traverse?.((o) => { if (typeof o.userData?.[name] === 'function') o.userData[name](...args); });
}

// the table bending into the well: rings sliding inward, spiral arms winding down (vU: unit disc; uPull 0..1)
const WARP = `uniform float uPull; uniform float uA; uniform vec3 uC; uniform vec3 uG; uniform float uRd;
  void main(){
    float r = length(vU), th = atan(vU.y, vU.x);
    float rr = r * uRd;                                    // in die radii
    float lens = 1.0 / (0.6 + rr * 0.35);
    float rings = pow(0.5 + 0.5 * sin((log(max(rr, 0.05)) * 7.0 + uTime * (2.0 + 9.0 * uPull))), 10.0);
    float arms = pow(0.5 + 0.5 * sin(th * 3.0 - log(max(rr, 0.05)) * 5.0 - uTime * (1.0 + 5.0 * uPull)), 6.0);
    float grain = fbm(vec3(vU * 9.0, uTime * 0.6));
    float near = smoothstep(1.0, 0.25, r) * smoothstep(0.08, 0.2, r);
    float a = (rings * 0.55 + arms * 0.45 * grain) * near * lens * uA;
    vec3 c = mix(uC, uG, rings * 0.35 * smoothstep(0.5, 0.15, r));
    gl_FragColor = vec4(c * a, a);
  }`;

export const fxGravitywell = {
  /** His nine-door circle lying flat on the table round the die (additive, depth-tested so the dice stay on top). */
  _vorthugCircle(pos, size, color) {
    const { lightBlend } = fxKit;
    const mat = lightBlend(new THREE.MeshBasicMaterial({ map: nineDoorTexture(), color: new THREE.Color(color), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), mat);
    m.position.set(pos.x, 0.03, pos.z); m.scale.setScalar(size); m.renderOrder = 3; m.frustumCulled = false;
    m.userData.fg = true;
    this.scene.add(m);
    return m;
  },

  /** Light and dust from all round the table, spiralling into the die (one frame's worth). */
  _vorthugInflow(pos, R, s, n, cols, reach = [3.6, 6.2]) {
    const { rand } = fxKit;
    for (let i = 0; i < n; i++) {
      // (the pool's spin turns positions but not velocities, so the inflow runs straight down the radius; the warp
      // under it carries the spiral)
      const a = rand(0, Math.PI * 2), d = rand(reach[0], reach[1]) * R, sp = rand(2.2, 4.0) * s;
      const x = pos.x + Math.cos(a) * d, z = pos.z + Math.sin(a) * d;
      this.particles.glow.spawn({ x, y: rand(0.05, 0.5) * s, z, vx: -Math.cos(a) * sp, vy: rand(0.0, 0.3) * s, vz: -Math.sin(a) * sp, color: new THREE.Color(cols[(Math.random() * cols.length) | 0]), size: rand(0.05, 0.12) * s, life: (d - R * 0.9) / sp * 0.8, gravity: 0, drag: -0.6, twinkle: 0.4 });
    }
  },

  /**
   * VORTHUG (nat 20): the gravity crush. The table goes still and dark; his nine-door circle draws itself round the
   * die; the table bends into the well, rings sliding inward and light from all round spiralling down into the die as
   * it pulls harder and harder; the circle snaps shut onto the die… a beat of nothing… and it lets go: a hard
   * shockwave, a flicker of his runic barrier round the die, gold sparks raining back down.
   */
  _vorthugGravityCrush(pos, c) {
    const { rand, ease, clamp01, logDepthShader, lightBlend } = fxKit;
    const k = c.intensity ?? 1;
    const [hot, cyan, gold, lapis] = c.colors?.length >= 4 ? c.colors : ['#e8fdff', '#4fdcff', '#e2b85c', '#1d3270'];
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale, s = R / 1.2;
    const total = 4.1, tPull = 0.35, pullDur = 2.0, tSnap = tPull + pullDur, tRelease = tSnap + 0.32;
    this._dim(0.5 * k, total, 0.7);
    // a deeper dark in the beat of nothing before the release
    this.at(tSnap, () => this._dim(0.4, 0.42, 0.5));
    this.at(tPull, () => wellHook(this.die, 'wellPulse', 1.3 * k, pullDur));

    // --- the circle, drawn round the die, then snapping shut onto it, then thrown wide on the release
    const CS = 3.1 * R * k;
    const circle = this._vorthugCircle(pos, CS, cyan);
    const inner = this._vorthugCircle(pos, CS * 0.62, gold);
    this.task(0.15, total - 0.15, (p, dt) => {
      const t = 0.15 + p * (total - 0.15);
      const draw = ease.out(clamp01((t - 0.15) / 0.7));
      const pull = clamp01((t - tPull) / pullDur);
      const snap = ease.in(clamp01((t - (tSnap - 0.14)) / 0.14));
      const rel = ease.out(clamp01((t - tRelease) / 0.5));
      const out = clamp01((t - (total - 0.9)) / 0.9);
      let sc = (0.55 + 0.45 * draw) * (1 - 0.18 * pull);
      if (t >= tSnap - 0.14 && t < tRelease) sc *= 1 - 0.78 * snap;
      if (t >= tRelease) sc = 0.25 + 1.0 * rel;
      circle.scale.setScalar(CS * sc);
      inner.scale.setScalar(CS * 0.62 * sc * (t >= tRelease ? 0.85 : 1));
      circle.rotation.y += dt * (0.3 + 2.8 * pull * pull) * (t >= tRelease ? 0.2 : 1);
      inner.rotation.y -= dt * (0.5 + 4.0 * pull * pull) * (t >= tRelease ? 0.2 : 1);
      const a = draw * (t >= tSnap && t < tRelease ? 1.6 : 1) * (1 - out);
      circle.material.opacity = 0.85 * a * (t >= tRelease ? 1 - 0.5 * rel : 1);
      inner.material.opacity = 0.6 * a * (t >= tRelease ? 1 - rel : 1);
    }, () => { this.remove(circle); this.remove(inner); });

    // --- the table bending into the well
    const WR = 7 * R;
    const warp = this._floorDisc(pos, WR, WARP, { uPull: { value: 0 }, uA: { value: 0 }, uC: { value: new THREE.Color(cyan) }, uG: { value: new THREE.Color(gold) }, uRd: { value: WR / R } }, { additive: true, order: 2, y: 0.025 });
    const WU = warp.material.uniforms;
    this.task(tPull - 0.1, tRelease - tPull + 0.5, (p, dt) => {
      const t = tPull - 0.1 + p * (tRelease - tPull + 0.5);
      WU.uTime.value += dt;
      WU.uPull.value = clamp01((t - tPull) / pullDur) ** 1.5;
      WU.uA.value = clamp01((t - tPull + 0.1) / 0.5) * 0.7 * (t > tSnap ? Math.max(0, 1 - (t - tSnap) / 0.25) : 1);
    }, () => this.remove(warp));

    // --- light and dust spiralling in from all round, more and faster as it pulls
    const inflowCols = [cyan, cyan, hot, gold];
    this.task(tPull + 0.15, pullDur - 0.25, (p) => this._vorthugInflow(pos, R, s * (1 + 1.2 * p), Math.round((2 + 7 * p) * k), inflowCols));

    // --- the snap: everything gone into the die; the release
    this.at(tSnap, () => this.shake(0.08 * s, 0.25));
    this.at(tRelease, () => {
      this.shake(0.6 * k * s, 0.5);
      this.shockwave(pos, new THREE.Color(cyan), { from: 0.9 * R, to: 7.5 * R, dur: 0.6, width: 0.02 });
      this.shockwave(pos, new THREE.Color(gold), { from: 0.7 * R, to: 5.0 * R, dur: 0.75, width: 0.02 });
      this.particles.play('nova', pos, { colors: [hot, cyan, gold], count: Math.round(120 * k), speed: 3.6 * s, size: 0.12 * s, life: 1.1 });
      // gold sparks thrown up and raining back down
      const cg = new THREE.Color(gold), cw = new THREE.Color(hot);
      for (let i = 0; i < Math.round(60 * k); i++) {
        const a = rand(0, Math.PI * 2), sp = rand(1.0, 3.2) * s;
        this.particles.glow.spawn({ x: pos.x, y: pos.y + 0.3 * s, z: pos.z, vx: Math.cos(a) * sp, vy: rand(2.5, 5.5) * s, vz: Math.sin(a) * sp, color: Math.random() < 0.75 ? cg : cw, size: rand(0.05, 0.11) * s, life: rand(0.9, 1.6), gravity: -7 * s, drag: 0.8, twinkle: 0.6 });
      }
    });

    // --- his runic barrier, flickering round the die as the blast goes out (a rim of light: the die stays visible)
    const bar = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), logDepthShader({
      uniforms: { uA: { value: 0 }, uC: { value: new THREE.Color(cyan) }, uT: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform float uA; uniform vec3 uC; uniform float uT; varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main(){
          float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 3.0);
          // runic cells across the shell, lighting in a sweep
          vec3 q = normalize(vP); float lat = asin(q.y), lon = atan(q.z, q.x);
          vec2 g = vec2(lon * 3.0, lat * 6.0); vec2 f = abs(fract(g) - 0.5);
          float lines = smoothstep(0.47, 0.5, max(f.x, f.y));
          float sweep = smoothstep(0.0, 0.3, sin(lat * 3.0 - uT * 14.0));
          float a = (rim * 0.9 + lines * rim * 1.4 * sweep) * uA;
          gl_FragColor = vec4(uC * a, a);
        }`,
      transparent: true, depthWrite: false,
    }));
    lightBlend(bar.material);
    bar.position.copy(pos); bar.scale.setScalar(R * 1.45); bar.renderOrder = 18; bar.frustumCulled = false;
    this.scene.add(bar);
    this.task(tRelease - 0.05, 0.85, (p, dt) => {
      bar.material.uniforms.uT.value += dt;
      const flick = 0.6 + 0.4 * Math.sin(p * 60) * Math.sin(p * 23);
      bar.material.uniforms.uA.value = (p < 0.1 ? p / 0.1 : Math.pow(1 - (p - 0.1) / 0.9, 1.5)) * flick * 1.2;
      bar.scale.setScalar(R * (1.45 + 0.25 * ease.out(p)));
    }, () => this.remove(bar));
    // the lapis dark round the heart as it lets go: a ring of deep blue under the die
    this.at(tRelease, () => {
      const g = this.sprite('glow', lapis, { additive: false, size: 4 * R, order: 1 });
      g.position.set(pos.x, 0.04, pos.z);
      this.task(0, 0.9, (p) => { g.material.opacity = 0.5 * (1 - p); g.scale.setScalar(R * (3 + 4 * ease.out(p))); }, () => this.remove(g));
    });
  },

  /**
   * VORTHUG (nat 1): all build-up and a cantrip. The circle draws itself, the well starts to pull and light spirals
   * in… the circle shrinks onto the die and vanishes. A long beat. Then, above the die, a tiny cyan flame lights like a
   * candle (prestidigitation), flickers, and goes out in a thread of smoke.
   */
  _vorthugCantrip(pos, c) {
    const { rand, ease, clamp01 } = fxKit;
    const [dull, deep] = c.colors?.length >= 2 ? c.colors : ['#6f7f9e', '#3c475e'];
    const cyan = c.flameColor || '#6fe8ff';
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale, s = R / 1.2;
    const life = 3.0, tShut = 1.15, tFlame = 1.85, flameDur = 0.85;
    const circle = this._vorthugCircle(pos, 2.6 * R, cyan);
    this.at(0.15, () => wellHook(this.die, 'wellPulse', 0.6, 0.95));
    this.task(0, tShut + 0.25, (p, dt) => {
      const t = p * (tShut + 0.25);
      const draw = ease.out(clamp01(t / 0.6)), shut = ease.in(clamp01((t - tShut) / 0.25));
      circle.scale.setScalar(2.6 * R * (0.55 + 0.45 * draw) * (1 - 0.85 * shut));
      circle.rotation.y += dt * (0.4 + 2.2 * clamp01(t / tShut));
      circle.material.opacity = 0.75 * draw * (1 - shut);
    }, () => this.remove(circle));
    this.task(0.3, tShut - 0.4, (p) => this._vorthugInflow(pos, R, s, Math.round(1 + 3 * p), [cyan, cyan, '#e8fdff'], [2.6, 4.2]));
    this.at(tShut + 0.2, () => { wellHook(this.die, 'wellOut'); this.shake(0.03 * s, 0.1); });
    // the cantrip: a little flame of cyan light, like a candle lit with a snap, just up the screen from the die (from
    // the table camera, anything straight above the die would sit on top of it)
    const fp = pos.clone().addScaledVector(fxKit.screenUp(this.camera), 1.35 * R).setY(pos.y + 0.5 * R);
    const outer = this.sprite('glow', cyan, { additive: true, size: 1, order: 20, depthTest: false });
    const core = this.sprite('glow', '#ffffff', { additive: true, size: 1, order: 21, depthTest: false });
    [outer, core].forEach((m) => { m.material.opacity = 0; m.position.copy(fp); });
    this.at(tFlame, () => this.particles.play('burst', fp, { colors: [cyan, '#ffffff'], count: 6, speed: 1.2 * s, life: 0.25, size: 0.06 * s, gravity: 0 }, { strength: 0.5 }));
    this.task(tFlame, flameDur, (p) => {
      const on = p < 0.1 ? p / 0.1 : p > 0.8 ? Math.max(0, 1 - (p - 0.8) / 0.1) : 1;
      const fl = 0.85 + 0.15 * Math.sin(p * 70) * Math.sin(p * 31 + 1);
      outer.scale.set(0.55 * s * fl, 1.05 * s * fl, 1); core.scale.set(0.22 * s, 0.5 * s * fl, 1);
      outer.material.opacity = 0.95 * on; core.material.opacity = 0.9 * on;
    }, () => { this.remove(outer); this.remove(core); });
    // …and it goes out: a thread of smoke curling up
    this.at(tFlame + flameDur * 0.9, () => {
      for (let i = 0; i < 7; i++) this.at(i * 0.07, () => this.particles.smoke.spawn({ x: fp.x + rand(-0.03, 0.03) * s, y: fp.y, z: fp.z + rand(-0.03, 0.03) * s, vx: rand(-0.1, 0.1) * s, vy: rand(0.4, 0.7) * s, vz: rand(-0.1, 0.1) * s, color: new THREE.Color(i % 2 ? dull : deep), size: rand(0.2, 0.34) * s, life: rand(1.0, 1.5), gravity: 0, drag: 0.8, grow: 0.8 }));
    });
    void life;
  },

  /** VORTHUG (nat 1): the well hiccups and his prestidigitation stones drop out of orbit onto the table. */
  _vorthugStonesDrop(pos, c) {
    const frame = this._dieFrame(pos), s = (frame.poly.R * frame.scale) / 1.2;
    const { rand } = fxKit;
    const [dull, deep] = c.colors?.length >= 2 ? c.colors : ['#6f7f9e', '#3c475e'];
    wellHook(this.die, 'wellOut');
    wellHook(this.die, 'stonesDrop');
    // where each stone hits the table: a small puff of dust
    const puff = (k) => {
      this.die?.traverse?.((o) => {
        if (o.name !== 'stone') return;
        const p = this.local(o);
        for (let i = 0; i < 5 * k; i++) this.particles.smoke.spawn({ x: p.x + rand(-0.05, 0.05) * s, y: 0.06 * s, z: p.z + rand(-0.05, 0.05) * s, vx: rand(-0.35, 0.35) * s, vy: rand(0.08, 0.25) * s, vz: rand(-0.35, 0.35) * s, color: new THREE.Color(i % 2 ? dull : deep), size: rand(0.12, 0.2) * s, life: rand(0.5, 0.9), gravity: 0, drag: 2.5, grow: 1.2 });
      });
    };
    this.at(0.46, () => { this.shake(0.05 * s, 0.12); puff(1); });
    this.at(0.76, () => { this.shake(0.02 * s, 0.08); puff(0.6); });
  },
};
