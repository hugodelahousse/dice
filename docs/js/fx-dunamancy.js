// =====================================================================================================
// FENWICK, DUNAMANCY: crit / fumble set pieces. Methods here are mixed into SetPieces (fx3d.js), so inside them
// `this` is the SetPieces instance: this.shake, this.task, this.at, this.sprite, this.particles, this.scene, this.die,
// this._dim, this._dieFrame, this.shockwave, this._floorDisc, this.remove, this._disposeGroup…
// Shared helpers come from fx3d.js as `fxKit` (rand, ease, clamp01, logDepthShader, glowMat, polyTube, jagged,
// mergeGeometries, lightBlend…). fx3d.js imports this file and we import it back (a cycle): only touch fxKit inside
// the methods, never at the top level.
//
// _timeStop (nat 20): TIME STOPS. A silver hush rolls across the table and drains its colour; every Dunamancy die
//   freezes mid-tick; a great watch dial of light opens on the table round the die and ticks, three beats, a pulse of
//   light racing out with each. Then the roll rewinds: a ghost of the die flies backward out of its landing, up into
//   the air, afterimages strobing behind it; three ghosts from three timelines replay the roll and re-land on it, one
//   after another, each landing a beat of light. On the third, time breaks loose: the die flares violet-gold, gears
//   burst out of it, and branching gold timelines race out across the table, colour flooding back behind them.
// _timeAge (nat 1): the die ages: patina and dust creep over it, a hairline crack opens, its movement grinds to a
//   halt and red sand trickles out onto the table (the die does all of that itself: matter-dunamancy dunaAge()).
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { fxKit } from './fx3d.js';
import { gearGeometry } from './matter-dunamancy.js';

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

/** Every Dunamancy sculpt on the table (they all stop with the crit), and the crit die's own. */
function dunaPieces(from, die) {
  let root = from; while (root.parent) root = root.parent;
  const all = [];
  root.traverse((o) => { if (typeof o.userData?.dunaMode === 'function') all.push(o.userData); });
  let own = null;
  die?.traverse?.((o) => { if (typeof o.userData?.dunaMode === 'function') own = o.userData; });
  return { all, own };
}

const GHOST_DIE_VERT = `varying vec3 vN; varying vec3 vV;
  void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`;
const GHOST_DIE_FRAG = `uniform vec3 uC; uniform vec3 uHot; uniform float uA;
  varying vec3 vN; varying vec3 vV;
  void main(){
    vec3 N = normalize(vN), V = normalize(vV);
    float f = 1.0 - abs(dot(N, V));
    float rim = pow(f, 2.2);
    float a = (0.16 + 1.1 * rim) * uA;
    gl_FragColor = vec4(mix(uC, uHot, rim * 0.5) * a, a);
  }`;

