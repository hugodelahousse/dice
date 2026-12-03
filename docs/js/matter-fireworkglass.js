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
//   shell(type, rise)  fire one shell now (previews, tests)
//   the nat 1s (each returns { exit: die-local point where smoke leaves the glass, end: s }):
//   earlyBreak()    the shell bursts too low: hairline cracks race over the faces, soot frosts the glass; then gold
//                   runs along every crack and the glass heals (kintsugi)
//   hangfire()      a fuse spits its way along the edges and slips inside; silence; one dull pop, the glass goes
//                   dark and cold, warmth creeping back from the heart
//   misfire()       the shell breaks lopsided: its stars splash on the inside of the glass and run down it as
//                   dying embers; the last one gutters out
//   The fumbles' pieces (fuse, embers, drips, cracks) are `threads`: thin camera-facing ribbons the CPU writes only
//   while a fumble plays; the embers fly, splash, cling to ceilings and drop, and slide downhill over the faces.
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
export const SHELL = { chrys: 0, peony: 1, willow: 2, ring: 3, crossette: 4, blast: 5, gerb: 6 };
/** How long each type burns (s), burst to last ember. */
export const SHELL_LIFE = [2.7, 1.9, 3.9, 2.3, 2.5, 0.5, 3.0];
const MAXS = 8;   // shells per bank (uniform arrays)

