// =====================================================================================================
// FENWICK, MIDNIGHT GLASS: a die made of night glass with fireworks going off inside it (sculpt kind `fireworkglass`).
// Clear violet glass over a midnight depth: an indigo veil, pinprick stars. Inside, real shells: a comet rises from
// whichever corner is down, bursts (chrysanthemum, peony, willow, ring, crossette), its stars trail, droop under real
// gravity, glitter and burn out to embers. Each burst lights the glass: the edges and corners catch its colour, the
// smoke left by earlier shells hangs in the depth and glows, a soft halo pulses round the die.
//
// The shells are computed on the GPU: a shell is a handful of uniforms (centre, age, radius, type, colours,
// orientation) and the vertex shader places every star and its trail analytically, so a burst costs no CPU.
// `shellBank` is exported: the crit's sky fireworks (fx-fireworkglass.js) use the same shells, bigger.
//
// Hooks for the set pieces, on userData.fw:
//   hold(s)         no new shells for s seconds
//   charge(s)       the die gathers light: a fountain (gerb) of gold sparks roars up inside, the glass warms
//   finale(k)       a barrage of shells inside, the die floods gold, the halo blazes
//   flash(hex, k)   light from outside (a burst over the table) falls on the glass
//   dud()           the nat 1: a shell sputters up, never opens; grey smoke fills the glass, then clears
//
// Options: { "kind": "fireworkglass", "colors": [rim, depth, veil, stars] volume, "palette": [[c1, c2], …] shell
//   colour pairs, "every": [min, max] seconds between shells (1.2, 2.2), "gold": flood colour }
// Note: matter.js imports this module and we import matter.js back (a cycle): only touch those imports inside
// functions, never at the top level.
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';
import { clock, shaderMaterial } from './sculpt.js';
import { shapeUniforms, SHAPE, volume, skin, halo, bloom, rnd } from './matter.js';

/** Is the host rendering its glow (bloom) pass right now? (Dice So Nice's flag; Dice Forge mirrors it.) */
const inBloom = () => ((globalThis.game?.dice3d?.uniforms?.globalBloom || globalThis.diceScene?.globalBloom)?.value ?? 0) > 0.5;

/** Shell types (the `type` of a shell). */
export const SHELL = { chrys: 0, peony: 1, willow: 2, ring: 3, crossette: 4, dud: 5, gerb: 6 };
/** How long each type burns (s), burst to last ember. */
export const SHELL_LIFE = [2.7, 1.9, 3.9, 2.3, 2.5, 1.3, 3.0];
const MAXS = 8;   // shells per bank (uniform arrays)