export const fxDunamancy = {
  _timeStop(pos, c) {
    const { rand, ease, clamp01, logDepthShader, lightBlend, screenUp } = fxKit;
    const k = c.intensity ?? 1;
    const [white, gold, violet] = (c.colors?.length >= 3 ? c.colors : ['#fff3cf', '#f2cf72', '#b565f2']);
    const blue = c.blue || '#7fa2ff';
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale, s = R / 1.2;
    const dieMesh = this.die?.isMesh ? this.die : this.die?.getObjectByProperty?.('isMesh', true);
    const up = screenUp(this.camera), right = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize().negate();
    const cW = new THREE.Color(white), cG = new THREE.Color(gold), cV = new THREE.Color(violet), cB = new THREE.Color(blue);

    // the beats
    const TICKS = [0.18, 0.55, 0.92], T_REW = 1.2, T_REW_END = 1.95;
    const LANDS = [2.0, 2.2, 2.4].map((t) => t + 0.42);          // three replays, each 0.42 s in the air
    const T_BURST = LANDS[2], END = T_BURST + 2.0;
    this._dim(0.3, END, 0.75);

    // ---------- time stops: every Dunamancy die freezes ----------
    const { all, own } = dunaPieces(this.scene, this.die);
    all.forEach((u) => u.dunaMode('stop'));
    this.at(T_REW, () => own?.dunaMode('rewind', 1));
    this.at(T_REW_END, () => own?.dunaMode('stop'));
    this.at(T_BURST, () => all.forEach((u) => u.dunaMode(u === own ? 'burst' : 'run', k)));
    this.shake(0.05 * s, 0.15);

    // ---------- the hush: the table drains of colour, a watch dial of light opens round the die ----------
    const VR = 30 * s;
    const hush = this._floorDisc(pos, VR, `${CLEAR_OF_DIE} varying vec3 vW;
      uniform float uA; uniform float uPass; uniform float uR; uniform float uK; uniform vec2 uUp;
      uniform float uFront; uniform float uBack; uniform float uDial; uniform float uHand; uniform float uPulse; uniform float uWave; uniform float uWaveA;
      uniform vec3 uGrey; uniform vec3 uSilver; uniform vec3 uGold; uniform vec3 uViolet;
      float seg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
      void main(){
        vec2 w = vU * uR / uK;                              // in "die of radius 1.2" units
        float r = length(w);
        float edge = 1.0 - smoothstep(0.75, 1.0, length(vU));
        // the grey wash: in from the edges as time stops (uFront), back out from the die as it resumes (uBack)
        float wash = smoothstep(26.0 - uFront, 28.5 - uFront, r) * smoothstep(uBack, uBack + 1.6, r);
        vec3 col = uGrey;
        float a = uA * wash * 0.62;
        // the dial: 60 ticks, hour bars, a fine rim, the hand
        vec2 u2 = vec2(dot(w, vec2(uUp.y, -uUp.x)), dot(w, uUp));   // x right, y = 12 o'clock
        float ang = atan(u2.x, u2.y);                               // clockwise from twelve
        float Rd = 3.1;
        float k60 = ang / 6.2832 * 60.0; float ki = floor(k60 + 0.5); float dx = abs(k60 - ki) * 6.2832 / 60.0 * r;
        float hr = step(abs(mod(ki, 5.0)), 0.5);
        float tk = smoothstep(0.035 + 0.03 * hr, 0.012 + 0.02 * hr, dx) * step(Rd - 0.22 - 0.2 * hr, r) * step(r, Rd);
        float twelve = step(abs(ki), 0.5) + step(abs(ki - 60.0), 0.5);
        tk = max(tk, twelve * smoothstep(0.03, 0.012, abs(dx - 0.07)) * step(Rd - 0.5, r) * step(r, Rd));
        float rimL = smoothstep(0.025, 0.008, abs(r - Rd - 0.12));
        vec2 hd = vec2(sin(uHand), cos(uHand));
        float hand = smoothstep(0.035, 0.012, seg(u2, -hd * 0.45, hd * (Rd - 0.3))) * step(1.05, r);
        float moon = smoothstep(0.03, 0.01, abs(length(u2 - hd * (Rd - 0.75)) - 0.12));
        float dial = (tk * (0.5 + 0.55 * uPulse) + rimL * 0.55 + (hand + moon) * (0.8 + 0.35 * uPulse)) * uDial;
        // the beat: a ring of light racing out with each tick
        float wave = exp(-pow((r - uWave) / 0.18, 2.0)) * uWaveA * (1.0 - smoothstep(6.0, 14.0, r));
        vec3 light = mix(uSilver, uGold, 0.35 + 0.65 * smoothstep(0.0, 1.0, uPulse)) * dial + uSilver * wave * 1.2;
        // premultiplied: grey wash under, light over
        float clear = clearOfDie(vW);
        vec3 outc = col * a + light * 0.9;
        float outa = a + min(1.0, dial + wave) * 0.4;
        gl_FragColor = vec4(outc * edge * uPass * clear, outa * edge * uPass * clear);
      }`, {
      uA: { value: 0 }, uPass: { value: 1 }, uR: { value: VR }, uK: { value: s }, uUp: { value: new THREE.Vector2(up.x, -up.z) },
      uFront: { value: 0 }, uBack: { value: -5 }, uDial: { value: 0 }, uHand: { value: 0 }, uPulse: { value: 0 }, uWave: { value: 0 }, uWaveA: { value: 0 },
      uGrey: { value: new THREE.Color('#6c6878') }, uSilver: { value: new THREE.Color('#e4e6f2') }, uGold: { value: cG }, uViolet: { value: cV },
      ...diceUniforms(),
    }, { order: -20, y: 0.03 });
    hush.material.vertexShader = hush.material.vertexShader.replace('varying vec2 vU;', 'varying vec2 vU; varying vec3 vW;').replace('vU = position.xy;', 'vU = position.xy; vW = (modelMatrix * vec4(position, 1.0)).xyz;');
    // premultiplied-alpha blending (light adds, the wash covers)
    Object.assign(hush.material, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    passGate(hush, 0, dieMesh);
    const HU = hush.material.uniforms;
    let hand = 0, handV = 0, beatAt = -9, waveAt = -9;
    const beat = () => { beatAt = 0; waveAt = 0; };
    TICKS.forEach((t) => this.at(t, () => { beat(); hand += Math.PI / 30 * 5; this.shake(0.035 * s, 0.08); }));
    LANDS.forEach((t) => this.at(t, () => { beat(); }));
    this.task(0, END, (p, dt) => {
      const t = p * END;
      HU.uTime.value += dt;
      beatAt += dt; waveAt += dt;
      HU.uA.value = Math.min(1, t / 0.25);
      HU.uFront.value = Math.min(30, ease.out(clamp01(t / 0.5)) * 30);
      HU.uBack.value = t < T_BURST ? -5 : (t - T_BURST) * 9.5 - 1.5;
      HU.uDial.value = clamp01((t - 0.05) / 0.3) * (t < T_BURST ? 1 : Math.max(0, 1 - (t - T_BURST) / 0.5));
      // the hand: steps on the beats, spins backward through the rewind, races forward with the burst
      if (t > T_REW && t < T_REW_END) handV = -Math.PI * 7 * Math.sin(Math.PI * (t - T_REW) / (T_REW_END - T_REW));
      else if (t > T_BURST) handV = Math.PI * 10 * Math.max(0, 1 - (t - T_BURST) / 0.8);
      else handV = 0;
      hand += handV * dt;
      HU.uHand.value = hand;
      HU.uPulse.value = Math.exp(-beatAt * 7);
      HU.uWave.value = waveAt * 8.5 + 0.9; HU.uWaveA.value = Math.exp(-waveAt * 2.2) * (waveAt < 2 ? 1 : 0);
    }, () => this.remove(hush));

    // a few motes of gold hang frozen in the air round the die
    for (let i = 0; i < 46; i++) {
      const a = rand(0, Math.PI * 2), rr = rand(0.9, 2.6) * s;
      this.particles.glow.spawn({ x: pos.x + Math.cos(a) * rr, y: pos.y + rand(-0.3, 1.8) * s, z: pos.z + Math.sin(a) * rr, vx: 0, vy: 0, vz: 0,
        color: Math.random() < 0.5 ? cG : cW, size: rand(0.04, 0.09) * s, life: T_REW + rand(0, 0.4), gravity: 0, drag: 9, twinkle: 0.15 });
    }

    // ---------- the rewind: a ghost of the die flies back out of its landing, then three timelines replay it ----------
    const geo = dieMesh?.geometry;
    const ghostMat = (col) => lightBlend(logDepthShader({ uniforms: { uC: { value: new THREE.Color(col) }, uHot: { value: cW }, uA: { value: 0 } },
      vertexShader: GHOST_DIE_VERT, fragmentShader: GHOST_DIE_FRAG, transparent: true, depthWrite: false, depthTest: false, side: THREE.FrontSide }));
    const Y = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion();
    const pathAt = (dir, u, out) => {
      // a roll, played back: a fall from up and away, two hops, then still where the die lies
      const S = pos.clone().addScaledVector(dir, 3.6 * s), P1 = pos.clone().addScaledVector(dir, 1.0 * s), P2 = pos.clone().addScaledVector(dir, 0.3 * s);
      if (u < 0.58) { const v = u / 0.58; out.lerpVectors(S, P1, v); out.y = pos.y + 2.7 * s * (1 - v * v); }
      else if (u < 0.84) { const v = (u - 0.58) / 0.26; out.lerpVectors(P1, P2, v); out.y = pos.y + 0.6 * s * 4 * v * (1 - v); }
      else { const v = (u - 0.84) / 0.16; out.lerpVectors(P2, pos, v); out.y = pos.y + 0.16 * s * 4 * v * (1 - v); }
      return out;
    };
    const quatAt = (dir, u, out) => {
      const axis = new THREE.Vector3().crossVectors(Y, dir).normalize();
      return out.setFromAxisAngle(axis, (1 - u) * 8.5 * (1 + 0.2 * Math.sin(u * 9))).multiply(frame.quaternion);
    };
    const stamp = (col, P, Q, life, a0) => {
      if (!geo) return;
      const m = new THREE.Mesh(geo, ghostMat(col));
      m.position.copy(P); m.quaternion.copy(Q); m.scale.setScalar(frame.scale); m.renderOrder = 17; m.frustumCulled = false;
      this.scene.add(m);
      this.task(0, life, (p) => (m.material.uniforms.uA.value = a0 * Math.pow(1 - p, 1.6)), () => { this.scene.remove(m); m.material.dispose(); });
    };
    const flight = (dir, t0, dur, from, to, col, every, a0, easeF) => {
      if (!geo) return;
      const head = new THREE.Mesh(geo, ghostMat(col));
      head.scale.setScalar(frame.scale); head.renderOrder = 18; head.frustumCulled = false;
      const P = new THREE.Vector3(), Q = new THREE.Quaternion();
      let since = 0;
      this.at(t0, () => this.scene.add(head));
      this.task(t0, dur, (p, dt) => {
        const u = from + (to - from) * easeF(p);
        pathAt(dir, u, P); quatAt(dir, u, Q);
        head.position.copy(P); head.quaternion.copy(Q);
        head.material.uniforms.uA.value = a0 * Math.min(1, p * 6);
        since += dt;
        if (since > every) { since = 0; stamp(col, P, Q, 0.4, a0 * 0.55); }
      }, () => { this.scene.remove(head); head.material.dispose(); });
    };
    const d0 = right.clone().multiplyScalar(-1).applyAxisAngle(Y, rand(-0.4, 0.4));
    // the rewind: out of the landing, back up into the air, blue going violet
    flight(d0, T_REW + 0.05, T_REW_END - T_REW - 0.05, 1, 0, blue, 0.04, 1.0, (p) => p * p * (3 - 2 * p));
    this.at(T_REW + 0.05, () => this.particles.play('burst', pos, { colors: [blue, violet, white], count: 18, speed: 2.2 * s, life: 0.4, size: 0.08 * s, gravity: 0 }, { strength: 0.6 }));
    // three timelines replay the roll, each from its own direction, re-landing in turn
    [0, 1, 2].forEach((i) => {
      const dir = d0.clone().applyAxisAngle(Y, (i - 1) * 2.1 + rand(-0.2, 0.2));
      const t0 = LANDS[i] - 0.42;
      flight(dir, t0, 0.42, 0, 1, i === 2 ? gold : i === 1 ? violet : blue, 0.035, 0.9, (p) => p * (0.4 + 0.6 * p));
      this.at(LANDS[i], () => {
        this.shake((0.06 + 0.05 * i) * s, 0.14);
        this.particles.play('burst', pos, { colors: [white, i === 2 ? gold : violet], count: 14 + 6 * i, speed: (1.6 + 0.6 * i) * s, life: 0.35, size: 0.07 * s, gravity: 0 }, { strength: 0.6 });
      });
    });

    // ---------- time breaks loose: gears burst out, gold timelines race across the table ----------
    this.at(T_BURST, () => {
      this.shake(0.4 * k * s, 0.45);
      this.particles.play('nova', pos, { colors: [white, gold, violet], count: Math.round(80 * k), speed: 2.8 * s, size: 0.12 * s, life: 1.1 });
    });
    this._dunaGears(pos, s, T_BURST, gold, white);
    this._dunaTimelines(pos, s, R, T_BURST, gold, white, violet, k);
  },

  /** Watch wheels flung out of the die, spinning, tumbling down to the table and fading. */
  _dunaGears(pos, s, t0, gold, white) {
    const { rand, logDepthShader } = fxKit;
    const mat = logDepthShader({
      uniforms: { uC: { value: new THREE.Color(gold) }, uHot: { value: new THREE.Color(white) }, uA: { value: 1 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying vec2 vL;
        void main(){ vL = position.xz; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0)); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform vec3 uC; uniform vec3 uHot; uniform float uA; varying vec3 vN; varying vec3 vV; varying vec2 vL;
        void main(){ vec3 N = normalize(vN), V = normalize(vV); if (dot(N, V) < 0.0) N = -N;
          float g = 0.5 + 0.5 * sin(length(vL) * 120.0);
          float sp = pow(max(0.0, dot(reflect(-V, N), normalize(vec3(-0.3, 1.0, 0.3)))), 8.0);
          vec3 c = uC * (0.6 + 0.3 * g) + uHot * sp * 1.2;
          gl_FragColor = vec4(c, uA); }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    const kinds = [[0.34, 24, { spokes: 4, hub: 0.3, rim: 0.16, sw: 0.07 }], [0.24, 18, { spokes: 3, hub: 0.32, rim: 0.18, sw: 0.08 }], [0.2, 15, { kind: 'escape', depth: 0.3, spokes: 3, hub: 0.3, rim: 0.12, sw: 0.08 }], [0.42, 36, { spokes: 5, hub: 0.24, rim: 0.12, sw: 0.05 }]];
    const geos = kinds.map(([r, n, o]) => gearGeometry(r * s, n, { depth: 0.12, ...o }));
    const N = 16;
    for (let i = 0; i < N; i++) {
      const m = new THREE.Mesh(geos[i % geos.length], mat.clone());
      m.renderOrder = 8; m.frustumCulled = false; m.visible = false;
      const a = (i / N) * Math.PI * 2 + rand(-0.15, 0.15), sp = rand(2.6, 5.2) * s;
      const v = new THREE.Vector3(Math.cos(a) * sp, rand(1.8, 4.2) * s, Math.sin(a) * sp);
      const ax = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), w = rand(6, 14) * (Math.random() < 0.5 ? -1 : 1);
      const life = rand(1.1, 1.6);
      const P = pos.clone().add(new THREE.Vector3(Math.cos(a), 0.3, Math.sin(a)).multiplyScalar(0.9 * s));
      this.scene.add(m);
      this.task(t0, life, (p, dt) => {
        m.visible = true;
        v.y -= 7 * s * dt; P.addScaledVector(v, dt);
        if (P.y < 0.05 * s) { P.y = 0.05 * s; v.y = Math.abs(v.y) * 0.3; v.x *= 0.6; v.z *= 0.6; }
        m.position.copy(P); m.rotateOnAxis(ax, w * dt);
        m.material.uniforms.uA.value = Math.min(1, p * 8) * (1 - Math.pow(p, 2.5));
      }, () => { this.scene.remove(m); m.material.dispose(); });
    }
    this.at(t0 + 2, () => geos.forEach((g) => g.dispose()));
  },

  /** Gold timelines branching out across the table from the die, a bright moment racing along each. */
  _dunaTimelines(pos, s, R, t0, gold, white, violet, k = 1) {
    const { rand, logDepthShader, lightBlend } = fxKit;
    const P = [], A = [], S = [], D = [];
    const nodes = [];
    const speed = 8.5 * s;
    const ribbon = (pts, t, w0, w1, depth) => {
      // pts in the table plane (x, z); arrival time accumulates along it
      let tt = t;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        const L = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / L, nz = (bx - ax) / L;
        const wa = w0 + (w1 - w0) * (i / (pts.length - 1)), wb = w0 + (w1 - w0) * ((i + 1) / (pts.length - 1));
        const ta = tt, tb = tt + L / speed;
        const q = [[ax + nx * wa, az + nz * wa, ta, 1], [ax - nx * wa, az - nz * wa, ta, -1], [bx + nx * wb, bz + nz * wb, tb, 1], [bx - nx * wb, bz - nz * wb, tb, -1]];
        for (const j of [0, 1, 2, 2, 1, 3]) { P.push(q[j][0], 0, q[j][1]); A.push(q[j][2]); S.push(q[j][3]); D.push(depth); }
        tt = tb;
      }
      return tt;
    };
    const grow = (x, z, ang, len, t, depth, w) => {
      const pts = [[x, z]], bend = rand(-0.35, 0.35), n = 6;
      let a = ang, px = x, pz = z;
      for (let i = 1; i <= n; i++) { a += bend / n; px += Math.cos(a) * len / n; pz += Math.sin(a) * len / n; pts.push([px, pz]); }
      const tEnd = ribbon(pts, t, w, w * 0.7, depth);
      nodes.push({ x: px, z: pz, t: tEnd, depth });
      if (depth >= 3) return;
      const kids = depth === 0 ? 2 : Math.random() < 0.7 ? 2 : 1;
      for (let i = 0; i < kids; i++) {
        const da = kids === 1 ? rand(-0.2, 0.2) : (i ? 1 : -1) * rand(0.28, 0.55);
        grow(px, pz, a + da, len * rand(0.62, 0.85), tEnd, depth + 1, w * 0.7);
      }
    };
    const NB = 8;
    for (let i = 0; i < NB; i++) {
      const a = (i / NB) * Math.PI * 2 + rand(-0.2, 0.2);
      grow(pos.x + Math.cos(a) * 0.85 * R, pos.z + Math.sin(a) * 0.85 * R, a, rand(1.6, 2.3) * s * k, 0, 0, 0.055 * s);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    geo.setAttribute('aT', new THREE.Float32BufferAttribute(A, 1));
    geo.setAttribute('aS', new THREE.Float32BufferAttribute(S, 1));
    geo.setAttribute('aD', new THREE.Float32BufferAttribute(D, 1));
    const mat = lightBlend(logDepthShader({
      uniforms: { uT: { value: -1 }, uC: { value: new THREE.Color(gold) }, uHot: { value: new THREE.Color(white) }, uV: { value: new THREE.Color(violet) }, uPass: { value: 1 } },
      vertexShader: `attribute float aT; attribute float aS; attribute float aD; varying float vT; varying float vS; varying float vD;
        void main(){ vT = aT; vS = aS; vD = aD; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uT; uniform vec3 uC; uniform vec3 uHot; uniform vec3 uV; uniform float uPass; varying float vT; varying float vS; varying float vD;
        void main(){
          float age = uT - vT;
          if (age < 0.0) discard;
          float core = exp(-vS * vS * 5.0);
          float head = exp(-age * 9.0);
          float life = exp(-age * 1.1) * (1.0 - smoothstep(1.4, 2.0, uT));
          vec3 c = mix(uC, uHot, head * 0.8 + core * 0.25);
          c = mix(c, uV * 1.4, smoothstep(0.4, 1.4, age) * 0.4);
          float a = core * (0.5 * life + 1.4 * head) * (1.0 - 0.15 * vD) * uPass;
          gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 0.04; mesh.renderOrder = 5; mesh.frustumCulled = false; mesh.userData.fg = true;
    mesh.onBeforeRender = () => { mat.uniforms.uPass.value = inBloom() ? 0.5 : 1; };
    this.scene.add(mesh);
    this.task(t0, 2.1, (p) => (mat.uniforms.uT.value = p * 2.1), () => this.remove(mesh));
    // each branching point: a moment of light as the timeline reaches it
    const cG = new THREE.Color(gold), cW = new THREE.Color(white);
    nodes.forEach((n) => this.at(t0 + n.t, () => {
      for (let i = 0; i < 4; i++) this.particles.glow.spawn({ x: n.x, y: 0.08 * s, z: n.z, vx: rand(-0.3, 0.3) * s, vy: rand(0.2, 0.9) * s, vz: rand(-0.3, 0.3) * s, color: i ? cG : cW, size: rand(0.06, 0.12) * s * (1 - 0.2 * n.depth), life: rand(0.35, 0.7), gravity: 0.6 * s, drag: 1.5, twinkle: 0.5 });
    }));
  },

  /** Nat 1: the die ages (it does it itself) while dust settles round it. */
  _timeAge(pos, c) {
    const { rand } = fxKit;
    const frame = this._dieFrame(pos), s = (frame.poly.R * frame.scale) / 1.2;
    const [dust, sand] = c.colors?.length >= 2 ? c.colors : ['#bdb2a2', '#c4472c'];
    this.die?.traverse?.((o) => { if (typeof o.userData?.dunaAge === 'function') o.userData.dunaAge(); });
    this._dim(0.15, 3.6, 0.8);
    const cD = new THREE.Color(dust).multiplyScalar(0.5);
    // dust sifting down round it
    this.task(0, 2.4, (p) => {
      if (Math.random() < 0.55) {
        const a = rand(0, Math.PI * 2), r = rand(0.3, 1.4) * s;
        this.particles.glow.spawn({ x: pos.x + Math.cos(a) * r, y: pos.y + rand(0.8, 1.6) * s, z: pos.z + Math.sin(a) * r, vx: rand(-0.05, 0.05) * s, vy: -rand(0.1, 0.3) * s, vz: rand(-0.05, 0.05) * s, color: cD, size: rand(0.03, 0.06) * s, life: rand(1.2, 2.2), gravity: -0.2 * s, drag: 1, twinkle: 0.2 });
      }
    });
    this.at(0.35, () => this.shake(0.05 * s, 0.12));
    this.at(1.0, () => this.shake(0.025 * s, 0.4));
    this.at(1.9, () => this.shake(0.04 * s, 0.1));
    void sand;
  },
};
