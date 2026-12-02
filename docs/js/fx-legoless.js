// =====================================================================================================
// LEGOLESS: crit / fumble set pieces for the Legoless set. Methods here are mixed into SetPieces (fx3d.js), so
// inside them `this` is the SetPieces instance: this.flash, this.shake, this.task, this.at, this.sprite, this.particles,
// this.scene, this.die, this._dim, this._dieFrame, this.shockwave, this._floorDisc, this.remove, this._disposeGroup…
// Shared helpers come from fx3d.js as `fxKit` (rand, ease, clamp01, logDepthShader, glowMat, polyTube, jagged,
// buildWarhammer, buildRapier, mergeGeometries, lightBlend…). fx3d.js imports this file and we import it back (a
// cycle): only touch fxKit inside the methods, never at the top level.
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { fxKit } from './fx3d.js';
import { fourPointTexture } from './matter-legoless.js';

/** A white eight-point star flare (Misty Step): four long thin rays, four short ones, a hot heart. */
let flareTex = null;
function flareTexture() {
  if (flareTex) return flareTex;
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'), img = x.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = ((i + 0.5) / N) * 2 - 1, v = ((j + 0.5) / N) * 2 - 1, r = Math.hypot(u, v);
    const ray = (a, b, len, w) => Math.exp(-Math.abs(b) / (w * Math.max(0.02, 1 - Math.abs(a) / len))) * Math.max(0, 1 - Math.abs(a) / len) ** 1.3;
    const d1 = (u + v) * Math.SQRT1_2, d2 = (u - v) * Math.SQRT1_2;
    const long = ray(u, v, 1, 0.022) + ray(v, u, 1, 0.022);
    const short = 0.7 * (ray(d1, d2, 0.55, 0.02) + ray(d2, d1, 0.55, 0.02));
    const heart = Math.exp(-r * r * 120) + 0.45 * Math.exp(-r * r * 12);
    img.data.set([255, 255, 255, Math.round(255 * Math.min(1, heart + long + short))], (j * N + i) * 4);
  }
  x.putImageData(img, 0, 0);
  return (flareTex = new THREE.CanvasTexture(c));
}

/** Is the host rendering its glow (bloom) pass right now? (Dice So Nice's flag; Dice Forge mirrors it.) */
const inBloom = () => ((globalThis.game?.dice3d?.uniforms?.globalBloom || globalThis.diceScene?.globalBloom)?.value ?? 0) > 0.5;
/** Our pieces keep their depth test (userData.fg), so the runtime won't dim them in the glow pass: do it here
 * (uPass = `glow` in that pass, 1 otherwise). */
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
    dice.forEach((d, i) => { d.getWorldPosition(c); U.uDiceC.value[i].copy(c); U.uDiceR.value[i] = d.userData.legoRw || dieRadius(d); });
  };
}
/** Every die on the table (Dice So Nice: meshes with a `shape`; Dice Forge: userData.die), the crit die first. */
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
/** Dice So Nice keeps its dice transparent and draws our effects after them, so a dark backdrop laid on the table
 * would still cover a glass die. Backdrops cut themselves out where the view ray passes through the die instead. */
const CLEAR_OF_DIE = `uniform vec3 uDiceC[${MAX_DICE}]; uniform float uDiceR[${MAX_DICE}]; uniform int uDiceN;
  float clearOfDie(vec3 w){ vec3 rd = normalize(w - cameraPosition); float k = 1.0;
    for (int i = 0; i < ${MAX_DICE}; i++) { if (i >= uDiceN) break; if (uDiceR[i] <= 0.0) continue;
      vec3 oc = uDiceC[i] - cameraPosition; float d = length(oc - rd * dot(oc, rd));
      k *= smoothstep(uDiceR[i] * 0.78, uDiceR[i] * 0.97, d); }
    return k; }`;
const diceUniforms = () => ({ uDiceC: { value: Array.from({ length: MAX_DICE }, () => new THREE.Vector3()) }, uDiceR: { value: new Array(MAX_DICE).fill(0) }, uDiceN: { value: 0 } });

