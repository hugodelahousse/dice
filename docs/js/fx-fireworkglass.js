// =====================================================================================================
// FENWICK, MIDNIGHT GLASS: crit / fumble set pieces. Methods here are mixed into SetPieces (fx3d.js), so inside them
// `this` is the SetPieces instance (this.task, this.at, this.shake, this._dim, this._floorDisc, this.particles,
// this.scene, this.die, this._dieFrame, this.remove…). Shared helpers come from fx3d.js as `fxKit`. fx3d.js imports this
// file and we import it back (a cycle): only touch fxKit inside the methods, never at the top level.
//
// _grandFinale (nat 20): night falls on the table and every Midnight Glass die holds its fire. The crit die gathers
//   light, a fountain of gold roaring up inside it; then five rockets leave it, comet trails climbing, and burst over
//   the table one after another (peony, chrysanthemum, ring, crossette), each lighting the table and the glass of every
//   die in its colour. Last, the finale: the die fires a barrage inside and floods gold, and a huge gold chrysanthemum
//   opens over the table with a willow hanging under it, its embers drifting down onto the table. Night lifts.
// _dud (nat 1): a shell sputters up inside the die and never opens. Pff: grey smoke fills the glass and a puff
//   escapes, two limp sparks drop out onto the table. A beat later, one tiny, sad pip.
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { fxKit } from './fx3d.js';
import { shellBank, SHELL } from './matter-fireworkglass.js';

/** Is the host rendering its glow (bloom) pass right now? (Dice So Nice's flag; Dice Forge mirrors it.) */
const inBloom = () => ((globalThis.game?.dice3d?.uniforms?.globalBloom || globalThis.diceScene?.globalBloom)?.value ?? 0) > 0.5;

// Every die on the table (Dice So Nice: meshes with a `shape`; Dice Forge: userData.die), the crit die first.
const MAX_DICE = 16;
function tableDice(from, die) {
  let root = from; while (root.parent) root = root.parent;
  const out = die ? [die] : [];
  root.traverse((o) => { if (o.isMesh && o !== die && (o.shape || o.userData?.die) && out.length < MAX_DICE) out.push(o); });
  return out;
}
function dieRadius(m) {
  if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
  m.updateWorldMatrix(true, false);
  return m.geometry.boundingSphere.radius * m.matrixWorld.getMaxScaleOnAxis();
}
/** Backdrops on the table cut themselves out wherever the view ray passes through a die (never bury the dice). */
const CLEAR_OF_DIE = `uniform vec3 uDiceC[${MAX_DICE}]; uniform float uDiceR[${MAX_DICE}]; uniform int uDiceN;
  float clearOfDie(vec3 w){ vec3 rd = normalize(w - cameraPosition); float k = 1.0;
    for (int i = 0; i < ${MAX_DICE}; i++) { if (i >= uDiceN) break; if (uDiceR[i] <= 0.0) continue;
      vec3 oc = uDiceC[i] - cameraPosition; float d = length(oc - rd * dot(oc, rd));
      k *= smoothstep(uDiceR[i] * 0.8, uDiceR[i] * 0.98, d); }
    return k; }`;
const diceUniforms = () => ({ uDiceC: { value: Array.from({ length: MAX_DICE }, () => new THREE.Vector3()) }, uDiceR: { value: new Array(MAX_DICE).fill(0) }, uDiceN: { value: 0 } });
/** Keep the depth test (userData.fg), feed the dice cut-outs, dim in the glow pass (uPass = glow there). */
function passGate(mesh, glow, die) {
  mesh.userData.fg = true;
  const prev = mesh.onBeforeRender, c = new THREE.Vector3();
  let dice = null;
  const U = mesh.material.uniforms;   // (kept: Dice So Nice's glow pass swaps meshes' materials while it renders)
  mesh.onBeforeRender = (...a) => {
    prev?.(...a);
    U.uPass.value = inBloom() ? glow : 1;
    if (!U.uDiceC) return;
    dice ??= tableDice(mesh, die);
    U.uDiceN.value = dice.length;
    dice.forEach((d, i) => { d.getWorldPosition(c); U.uDiceC.value[i].copy(c); U.uDiceR.value[i] = dieRadius(d); });
  };
}
/** Every Midnight Glass die on the table (they all hold their fire for the show), and the crit die's own. */
function fwPieces(from, die) {
  let root = from; while (root.parent) root = root.parent;
  const all = [];
  root.traverse((o) => { if (o.userData?.fw) all.push(o.userData.fw); });
  let own = null;
  die?.traverse?.((o) => { if (o.userData?.fw) own = o.userData.fw; });
  return { all, own };
}
const hex = (c) => '#' + new THREE.Color(c).getHexString();