// ---------------------------------------------------------------------------------------------------
// the shells: every star is a ribbon trailing back in time along its own path
// ---------------------------------------------------------------------------------------------------
const BANK_VERT = (ns) => `${SHAPE}
  attribute vec4 aStar; attribute vec3 aSeg; attribute float aIdx;
  uniform vec4 uS[${ns}]; uniform vec4 uL[${ns}]; uniform vec4 uP[${ns}]; uniform vec4 uQ[${ns}];
  uniform vec3 uC1[${ns}]; uniform vec3 uC2[${ns}];
  uniform vec3 uDown; uniform vec3 uCamL; uniform float uW; uniform float uNStar; uniform float uIn[20]; uniform float uClip;
  varying float vS; varying float vSide; varying vec3 vCol; varying float vA; varying float vIdx; varying float vGlit; varying float vEarly;
  vec3 qrot(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
  vec3 fibd(float i, float n){ float y = 1.0 - 2.0 * (i + 0.5) / n; float r = sqrt(max(0.0, 1.0 - y * y)); float a = i * 2.399963; return vec3(cos(a) * r, y, sin(a) * r); }
  // drag k, gravity g: out fast, slowing, then sagging toward the floor at terminal speed
  vec3 fly(vec3 d, float v, float k, float g, float t){ float e = 1.0 - exp(-k * t); return d * v * e + uDown * g * (t / k - e / (k * k)); }
  void main(){
    int si = int(aSeg.z + 0.5);
    vec4 S = uS[si], P = uP[si], Q = uQ[si];
    int ty = int(P.x + 0.5);
    float age = S.w, Rb = P.y, life = P.z, s = aSeg.x;
    vec3 C = S.xyz;
    vec3 pos = C, pos2 = C; float a = 0.0, w = 1.0, glit = 0.0, early = 1.0;
    vec3 white = vec3(1.0, 0.96, 0.88), ember = vec3(1.0, 0.36, 0.12), gold = vec3(1.0, 0.74, 0.34);
    vec3 col = uC1[si];
    if (age < 0.0) {
      // rising: one comet, from the launch point up to the burst, slowing as it climbs
      if (aIdx < 0.5 && age > -uL[si].w) {
        float u = 1.0 + age / uL[si].w;
        float us = max(0.0, u - s * 0.45), us2 = max(0.0, us - 0.02);
        float wob = ty == 5 ? 0.05 : 0.003;
        vec3 side = normalize(cross(C - uL[si].xyz + vec3(1e-4), vec3(0.31, 0.83, 0.47)));
        pos = mix(uL[si].xyz, C, 1.0 - (1.0 - us) * (1.0 - us)) + side * Rb * wob * sin(us * 31.0 + P.w);
        pos2 = mix(uL[si].xyz, C, 1.0 - (1.0 - us2) * (1.0 - us2)) + side * Rb * wob * sin(us2 * 31.0 + P.w);
        float sput = ty == 5 ? 0.35 + 0.65 * step(0.4, fract(sin((floor(age * 22.0) + P.w) * 91.7) * 4375.5)) : 1.0;
        a = pow(1.0 - s, 2.0) * min(1.0, u * 5.0) * sput * 0.55;
        col = mix(gold, white, 0.2); w = 0.35; early = 0.25;
      }
    } else if (age < life) {
      float f = age / life;
      vec3 d = qrot(Q, aStar.xyz);
      float sp = 0.82 + 0.25 * aStar.w;
      float k = 2.4, g = 0.55, trail = 0.6;
      float t = max(0.0, age - s * trail), t2 = max(0.0, t - 0.03);
      a = 1.0;
      if (ty == 0) {            // chrysanthemum: long trails, colour burning to gold, glittering out
        k = 2.4; g = 0.55; trail = 0.62;
        t = max(0.0, age - s * trail); t2 = max(0.0, t - 0.03);
        pos = fly(d, sp, k, g, t); pos2 = fly(d, sp, k, g, t2);
        col = mix(mix(white, uC1[si], smoothstep(0.0, 0.3, age)), gold, s * 0.6);
        col = mix(col, ember, smoothstep(0.55, 1.0, f) * 0.7);
        glit = smoothstep(0.35, 0.6, f);
      } else if (ty == 1) {     // peony: round, crisp dots, two colours
        k = 3.0; g = 0.45; trail = 0.13; sp = 0.9 + 0.1 * aStar.w;
        t = max(0.0, age - s * trail); t2 = max(0.0, t - 0.03);
        pos = fly(d, sp, k, g, t); pos2 = fly(d, sp, k, g, t2);
        col = mix(white, aStar.w > 0.5 ? uC1[si] : uC2[si], smoothstep(0.0, 0.25, age));
        w = 1.25;
      } else if (ty == 2) {     // willow: soft gold stars that hang and droop into long trails
        k = 2.2; g = 0.75; trail = 1.4; sp = 0.7 + 0.3 * aStar.w;
        t = max(0.0, age - s * trail); t2 = max(0.0, t - 0.03);
        pos = fly(d, sp, k, g, t); pos2 = fly(d, sp, k, g, t2);
        col = mix(mix(white, gold, smoothstep(0.0, 0.3, age)), ember, s * 0.8 + smoothstep(0.5, 1.0, f) * 0.4);
        glit = 0.45 * smoothstep(0.2, 0.5, f);
        w = 0.8; a = 0.85;
      } else if (ty == 3) {     // ring: a flat double ring, tilted
        k = 2.6; g = 0.35; trail = 0.3;
        float even = 1.0 - mod(aIdx, 2.0);
        float an = aIdx / uNStar * 6.2832 * 2.0;
        d = qrot(Q, vec3(cos(an), 0.0, sin(an)));
        sp = mix(0.55, 1.0, even);
        t = max(0.0, age - s * trail); t2 = max(0.0, t - 0.03);
        pos = fly(d, sp, k, g, t); pos2 = fly(d, sp, k, g, t2);
        col = mix(white, even > 0.5 ? uC1[si] : uC2[si], smoothstep(0.0, 0.25, age));
        w = 1.1;
      } else if (ty == 4) {     // crossette: twelve heavy stars that each split in five
        k = 2.2; g = 0.5; trail = 0.26;
        float ts = 0.42;
        float par = mod(aIdx, 12.0);
        vec3 pd = qrot(Q, fibd(par, 12.0));
        t = max(0.0, age - s * trail); t2 = max(0.0, t - 0.03);
        if (aIdx < 12.0) {
          a = age < ts ? 1.0 : 0.0;
          pos = fly(pd, 0.62, k, g, t); pos2 = fly(pd, 0.62, k, g, t2);
          col = mix(white, uC1[si], smoothstep(0.0, 0.2, age)); w = 1.35;
        } else {
          a = age >= ts ? 1.0 : 0.0;
          vec3 cd = normalize(aStar.xyz - pd * dot(aStar.xyz, pd) + vec3(1e-4));
          float tc = max(0.0, t - ts), tc2 = max(0.0, t2 - ts);
          vec3 base = fly(pd, 0.62, k, g, ts);
          pos = base + fly(cd, 0.42, k * 1.2, g, tc); pos2 = base + fly(cd, 0.42, k * 1.2, g, tc2);
          col = mix(white, uC2[si], smoothstep(ts, ts + 0.15, age));
          col = mix(col, ember, smoothstep(0.6, 1.0, f) * 0.6);
        }
      } else if (ty == 5) {     // dud: a few limp sparks drop out
        k = 1.6; g = 3.2; trail = 0.2; sp = 0.25 + 0.2 * aStar.w;
        a = aIdx < 6.0 ? 1.0 : 0.0;
        d = normalize(aStar.xyz * vec3(1.0, 0.4, 1.0) - uDown * 0.2);
        t = max(0.0, age - s * trail); t2 = max(0.0, t - 0.03);
        pos = fly(d, sp, k, g, t); pos2 = fly(d, sp, k, g, t2);
        col = mix(gold, ember, smoothstep(0.0, 0.8, f)) * 0.8; w = 0.6;
      } else {                  // gerb: a roaring fountain of gold sparks, every star on a short loop
        float per = 0.62;
        float tt = mod(age + aStar.w * per, per);
        vec3 cone = normalize(-uDown * 1.0 + (aStar.xyz - uDown * dot(aStar.xyz, -uDown)) * 0.42);
        k = 0.9; g = 2.6; trail = 0.1;
        t = max(0.0, tt - s * trail); t2 = max(0.0, t - 0.03);
        pos = fly(cone, 1.5 + 0.4 * aStar.w, k, g, t); pos2 = fly(cone, 1.5 + 0.4 * aStar.w, k, g, t2);
        col = mix(white, gold, smoothstep(0.0, 0.35, tt)); w = 0.6;
        a = (1.0 - smoothstep(0.7, 1.0, tt / per)) * min(1.0, age * 4.0);
      }
      // brightest at the burst, burning out at the end
      // (the first instant, all the stars overlap at the heart: keep it from blowing out to a white blob)
      // a trail only exists where the star has already been: segments not born yet would all pile up on one point
      float born = (ty == 6 ? mod(age + aStar.w * 0.62, 0.62) : age) - s * trail;
      if (ty == 4 && aIdx >= 12.0) born -= 0.42;
      a *= smoothstep(0.0, 0.04, born);
      a *= (1.0 - smoothstep(0.62, 1.0, f)) * (0.12 + 0.88 * smoothstep(0.02, 0.2, age)) * (1.0 + 0.3 * exp(-age * 4.0));
      early = ty == 6 ? 1.0 : smoothstep(0.12, 0.4, age);
      a *= pow(1.0 - s, 1.4);
      w *= mix(1.0, 2.1, exp(-s * 9.0));
      pos = C + pos * Rb; pos2 = C + pos2 * Rb;
    }
    // keep the stars inside the glass, and quieter where the view enters through a numeral
    if (uClip > 0.5) {
      float m = -1e9;
      for (int i = 0; i < 20; i++) { if (i >= uNP) break; m = max(m, dot(uPl[i].xyz, pos) - uPl[i].w); }
      a *= smoothstep(0.0, -0.07 * uR, m);
      vec3 dir = normalize(pos - uCamL);
      float tE = -1e9; int fe = 0;
      for (int i = 0; i < 20; i++) { if (i >= uNP) break; float dn = dot(uPl[i].xyz, dir);
        if (dn < -1e-4) { float tt = (uPl[i].w - dot(uPl[i].xyz, uCamL)) / dn; if (tt > tE) { tE = tt; fe = i; } } }
      vec3 hp = uCamL + dir * tE;
      float rc = length(hp - uPl[fe].xyz * uPl[fe].w) / uR;
      a *= mix(1.0, 0.32, 1.0 - smoothstep(uIn[fe] * 0.4, uIn[fe] * 0.75, rc));
    }
    // a ribbon facing the eye
    vec3 tng = pos - pos2;
    vec3 view = normalize(uCamL - pos);
    vec3 side = cross(tng, view);
    if (dot(side, side) < 1e-12) side = cross(vec3(0.0, 1.0, 0.0), view);
    side = normalize(side);
    vec3 p = pos + side * aSeg.y * uW * w;
    vS = s; vSide = aSeg.y; vCol = col; vA = a; vIdx = aIdx; vGlit = glit; vEarly = early;
    gl_Position = a > 0.003 ? projectionMatrix * modelViewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  }`;