// Puck, as a constellation: a little dragon in profile, wings up, tail curled (x right, y up, ~2 units long)
// 0 snout, 1 head (his eye: gold), 2 horn, 3 neck, 4 shoulder, 5 wing tip, 6 wing finger, 7 back wing tip, 8 wing root,
// 9 hip, 10 tail, 11 tail curl, 12 tail spade (gold), 13 fore leg, 14 hind leg
const PUCK_STARS = [
  [1.0, 0.12], [0.74, 0.26], [0.66, 0.5], [0.48, 0.08], [0.22, 0.0], [0.62, 1.0], [0.18, 0.7], [-0.2, 0.86],
  [-0.08, 0.06], [-0.36, -0.06], [-0.72, -0.24], [-1.0, -0.02], [-0.86, 0.22], [0.24, -0.32], [-0.32, -0.36],
];
const PUCK_LINES = [[0, 1], [1, 2], [1, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [6, 4], [6, 8], [4, 8], [8, 9], [9, 10], [10, 11], [11, 12], [4, 13], [9, 14]];
const PUCK_GOLD = new Set([1, 12, 5]);

export const fxLegoless = {
  /** Puck drawn in stars, flat over the table in screen orientation: returns { group, stars, lines, update(p) }. */
  _puckConstellation(centre, size, { right, up, gold = '#f1d68a', white = '#f4f7ff', y = centre.y } = {}) {
    const { lightBlend } = fxKit;
    const g = new THREE.Group(); g.renderOrder = 18; this.scene.add(g);
    const at = (p) => centre.clone().addScaledVector(right, p[0] * size).addScaledVector(up, p[1] * size).setY(y);
    const stars = PUCK_STARS.map((p, i) => {
      const s = new THREE.Sprite(lightBlend(new THREE.SpriteMaterial({ map: fourPointTexture(), color: new THREE.Color(PUCK_GOLD.has(i) ? gold : white), transparent: true, depthWrite: false, depthTest: false, opacity: 0 })));
      s.position.copy(at(p)); s.renderOrder = 19; s.scale.setScalar(0.001); g.add(s);
      s.userData.base = (PUCK_GOLD.has(i) || i === 4 ? 0.85 : 0.55) * size;
      return s;
    });
    const lineMat = lightBlend(new THREE.MeshBasicMaterial({ color: new THREE.Color('#d6c8ff'), transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
    const lines = PUCK_LINES.map(([a, b]) => {
      const A = at(PUCK_STARS[a]), B = at(PUCK_STARS[b]), L = A.distanceTo(B);
      const geo = new THREE.PlaneGeometry(1, 0.075 * size).translate(0.5, 0, 0).rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, lineMat);
      m.position.copy(A); m.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), B.clone().sub(A).normalize());
      m.scale.x = 0.001; m.userData.L = L; m.renderOrder = 18; g.add(m);
      return m;
    });
    return { group: g, stars, lines, lineMat, dispose: () => { g.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); this.scene.remove(g); } };
  },

  /**
   * LEGOLESS (nat 20): night falls on the table and a starfield bleeds in from the edges like her cape unfurling;
   * a white eight-point star flares (Misty Step) and she is there: the Lunar Rapier lunges into the die and a serpent
   * of stars runs down the blade into it; the die floods with starlight; the crescent moon hanging behind it cracks
   * along a web of light and shatters into stardust; Puck appears in the sky as a constellation; night lifts.
   */
  _moonpiercer(pos, c) {
    const { rand, ease, clamp01, logDepthShader, lightBlend, buildRapier, setGroupOpacity, screenUp } = fxKit;
    const k = c.intensity ?? 1;
    const [violet, gold, moonC, white] = [c.glowColor || '#8a5cd6', c.goldColor || '#f1d68a', c.moonColor || '#d9e6f5', '#ffffff'];
    const up = screenUp(this.camera), right = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize().negate();
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale;
    const total = 4.1;
    const dieMesh = this.die?.isMesh ? this.die : this.die?.getObjectByProperty?.('isMesh', true);
    if (dieMesh) { this.scene.updateWorldMatrix(true, false); dieMesh.userData.legoRw = frame.poly.R * frame.scale * this.scene.matrixWorld.getMaxScaleOnAxis(); }
    const s = R / 1.2;   // effect units per "die of radius 1.2" (everything below is laid out at that size)

    // --- beat 0: night falls; the starfield bleeds in from the edges (a disc over the table, under the dice)
    const VR = 34 * s;
    const night = this._floorDisc(pos, VR, `${CLEAR_OF_DIE} varying vec3 vW; uniform float uA; uniform float uPass; uniform float uFront; uniform float uR; uniform float uK; uniform vec3 uV; uniform vec3 uG; uniform vec3 uM;
      vec3 star(vec2 w, float cell, float seed, float tw){
        vec2 ci = floor(w / cell); float h = h1(ci + seed);
        if (h < 0.72) return vec3(0.0);
        vec2 sp = (ci + 0.2 + 0.6 * vec2(h1(ci + seed + 3.1), h1(ci + seed + 7.7))) * cell;
        float d = length(w - sp);
        float b = pow((h - 0.72) / 0.28, 2.0);
        float s = 0.012 + 0.035 * b;
        float t = 0.55 + 0.45 * sin(uTime * (1.0 + 3.0 * h1(ci + 9.0)) + h * 40.0);
        float k = exp(-pow(d / s, 2.0)) * 1.4 + exp(-d / (s * 3.0)) * 0.18 * (1.0 - smoothstep(0.12, 0.19, d / cell));
        vec3 c = h1(ci + 5.0) > 0.85 ? uG : mix(vec3(1.0), uM, h1(ci + 2.0));
        return c * k * mix(1.0, t, tw);
      }
      void main(){
        vec2 w = vU * uR / uK;
        float r = length(w);
        float edge = 1.0 - smoothstep(0.82, 1.0, length(vU));
        // revealed outside the front; the front itself is a seam of violet chiffon with gold in it
        // the edge of the cape: ragged, rippling as it sweeps in
        vec2 dir = w / max(r, 1e-3);
        float rr = r + 2.2 * (fbm(vec3(dir * 1.6, uTime * 0.5)) - 0.5) + 0.5 * sin(atan(w.y, w.x) * 5.0 + uTime * 3.0);
        float rev = smoothstep(uFront, uFront + 1.2, rr);
        float seam = exp(-pow((rr - uFront - 0.3) / 0.7, 2.0)) * smoothstep(-1.5, 0.0, uFront);
        float wisp = fbm(vec3(w * 0.22, uTime * 0.06));
        float neb = smoothstep(0.45, 0.8, fbm(vec3(w * 0.12 + 7.0, uTime * 0.04 + wisp)));
        vec3 sky = uV * (0.05 + 0.32 * neb * neb) + vec3(0.03, 0.035, 0.09) * smoothstep(0.3, 0.7, wisp);
        sky += star(w, 0.55, 1.0, 0.6) + star(w + 13.0, 0.33, 4.0, 1.0) * 0.6;
        // the seam: sheer violet chiffon, folds running along it, glittering with gold
        float fold = 0.5 + 0.5 * sin(rr * 9.0 - uTime * 4.0 + fn(vec3(w * 0.8, uTime)) * 3.0);
        vec3 seamC = uV * (0.35 + 0.65 * fold) + star(w + 5.0, 0.22, 9.0, 1.0) * 2.0 * uG;
        vec3 c = sky * rev + seamC * seam;
        gl_FragColor = vec4(c, uA * edge * 0.94 * uPass * clearOfDie(vW));
      }`, {
      uA: { value: 0 }, uFront: { value: 20 }, uR: { value: VR }, uK: { value: s }, uV: { value: new THREE.Color(violet) }, uG: { value: new THREE.Color(gold) }, uM: { value: new THREE.Color(moonC) },
      uPass: { value: 1 }, ...diceUniforms(),
    }, { order: -20, y: 0.03 });
    night.material.vertexShader = night.material.vertexShader.replace('varying vec2 vU;', 'varying vec2 vU; varying vec3 vW;').replace('vU = position.xy;', 'vU = position.xy; vW = (modelMatrix * vec4(position, 1.0)).xyz;');
    passGate(night, 0, dieMesh);
    const NU = night.material.uniforms;
    this.task(0, total, (p, dt) => {
      const t = p * total;
      NU.uTime.value += dt;
      NU.uA.value = t < 0.35 ? ease.out(t / 0.35) : t > total - 0.6 ? 1 - (t - (total - 0.6)) / 0.6 : 1;
      // the sky sweeps in from the edges like her cape unfurling, right under the die
      NU.uFront.value = t < 0.25 ? 16 : 16 - 19 * ease.inOut(clamp01((t - 0.25) / 0.85));
    }, () => this.remove(night));


    // --- beat 1: Misty Step. A white eight-point star flares where she steps in
    const RS = 1.05 * s, BL = 2.9 * RS;   // the rapier's scale, its blade's length
    const hiltFrom = pos.clone().addScaledVector(right, -(BL + 0.55 * s)).setY(pos.y + 0.1 * s);
    const hiltTo = pos.clone().addScaledVector(right, -BL + 0.1 * s).setY(pos.y + 0.1 * s);
    const tStep = 0.85;
    const flare = new THREE.Sprite(lightBlend(new THREE.SpriteMaterial({ map: flareTexture(), color: white, transparent: true, depthWrite: false, depthTest: false, opacity: 0 })));
    flare.renderOrder = 20; flare.position.copy(hiltFrom).setY(pos.y + 0.6 * s); this.scene.add(flare);
    this.task(tStep, 0.75, (p) => {
      const a = p < 0.15 ? p / 0.15 : Math.pow(1 - (p - 0.15) / 0.85, 2);
      const fs = (1.5 + 5.5 * ease.out(Math.min(1, p * 3))) * k * s;
      flare.scale.set(fs, fs, 1); flare.material.opacity = a; flare.material.rotation = p * 0.3;
    }, () => this.remove(flare));
    this.at(tStep, () => {
      this.shake((0.06) * s, 0.12);
      this.particles.play('burst', flare.position, { colors: [white, moonC, violet], count: 22, speed: 2.4 * s, life: 0.5, size: 0.12 * s, gravity: 0 }, { strength: 0.8 });
    });

    // --- beat 2: the lunge, then a serpent of stars runs down the blade into the die
    const X = new THREE.Vector3(1, 0, 0);
    const rapier = buildRapier(moonC);
    rapier.quaternion.setFromUnitVectors(X, right); rapier.scale.setScalar(RS);
    // the blade's own light: a streak of moonlight along it
    { const sg = new THREE.PlaneGeometry(3.1, 0.5).translate(1.5, 0, 0).rotateX(-Math.PI / 2);
      const sm = lightBlend(new THREE.MeshBasicMaterial({ color: new THREE.Color(moonC), map: fxKit.streakTexture(), transparent: true, depthWrite: false, depthTest: false }));
      sm.userData.baseOpacity = 0.9; const st = new THREE.Mesh(sg, sm); st.renderOrder = 20; rapier.add(st); }
    setGroupOpacity(rapier, 0); rapier.position.copy(hiltFrom); this.scene.add(rapier);
    const tLunge = tStep + 0.12, lunge = 0.14, tHit = tLunge + lunge;
    this.task(tLunge - 0.08, 0.08, (p) => setGroupOpacity(rapier, p));
    this.task(tLunge, lunge, (p) => rapier.position.lerpVectors(hiltFrom, hiltTo, ease.in(p)));
    this.at(tHit, () => {
      this.shake((0.22 * k) * s, 0.2);
      this.die?.traverse?.((o) => { if (typeof o.userData?.nightFlare === 'function') o.userData.nightFlare(0.6); });
      this.particles.play('burst', pos, { colors: [white, moonC, gold], count: 18, speed: 3.5 * s, life: 0.4, size: 0.1 * s }, { strength: 0.8 });
    });
    const serp = 0.5, tSerp = tHit + 0.08;
    const head = new THREE.Sprite(lightBlend(new THREE.SpriteMaterial({ map: fourPointTexture(), color: new THREE.Color(gold), transparent: true, depthWrite: false, depthTest: false, opacity: 0 })));
    head.renderOrder = 21; this.scene.add(head);
    const n1 = new THREE.Vector3(0, 1, 0), n2 = new THREE.Vector3().crossVectors(right, n1).normalize();
    const blade0 = hiltTo.clone().addScaledVector(right, 0.2 * s), bladeL = BL - 0.3 * s;
    const cg = new THREE.Color(gold), cw = new THREE.Color(white), cv = new THREE.Color('#b9a6ff');
    this.task(tSerp, serp, (p) => {
      const u = ease.inOut(p), th = u * 26;
      const r = 0.16 * s * (1 - 0.6 * u);
      const at = blade0.clone().addScaledVector(right, bladeL * u).addScaledVector(n1, Math.cos(th) * r).addScaledVector(n2, Math.sin(th) * r);
      head.position.copy(at); head.material.opacity = Math.min(1, p * 6);
      const hs = (0.9 + 0.25 * Math.sin(p * 40)) * s; head.scale.set(hs, hs, 1);
      for (let i = 0; i < 4; i++) this.particles.glow.spawn({ x: at.x, y: at.y, z: at.z, vx: rand(-0.15, 0.15) * s, vy: rand(-0.05, 0.2) * s, vz: rand(-0.15, 0.15) * s, color: i ? (Math.random() < 0.5 ? cg : cv) : cw, size: rand(0.12, 0.24) * s, life: rand(0.4, 0.7), gravity: 0, drag: 2, twinkle: 0.7 });
    }, () => this.remove(head));
    // the serpent reaches the die: the die drinks the starlight and floods; the blade is gone
    const tFlood = tSerp + serp;
    this.at(tFlood, () => {
      this.shake((0.35 * k) * s, 0.35);
      this.die?.traverse?.((o) => { if (typeof o.userData?.nightFlare === 'function') o.userData.nightFlare(1.4); });
      this.particles.play('nova', pos, { colors: [white, gold, '#b9a6ff'], count: Math.round(90 * k), speed: 2.6 * s, size: 0.14 * s, life: 1.2 });
    });
    this.task(tFlood, 0.3, (p) => { setGroupOpacity(rapier, 1 - p); rapier.position.copy(hiltTo).addScaledVector(right, -0.4 * s * ease.out(p)); }, () => this._disposeGroup(rapier));

    // --- beat 3: the crescent moon hanging behind the die cracks and shatters ("strike the moon at its weakest point")
    const MR = 3.0 * k * s;
    const mc = pos.clone().addScaledVector(up, -MR * 0.42).setY(0.05);   // the die sits in the crescent's arms
    const moon = this._shatterMoon(mc, MR, right, up, moonC, gold, violet, s, dieMesh);
    const tCrack = tFlood + 0.05, tBreak = tCrack + 0.5;
    // moonlight on the night round it
    const mglow = this.sprite("glow", moonC, { additive: true, size: MR * 3.2, order: -15 });
    mglow.position.copy(mc).addScaledVector(up, MR * 0.3).setY(0.04); mglow.material.opacity = 0;
    this.task(0.5, total - 0.5, (p, dt) => {
      const t = 0.5 + p * (total - 0.5), U = moon.material.uniforms;
      U.uTime.value += dt;
      U.uA.value = clamp01((t - 0.5) / 0.6) * (t > 3.4 ? 1 - (t - 3.4) / (total - 3.4) : 1);
      mglow.material.opacity = 0.3 * U.uA.value * (t < tBreak ? 1 + 1.5 * clamp01((t - tCrack) / 0.5) : Math.max(0, 1 - (t - tBreak) / 0.4) * 2.5);
      U.uCrack.value = t < tCrack ? 0 : ease.out(clamp01((t - tCrack) / 0.45)) * 2.4;
      U.uT.value = Math.max(0, t - tBreak);
    }, () => { moon.geometry.dispose(); moon.material.dispose(); this.scene.remove(moon); this.remove(mglow); });
    this.at(tCrack, () => this.shake((0.12) * s, 0.25));
    this.at(tBreak, () => {
      this.shake((0.5 * k) * s, 0.45);
      // stardust from the break, falling
      for (let e = 0; e < 4; e++) this.at(e * 0.12, () => {
        for (let i = 0; i < 26; i++) {
          const a = rand(0, Math.PI * 2), rr = MR * Math.sqrt(rand(0.2, 1));
          const p0 = mc.clone().addScaledVector(right, Math.cos(a) * rr).addScaledVector(up, Math.sin(a) * rr * 0.8).setY(rand(0.3, 1.2) * s);
          this.particles.glow.spawn({ x: p0.x, y: p0.y, z: p0.z, vx: rand(-0.8, 0.8) * s, vy: rand(0.4, 1.6) * s, vz: rand(-0.8, 0.8) * s, color: Math.random() < 0.4 ? cg : Math.random() < 0.5 ? cw : cv, size: rand(0.07, 0.15) * s, life: rand(0.9, 1.6), gravity: -1.4 * s, drag: 0.8, twinkle: 0.8 });
        }
      });
    });

    // --- beat 4: Puck, drawn in stars, pops up in the sky beside her ("Well, that was fun, boss.")
    const tPuck = tBreak + 0.35;
    const pc = pos.clone().addScaledVector(right, -1.9 * s).addScaledVector(up, 1.55 * s);
    const puck = this._puckConstellation(pc, 1.25 * s, { right, up, gold, y: pos.y });
    this.task(tPuck, total - tPuck, (p) => {
      const t = p * (total - tPuck), out = clamp01((t - (total - tPuck - 0.55)) / 0.55);
      puck.stars.forEach((s, i) => {
        const u = clamp01((t - i * 0.03) / 0.22);
        const tw = 0.8 + 0.2 * Math.sin(t * 9 + i * 2.1);
        const pop = u < 1 ? 1 + 0.8 * Math.sin(Math.PI * u) : 1;
        const sc = s.userData.base * pop * tw * (u > 0 ? 1 : 0.001);
        s.scale.set(sc, sc, 1); s.material.opacity = Math.min(1, u * 2) * (1 - out);
      });
      puck.lines.forEach((m, i) => { const u = ease.out(clamp01((t - 0.12 - i * 0.025) / 0.25)); m.scale.x = Math.max(0.001, u * m.userData.L); });
      puck.lineMat.opacity = 1.0 * clamp01((t - 0.1) / 0.2) * (1 - out);
    }, () => puck.dispose());
    this.at(tPuck, () => this.particles.play('burst', pc, { colors: [white, gold, '#b9a6ff'], count: 16, speed: 2 * s, life: 0.5, size: 0.1 * s, gravity: 0 }, { strength: 0.7 }));
  },

  /** The crescent moon as one mesh of jittered triangles: whole, then cracking along their seams, then flung apart. */
  _shatterMoon(centre, MR, right, up, moonC, gold, violet, s = 1, dieMesh = null) {
    const { rand, logDepthShader } = fxKit;
    // a jittered grid over the moon's square, each cell split into two triangles: irregular shards
    const G = 9, pts = [];
    for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) {
      const edge = i === 0 || j === 0 || i === G || j === G;
      pts.push([(i / G) * 2 - 1 + (edge ? 0 : rand(-0.4, 0.4) / G), (j / G) * 2 - 1 + (edge ? 0 : rand(-0.4, 0.4) / G)]);
    }
    const pos = [], bary = [], cen = [], rnd = [];
    const tri = (a, b, c) => {
      const cx = (a[0] + b[0] + c[0]) / 3, cy = (a[1] + b[1] + c[1]) / 3;
      // skip shards wholly outside the crescent (outer disc r=1, hollow disc at (0, 0.42) r=0.84)
      const inMoon = (x, y) => x * x + y * y < 1.02 && x * x + (y - 0.42) ** 2 > 0.84 ** 2 * 0.95;
      if (![a, b, c, [cx, cy]].some((p) => inMoon(p[0], p[1]))) return;
      const r = [rand(0, 1), rand(0, 1), rand(0, 1)];
      [[a, [1, 0, 0]], [b, [0, 1, 0]], [c, [0, 0, 1]]].forEach(([p, w]) => { pos.push(p[0], p[1], 0); bary.push(...w); cen.push(cx, cy); rnd.push(...r); });
    };
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const p00 = pts[j * (G + 1) + i], p10 = pts[j * (G + 1) + i + 1], p01 = pts[(j + 1) * (G + 1) + i], p11 = pts[(j + 1) * (G + 1) + i + 1];
      if ((i + j) % 2) { tri(p00, p10, p11); tri(p00, p11, p01); } else { tri(p00, p10, p01); tri(p10, p11, p01); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aB', new THREE.Float32BufferAttribute(bary, 3));
    geo.setAttribute('aC', new THREE.Float32BufferAttribute(cen, 2));
    geo.setAttribute('aR', new THREE.Float32BufferAttribute(rnd, 3));
    // the moon's plane: x = right, y = up (screen), lying flat over the table; the die sits in its lower limb
    const mat = logDepthShader({
      uniforms: {
        uA: { value: 0 }, uCrack: { value: 0 }, uT: { value: 0 }, uTime: { value: 0 }, uS: { value: MR }, uK: { value: s },
        uRight: { value: right.clone() }, uUp: { value: up.clone() }, uO: { value: centre.clone() },
        uImp: { value: new THREE.Vector2(0, -0.42) }, uPass: { value: 1 }, ...diceUniforms(),
        uM: { value: new THREE.Color(moonC) }, uG: { value: new THREE.Color(gold) }, uV: { value: new THREE.Color(violet) },
      },
      vertexShader: `attribute vec3 aB; attribute vec2 aC; attribute vec3 aR; uniform float uT; uniform float uS; uniform float uK; uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uO; uniform vec2 uImp;
        varying vec3 vB; varying vec2 vP; varying float vT; varying float vR; varying vec3 vW;
        vec3 rot(vec3 v, vec3 k, float a){ return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a)); }
        void main(){
          vB = aB; vP = position.xy; vR = aR.x;
          vec3 c = uO + (uRight * aC.x + uUp * aC.y) * uS;
          vec3 off = (uRight * (position.x - aC.x) + uUp * (position.y - aC.y)) * uS;
          float t = uT;
          // flung away from where it was struck, up off the table, tumbling, falling back
          vec2 d = normalize(aC - uImp + 1e-3);
          float sp = (1.6 + 2.6 * aR.y) * (1.2 - 0.5 * length(aC - uImp) / 2.0);
          vec3 v = ((uRight * d.x + uUp * d.y) * sp + vec3(0.0, 1.5 + 3.0 * aR.z, 0.0)) * uK;
          vec3 k = normalize(aR - 0.5 + 1e-3);
          off = rot(off, k, t * (4.0 + 8.0 * aR.x)) * (1.0 - 0.6 * smoothstep(0.4, 1.4, t));
          c += v * t + vec3(0.0, -4.5 * uK, 0.0) * t * t;
          c.y = max(c.y, 0.04);
          vT = t;
          vW = (modelMatrix * vec4(c + off, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(c + off, 1.0);
        }`,
      fragmentShader: `${CLEAR_OF_DIE} varying vec3 vW; uniform float uA; uniform float uPass; uniform float uCrack; uniform float uTime; uniform vec2 uImp; uniform vec3 uM; uniform vec3 uG; uniform vec3 uV;
        varying vec3 vB; varying vec2 vP; varying float vT; varying float vR; ${fxKit.FX_NOISE}
        void main(){
          float r = length(vP), h = length(vP - vec2(0.0, 0.42));
          float body = (1.0 - smoothstep(0.985, 1.0, r)) * smoothstep(0.84, 0.855, h);
          if (body < 0.01) discard;
          // the moon's face: soft maria, brighter toward the lit limb
          float mare = fbm(vec3(vP * 3.0, 1.0));
          float limb = smoothstep(0.84, 1.0, h) ;
          vec3 c = uM * (0.62 + 0.3 * smoothstep(0.35, 0.7, mare)) * (0.8 + 0.35 * limb);
          // cracks: the shard seams, opening outward from the strike
          float e = min(vB.x, min(vB.y, vB.z));
          float reach = uCrack - length(vP - uImp);
          float crack = (1.0 - smoothstep(0.015, 0.05, e)) * smoothstep(0.0, 0.15, reach);
          float glowC = (1.0 - smoothstep(0.0, 0.16, e)) * smoothstep(0.0, 0.3, reach) * 0.5;
          c = mix(c, uG * 1.6 + 0.4, crack) + uG * glowC;
          // flung shards cool to violet stardust and fade
          float fade = 1.0 - smoothstep(0.5, 1.2 + 0.5 * vR, vT);
          c = mix(c, uV * 1.3 + uG * 0.2, smoothstep(0.1, 0.9, vT));
          gl_FragColor = vec4(c, body * uA * fade * uPass * mix(clearOfDie(vW), 1.0, smoothstep(0.05, 0.3, vT)));
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false; m.renderOrder = -10; passGate(m, 0.12, dieMesh);
    this.scene.add(m);
    return m;
  },

  /**
   * LEGOLESS (nat 1): Puck pops up over the die in stars, looks round… and goes "poof" in a puff of stardust,
   * again. The die's own stars gutter out for a moment.
   */
  _puckPoof(pos, c) {
    const { rand, ease, clamp01, screenUp } = fxKit;
    const up = screenUp(this.camera), right = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize().negate();
    const frame = this._dieFrame(pos), s = (frame.poly.R * frame.scale) / 1.2;
    const [dull, deep] = c.colors?.length >= 2 ? c.colors : ['#6e6490', '#4a4366'];
    const y = pos.y + 0.6 * s;
    const pc = pos.clone().addScaledVector(up, 1.5 * s).addScaledVector(right, 0.3 * s).setY(y);
    const puck = this._puckConstellation(pc, 1.0 * s, { right, up, y });
    const life = 2.3, tPoof = 1.0;
    const home = puck.stars.map((st) => st.position.clone());
    const drift = puck.stars.map(() => new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)).normalize().multiplyScalar(rand(0.4, 1.0) * s));
    this.task(0, life, (p) => {
      const t = p * life;
      // he hops in, bobs once, looks pleased with himself… then goes poof: his stars blown out and fading
      const bob = Math.sin(clamp01(t / 0.9) * Math.PI * 2) * 0.08 * s;
      const q = clamp01((t - tPoof) / 0.7);
      puck.stars.forEach((st, i) => {
        const u = clamp01((t - i * 0.02) / 0.18);
        st.position.copy(home[i]).addScaledVector(up, bob).addScaledVector(drift[i], ease.out(q)).setY(y - 0.2 * s * q * q);
        const sc = st.userData.base * (u < 1 ? 1 + 0.6 * Math.sin(Math.PI * u) : 1) * (1 - 0.7 * q) * (u > 0 ? 1 : 0.001);
        st.scale.set(Math.max(0.001, sc), Math.max(0.001, sc), 1); st.material.opacity = Math.min(1, u * 2) * Math.pow(1 - q, 1.5);
      });
      puck.lines.forEach((m, i) => { const u = ease.out(clamp01((t - 0.1 - i * 0.02) / 0.2)); m.scale.x = Math.max(0.001, u * m.userData.L); m.position.copy(home[PUCK_LINES[i][0]]).addScaledVector(up, bob).setY(y); });
      puck.lineMat.opacity = 0.7 * clamp01((t - 0.1) / 0.2) * (1 - clamp01((t - tPoof) / 0.12));
    }, () => puck.dispose());
    this.at(tPoof, () => {
      this.die?.traverse?.((o) => { if (typeof o.userData?.nightOut === 'function') o.userData.nightOut(); });
      this.shake(0.05 * s, 0.2);
      this.particles.play('fizzle', pc, { colors: [dull, deep], sparkColors: ['#b9a6ff', '#f1d68a'], size: 0.9 * s, count: 16, life: 1.6 });
      for (let i = 0; i < 44; i++) {
        const a = rand(0, Math.PI * 2), sp = rand(0.4, 1.6) * s;
        this.particles.glow.spawn({ x: pc.x + rand(-0.4, 0.4) * s, y, z: pc.z + rand(-0.4, 0.4) * s, vx: Math.cos(a) * sp, vy: rand(-0.2, 0.5) * s, vz: Math.sin(a) * sp, color: new THREE.Color(Math.random() < 0.3 ? '#f1d68a' : '#b9a6ff'), size: rand(0.07, 0.15) * s, life: rand(0.6, 1.4), gravity: -1.5 * s, drag: 2.2, twinkle: 0.9 });
      }
    });
  },
};