export const fxFireworkglass = {
  _grandFinale(pos, c) {
    const { rand, clamp01, screenUp } = fxKit;
    const k = c.intensity ?? 1;
    const cols = c.colors?.length >= 4 ? c.colors : ['#ffcf6b', '#ff7aa8', '#c7a2ff', '#8fe3ff', '#fff3d6'];
    const goldC = c.gold || cols[0];
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale, s = R / 1.2;
    const dieMesh = this.die?.isMesh ? this.die : this.die?.getObjectByProperty?.('isMesh', true);
    const up = screenUp(this.camera), right = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize().negate();
    const T_LAUNCH = 0.95, T_FINALE = 2.75, END = 5.0;

    // ---------- night falls; every Midnight Glass die holds its fire; the crit die gathers light ----------
    this._dim(0.4, END, 0.78);
    const { all, own } = fwPieces(this.scene, this.die);
    all.forEach((f) => f.hold(END - 0.6));
    own?.charge(T_LAUNCH);
    this.task(0.25, T_LAUNCH - 0.3, (p) => {
      // sparks spitting from the die as it charges
      if (Math.random() < 0.35 + 0.6 * p) this.particles.glow.spawn({ x: pos.x + rand(-0.2, 0.2) * s, y: pos.y + 0.9 * R, z: pos.z + rand(-0.2, 0.2) * s,
        vx: rand(-0.8, 0.8) * s, vy: rand(1.5, 3.2) * s, vz: rand(-0.8, 0.8) * s, color: new THREE.Color(Math.random() < 0.7 ? goldC : '#fff3d6'),
        size: rand(0.05, 0.09) * s, life: rand(0.3, 0.55), gravity: -6 * s, drag: 1, twinkle: 0.6 });
    });

    // ---------- the sky: one bank of shells over the table ----------
    const bank = shellBank({ slots: 8, stars: 80, seg: 10, width: 0.03 * s });
    const BU = bank.U;
    BU.uGain.value = 1.0;
    const sky = bank.mesh;
    sky.renderOrder = 19;
    // (fg: the runtime leaves our onBeforeRender alone; the shells gate their own glow and never depth-test)
    sky.userData.fg = true;
    this.scene.add(sky);
    const camL = new THREE.Vector3();
    sky.onBeforeRender = (renderer, scene, camera) => {
      BU.uPass.value = inBloom() ? 0.25 : 1;
      sky.updateWorldMatrix(true, false);
      BU.uCamL.value.copy(sky.worldToLocal(camL.setFromMatrixPosition(camera.matrixWorld)));
    };
    let t = 0;
    const launch = pos.clone().add(new THREE.Vector3(0, 0.8 * R, 0));
    const at = (x, z, y) => pos.clone().addScaledVector(right, x * s).addScaledVector(up, z * s).setY(y * s);
    const shots = [
      { ty: SHELL.peony, burst: 1.38, c: at(-2.8, 1.5, 2.2), r: 1.2, c1: cols[1], c2: cols[0] },
      { ty: SHELL.chrys, burst: 1.62, c: at(2.7, 1.8, 2.5), r: 1.45, c1: cols[2], c2: cols[4] },
      { ty: SHELL.ring, burst: 1.88, c: at(-0.4, 3.4, 2.6), r: 1.3, c1: cols[3], c2: cols[2] },
      { ty: SHELL.crossette, burst: 2.12, c: at(-3.2, -0.8, 2.1), r: 1.3, c1: cols[0], c2: cols[1] },
      { ty: SHELL.peony, burst: 2.36, c: at(3.2, -0.6, 2.2), r: 1.2, c1: cols[4], c2: cols[3] },
      // the finale: a great gold chrysanthemum behind the die (up the screen), a willow hanging from it, a ring last
      { ty: SHELL.chrys, burst: T_FINALE + 0.12, c: at(0, 2.6, 2.9), r: 2.1 * k, c1: goldC, c2: goldC, big: true },
      { ty: SHELL.willow, burst: T_FINALE + 0.3, c: at(0.1, 2.5, 2.7), r: 1.9 * k, c1: goldC, c2: goldC, big: true },
      { ty: SHELL.ring, burst: T_FINALE + 0.55, c: at(0, 2.6, 2.9), r: 1.5 * k, c1: '#fff3d6', c2: cols[1], big: true },
    ];
    shots.forEach((sh, i) => {
      const rise = sh.big ? 0.55 : 0.46;
      bank.fire(i, { type: sh.ty, at: sh.burst, centre: sh.c, launch, rise, radius: sh.r * s, c1: sh.c1, c2: sh.c2, up: new THREE.Vector3(0, 1, 0).lerp(up, 0.25) });
      // the moment it bursts: the table and the glass catch its light
      this.at(sh.burst, () => {
        this.shake((sh.big ? 0.16 : 0.05) * s, sh.big ? 0.4 : 0.14);
        all.forEach((f) => f.flash(hex(sh.c1), sh.big ? 1.6 : 0.9));
      });
    });
    this.task(0, END, (p, dt) => { t += dt; bank.tick(t); }, () => this.remove(sky));

    // ---------- the table catches the light, under a night wash ----------
    const VR = 30 * s;
    const NLF = 8;
    const night = this._floorDisc(pos, VR, `${CLEAR_OF_DIE} varying vec3 vW;
      uniform float uPass; uniform float uR; uniform float uK; uniform float uNight;
      uniform vec4 uFl[${NLF}]; uniform vec3 uFc[${NLF}];
      void main(){
        vec2 w = vec2(vU.x, -vU.y) * uR;
        float edge = 1.0 - smoothstep(0.8, 1.0, length(vU));
        vec3 light = vec3(0.0);
        for (int i = 0; i < ${NLF}; i++) { float I = uFl[i].w; if (I < 0.002) continue;
          vec2 d = (w - uFl[i].xz) / uK; float h = uFl[i].y / uK;
          light += uFc[i] * I * h / pow(dot(d, d) + h * h, 1.5) * 3.0; }
        float a = uNight * 0.6;
        float clear = clearOfDie(vW);
        gl_FragColor = vec4((vec3(0.01, 0.008, 0.03) * a + light * 0.12) * edge * uPass * clear, a * edge * uPass * clear);
      }`, {
      uPass: { value: 1 }, uR: { value: VR }, uK: { value: s }, uNight: { value: 0 },
      uFl: { value: Array.from({ length: NLF }, () => new THREE.Vector4()) }, uFc: { value: Array.from({ length: NLF }, () => new THREE.Color()) },
      ...diceUniforms(),
    }, { order: -20, y: 0.03 });
    night.material.vertexShader = night.material.vertexShader.replace('varying vec2 vU;', 'varying vec2 vU; varying vec3 vW;').replace('vU = position.xy;', 'vU = position.xy; vW = (modelMatrix * vec4(position, 1.0)).xyz;');
    Object.assign(night.material, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    passGate(night, 0, dieMesh);
    const NU = night.material.uniforms;
    this.task(0, END, () => {
      NU.uNight.value = Math.min(1, t / 0.4) * (t < END - 1.1 ? 1 : clamp01((END - t) / 1.1));
      shots.forEach((sh, i) => {
        const I = bank.light(i, t) * (sh.big ? 1.5 : 1);
        NU.uFl.value[i].set(sh.c.x - pos.x, sh.c.y, sh.c.z - pos.z, I);
        NU.uFc.value[i].set(sh.c1);
      });
    }, () => this.remove(night));

    // ---------- the finale on the die ----------
    this.at(T_LAUNCH, () => this.shake(0.06 * s, 0.2));
    this.at(T_FINALE, () => own?.finale(k));
    this.at(T_FINALE + 0.12, () => {
      this.particles.play('nova', pos, { colors: [goldC, '#fff3d6', cols[1]], count: Math.round(60 * k), speed: 2.4 * s, size: 0.1 * s, life: 1.2 });
    });
    // embers of the willow drifting down onto the table, winking out
    const fin = shots[6].c;
    this.task(T_FINALE + 0.9, 2.0, (p) => {
      if (Math.random() < 0.7 * (1 - p)) {
        const a = rand(0, Math.PI * 2), r = rand(0.3, 2.4) * s;
        this.particles.glow.spawn({ x: fin.x + Math.cos(a) * r, y: fin.y - rand(1.6, 2.6) * s, z: fin.z + Math.sin(a) * r,
          vx: rand(-0.1, 0.1) * s, vy: -rand(0.3, 0.8) * s, vz: rand(-0.1, 0.1) * s, color: new THREE.Color(Math.random() < 0.6 ? goldC : '#ff8a4c'),
          size: rand(0.05, 0.1) * s, life: rand(0.9, 1.6), gravity: -0.8 * s, drag: 0.6, twinkle: 0.8 });
      }
    });
  },

  _dud(pos, c) {
    const { rand, screenUp } = fxKit;
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale, s = R / 1.2;
    const [smokeC, sparkC] = c.colors?.length >= 2 ? c.colors : ['#8a8496', '#ffb35a'];
    const up = screenUp(this.camera);
    const { own } = fwPieces(this.scene, this.die);
    own?.dud();
    this._dim(0.15, 4, 0.75);
    // the sputter: the die twitches with each cough of the rising shell
    [0.3, 0.55, 0.8].forEach((t) => this.at(t, () => this.shake(0.015 * s, 0.06)));
    // pff: a puff escapes, two limp sparks drop out
    const top = pos.clone().add(new THREE.Vector3(0, 0.85 * R, 0));
    this.at(1.1, () => {
      this.shake(0.03 * s, 0.12);
      for (let i = 0; i < 14; i++) this.particles.smoke.spawn({ x: top.x + rand(-0.2, 0.2) * s, y: top.y + rand(0, 0.2) * s, z: top.z + rand(-0.2, 0.2) * s,
        vx: rand(-0.4, 0.4) * s + up.x * 0.9 * s, vy: rand(0.6, 1.3) * s, vz: rand(-0.4, 0.4) * s + up.z * 0.9 * s,
        color: new THREE.Color(smokeC), size: rand(0.5, 0.9) * s, life: rand(1.4, 2.2), gravity: 0.2 * s, drag: 1.3, grow: 1.5 });
      for (let i = 0; i < 2; i++) this.particles.glow.spawn({ x: top.x, y: top.y, z: top.z, vx: rand(-0.6, 0.6) * s, vy: rand(0.2, 0.7) * s, vz: rand(-0.6, 0.6) * s,
        color: new THREE.Color(sparkC), size: 0.07 * s, life: rand(0.8, 1.1), gravity: -7 * s, drag: 0.6, twinkle: 0.7 });
    });
    // a thin wisp keeps curling up
    this.task(1.3, 2.4, (p) => {
      if (Math.random() < 0.3 * (1 - p)) this.particles.smoke.spawn({ x: top.x, y: top.y, z: top.z, vx: up.x * 0.5 * s + rand(-0.1, 0.1) * s, vy: rand(0.5, 0.9) * s, vz: up.z * 0.5 * s + rand(-0.1, 0.1) * s,
        color: new THREE.Color(smokeC), size: rand(0.25, 0.45) * s, life: rand(1.2, 1.8), gravity: 0.1 * s, drag: 1, grow: 1.2 });
    });
    // ...and, a beat too late, one tiny sad pip
    this.at(2.75, () => {
      const p = top.clone().add(new THREE.Vector3(0, 0.6 * s, 0)).addScaledVector(up, 0.3 * s);
      for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + rand(0, 0.5);
        this.particles.glow.spawn({ x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * 0.5 * s, vy: rand(0, 0.3) * s, vz: Math.sin(a) * 0.5 * s,
          color: new THREE.Color(sparkC), size: 0.06 * s, life: rand(0.35, 0.5), gravity: -2 * s, drag: 2, twinkle: 0.5 }); }
      this.particles.glow.spawn({ x: p.x, y: p.y, z: p.z, color: new THREE.Color('#fff3d6'), size: 0.18 * s, life: 0.1, gravity: 0, drag: 0 });
    });
  },
};