const BANK_FRAG = `uniform float uPass; uniform float uTime; uniform float uGain;
  varying float vS; varying float vSide; varying vec3 vCol; varying float vA; varying float vIdx; varying float vGlit; varying float vEarly;
  float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main(){
    float across = exp(-vSide * vSide * 3.0);
    float a = vA * across;
    if (uPass < 0.99) a *= vEarly;   // glow pass: the burst's first knot would bloom into a white disc
    if (vGlit > 0.0) a *= mix(1.0, step(0.5, hh(vec2(vIdx * 7.13 + floor(vS * 18.0), floor(uTime * 26.0)))) * 2.0, vGlit);
    if (a < 0.004) discard;
    vec3 c = vCol + vec3(1.0, 0.95, 0.85) * exp(-vS * 10.0) * across * 0.45;
    gl_FragColor = vec4(c * uGain * uPass, a);
  }`;

/**
 * A bank of `slots` shells drawn as one mesh. `poly` (optional) clips the stars to the die and quiets them behind
 * numerals. width: ribbon half-width at the burst (units). Returns { mesh, U, fire(slot, spec), age(slot), tick(now) }.
 */
export function shellBank({ slots = 4, stars = 72, seg = 9, poly = null, width = 0.02, inR = null } = {}) {
  const ns = Math.min(MAXS, slots);
  const nv = ns * stars * (seg + 1) * 2;
  const aStar = new Float32Array(nv * 4), aSeg = new Float32Array(nv * 3), aIdx = new Float32Array(nv), P = new Float32Array(nv * 3);
  const idx = [];
  let v = 0;
  let seed = 9731;
  const r01 = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let si = 0; si < ns; si++) for (let j = 0; j < stars; j++) {
    const y = 1 - (2 * (j + 0.5)) / stars, rr = Math.sqrt(1 - y * y), an = j * 2.399963;
    const d = [Math.cos(an) * rr, y, Math.sin(an) * rr];
    const w = r01();
    for (let k = 0; k <= seg; k++) for (const side of [-1, 1]) {
      aStar.set([...d, w], v * 4); aSeg.set([k / seg, side, si], v * 3); aIdx[v] = j; v++;
    }
    const b = v - (seg + 1) * 2;
    for (let k = 0; k < seg; k++) { const i0 = b + k * 2; idx.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('aStar', new THREE.BufferAttribute(aStar, 4));
  geo.setAttribute('aSeg', new THREE.BufferAttribute(aSeg, 3));
  geo.setAttribute('aIdx', new THREE.BufferAttribute(aIdx, 1));
  geo.setIndex(idx);
  const vec4s = (x) => Array.from({ length: ns }, () => new THREE.Vector4(0, 0, 0, x));
  const U = {
    ...(poly ? shapeUniforms(poly) : shapeUniforms({ planes: [], verts: [], R: 1 })),
    uS: { value: vec4s(1e3) }, uL: { value: vec4s(0.5) }, uP: { value: vec4s(0).map((q) => q.set(0, 1, 1, 0)) }, uQ: { value: vec4s(1) },
    uC1: { value: Array.from({ length: ns }, () => new THREE.Color('#ffcf6b')) }, uC2: { value: Array.from({ length: ns }, () => new THREE.Color('#ffffff')) },
    uCamL: { value: new THREE.Vector3() }, uW: { value: width }, uNStar: { value: stars },
    uIn: { value: Array.from({ length: 20 }, (_, i) => inR?.[i] ?? 0.3) }, uClip: { value: poly ? 1 : 0 },
    uPass: { value: 1 }, uGain: { value: 1 },
  };
  const mat = lightBlend(shaderMaterial({ uniforms: U, vertexShader: BANK_VERT(ns), fragmentShader: BANK_FRAG, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
  const mesh = bloom(new THREE.Mesh(geo, mat));
  mesh.frustumCulled = false; mesh.renderOrder = 18; mesh.name = 'fireworks';
  const st = Array.from({ length: ns }, () => ({ burst: -1e9, type: 0, life: 0, rise: 0.6 }));
  const q = new THREE.Quaternion(), e = new THREE.Euler();
  const bank = {
    mesh, U, slots: ns, st,
    /** Fire a shell: { type, at (burst time, clock s), centre, launch (or null: no rise), rise s, radius, c1, c2, spin } */
    fire(i, sp) {
      const s = st[i];
      s.type = sp.type; s.life = SHELL_LIFE[sp.type]; s.burst = sp.at; s.rise = sp.launch ? sp.rise ?? 0.6 : 0;
      s.c1 = new THREE.Color(sp.c1); s.c2 = new THREE.Color(sp.c2 || sp.c1); s.centre = sp.centre.clone();
      U.uS.value[i].set(sp.centre.x, sp.centre.y, sp.centre.z, -1e3);
      U.uL.value[i].set(...(sp.launch || sp.centre).toArray(), Math.max(0.05, s.rise));
      U.uP.value[i].set(sp.type, sp.radius, s.life, Math.random() * 40);
      q.setFromEuler(e.set(rnd(0, 6.3), rnd(0, 6.3), rnd(0, 6.3)));
      if (sp.type === SHELL.ring && sp.up) q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), sp.up.clone().normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rnd(-0.6, 0.6)));
      U.uQ.value[i].set(q.x, q.y, q.z, q.w);
      U.uC1.value[i].copy(s.c1); U.uC2.value[i].copy(s.c2);
    },
    /** Ages for this frame. */
    tick(now) {
      st.forEach((s, i) => { U.uS.value[i].w = now - s.burst < -s.rise ? -1e3 : now - s.burst; });
      U.uTime.value = now;
    },
    /** Light a shell gives off now: 0 when idle, a flash at the burst, the stars' glow while they burn. */
    light(i, now) {
      const s = st[i], a = now - s.burst;
      if (a < -s.rise || a > s.life) return 0;
      if (a < 0) return 0.06;
      const k = s.type === SHELL.dud ? 0.15 : s.type === SHELL.gerb ? 0.35 : 1;
      return k * (1.0 * Math.exp(-a * 7) + 0.28 * Math.exp(-a * 0.9) * (1 - a / s.life));
    },
  };
  return bank;
}

// ---------------------------------------------------------------------------------------------------
// the glass
// ---------------------------------------------------------------------------------------------------
const NL = 5;   // lights: four shells inside + one from outside

// The depth: midnight blue going violet at the heart, an indigo veil turning slowly, pinprick stars, and the smoke
// of spent shells drifting up (world up), glowing wherever a burst lights it.
const FW_VOLUME = `uniform vec4 uLt[${NL}]; uniform vec3 uLc[${NL}]; uniform vec4 uSm[4]; uniform float uMurk; uniform float uFlood; uniform vec3 uGold;
  vec3 sampleK(vec3 q, vec3 p){
    float r = length(q);
    vec3 w = uWRot * q;
    float neb = fbm(w * 1.5 + vec3(0.0, uTime * 0.03, uTime * 0.01));
    vec3 col = mix(uC1, uC0, smoothstep(0.05, 1.0, r));
    col += uC2 * smoothstep(0.48, 0.85, neb) * 0.5;
    vec3 cp = q * 7.0; vec3 ci = floor(cp); vec3 cf = fract(cp) - 0.5 - (h3(ci) - 0.5) * 0.6;
    col += uC3 * smoothstep(0.075, 0.0, length(cf)) * step(0.86, h3(ci + 2.0).x) * (1.2 + 0.6 * sin(uTime * 1.7 + h3(ci).y * 40.0));
    float sm = 0.0;
    for (int i = 0; i < 4; i++) { if (uSm[i].w < 0.002) continue; vec3 d = q - uSm[i].xyz; sm += uSm[i].w * exp(-dot(d, d) * 6.0); }
    float wisp = fbm(w * 3.0 + vec3(0.0, -uTime * 0.4, 0.0));
    sm = sm * (0.3 + 1.3 * wisp) + uMurk * (0.75 + 0.5 * wisp);
    vec3 lit = vec3(0.0);
    for (int i = 0; i < ${NL}; i++) { float I = uLt[i].w; if (I < 0.002) continue; vec3 d = q - uLt[i].xyz; lit += uLc[i] * I / (0.12 + dot(d, d) * 6.0); }
    col = mix(col, vec3(0.3, 0.29, 0.36), clamp(sm * 0.55, 0.0, 0.85));
    col += lit * (0.03 + 0.45 * min(sm, 1.5));
    col = mix(col, col * 0.6 + uGold * 0.55, uFlood * 0.6) + uGold * uFlood * 0.35 * exp(-r * r * 4.0);
    return col;
  }`;

// The skin: the glass catching each burst (edges and corners first, a wash over the faces), the crit's gold flood,
// and the dud's smoke (premultiplied: light adds, smoke covers).
const FW_SKIN = `uniform vec4 uLt[${NL}]; uniform vec3 uLc[${NL}]; uniform float uFlood; uniform vec3 uGold; uniform float uMurk; uniform vec3 uSmoke; uniform float uPass;
  void main(){
    int fi = faceOf(vP);
    float e = edgeDist(vP, fi);
    float cd = cornerDist(vP);
    vec3 wn = normalize(vWN), wv = normalize(vWV);
    float fres = pow(1.0 - abs(dot(wn, wv)), 3.0);
    vec3 L = vec3(0.0);
    for (int i = 0; i < ${NL}; i++) { float I = uLt[i].w; if (I < 0.002) continue;
      vec3 d = uLt[i].xyz * uR - vP; L += uLc[i] * I / (0.45 + dot(d, d) / (uR * uR) * 4.0); }
    float edgeK = exp(-e * 30.0) + 0.6 * exp(-cd * 10.0);
    vec3 light = L * (0.025 + 0.55 * edgeK + 0.12 * fres);
    light += uGold * uFlood * (0.06 + 0.8 * edgeK + 0.3 * fres);
    if (uPass < 0.5) { gl_FragColor = vec4(light * 0.35, 0.0); return; }
    vec3 q = uWRot * (vP / uR);
    float wisp = fbm(q * 3.5 + vec3(0.0, -uTime * 0.5, 0.0));
    float ma = clamp(uMurk * (0.35 + 0.45 * wisp), 0.0, 0.8);
    gl_FragColor = vec4(uSmoke * ma + light * (1.0 - 0.6 * ma), ma);
  }`;

/** Per face: the in-radius (radii), measured as the shaders measure edge distance. */
function faceInradii(poly) {
  const tol = 1e-3 * poly.R;
  return poly.planes.map((pl, i) => {
    const vs = poly.verts.filter((v) => Math.abs(pl.n.dot(v) - pl.d) < tol);
    const ctr = vs.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(Math.max(1, vs.length));
    let m = 1e9;
    poly.planes.forEach((q, j) => {
      if (j === i) return;
      const c = pl.n.dot(q.n);
      m = Math.min(m, (q.d - q.n.dot(ctr)) / Math.sqrt(Math.max(1e-3, 1 - c * c)));
    });
    return Math.max(0, m) / poly.R;
  });
}

const PALETTE = [['#ffcf6b', '#fff3d6'], ['#ff7aa8', '#ffcf6b'], ['#c7a2ff', '#8fe3ff'], ['#ff8a4c', '#ffd27a'], ['#8fe3ff', '#e7d6ff'], ['#fff3d6', '#ff7aa8'], ['#b6ff9a', '#ffcf6b']];
const PICK = [SHELL.chrys, SHELL.chrys, SHELL.peony, SHELL.peony, SHELL.willow, SHELL.ring, SHELL.crossette, SHELL.chrys, SHELL.crossette, SHELL.ring];

// ---------------------------------------------------------------------------------------------------
// the builder
// ---------------------------------------------------------------------------------------------------
export function fireworkglass(poly, o, geometry) {
  const g = new THREE.Group();
  const R = poly.R, inr = poly.inr;
  const C = (x) => new THREE.Color(x);
  const cols = o.colors || ['#070a24', '#24145a', '#5a3aa8', '#d8e2ff'];
  const palette = (o.palette || PALETTE).map(([a, b]) => [C(a), C(b)]);
  const gold = C(o.gold || '#ffc861');
  const [every0, every1] = o.every || [1.2, 2.2];
  const isD20 = poly.planes.length === 20;
  const inR = faceInradii(poly);

  // the lights (die-local, in die radii), shared by the volume and the skin
  const Lt = Array.from({ length: NL }, () => new THREE.Vector4(0, 0, 0, 0));
  const Lc = Array.from({ length: NL }, () => new THREE.Color(0, 0, 0));
  const Sm = Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 0, 0));

  // ---------- 1) the depth ----------
  const vol = volume(poly, geometry, FW_VOLUME, cols, o, o.steps ?? 6, { transmissionScale: 0.5 });
  const VU = vol.material.uniforms;
  Object.assign(VU, { uLt: { value: Lt }, uLc: { value: Lc }, uSm: { value: Sm }, uMurk: { value: 0 }, uFlood: { value: 0 }, uGold: { value: gold } });
  g.add(vol);

  // ---------- 2) the skin: the glass catching the light ----------
  const SU = { uLt: { value: Lt }, uLc: { value: Lc }, uFlood: { value: 0 }, uGold: { value: gold }, uMurk: { value: 0 }, uSmoke: { value: C('#5f5a6e') }, uPass: { value: 1 } };
  const sk = bloom(skin(poly, geometry, FW_SKIN, SU, { scale: 1.004, order: 17 }));
  Object.assign(sk.material, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  const skTick = sk.onBeforeRender;
  sk.onBeforeRender = (...a) => { skTick(...a); SU.uPass.value = inBloom() ? 0 : 1; };
  g.add(sk);

  // ---------- 3) the shells ----------
  const bank = shellBank({ slots: 4, stars: 72, seg: 9, poly, width: 0.016 * R, inR });
  const BU = bank.U;
  const gain = o.gain ?? 1.3;
  BU.uGain.value = gain;
  g.add(bank.mesh);

  // ---------- 4) the halo: each burst pulses a soft light round the die ----------
  const hm = halo(poly, '#ffcf6b', { reach: 0.42, inner: 0.0, intensity: 0, order: 16 });
  const HU = hm.material.uniforms;
  g.add(hm);

  // ---------- time ----------
  const down = new THREE.Vector3(0, -1, 0), inv = new THREE.Matrix4(), camL = new THREE.Vector3();
  let last = null, nextShell = clock() + rnd(0.25, 0.9), holdTill = -1;
  let floodT = -1e9, floodDur = 0, floodK = 1, murkT = -1e9, ext = { t: -1e9, k: 0, c: C('#ffffff') }, chargeT = -1e9, chargeDur = 0;
  const smoke = Array.from({ length: 4 }, () => ({ t: -1e9, p: new THREE.Vector3() }));
  let smokeNext = 0;
  const launchPoint = () => down.clone().multiplyScalar(inr * 0.82);
  const fireShell = (now, type, { quick = false, scale = 1, c = null } = {}) => {
    let i = bank.st.findIndex((s) => now - s.burst > s.life + 0.05 && now > s.burst + 0.01);
    if (i < 0) i = bank.st.reduce((b, s, j) => (s.burst < bank.st[b].burst ? j : b), 0);
    const up = down.clone().negate();
    const side = new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)); side.addScaledVector(up, -side.dot(up));
    const hi = type === SHELL.willow ? 0.34 : type === SHELL.dud ? 0.05 : rnd(0.0, 0.22);
    const centre = up.clone().multiplyScalar(hi * inr).addScaledVector(side, rnd(0, 0.18) * inr);
    const room = inr * 0.97 - centre.length();
    const radius = Math.max(0.25 * inr, room * (type === SHELL.ring ? 0.95 : type === SHELL.willow ? 0.8 : 0.9)) * scale * (isD20 ? 1 : 0.95);
    const [c1, c2] = c || palette[Math.floor(Math.random() * palette.length)];
    const rise = quick ? 0.12 : type === SHELL.dud ? 1.1 : rnd(0.5, 0.7);
    bank.fire(i, { type, at: now + rise, centre, launch: launchPoint(), rise, radius, c1: type === SHELL.willow ? gold : c1, c2, up });
    return i;
  };
  const fw = {
    hold(s) { holdTill = Math.max(holdTill, clock() + s); },
    charge(s) {
      const now = clock();
      chargeT = now; chargeDur = s; holdTill = Math.max(holdTill, now + s);
      // whatever was in flight goes quiet: the fountain has the stage
      bank.st.forEach((st, j) => { if (now < st.burst + st.life) { st.burst = -1e9; BU.uS.value[j].w = 1e3; } });
      const i = 0;
      bank.fire(i, { type: SHELL.gerb, at: now, centre: launchPoint(), launch: null, radius: inr * 0.95, c1: gold, c2: gold });
      bank.st[i].life = s; BU.uP.value[i].z = s;
    },
    finale(k = 1) {
      const now = clock();
      floodT = now; floodDur = 1.3; floodK = k;
      holdTill = Math.max(holdTill, now + 2.2);
      const seq = [[SHELL.chrys, ['#ffcf6b', '#fff3d6']], [SHELL.peony, ['#ff7aa8', '#ffcf6b']], [SHELL.ring, ['#c7a2ff', '#8fe3ff']], [SHELL.willow, ['#ffcf6b', '#ffcf6b']]];
      seq.forEach(([ty, c], j) => {
        const t = now + j * 0.16;
        // slot j, overriding whatever was there (the gerb included)
        const up = down.clone().negate();
        const centre = up.clone().multiplyScalar((ty === SHELL.willow ? 0.3 : 0.05) * inr).add(new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(0.06 * inr));
        bank.fire(j, { type: ty, at: t + 0.1, centre, launch: launchPoint(), rise: 0.1, radius: inr * (ty === SHELL.ring ? 0.92 : 0.86), c1: C(c[0]), c2: C(c[1]), up });
      });
    },
    flash(hex, k = 1) { ext = { t: clock(), k, c: C(hex) }; },
    dud() {
      const now = clock();
      holdTill = Math.max(holdTill, now + 6.5);
      bank.st.forEach((s, i) => { if (now < s.burst + s.life) { s.burst = -1e9; BU.uS.value[i].w = 1e3; } });
      fireShell(now, SHELL.dud, { c: [C('#ffb35a'), C('#ff7a3a')] });
      murkT = now + 1.05;
    },
  };
  g.userData.fw = fw;

  const fc = new THREE.Color(), hotWhite = C('#fff6e0');
  const frame = (camera) => {
    const now = clock(), dt = last == null ? 0 : Math.min(0.1, Math.max(0, now - last)); last = now;
    g.updateWorldMatrix(true, false);
    inv.copy(g.matrixWorld).invert();
    down.set(0, -1, 0).transformDirection(inv);
    BU.uDown.value.copy(down);
    BU.uCamL.value.copy(camL.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inv));
    BU.uPass.value = inBloom() ? 0.35 : 1;
    // launches
    if (now > nextShell && now > holdTill) {
      fireShell(now, PICK[Math.floor(Math.random() * PICK.length)]);
      nextShell = now + rnd(every0, every1);
    }
    if (now < holdTill) nextShell = Math.max(nextShell, holdTill + rnd(0.2, 0.8));
    bank.tick(now);
    // lights: each shell, plus the outside one
    let flare = 0; fc.setRGB(0, 0, 0);
    bank.st.forEach((s, i) => {
      const I = bank.light(i, now);
      Lt[i].set(s.centre ? s.centre.x / R : 0, s.centre ? s.centre.y / R : 0, s.centre ? s.centre.z / R : 0, I);
      const a = now - s.burst;
      if (s.c1) Lc[i].copy(s.c1).lerp(hotWhite, Math.max(0, 1 - a * 3) * 0.6);
      if (I > flare) { flare = I; fc.copy(Lc[i]); }
      // a fresh burst leaves smoke behind
      if (s.c1 && a >= 0 && !s.smoked && s.type !== SHELL.gerb) { s.smoked = true; const sm = smoke[smokeNext++ % 4]; sm.t = now; sm.p.copy(s.centre).divideScalar(R); sm.k = s.type === SHELL.dud ? 0.6 : 1; }
      if (a < 0) s.smoked = false;
    });
    const ea = now - ext.t;
    const EI = ea >= 0 && ea < 2 ? ext.k * (1.6 * Math.exp(-ea * 5) + 0.2 * Math.exp(-ea * 1.2)) : 0;
    Lt[4].set(-down.x * 2.4, -down.y * 2.4, -down.z * 2.4, EI); Lc[4].copy(ext.c);
    // smoke drifts up and thins
    smoke.forEach((sm, i) => {
      const a = now - sm.t;
      if (a < 0 || a > 7) { Sm[i].w = 0; return; }
      sm.p.addScaledVector(down, -0.05 * dt);
      Sm[i].set(sm.p.x, sm.p.y, sm.p.z, (sm.k ?? 1) * 0.55 * Math.min(1, a / 0.5) * Math.exp(-a * 0.45));
    });
    // the crit's flood, the charge's warmth, the dud's murk
    const fa = now - floodT;
    let flood = fa >= 0 && fa < floodDur + 1.2 ? floodK * (fa < 0.15 ? fa / 0.15 : fa < floodDur * 0.45 ? 1 : Math.max(0, 1 - (fa - floodDur * 0.45) / (floodDur * 0.55 + 1.2))) : 0;
    const ca = now - chargeT;
    if (ca >= 0 && ca < chargeDur) flood = Math.max(flood, 0.35 * Math.pow(ca / chargeDur, 1.5));
    VU.uFlood.value = flood * 0.7; SU.uFlood.value = flood * 0.8;
    // under the flood the sparks inside step back, so the gold glass (and the 20) reads instead of a white knot
    BU.uGain.value = gain * (1 - 0.55 * Math.min(1, flood));
    const ma = now - murkT;
    const murk = ma >= 0 && ma < 6.5 ? (ma < 0.8 ? ma / 0.8 : ma < 3.2 ? 1 : Math.max(0, 1 - (ma - 3.2) / 3.3)) : 0;
    VU.uMurk.value = murk; SU.uMurk.value = murk;
    // the halo pulses with the brightest light inside, gold under the flood
    const hI = Math.min(1.4, flare * 0.28 + EI * 0.2 + flood * 0.75);
    HU.uI.value = hI;
    HU.uColor.value.copy(fc).lerp(gold, Math.min(1, flood * 1.5));
  };

  // the volume draws first (into the glass's transmission buffer): it runs the clock for the frame
  const volTick = vol.onBeforeRender;
  vol.onBeforeRender = (renderer, scene, camera, ...rest) => { volTick(renderer, scene, camera, ...rest); frame(camera); };
  g.mixer = { update() {} };
  g.userData.restart = () => { nextShell = clock() + 0.2; };
  return g;
}