// ---------------------------------------------------------------------------------------------------
// the shells: every star is a ribbon trailing back in time along its own path
// ---------------------------------------------------------------------------------------------------
const BANK_VERT = (ns) => `${SHAPE}
  attribute vec4 aStar; attribute vec3 aSeg; attribute float aIdx;
  uniform vec4 uS[${ns}]; uniform vec4 uL[${ns}]; uniform vec4 uP[${ns}]; uniform vec4 uQ[${ns}];
  uniform vec3 uC1[${ns}]; uniform vec3 uC2[${ns}];
  uniform vec3 uDown; uniform vec3 uCamL; uniform float uW; uniform float uNStar; uniform float uIn[20]; uniform float uClip; uniform float uTime;
  varying float vS; varying float vSide; varying vec3 vCol; varying float vA; varying float vIdx; varying float vGlit; varying float vEarly;
  vec3 qrot(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
  vec3 fibd(float i, float n){ float y = 1.0 - 2.0 * (i + 0.5) / n; float r = sqrt(max(0.0, 1.0 - y * y)); float a = i * 2.399963; return vec3(cos(a) * r, y, sin(a) * r); }
  float hv(float x){ return fract(sin(x * 91.7 + 13.1) * 43758.5453); }
  // drag k, gravity g: out fast, slowing, then sagging toward the floor at terminal speed
  vec3 fly(vec3 d, float v, float k, float g, float t){ float e = 1.0 - exp(-k * t); return d * v * e + uDown * g * (t / k - e / (k * k)); }
  // the comet's climb: launch to burst, slowing as it rises
  vec3 climb(vec3 L, vec3 C, float u){ return mix(L, C, 1.0 - (1.0 - u) * (1.0 - u)); }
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
      // rising: a comet, from the launch point up to the burst. Not a bar of light: a pin-point head, hot and
      // flickering, and behind it a thin tail of its own burning composition that cools from gold to ember red,
      // hangs back, sags and crackles as it goes; a few sparks shed from the head fall away and wink out.
      float rise = uL[si].w;
      vec3 L = uL[si].xyz;
      float u = 1.0 + age / rise;
      float span = length(C - L);
      vec3 jit = normalize(cross(C - L + vec3(1e-4), vec3(0.31, 0.83, 0.47)));
      float fl = 0.72 + 0.28 * sin(uTime * 61.0 + P.w * 7.0) * sin(uTime * 37.0 + P.w);
      if (aIdx < 0.5 && age > -rise) {
        float TL = 0.13;                                       // the tail, in seconds of flight
        float tb = s * TL, tb2 = tb + 0.012;
        float us = max(0.0, u - tb / rise), us2 = max(0.0, u - tb2 / rise);
        // the tail hangs where the comet was and sags under gravity; its far end breaks up
        float br = hv(floor(s * 9.0) + floor(uTime * 24.0) * 3.7 + P.w) - 0.5;
        pos = climb(L, C, us) + uDown * span * 2.4 * tb * tb + jit * span * 0.02 * s * s * br;
        pos2 = climb(L, C, us2) + uDown * span * 2.4 * tb2 * tb2;
        float born = smoothstep(0.0, 0.05, u * rise - tb);   // no tail behind the launch point
        a = pow(1.0 - s, 2.4) * born * min(1.0, u * 6.0) * mix(1.0, fl, 1.0 - s) * 0.5;
        col = mix(vec3(1.0, 0.88, 0.62), vec3(1.0, 0.46, 0.14), smoothstep(0.0, 0.55, s));
        col = mix(col, vec3(0.55, 0.09, 0.03), smoothstep(0.55, 1.0, s));
        w = mix(0.07, 0.3, pow(1.0 - s, 1.6));
        glit = 0.75 * smoothstep(0.2, 0.55, s);
        early = 0.14 * (1.0 - s);
      } else if (aIdx < 13.0 && age > -rise) {
        // sparks shed from the head: each falls back from where the comet was and winks out
        float T = 0.2;
        float ph = age + aIdx * 0.0731 + aStar.w * T;
        float tt = mod(ph, T), cyc = floor(ph / T);
        float ub = u - tt / rise;
        float on = step(0.4, hv(aIdx * 3.1 + cyc * 7.7 + P.w));
        if (ub > 0.04 && on > 0.5) {
          vec3 b = climb(L, C, ub);
          vec3 d = normalize(aStar.xyz + (C - L) / max(span, 1e-4) * -0.6);
          float tq = max(0.0, tt - s * 0.04), tq2 = max(0.0, tq - 0.012);
          pos = b + fly(d, 0.55, 4.0, 2.2, tq) * span * 0.4;
          pos2 = b + fly(d, 0.55, 4.0, 2.2, tq2) * span * 0.4;
          a = pow(1.0 - tt / T, 1.5) * pow(1.0 - s, 1.5) * 0.42 * smoothstep(0.0, 0.02, tt - s * 0.04);
          col = mix(vec3(1.0, 0.84, 0.55), vec3(1.0, 0.42, 0.12), tt / T);
          w = 0.12; early = 0.0;
        }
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
      } else if (ty == 5) {     // blast: a shell breaking too early, too low: its stars slam straight into the glass
        k = 4.0; g = 0.2; trail = 0.07; sp = 1.5 + 0.5 * aStar.w;
        t = max(0.0, age - s * trail); t2 = max(0.0, t - 0.02);
        pos = fly(d, sp, k, g, t); pos2 = fly(d, sp, k, g, t2);
        col = mix(white, mix(uC1[si], ember, smoothstep(0.05, 0.3, age)), smoothstep(0.0, 0.06, age));
        w = 1.1;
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
      a *= (1.0 - smoothstep(0.62, 1.0, f)) * (0.03 + 0.97 * smoothstep(0.03, 0.2, age));
      early = ty == 6 ? 1.0 : smoothstep(0.12, 0.4, age);
      a *= pow(1.0 - s, 1.4);
      // every trail runs back to the heart: there, 72 of them overlap into a white disc. Thin them near the centre.
      if (ty != 6) a *= mix(0.12, 1.0, smoothstep(0.04, 0.32, length(pos)));
      w *= mix(1.0, 2.1, exp(-s * 9.0)) * (0.45 + 0.55 * smoothstep(0.04, 0.3, age));   // no white disc at the break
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
      a *= mix(1.0, age < 0.0 ? 0.2 : 0.32, 1.0 - smoothstep(uIn[fe] * 0.4, uIn[fe] * 0.75, rc));
    }
    // a ribbon facing the eye
    vec3 tng = pos - pos2;
    vec3 view = normalize(uCamL - pos);
    vec3 side = cross(tng, view);
    if (dot(side, side) < 1e-12) side = cross(vec3(0.0, 1.0, 0.0), view);
    side = normalize(side);
    // an unlit point keeps its place and loses its width (zero-area triangles cost nothing). Never throw it off to a
    // far clip-space point: a triangle joining a lit vertex to one out there smears into a bright bar across the die.
    vec3 p = pos + side * aSeg.y * uW * w * step(0.003, a);
    vS = s; vSide = aSeg.y; vCol = col; vA = a; vIdx = aIdx; vGlit = glit; vEarly = early;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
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
    vec3 c = vCol + vec3(1.0, 0.95, 0.85) * exp(-vS * 10.0) * across * 0.3;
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
      s.lk = sp.light ?? 1;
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
      if (s.type === SHELL.blast) return s.lk * (2.4 * Math.exp(-a * 9) + 0.25 * Math.exp(-a * 3));
      const k = s.type === SHELL.gerb ? 0.35 : 1;
      return k * (1.0 * Math.exp(-a * 7) + 0.28 * Math.exp(-a * 0.9) * (1 - a / s.life));
    },
  };
  return bank;
}

// ---------------------------------------------------------------------------------------------------
// threads: thin camera-facing ribbons the CPU writes while a fumble plays (the fuse, embers, drips, cracks)
// ---------------------------------------------------------------------------------------------------
const THREAD_VERT = `attribute vec3 aT; attribute vec4 aCol; attribute float aWd; attribute float aSd; uniform vec3 uCamL;
  varying vec4 vCol; varying float vSide;
  void main(){
    vec3 view = normalize(uCamL - position);
    vec3 side = cross(aT, view);
    if (dot(side, side) < 1e-14) side = cross(vec3(0.0, 1.0, 0.0), view);
    side = normalize(side);
    vCol = aCol; vSide = aSd;
    float w = aCol.a > 0.003 ? aWd : 0.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position + side * w * aSd, 1.0);
  }`;
const THREAD_FRAG = `uniform float uPass; varying vec4 vCol; varying float vSide;
  void main(){ float a = vCol.a * exp(-vSide * vSide * 2.5); if (a < 0.004) discard; gl_FragColor = vec4(vCol.rgb * uPass, a); }`;

function threads(lines, seg) {
  const per = (seg + 1) * 2, nv = lines * per;
  const P = new Float32Array(nv * 3), T = new Float32Array(nv * 3), Cl = new Float32Array(nv * 4), Wd = new Float32Array(nv), Sd = new Float32Array(nv);
  const idx = [];
  for (let l = 0; l < lines; l++) {
    const b = l * per;
    for (let k = 0; k <= seg; k++) { Sd[b + k * 2] = -1; Sd[b + k * 2 + 1] = 1; }
    for (let k = 0; k < seg; k++) { const i0 = b + k * 2; idx.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2); }
  }
  const geo = new THREE.BufferGeometry();
  const dyn = (a, n) => new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', dyn(P, 3)); geo.setAttribute('aT', dyn(T, 3)); geo.setAttribute('aCol', dyn(Cl, 4)); geo.setAttribute('aWd', dyn(Wd, 1));
  geo.setAttribute('aSd', new THREE.BufferAttribute(Sd, 1));
  geo.setIndex(idx);
  const U = { uCamL: { value: new THREE.Vector3() }, uPass: { value: 1 } };
  const mat = lightBlend(shaderMaterial({ uniforms: U, vertexShader: THREAD_VERT, fragmentShader: THREAD_FRAG, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
  const mesh = bloom(new THREE.Mesh(geo, mat));
  mesh.frustumCulled = false; mesh.renderOrder = 18; mesh.name = 'threads'; mesh.visible = false;
  mesh.onBeforeRender = () => { U.uPass.value = inBloom() ? 0.4 : 1; };
  let li = 0, used = 0;
  const o = { p: new THREE.Vector3(), c: new THREE.Color(), a: 0, w: 0 };
  return {
    mesh, U,
    begin() { li = 0; },
    /** One thread of n points (≤ seg + 1): fill(k, o) sets o.p (die-local), o.c, o.a, o.w (half-width, units). */
    line(n, fill) {
      if (li >= lines) return;
      const b = li * per; n = Math.min(n, seg + 1);
      for (let k = 0; k <= seg; k++) {
        if (k < n) { o.a = 0; fill(k, o); } else o.a = 0;
        for (let sd = 0; sd < 2; sd++) {
          const v = b + k * 2 + sd;
          P[v * 3] = o.p.x; P[v * 3 + 1] = o.p.y; P[v * 3 + 2] = o.p.z;
          Cl[v * 4] = o.c.r; Cl[v * 4 + 1] = o.c.g; Cl[v * 4 + 2] = o.c.b; Cl[v * 4 + 3] = o.a; Wd[v] = o.w;
        }
      }
      for (let k = 0; k <= seg; k++) {
        const k0 = b + Math.max(0, Math.min(k, n - 1) - 1) * 2, k1 = b + Math.min(n - 1, k + 1) * 2;
        const tx = P[k0 * 3] - P[k1 * 3], ty = P[k0 * 3 + 1] - P[k1 * 3 + 1], tz = P[k0 * 3 + 2] - P[k1 * 3 + 2];
        for (let sd = 0; sd < 2; sd++) { const v = b + k * 2 + sd; T[v * 3] = tx; T[v * 3 + 1] = ty; T[v * 3 + 2] = tz; }
      }
      li++;
    },
    end() {
      for (let l = li; l < used; l++) for (let v = l * per; v < (l + 1) * per; v++) Cl[v * 4 + 3] = 0;
      used = li; mesh.visible = li > 0;
      for (const a of ['position', 'aT', 'aCol', 'aWd']) geo.attributes[a].needsUpdate = true;
    },
  };
}

/** Piecewise-linear envelope: pts = [[t, v], …] (t ascending). */
function env(x, pts) {
  if (!pts) return 0;
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [t0, v0] = pts[i - 1], [t1, v1] = pts[i]; return v0 + (v1 - v0) * (x - t0) / Math.max(1e-6, t1 - t0); }
  return pts[pts.length - 1][1];
}
/** An ember's colour as it cools (h: 1 white-hot … 0 out). */
const HEAT = [[0, 0.22, 0.03, 0.01], [0.3, 0.72, 0.12, 0.03], [0.6, 1.0, 0.42, 0.11], [0.85, 1.0, 0.72, 0.38], [1, 1.0, 0.93, 0.76]];
function heatColor(h, out) {
  h = Math.min(1, Math.max(0, h));
  for (let i = 1; i < HEAT.length; i++) if (h <= HEAT[i][0]) {
    const a = HEAT[i - 1], b = HEAT[i], f = (h - a[0]) / (b[0] - a[0]);
    return out.setRGB(a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f);
  }
  return out.setRGB(1, 0.93, 0.76);
}

// ---------------------------------------------------------------------------------------------------
// the glass
// ---------------------------------------------------------------------------------------------------
const NL = 5;   // lights: four shells inside + one from outside

// The depth: midnight blue going violet at the heart, an indigo veil turning slowly, pinprick stars, and the smoke
// of spent shells drifting up (world up), glowing wherever a burst lights it.
const FW_VOLUME = `uniform vec4 uLt[${NL}]; uniform vec3 uLc[${NL}]; uniform vec4 uSm[4]; uniform float uMurk; uniform float uFlood; uniform vec3 uGold;
  uniform float uSootV; uniform vec2 uCold;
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
    for (int i = 0; i < ${NL}; i++) { float I = uLt[i].w; if (I < 0.002) continue; vec3 d = q - uLt[i].xyz; lit += uLc[i] * I / (0.3 + dot(d, d) * 6.0); }
    col = mix(col, vec3(0.3, 0.29, 0.36), clamp(sm * 0.55, 0.0, 0.85));
    col += lit * (0.03 + 0.45 * min(sm, 1.5));
    col = mix(col, col * 0.6 + uGold * 0.55, uFlood * 0.6) + uGold * uFlood * 0.35 * exp(-r * r * 4.0);
    // a shell gone off too early: the depth chokes on soot
    col = mix(col, vec3(0.035, 0.028, 0.024) + lit * 0.02, clamp(uSootV * (0.55 + 0.6 * wisp), 0.0, 0.9));
    // a hangfire: the glass goes dark and cold, the warmth coming back from the heart outward
    float ck = uCold.x * smoothstep(uCold.y - 0.3, uCold.y, r);
    col = mix(col, vec3(dot(col, vec3(0.3, 0.5, 0.2))) * vec3(0.5, 0.62, 0.9) * 0.3 + vec3(0.006, 0.01, 0.02), ck);
    return col;
  }`;

// The skin: the glass catching each burst (edges and corners first, a wash over the faces), the crit's gold flood,
// and the dud's smoke (premultiplied: light adds, smoke covers).
const FW_SKIN = `uniform vec4 uLt[${NL}]; uniform vec3 uLc[${NL}]; uniform float uFlood; uniform vec3 uGold; uniform float uMurk; uniform vec3 uSmoke; uniform float uPass;
  uniform vec4 uSoot; uniform vec2 uCold; uniform float uIn[20];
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
    // cold: frost-pale edges, the glass breathing out its last warmth
    float r = length(vP) / uR;
    float ck = uCold.x * smoothstep(uCold.y - 0.3, uCold.y, r);
    light += vec3(0.55, 0.68, 0.95) * ck * (0.02 + 0.22 * exp(-e * 26.0) + 0.18 * fres);
    if (uPass < 0.5) { gl_FragColor = vec4(light * 0.35, 0.0); return; }
    vec3 q = uWRot * (vP / uR);
    float wisp = fbm(q * 3.5 + vec3(0.0, -uTime * 0.5, 0.0));
    float ma = clamp(uMurk * (0.35 + 0.45 * wisp), 0.0, 0.8);
    // the numerals stay readable under soot and cold: both thin out toward each face's middle
    float spare = mix(1.0, 0.4, smoothstep(0.3, 0.8, e / max(uIn[fi], 0.05)));
    // soot frosting the inside of the glass: grainy, densest round the burst, breaking up into patches as it clears
    float sa = 0.0;
    if (uSoot.w > 0.002) {
      vec3 lp = vP / uR;
      float gr = fbm(lp * 4.5 + 3.1) * 0.8 + 0.2 * fbm(lp * 17.0);
      float dens = gr + 0.45 - length(lp - uSoot.xyz) * 0.35;
      sa = smoothstep(1.02 - uSoot.w * 0.75, 1.12 - uSoot.w * 0.7, dens + 0.25) * min(1.0, uSoot.w * 2.0) * 0.82 * spare;
    }
    float ca = ck * 0.4 * spare;
    vec3 c = uSmoke * ma + vec3(0.02, 0.014, 0.01) * sa + vec3(0.008, 0.012, 0.025) * ca;
    float keep = (1.0 - ma) * (1.0 - sa) * (1.0 - ca);
    gl_FragColor = vec4(c + light * (1.0 - 0.6 * ma) * (1.0 - 0.7 * sa), 1.0 - keep);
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
  const cold = new THREE.Vector2(0, 2);
  Object.assign(VU, { uLt: { value: Lt }, uLc: { value: Lc }, uSm: { value: Sm }, uMurk: { value: 0 }, uFlood: { value: 0 }, uGold: { value: gold }, uSootV: { value: 0 }, uCold: { value: cold } });
  g.add(vol);

  // ---------- 2) the skin: the glass catching the light ----------
  const SU = { uLt: { value: Lt }, uLc: { value: Lc }, uFlood: { value: 0 }, uGold: { value: gold }, uMurk: { value: 0 }, uSmoke: { value: C('#5f5a6e') }, uPass: { value: 1 },
    uSoot: { value: new THREE.Vector4(0, 0, 0, 0) }, uCold: { value: cold }, uIn: { value: Array.from({ length: 20 }, (_, i) => inR[i] ?? 0.3) } };
  const sk = bloom(skin(poly, geometry, FW_SKIN, SU, { scale: 1.004, order: 17 }));
  Object.assign(sk.material, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  const skTick = sk.onBeforeRender;
  sk.onBeforeRender = (...a) => { skTick(...a); SU.uPass.value = inBloom() ? 0 : 1; };
  g.add(sk);

  // ---------- 3) the shells ----------
  const bank = shellBank({ slots: 4, stars: 72, seg: 9, poly, width: 0.016 * R, inR });
  const BU = bank.U;
  // the same shell in a smaller room (a d4's insphere is a third of its radius) packs its stars tighter: dim it to match
  const gain = (o.gain ?? 1.3) * Math.min(1, Math.sqrt(inr / R / 0.79));
  BU.uGain.value = gain;
  g.add(bank.mesh);

  // ---------- 4) the halo: each burst pulses a soft light round the die ----------
  const hm = halo(poly, '#ffcf6b', { reach: 0.42, inner: 0.0, intensity: 0, order: 16 });
  const HU = hm.material.uniforms;
  g.add(hm);

  // ---------- time ----------
  const down = new THREE.Vector3(0, -1, 0), inv = new THREE.Matrix4(), camL = new THREE.Vector3();
  let last = null, nextShell = clock() + rnd(0.25, 0.9), holdTill = -1;
  let floodT = -1e9, floodDur = 0, floodK = 1, ext = { t: -1e9, k: 0, c: C('#ffffff') }, chargeT = -1e9, chargeDur = 0;
  const smoke = Array.from({ length: 4 }, () => ({ t: -1e9, p: new THREE.Vector3() }));
  let smokeNext = 0;
  const launchPoint = () => down.clone().multiplyScalar(inr * 0.82);
  const fireShell = (now, type, { quick = false, scale = 1, c = null, rise: riseS = null } = {}) => {
    let i = bank.st.findIndex((s) => now - s.burst > s.life + 0.05 && now > s.burst + 0.01);
    if (i < 0) i = bank.st.reduce((b, s, j) => (s.burst < bank.st[b].burst ? j : b), 0);
    const up = down.clone().negate();
    const side = new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)); side.addScaledVector(up, -side.dot(up));
    const hi = type === SHELL.willow ? 0.34 : rnd(0.0, 0.22);
    const centre = up.clone().multiplyScalar(hi * inr).addScaledVector(side, rnd(0, 0.18) * inr);
    const room = inr * 0.97 - centre.length();
    const radius = Math.max(0.25 * inr, room * (type === SHELL.ring ? 0.95 : type === SHELL.willow ? 0.8 : 0.9)) * scale * (isD20 ? 1 : 0.95);
    const [c1, c2] = c || palette[Math.floor(Math.random() * palette.length)];
    const rise = riseS ?? (quick ? 0.12 : rnd(0.5, 0.7));
    bank.fire(i, { type, at: now + rise, centre, launch: launchPoint(), rise, radius, c1: type === SHELL.willow ? gold : c1, c2, up });
    return i;
  };
  // ---------- 5) the fumbles' pieces: a fuse, embers that fly, splash, cling and run down the glass, cracks ----------
  const th = threads(128, 14);
  g.add(th.mesh);
  const TU = th.U;
  const planes = poly.planes;
  const MARGIN = 0.03 * R, LIFT = 0.006 * R;
  const camDir = new THREE.Vector3(0, 1, 0);
  let fum = null, fuse = null, cracks = [];
  const em = [];
  const rv = () => { const v = new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)); return v.lengthSq() > 1e-4 ? v.normalize() : v.set(0, 1, 0); };
  /** Hush the die: nothing in flight, no new shells for s seconds. */
  const quiet = (now, s) => {
    holdTill = Math.max(holdTill, now + s);
    bank.st.forEach((st, i) => { st.burst = -1e9; BU.uS.value[i].w = 1e3; });
    chargeT = -1e9; floodT = -1e9; em.length = 0; cracks = []; fuse = null;
  };
  const puff = (p, k) => { const sm = smoke[smokeNext++ % 4]; sm.t = clock(); sm.p.copy(p).divideScalar(R); sm.k = k; };
  /** The first plane a ray from p along d leaves through (outer surface + lift): { p, f }. */
  const surfaceHit = (p, d, lift) => {
    let tb = 1e9, f = 0;
    planes.forEach((q, i) => { const dn = q.n.dot(d); if (dn > 1e-4) { const t = (q.d + lift - q.n.dot(p)) / dn; if (t < tb) { tb = t; f = i; } } });
    return { p: p.clone().addScaledVector(d, tb), f };
  };
  /** Which plane (other than `skip`) p is furthest outside of, offset by `off` (+ out, - in): [index, by]. */
  const outside = (p, skip, off) => {
    let j = -1, o = 0;
    for (let i = 0; i < planes.length; i++) { if (i === skip) continue; const x = planes[i].n.dot(p) - (planes[i].d + off); if (x > o) { o = x; j = i; } }
    return [j, o];
  };
  /** A hairline crack walking over the faces (folding over edges), maybe branching. */
  const crackWalk = (p, f, d, steps, h, delay, dist0, branches) => {
    const pts = [p.clone()], dists = [dist0];
    let D = dist0;
    for (let i = 0; i < steps && pts.length < 15; i++) {
      let n = planes[f].n;
      // glass cracks run nearly straight, with the odd sharp kink
      d.applyAxisAngle(n, Math.random() < 0.22 ? rnd(-0.6, 0.6) : rnd(-0.1, 0.1)).addScaledVector(n, -n.dot(d)).normalize();
      const hh = h * rnd(0.6, 1.3) * (1 - 0.4 * i / steps);
      p.addScaledVector(d, hh); D += hh;
      const [j, o] = outside(p, f, LIFT);
      if (j >= 0) {
        p.addScaledVector(planes[j].n, -o); f = j; n = planes[j].n;
        d.addScaledVector(n, -n.dot(d)); if (d.lengthSq() < 1e-6) break; d.normalize();
      }
      const pl = planes[f]; p.addScaledVector(pl.n, pl.d + LIFT - pl.n.dot(p));
      pts.push(p.clone()); dists.push(D);
      if (branches > 0 && i > 0 && Math.random() < 0.22) {
        branches--;
        crackWalk(p.clone(), f, d.clone().applyAxisAngle(pl.n, rnd(0.45, 0.9) * (Math.random() < 0.5 ? -1 : 1)), Math.floor((steps - i) * 0.6), h * 0.75, delay, D, 0);
      }
    }
    if (pts.length > 1) cracks.push({ pts, dists, delay, w: dist0 > 0 ? 0.7 : 1 });
  };
  /** Where the fuse burns at fumble time fa: { p, k (heat), inside }. */
  const fuseHead = (fa) => {
    if (!fuse) return null;
    const u = (fa - fuse.t0) / fuse.dur;
    if (u < 0) return null;
    if (u <= 1) {
      // it burns unevenly: hurrying, catching, hurrying
      const s = Math.min(1, u + 0.03 * Math.sin(u * 23)) * fuse.total;
      let i = 1; while (i < fuse.cum.length - 1 && fuse.cum[i] < s) i++;
      const f = (s - fuse.cum[i - 1]) / Math.max(1e-6, fuse.cum[i] - fuse.cum[i - 1]);
      return { p: fuse.pts[i - 1].clone().lerp(fuse.pts[i], Math.min(1, Math.max(0, f))), k: 1, s, inside: false };
    }
    const v = (fa - fuse.t0 - fuse.dur) / fuse.inT;   // slipping in through the corner, then a red breath waiting
    if (fa > fum.popT) return null;
    const last = fuse.pts[fuse.pts.length - 1];
    if (v < 1) return { p: last.clone().lerp(fuse.inside, v * v), k: 1 - 0.6 * v, s: fuse.total, inside: true };
    return { p: fuse.inside.clone(), k: 0.4 + 0.2 * Math.sin((fa - fuse.t0 - fuse.dur - fuse.inT) * 6 - 1.57), s: fuse.total, inside: true };
  };
  /** An ember: flies (drag, gravity), and if it collides: splashes on the glass, clings, runs down it. */
  const spawn = (e) => {
    const x = Object.assign({ mode: 'fly', g: 1.5 * R, drag: 2, life: 1, heat: 1, w: 0.01 * R, trail: 0.08, slideTrail: 0.5, collide: false, spatter: false,
      face: -1, spd: 0, sw: 0, ph: rnd(0, 6.3), wob: rnd(5, 9), hit: -1e9, born: clock(), hist: [] }, e);
    x.vmax = rnd(0.45, 0.75) * R;
    em.push(x);
    return x;
  };
  const dirTmp = new THREE.Vector3();
  const stepEmber = (e, now, dt) => {
    if (e.mode === 'fly') {
      e.v.addScaledVector(down, e.g * dt).multiplyScalar(Math.exp(-e.drag * dt));
      e.p.addScaledVector(e.v, dt);
      if (!e.collide) return;
      const [j, o] = outside(e.p, -1, -MARGIN);
      if (j < 0) return;
      e.p.addScaledVector(planes[j].n, -o);
      e.face = j; e.hit = now; e.v.set(0, 0, 0); e.spd = 0;
      const c = planes[j].n.dot(down);
      if (c < -0.5) { e.mode = 'cling'; e.till = now + rnd(0.2, 0.7); } else e.mode = 'slide';
      if (e.spatter) {
        const n = planes[j].n;
        for (let i = 0; i < 2; i++) {
          const t = rv(); t.addScaledVector(n, -n.dot(t)).normalize();
          spawn({ p: e.p.clone(), v: t.multiplyScalar(rnd(0.7, 1.3) * R).addScaledVector(n, -0.15 * R), g: 0.6 * R, drag: 7, life: rnd(0.15, 0.3), heat: 0.95, w: 0.4 * e.w, trail: 0.05 });
        }
      }
    } else if (e.mode === 'cling') {
      // on a ceiling: it hangs, swells, and drops through the glass's depth
      if (now > e.till) { e.mode = 'fly'; e.v.set(0, 0, 0); e.drag = 0.6; e.g = 2.4 * R; e.spatter = false; }
    } else if (e.mode === 'slide') {
      const n = planes[e.face].n;
      dirTmp.copy(down).addScaledVector(n, -n.dot(down));
      const L = dirTmp.length();
      if (L < 0.12) { e.mode = 'rest'; return; }
      dirTmp.divideScalar(L);
      const creep = Math.max(0.12, 0.55 + 0.45 * Math.sin(now * e.wob + e.ph));   // it creeps, catches, runs
      e.spd = Math.min(e.spd + 1.2 * R * L * dt, e.vmax * L);
      e.p.addScaledVector(dirTmp, e.spd * creep * dt);
      const [j, o] = outside(e.p, e.face, -MARGIN);
      if (j >= 0) {
        e.p.addScaledVector(planes[j].n, -o);
        if (planes[j].n.dot(down) > -0.45 && ++e.sw < 6) e.face = j; else e.mode = 'rest';
      }
      const pl = planes[e.face]; e.p.addScaledVector(pl.n, pl.d - MARGIN - pl.n.dot(e.p));
    }
  };
  const sample = (hist, t, out) => {
    const n = hist.length;
    if (t >= hist[n - 1][0]) return out.set(hist[n - 1][1], hist[n - 1][2], hist[n - 1][3]);
    for (let i = n - 1; i > 0; i--) if (hist[i - 1][0] <= t) {
      const a = hist[i - 1], b = hist[i], f = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
      return out.set(a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f);
    }
    return out.set(hist[0][1], hist[0][2], hist[0][3]);
  };
  const tint = new THREE.Color(), silver = C('#d6e0ff'), seam = C('#ffcf6b'), hotW = C('#fff3d6');
  const EN = 13;
  /** A soft round point of light (a ribbon has no length when its point stands still): a short line across the
   * view, its ends fading out. */
  const dotA = new THREE.Vector3(), dotT = new THREE.Vector3();
  const dot = (p, c, a, w) => {
    if (a < 0.004) return;
    dotT.copy(camL).sub(p).cross(dotA.set(0.31, 0.83, 0.47)).normalize();
    th.line(5, (k, o) => { o.p.copy(p).addScaledVector(dotT, DOT_X[k] * w); o.c.copy(c); o.a = k % 4 ? a * DOT_A[k] : 0.0035; o.w = w * DOT_W[k]; });
  };
  const DOT_X = [-1, -0.5, 0, 0.5, 1], DOT_A = [0, 0.5, 1, 0.5, 0], DOT_W = [0.3, 0.87, 1, 0.87, 0.3];
  const flt = { p: new THREE.Vector3(), c: new THREE.Color() };
  /** Advance and draw the fumble's pieces; feeds the glass a light where the embers glow. */
  const drawFumble = (now, dt, fa, lt) => {
    th.begin();
    // the fuse: a burnt trace behind a spitting head
    const h = fuseHead(fa);
    if (h && !h.inside) {
      th.line(14, (k, o) => {
        const s = h.s - k * 0.04 * R;
        let i = 1; while (i < fuse.cum.length - 1 && fuse.cum[i] < s) i++;
        const f = (s - fuse.cum[i - 1]) / Math.max(1e-6, fuse.cum[i] - fuse.cum[i - 1]);
        o.p.copy(fuse.pts[i - 1]).lerp(fuse.pts[i], Math.min(1, Math.max(0, f)));
        heatColor(0.9 - k / 13 * 0.75, o.c);
        o.a = s < 0 ? 0 : 0.85 * Math.pow(1 - k / 13, 1.6);
        o.w = (0.014 - 0.007 * k / 13) * R;
      });
      if (dt > 0) {
        fuse.spray += dt * 55;
        const outw = h.p.clone().normalize();
        while (fuse.spray >= 1) {
          fuse.spray -= 1;
          spawn({ p: h.p.clone(), v: outw.clone().multiplyScalar(0.7).add(rv()).normalize().multiplyScalar(rnd(0.6, 1.5) * R), g: 2.5 * R, drag: 2.5, life: rnd(0.1, 0.28), heat: rnd(0.8, 1), w: 0.011 * R, trail: 0.07 });
        }
      }
    }
    if (h) {
      const fl = 0.75 + 0.25 * Math.sin(now * 53) * Math.sin(now * 31);
      dot(h.p, heatColor(h.inside ? 0.35 + 0.5 * h.k : 1, tint), (h.inside ? Math.min(1, 1.6 * h.k) : 1) * fl, (h.inside ? 0.035 : 0.04) * R);
      // its glow in the air (or in the glass, waiting)
      dot(h.p, heatColor(h.inside ? 0.45 : 0.8, tint), (h.inside ? 0.3 * h.k : 0.2) * fl, (h.inside ? 0.12 : 0.14) * R);
    }
    // embers
    let lw = 0; lt.p.set(0, 0, 0);
    for (let i = em.length - 1; i >= 0; i--) {
      const e = em[i];
      const age = now - e.born;
      if (age > e.life + 0.3) { em.splice(i, 1); continue; }
      if (dt > 0) {
        const sub = Math.ceil(dt / 0.02);
        for (let s = 0; s < sub; s++) stepEmber(e, now, dt / sub);
        e.hist.push([now, e.p.x, e.p.y, e.p.z]);
        while (e.hist.length > 2 && e.hist[1][0] < now - 1.7) e.hist.shift();
      }
      if (!e.hist.length) e.hist.push([now, e.p.x, e.p.y, e.p.z]);
      let heat = e.heat * Math.max(0, 1 - Math.pow(Math.min(1, age / e.life), 1.8));
      // the last one hangs on, then gutters: two flickers before it goes
      if (e.last) {
        const gu = age - (e.life - 0.6);
        heat = gu < 0 ? Math.max(heat, 0.7) : 0.7 * Math.max(0, 1 - gu / 0.6) * (gu < 0.15 ? 1 : gu < 0.25 ? 0.2 : gu < 0.38 ? 1 : 0.15);
        // …and leaves a breath of smoke in the glass where it died
        if (gu > 0.45 && !e.puffed) { e.puffed = true; puff(e.p, 0.5); }
      }
      if (heat <= 0.01) continue;
      const splash = Math.max(0, 1 - (now - e.hit) / 0.14);
      const tr = e.mode === 'fly' && e.hit < 0 ? e.trail : e.mode === 'fly' ? e.trail * 1.5 : e.slideTrail;
      const fl = 0.8 + 0.2 * Math.sin(now * 41 + e.ph) * Math.sin(now * 23 + e.ph * 2);
      // a drip's trace starts where it struck (never a streak back through the glass to the burst)
      const t0 = Math.max(e.hist[0][0], e.mode !== 'fly' && e.hit > 0 ? e.hit : -1e9);
      th.line(EN, (k, o) => {
        const tk = now - (k / (EN - 1)) * tr;
        sample(e.hist, tk, o.p);
        const f = k / (EN - 1);
        heatColor(heat * (1 - 0.6 * f), o.c);
        if (e.tint && heat > 0.7) o.c.lerp(tint.copy(e.tint), (heat - 0.7) * 1.5 * (1 - f));
        if (splash > 0 && k === 0) o.c.lerp(hotW, splash);
        o.a = tk < t0 - 1e-4 ? 0 : Math.min(1, (0.25 + 0.75 * Math.min(1, heat * 1.6)) * Math.pow(1 - f, 1.4) * fl * (1 + splash));
        o.w = e.w * (1 - 0.65 * f) * (1 + 1.6 * splash * (1 - f));
      });
      // the bead itself, round even when it stands still
      if (e.w > 0.015 * R) dot(e.p, heatColor(heat * 0.9, tint), Math.min(1, (0.3 + 0.6 * heat) * fl * (1 + 0.5 * splash)), e.w * (1 + 0.8 * splash));
      lt.p.addScaledVector(e.p, heat); lw += heat;
    }
    // cracks: they race out, glint, then a seam of gold runs along each and the glass knits shut
    if (cracks.length && fum) {
      const grow = (fa - fum.crackT) * 7 * R, heal = (fa - fum.healT) * 1.3 * R;
      cracks.forEach((c, ci) => {
        const n = c.pts.length;
        th.line(n, (k, o) => {
          o.p.copy(c.pts[k]);
          const d = c.dists[k], ahead = grow - c.delay * 7 * R - d;
          if (ahead < 0) { o.a = 0; o.w = 0; o.c.copy(silver); return; }
          const tip = Math.exp(-ahead / (0.05 * R));
          const glint = 0.55 + 0.45 * Math.sin(now * 2.3 + d * 9 / R + ci * 1.7);
          const hs = (heal - d) / (1.3 * R);   // seconds since the gold reached this point
          o.c.copy(silver).lerp(hotW, tip);
          o.a = (0.16 + 0.2 * glint * glint + 0.5 * tip) * (1 - 0.35 * Math.min(1, d / R));
          o.w = 0.0065 * R * c.w * (1 + tip) * (1 - 0.3 * Math.min(1, d / R));
          if (hs > 0) {
            const gk = Math.exp(-hs * 3.2);
            o.c.copy(seam).lerp(hotW, Math.max(0, 1 - hs * 12) * 0.6);
            o.a = Math.min(1, 1.1 * gk + 0.15 * (hs < 0.06 ? 1 : 0));
            o.w *= 1 + 0.9 * gk;
          }
        });
      });
    }
    th.end();
    return lw > 0.01 ? (lt.p.divideScalar(lw * R), Math.min(0.45, lw * 0.025)) : 0;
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
    /** Fire one shell now (type: a SHELL, default random; rise s). For previews and tests. */
    shell(type = PICK[Math.floor(Math.random() * PICK.length)], rise = null) { holdTill = clock() + (rise ?? 0.6) + 0.2; return fireShell(clock(), type, { rise }); },

    // ---- the fumbles. Each returns { exit } (a die-local point where smoke leaves the glass) and { end } (s) ----

    /** Hangfire: a quickmatch fuse burns down the die's edges and slips inside… silence… one dim pop, and the glass
     * goes dark and cold, warmth creeping back from the heart. */
    hangfire() {
      const now = clock();
      quiet(now, 5);
      // the fuse: from the corner nearest the eye, along the edges that read longest from the camera
      const eye = camDir.clone();
      let at = 0;
      poly.verts.forEach((v, i) => { if (v.dot(eye) > poly.verts[at].dot(eye)) at = i; });
      const path = [at], seen = new Set([at]);
      let run = 0;
      const flat = (a, b) => { const d = poly.verts[b].clone().sub(poly.verts[a]); return d.addScaledVector(eye, -d.dot(eye)).length(); };
      while (run < 1.9 * R && path.length < 5) {
        let best = -1, bs = -1e9;
        for (const [i, j] of poly.edges) {
          const nb = i === at ? j : j === at ? i : -1;
          if (nb < 0 || seen.has(nb) || poly.verts[nb].dot(eye) < -0.05 * R) continue;   // stay on the half the camera sees
          const sc = flat(at, nb) / R + 0.25 * (poly.verts[at].dot(eye) - poly.verts[nb].dot(eye)) / R + rnd(0, 0.15);
          if (sc > bs) { bs = sc; best = nb; }
        }
        if (best < 0) break;
        run += flat(at, best); at = best; path.push(at); seen.add(at);
      }
      const pts = path.map((i) => poly.verts[i].clone().multiplyScalar(1.012));
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
      const last = pts[pts.length - 1];
      const inside = last.clone().multiplyScalar(0.42);
      fuse = { pts, cum, total: cum[cum.length - 1], t0: 0.12, dur: 1.15, inT: 0.25, inside, spray: 0 };
      fum = {
        t: now, end: 4.3, popT: 2.2,
        cold: [[2.22, 0], [2.42, 1], [3.05, 1], [3.95, 0]], coldR: [[3.05, -0.4], [3.95, 1.4]],
        murk: [[2.2, 0], [2.4, 0.4], [3.1, 0.3], [4.2, 0]],
        lights: [
          // the fuse lights the glass as it burns past, then a dull red breath inside, then the pop
          (fa, out) => { const h = fuseHead(fa); if (!h) return 0; out.p.copy(h.p).divideScalar(R); out.c.set('#ff9a4a'); return h.inside ? 0.5 * h.k : 0.55 * (0.8 + 0.2 * Math.sin(fa * 50)); },
          (fa, out) => { out.p.copy(inside).divideScalar(R); out.c.set('#ff7a36'); return env(fa, [[2.2, 0], [2.23, 1.7], [2.38, 0.35], [2.8, 0]]); },
        ],
        at: [[2.2, () => {
          puff(inside, 0.9);
          for (let i = 0; i < 6; i++) spawn({ p: inside.clone(), v: rv().multiplyScalar(rnd(0.25, 0.5) * R), g: 0.7 * R, drag: 3, life: rnd(0.35, 0.6), heat: 0.55, w: 0.014 * R, trail: 0.09 });
        }]],
      };
      return { exit: pts[0].clone(), end: fum.end };
    },

    /** Early break: the shell bursts too soon, too low. Its stars hit the glass: hairline cracks race across the
     * faces, soot frosts the inside. Then a thread of gold runs along every crack and the glass heals. */
    earlyBreak() {
      const now = clock();
      quiet(now, 5);
      const up = down.clone().negate();
      const lp = launchPoint(), c0 = lp.clone().lerp(up.clone().multiplyScalar(0.05 * inr), 0.55);
      const T0 = 0.34;
      bank.fire(0, { type: SHELL.blast, at: now + T0, centre: c0, launch: lp, rise: T0, radius: inr * 0.8, c1: C('#ffb35a'), c2: C('#ffcf6b') });
      // two impacts, on the side the camera sees
      const impacts = [0, 1].map((i) => {
        const d = camDir.clone().multiplyScalar(i ? 0.55 : 0.85).add(rv().multiplyScalar(i ? 0.75 : 0.45)).normalize();
        return surfaceHit(c0, d, LIFT);
      });
      cracks = [];
      impacts.forEach(({ p, f }, ii) => {
        const n = planes[f].n, nC = ii ? 5 : 7;
        const t0 = new THREE.Vector3(0.3, 0.8, 0.5).cross(n).normalize();
        for (let i = 0; i < nC; i++) {
          const d = t0.clone().applyAxisAngle(n, (i / nC) * Math.PI * 2 + rnd(-0.3, 0.3));
          crackWalk(p.clone(), f, d, Math.floor(rnd(7, 14)), 0.075 * R, ii * 0.12, 0, 2);
        }
      });
      fum = {
        t: now, end: 3.7, crackT: T0 + 0.03, healT: 1.75,
        soot: [[T0, 0], [T0 + 0.12, 0.9], [1.75, 0.85], [2.9, 0]], sootAt: c0.clone().divideScalar(R),
        sootV: [[T0, 0], [T0 + 0.1, 0.65], [1.6, 0.5], [2.7, 0]],
        murk: [[T0, 0], [T0 + 0.15, 0.55], [1.6, 0.45], [2.8, 0]],
        flood: [[1.75, 0], [2.0, 0.22], [2.7, 0.12], [3.4, 0]],
        lights: [
          (fa, out) => { out.p.copy(impacts[0].p).divideScalar(R); out.c.set('#ffc861'); return env(fa, [[1.7, 0], [1.9, 0.7], [2.6, 0.3], [3.2, 0]]); },
        ],
        at: [[T0, () => {
          puff(c0, 1);
          // the stars that hit hardest stick a moment where they struck, and die
          impacts.forEach(({ p }) => { for (let i = 0; i < 5; i++) spawn({ p: c0.clone(), v: p.clone().sub(c0).normalize().add(rv().multiplyScalar(0.35)).normalize().multiplyScalar(rnd(3, 4) * R), g: 0.3 * R, drag: 1.5, life: rnd(0.45, 0.8), heat: 1, w: 0.02 * R, trail: 0.06, collide: true, spatter: true }); });
        }]],
      };
      return { exit: impacts[0].p.clone(), end: fum.end };
    },

    /** Misfire: the shell breaks lopsided. Every star blows out one side, splashes against the inside of the glass,
     * clings and runs down it as dying embers, the last one guttering out at the bottom. */
    misfire() {
      const now = clock();
      quiet(now, 5);
      const up = down.clone().negate();
      const lp = launchPoint();
      // a side the camera sees well
      const S = rv(); S.addScaledVector(down, -S.dot(down)).addScaledVector(camDir, -0.5 * S.dot(camDir)).normalize();
      const c0 = up.clone().multiplyScalar(0.12 * inr).addScaledVector(S, -0.12 * inr);
      const T0 = 0.6;
      bank.fire(0, { type: SHELL.blast, at: now + T0, centre: c0, launch: lp, rise: T0, radius: inr * 0.22, c1: C('#ffcf6b'), c2: C('#ffcf6b'), light: 0.35 });
      fum = {
        t: now, end: 4.0,
        murk: [[T0, 0], [T0 + 0.2, 0.3], [2.2, 0.22], [3.6, 0]],
        lights: [
          (fa, out) => { out.p.copy(c0).addScaledVector(S, 0.5 * inr).divideScalar(R); out.c.set('#ffb35a'); return env(fa, [[T0, 0], [T0 + 0.03, 0.6], [T0 + 0.3, 0.15], [T0 + 0.8, 0]]); },
        ],
        at: [[T0, () => {
          puff(c0.clone().addScaledVector(S, 0.35 * inr), 0.8);
          const pal = [C('#ffcf6b'), C('#ff9a4a'), C('#fff3d6')];
          for (let i = 0; i < 20; i++) {
            // mostly out and down: onto the lower faces, whose insides look up at the camera through the glass;
            // a few up into the ceiling, where they hang and drop
            const d = S.clone().add(rv().multiplyScalar(0.7)).addScaledVector(up, i % 4 === 3 ? rnd(0.5, 0.9) : -rnd(0.3, 0.9)).normalize();
            const e = spawn({ p: c0.clone(), v: d.multiplyScalar(rnd(2.2, 3.4) * R), g: 0.9 * R, drag: 2.2, life: rnd(1.7, 2.7), heat: 1, w: rnd(0.028, 0.038) * R, trail: 0.08, slideTrail: rnd(1.0, 1.5), collide: true, spatter: i % 2 === 0, tint: pal[i % 3] });
            if (i === 0) { e.life = 3.15; e.last = true; e.w = 0.042 * R; e.slideTrail = 1.6; }
          }
        }]],
      };
      return { exit: up.clone().multiplyScalar(inr * 0.9), end: fum.end };
    },
  };
  fw.obj = g;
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
      if (s.c1) Lc[i].copy(s.c1).lerp(hotWhite, Math.max(0, 1 - a * 3) * 0.35);
      if (I > flare) { flare = I; fc.copy(Lc[i]); }
      // a fresh burst leaves smoke behind
      if (s.c1 && a >= 0 && !s.smoked && s.type !== SHELL.gerb) { s.smoked = true; const sm = smoke[smokeNext++ % 4]; sm.t = now; sm.p.copy(s.centre).divideScalar(R); sm.k = s.type === SHELL.blast ? 0.6 : 1; }
      if (a < 0) s.smoked = false;
    });
    // the fumble playing (its own lights take the shell slots 1-3, which it has emptied)
    let fa = -1;
    if (fum) { fa = now - fum.t; if (fa > fum.end) { fum = null; fuse = null; cracks = []; } }
    if (fum?.at) fum.at = fum.at.filter(([t, fn]) => (fa >= t ? (fn(), false) : true));
    if (fum || em.length) {
      const EI2 = drawFumble(now, dt, fa, flt);
      Lt[1].set(flt.p.x, flt.p.y, flt.p.z, EI2); Lc[1].set('#ff8a3a');
      if (EI2 > flare) { flare = EI2; fc.copy(Lc[1]); }
      (fum?.lights || []).forEach((fn, i) => {
        const I = fn(fa, flt);
        Lt[2 + i].set(flt.p.x, flt.p.y, flt.p.z, I); Lc[2 + i].copy(flt.c);
        if (I > flare) { flare = I; fc.copy(flt.c); }
      });
    } else if (th.mesh.visible) { th.begin(); th.end(); }
    TU.uCamL.value.copy(camL);
    camDir.copy(camL).normalize();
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
    // the crit's flood, the charge's warmth; the fumbles' murk, soot, cold and gold seams
    const fla = now - floodT;
    let flood = fla >= 0 && fla < floodDur + 1.2 ? floodK * (fla < 0.15 ? fla / 0.15 : fla < floodDur * 0.45 ? 1 : Math.max(0, 1 - (fla - floodDur * 0.45) / (floodDur * 0.55 + 1.2))) : 0;
    const ca = now - chargeT;
    if (ca >= 0 && ca < chargeDur) flood = Math.max(flood, 0.35 * Math.pow(ca / chargeDur, 1.5));
    if (fum?.flood) flood = Math.max(flood, env(fa, fum.flood));
    VU.uFlood.value = flood * 0.7; SU.uFlood.value = flood * 0.8;
    // under the flood the sparks inside step back, so the gold glass (and the 20) reads instead of a white knot
    BU.uGain.value = gain * (1 - 0.55 * Math.min(1, flood));
    const murk = fum ? env(fa, fum.murk) : 0;
    VU.uMurk.value = murk; SU.uMurk.value = murk;
    VU.uSootV.value = fum ? env(fa, fum.sootV) : 0;
    SU.uSoot.value.w = fum ? env(fa, fum.soot) : 0;
    if (fum?.sootAt) SU.uSoot.value.set(fum.sootAt.x, fum.sootAt.y, fum.sootAt.z, SU.uSoot.value.w);
    const ck = fum ? env(fa, fum.cold) : 0;
    cold.set(ck, fum?.coldR ? env(fa, fum.coldR) : -1);
    // the halo pulses with the brightest light inside, gold under the flood; it goes out in the cold
    const hI = Math.min(1.4, flare * 0.28 + EI * 0.2 + flood * 0.75) * (1 - ck);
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
