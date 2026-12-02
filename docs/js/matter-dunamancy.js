// =====================================================================================================
// FENWICK, DUNAMANCY: a die made of the Count of Time's gift (sculpt kind `dunamancy`). Violet glass with an
// aubergine depth and gold motes of time drifting in it; inside, a living brass-and-electrum watch movement floats
// level like a gimballed compass: a toothed chapter ring, a spoked centre wheel driving its train, an escape wheel
// that ticks (it snaps forward, it never drifts), a balance wheel swinging on its hairspring, a rocking pallet fork,
// amethyst jewels in the arbors and fine gold Breguet hands. A minute track of gold ticks runs inside every edge, one
// tick in twelve lit and stepping with the escapement. Now and then a face is Temporal-Shunted: it smears into
// blue-violet slices, chromatic afterimages slip off it, then it snaps back. On the d20 only, two gold timeline rails
// orbit slowly, branching and rejoining, moments of light running along them.
//
// Hooks for the set pieces (fx-dunamancy.js):
//   userData.dunaMode(mode, k)  'stop' (time freezes, the die greys), 'rewind' (gears run backward hard),
//                               'burst' (violet-gold flare, the movement spins up), 'run' (back to normal)
//   userData.dunaAge()          the die ages: patina and dust creep over it, a hairline crack opens (real geometry,
//                               lit from inside), the movement grinds to a halt, red sand trickles out and heaps up
//
// Options: { "kind": "dunamancy", "colors": [aubergine, violet, heart, gold] volume, "brass", "electrum", "hand",
//   "jewel", "blue", "violet" glitch colours, "tps": escapement ticks per second (2.5), "glitch": seconds between
//   shunts (6), "rails": d20 timeline rails (true) }
// Note: matter.js imports this module and we import matter.js back (a cycle): only touch the imports inside
// functions, never at the top level (they are not initialised yet when this module is evaluated).
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';
import { clock, shaderMaterial, glowTexture } from './sculpt.js';
import { shapeUniforms, SHAPE, HASH, volume, skin, cloud, levelFrame, halo, bloom, rnd, floorDepth } from './matter.js';

/** Is the host rendering its glow (bloom) pass right now? (Dice So Nice's flag; Dice Forge mirrors it.) */
const inBloom = () => ((globalThis.game?.dice3d?.uniforms?.globalBloom || globalThis.diceScene?.globalBloom)?.value ?? 0) > 0.5;

// ---------------------------------------------------------------------------------------------------
// geometry: watch parts, flat, lying in XZ (normal +Y), built from 2D shapes
// ---------------------------------------------------------------------------------------------------
const TAU = Math.PI * 2;
const polar = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];

/** A wheel: teeth round the rim (spur or escape-wheel club teeth), spokes cut out, a bore. Or a toothed ring. */
function gearShape({ r, teeth, depth: dRel = 0.1, kind = 'spur', spokes = 5, hub = 0.26, rim = 0.12, ring = 0, bore = 0.05, sw = 0.045 }) {
  const s = new THREE.Shape();
  const depth = dRel * r;                              // tooth depth, relative to the wheel
  const w = TAU / teeth, pts = [];
  for (let i = 0; i < teeth; i++) {
    const a0 = i * w;
    if (kind === 'escape') pts.push([r - depth, a0], [r, a0 + 0.1 * w], [r - depth * 0.3, a0 + 0.32 * w], [r - depth, a0 + 0.5 * w]);
    else pts.push([r - depth, a0], [r, a0 + 0.17 * w], [r, a0 + 0.4 * w], [r - depth, a0 + 0.57 * w]);
  }
  pts.forEach(([rr, a], i) => { const [x, y] = polar(rr, a); if (i) s.lineTo(x, y); else s.moveTo(x, y); });
  s.closePath();
  const rIn = r - depth - rim * r;
  if (ring > 0) {
    const h = new THREE.Path(); h.absarc(0, 0, ring * r, 0, TAU, true); s.holes.push(h);
  } else if (spokes > 0) {
    const rh = hub * r, half = sw * r;
    for (let i = 0; i < spokes; i++) {
      const a = (i / spokes) * TAU + 0.3, b = ((i + 1) / spokes) * TAU + 0.3;
      const da = Math.asin(Math.min(0.9, half / rIn)), db = Math.asin(Math.min(0.9, half / rh));
      if (b - a - 2 * db < 0.1) continue;
      const h = new THREE.Path();
      h.moveTo(...polar(rIn, a + da));
      h.absarc(0, 0, rIn, a + da, b - da, false);
      h.lineTo(...polar(rh, b - db));
      h.absarc(0, 0, rh, b - db, a + db, true);
      h.closePath();
      s.holes.push(h);
    }
  }
  if (bore > 0 && !(ring > 0)) { const h = new THREE.Path(); h.absarc(0, 0, bore * r, 0, TAU, true); s.holes.push(h); }
  return s;
}

/** Shape (in XY) -> flat geometry in XZ facing +Y, with a tone per vertex (0 brass, 1 electrum, 2 hand, 3 jewel). */
function flat(shape, tone, seg = 10) {
  const g = new THREE.ShapeGeometry(shape, seg);
  g.rotateX(-Math.PI / 2);
  return toned(g, tone);
}
function toned(g, tone) {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (k !== 'position') n.deleteAttribute(k);
  n.setAttribute('aTone', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count).fill(tone), 1));
  return n;
}
function merge(list) {
  const geos = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0; geos.forEach((g) => (n += g.attributes.position.count));
  const P = new Float32Array(n * 3), T = new Float32Array(n);
  let o = 0;
  geos.forEach((g) => { P.set(g.attributes.position.array, o * 3); T.set(g.attributes.aTone.array, o); o += g.attributes.position.count; });
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(P, 3));
  m.setAttribute('aTone', new THREE.BufferAttribute(T, 1));
  return m;
}
const disc = (r, tone, x = 0, z = 0, seg = 20) => toned(new THREE.CircleGeometry(r, seg).rotateX(-Math.PI / 2).translate(x, 0, z), tone);
const annulus = (r0, r1, tone, seg = 32) => toned(new THREE.RingGeometry(r0, r1, seg).rotateX(-Math.PI / 2), tone);

/** A flat gear in XZ (exported for the crit's burst of gears). */
export function gearGeometry(r, teeth, o = {}) {
  return flat(gearShape({ r, teeth, ...o }), o.tone ?? 0, o.ring ? 96 : 12);
}

/** A Breguet hand along +X: a fine shaft, an open moon ("pomme") near the tip, a needle point, a counterweight. */
function breguetHand(len, w, tone) {
  const parts = [];
  const shaft = new THREE.Shape();
  const pr = len * 0.075, pc = len * 0.74;
  shaft.moveTo(-len * 0.16, -w * 0.8); shaft.lineTo(pc - pr * 0.9, -w * 0.5); shaft.lineTo(pc - pr * 0.9, w * 0.5); shaft.lineTo(-len * 0.16, w * 0.8); shaft.closePath();
  parts.push(flat(shaft, tone, 1));
  const ring = new THREE.Shape(); ring.absarc(pc, 0, pr, 0, TAU, false);
  const hole = new THREE.Path(); hole.absarc(pc, 0, pr * 0.55, 0, TAU, true); ring.holes.push(hole);
  parts.push(flat(ring, tone, 16));
  const tip = new THREE.Shape();
  tip.moveTo(pc + pr * 0.9, -w * 0.5); tip.lineTo(len, 0); tip.lineTo(pc + pr * 0.9, w * 0.5); tip.closePath();
  parts.push(flat(tip, tone, 1));
  const cw = new THREE.Shape(); cw.absarc(-len * 0.16, 0, w * 1.9, 0, TAU, false);
  parts.push(flat(cw, tone, 12));
  parts.push(disc(w * 2.2, tone, 0, 0, 16));
  return merge(parts);
}

/** The hairspring: a flat spiral ribbon. */
function hairspring(r0, r1, turns, w, tone) {
  const P = [], N = Math.round(turns * 48);
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * turns * TAU, a1 = ((i + 1) / N) * turns * TAU;
    const ra = r0 + (r1 - r0) * (i / N), rb = r0 + (r1 - r0) * ((i + 1) / N);
    const p = (r, a) => [Math.cos(a) * r, 0, Math.sin(a) * r];
    const A0 = p(ra - w, a0), A1 = p(ra + w, a0), B0 = p(rb - w, a1), B1 = p(rb + w, a1);
    P.push(...A0, ...B0, ...A1, ...A1, ...B0, ...B1);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  return toned(g, tone);
}

/** The pallet fork (anchor): a lever with two arms ending in jewelled pallet stones, pivot at the origin, along +X. */
function palletFork(L, tone) {
  const s = new THREE.Shape();
  const w = L * 0.06;
  s.moveTo(-L * 0.55, -w); s.lineTo(L * 0.05, -w * 1.2); s.lineTo(L * 0.42, -L * 0.36); s.lineTo(L * 0.5, -L * 0.3); s.lineTo(L * 0.16, 0);
  s.lineTo(L * 0.5, L * 0.3); s.lineTo(L * 0.42, L * 0.36); s.lineTo(L * 0.05, w * 1.2); s.lineTo(-L * 0.55, w); s.closePath();
  return merge([flat(s, tone, 1), disc(L * 0.055, 3, L * 0.46, -L * 0.33, 10), disc(L * 0.055, 3, L * 0.46, L * 0.33, 10), disc(L * 0.07, 3, 0, 0, 12)]);
}

// ---------------------------------------------------------------------------------------------------
// shaders
// ---------------------------------------------------------------------------------------------------
/** Per face: the in-radius (radii), measured as the skin shader measures edge distance. */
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

// The watch parts. They float inside the glass and draw after it (no depth test), so they fade wherever the view ray
// enters the die through a numeral (the numeral stays clean), and brush-grain glints as each wheel turns.
const PART_VERT = `attribute float aTone; uniform mat4 uDieInv;
  varying vec3 vDL; varying vec3 vWN; varying vec3 vWV; varying vec2 vLoc; varying float vTone;
  void main(){
    vec4 w = modelMatrix * vec4(position, 1.0);
    vDL = (uDieInv * w).xyz; vLoc = position.xz; vTone = aTone;
    vWN = normalize(mat3(modelMatrix) * vec3(0.0, 1.0, 0.0)); vWV = normalize(cameraPosition - w.xyz);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const PART_FRAG = () => `${SHAPE}
  uniform vec3 uCamL; uniform float uIn[20]; uniform float uPass; uniform float uAlpha;
  uniform vec3 uBrass; uniform vec3 uElec; uniform vec3 uHand; uniform vec3 uJewel; uniform vec3 uHot;
  uniform float uStop; uniform float uFlare; uniform float uAge; uniform float uScale;
  varying vec3 vDL; varying vec3 vWN; varying vec3 vWV; varying vec2 vLoc; varying float vTone;
  void main(){
    // where does the view ray enter the die? fade behind that face's numeral
    vec3 dir = normalize(vDL - uCamL);
    float tE = -1e9; int fe = 0;
    for (int i = 0; i < 20; i++) { if (i >= uNP) break; float dn = dot(uPl[i].xyz, dir);
      if (dn < -1e-4) { float t = (uPl[i].w - dot(uPl[i].xyz, uCamL)) / dn; if (t > tE) { tE = t; fe = i; } } }
    vec3 hp = uCamL + dir * tE; vec3 n = uPl[fe].xyz;
    float rc = length(hp - n * uPl[fe].w) / uR;
    float calm = 1.0 - smoothstep(uIn[fe] * 0.42, uIn[fe] * 0.78, rc);
    vec3 N = normalize(vWN), V = normalize(vWV); if (dot(N, V) < 0.0) N = -N;
    float ndv = abs(dot(N, V));
    // circular graining: radial brush lines that glint as the wheel turns
    float ang = atan(vLoc.y, vLoc.x), rr = length(vLoc) / uScale;
    float grain = 0.5 + 0.5 * sin(rr * 220.0 + sin(ang * 5.0) * 1.5);
    float sheen = pow(max(0.0, dot(reflect(-V, N), normalize(vec3(-0.3, 1.0, 0.25)))), 6.0);
    float glint = pow(0.5 + 0.5 * sin(ang * 3.0 + rr * 2.0 + dot(V, vec3(3.1, 1.7, 2.3)) * 4.0), 6.0);
    int tone = int(vTone + 0.5);
    vec3 base = tone == 0 ? uBrass : tone == 1 ? uElec : tone == 2 ? uHand : uJewel;
    vec3 c = base * (0.55 + 0.35 * grain + 0.5 * sheen) + uHot * glint * (0.25 + 0.35 * grain) * (tone < 2 ? 1.0 : 0.6);
    if (tone == 3) c = uJewel * (1.1 + 0.6 * glint) + vec3(1.0) * sheen * 0.4;
    if (tone == 2) c = uHand * (0.95 + 0.4 * sheen + 0.3 * glint);
    float a = uAlpha * mix(1.0, tone == 2 ? 0.4 : 0.14, calm);
    // stopped: silver-grey; flare: violet-gold blaze; aged: tarnished dark
    float lum = dot(c, vec3(0.3, 0.55, 0.15));
    c = mix(c, vec3(lum) * vec3(0.92, 0.94, 1.04), uStop * 0.85);
    c = c * (1.0 + 0.9 * uFlare) + uHot * uFlare * 0.35;
    c = mix(c, vec3(lum) * vec3(0.42, 0.38, 0.3), uAge * 0.75);
    if (uPass < 0.5) {
      float g = (tone == 3 ? 0.7 : tone == 2 ? 0.25 : 0.0) * (1.0 - uAge) + uFlare * 0.35;
      if (g < 0.01) discard;
      gl_FragColor = vec4(c * g, a * g); return;
    }
    gl_FragColor = vec4(c, a);
  }`;

// The volume: aubergine depths, a violet veil turning slowly, a soft heart, gold motes of time.
const DUNA_VOLUME = `uniform float uTL; uniform float uStop; uniform float uFlare; uniform float uAge;
  vec3 sampleK(vec3 q, vec3 p){
    float r = length(q);
    float t = uTL * 0.05;
    float c = cos(t), s = sin(t);
    vec3 m = vec3(c * q.x - s * q.z, q.y, s * q.x + c * q.z) * 1.35;
    vec3 w = vec3(fbm(m + 1.3), fbm(m + 4.1), fbm(m + 7.7)) - 0.5;
    float neb = fbm(m * 1.7 + w * 1.8);
    float veil = smoothstep(0.42, 0.82, neb);
    vec3 col = mix(uC1 * 0.9, uC0, smoothstep(0.05, 0.95, r));
    col += uC1 * veil * 0.55;
    col += uC2 * exp(-r * r * 7.0) * 0.55;
    vec3 cp = q * 6.5 + vec3(0.0, uTL * 0.03, 0.0); vec3 ci = floor(cp); vec3 cf = fract(cp) - 0.5 - (h3(ci) - 0.5) * 0.6;
    float sp = smoothstep(0.075, 0.0, length(cf)) * step(0.84, h3(ci + 2.0).x);
    col += uC3 * sp * 2.2 * (0.55 + 0.45 * sin(uTL * 2.0 + h3(ci).y * 30.0));
    float lum = dot(col, vec3(0.3, 0.55, 0.15));
    col = mix(col, vec3(lum) * vec3(0.95, 0.97, 1.05), uStop * 0.9);
    col = col * (1.0 + 1.8 * uFlare) + uC3 * uFlare * 0.5 * exp(-r * r * 2.5);
    col = mix(col, vec3(lum) * vec3(0.5, 0.42, 0.36), uAge * 0.8);
    return col;
  }`;

// The skin: the minute track, the Temporal Shunt glitch, the freeze, the flare, the ageing.
const DUNA_SKIN = `uniform float uIn[20]; uniform float uTicks;
  uniform vec3 uGold; uniform vec3 uHot; uniform vec3 uBlue; uniform vec3 uViolet; uniform vec3 uDeep; uniform vec3 uPatina; uniform vec3 uDust;
  uniform float uStop; uniform float uFlare; uniform float uAge; uniform float uPass;
  uniform int uGF; uniform float uG; uniform float uGSeed; uniform float uTL;
  float edgeNear(vec3 p, int fi, out int nj){ vec3 ni = uPl[fi].xyz; float m = 1e9; nj = fi;
    for (int j = 0; j < 20; j++) { if (j >= uNP) break; if (j == fi) continue;
      vec3 q = uPl[j].xyz; float c = dot(ni, q); float d = (uPl[j].w - dot(q, p)) / sqrt(max(1e-3, 1.0 - c * c));
      if (d < m) { m = d; nj = j; } }
    return m / uR; }
  vec4 over(vec4 dst, vec3 c, float a){ return vec4(c * a + dst.rgb * (1.0 - a), a + dst.a * (1.0 - a)); }
  void main(){
    int fi = faceOf(vP); vec3 n = uPl[fi].xyz;
    int nj; float e = max(0.0, edgeNear(vP, fi, nj));
    float inr = uIn[fi];
    vec3 nb = uPl[nj].xyz;
    vec3 up = normalize(nb - n * dot(n, nb)); vec3 rt = cross(up, n);
    float s = dot(vP, rt) / uR;
    float cd = cornerDist(vP);
    float calm = smoothstep(inr * 0.3, inr * 0.62, e);
    vec3 wn = normalize(vWN), wv = normalize(vWV);
    float spec = pow(max(0.0, dot(reflect(-wv, wn), normalize(vec3(-0.25, 1.0, 0.35)))), 24.0);
    vec4 o = vec4(0.0); vec3 glow = vec3(0.0); float ga = 0.0;

    // 1) the minute track: fine gold ticks just inside every edge, every fifth longer; one in twelve lit, stepping
    float spc = 0.04;
    float k = s / spc; float ki = floor(k + 0.5); float dx = abs(k - ki) * spc;
    float five = step(abs(mod(ki, 5.0)), 0.5);
    float len = mix(0.022, 0.042, five), wd = mix(0.0028, 0.0042, five);
    float aa = max(fwidth(s), 1e-4);
    float e0 = 0.016;
    float tick = smoothstep(wd + aa, wd - aa * 0.5, dx) * smoothstep(e0 - aa, e0 + aa, e) * (1.0 - smoothstep(e0 + len - aa, e0 + len + aa, e));
    tick *= smoothstep(0.07, 0.11, cd) * (uNP < 5 ? 0.0 : 1.0);
    float lit = step(abs(mod(ki - floor(uTicks), 12.0)), 0.5);
    vec3 tc = mix(uGold * (0.75 + 0.5 * spec), mix(uGold, uHot, 0.5) * 1.5, lit);
    tc = mix(tc, vec3(0.8, 0.82, 0.88), uStop * 0.8);
    o = over(o, tc, tick * (0.85 + 0.15 * lit));
    glow += uHot * tick * (lit * 0.9 + uFlare * 1.2); ga += tick * (lit * 0.6 + uFlare);

    // 2) the flare: violet light up the edges, the faces wash violet-gold
    float rim = exp(-e * 14.0);
    o = over(o, mix(uViolet, uHot, 0.35) * 1.3, uFlare * (0.18 + 0.5 * rim) * (1.0 - 0.75 * calm));
    glow += mix(uViolet, uHot, 0.4) * uFlare * (0.4 + rim); ga += uFlare * (0.3 + rim);

    // 3) Temporal Shunt: this face slips out of time for a moment: displaced slices, chromatic edges, dead pixels
    if (fi == uGF && uG > 0.001) {
      vec3 ax = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))); vec3 ay = cross(n, ax);
      float x = dot(vP, ax) / uR, y = dot(vP, ay) / uR;
      float band = floor(y * 15.0 + uGSeed * 7.0);
      float hb = h1(vec2(band, uGSeed));
      float act = step(0.38, hb) * uG;
      float sh = (h1(vec2(band, uGSeed + 3.0)) - 0.5) * 0.4 * act;
      int dummy;
      float eB = edgeNear(vP - ax * sh * uR, fi, dummy), eV = edgeNear(vP + ax * sh * 0.75 * uR, fi, dummy);
      float lB = smoothstep(0.014, 0.004, abs(eB)) * act, lV = smoothstep(0.014, 0.004, abs(eV)) * act;
      float scan = 0.5 + 0.5 * sin(y * 700.0);
      vec3 smear = mix(uBlue, uViolet, smoothstep(-0.25, 0.25, x + sh * 2.0));
      o = over(o, uDeep, act * 0.5 * step(0.7, hb));
      o = over(o, smear, act * (0.22 + 0.25 * scan) * smoothstep(0.0, 0.2, fract(x * 2.0 + hb * 9.0)));
      o = over(o, uBlue * 1.5, lB); o = over(o, uViolet * 1.5, lV);
      vec2 cell = floor(vec2(x, y) * 30.0);
      float pb = h1(cell + floor(uTL * 24.0) + uGSeed);
      o = over(o, mix(uBlue, vec3(1.0), 0.45), step(0.94, pb) * uG * 0.85);
      glow += (uBlue * lB + uViolet * lV) * 1.5 + smear * act * 0.4; ga += (lB + lV) + act * 0.3;
    }

    // 4) stopped: a silver hush over the glass
    o = over(o, vec3(0.78, 0.8, 0.86), uStop * 0.18);

    // 5) aged: tarnish creeping in from the edges and corners, dust settling on what faces up
    if (uAge > 0.001) {
      vec3 q = vP / uR;
      float nz = fbm(q * 6.0), nz2 = fbm(q * 31.0 + 4.0);
      // tarnish: a ragged band in from every edge, thicker at the corners; the face centres keep their violet
      float reach = uAge * (0.07 + 0.09 * nz);
      float tarn = smoothstep(reach, reach * 0.4, e) + 0.9 * smoothstep(uAge * 0.24, uAge * 0.08, cd - 0.08 * nz);
      tarn = clamp(tarn, 0.0, 1.0) * uAge;
      vec3 pc = mix(uPatina, uPatina * 0.6, smoothstep(0.3, 0.7, nz2));
      o = over(o, pc, tarn * 0.72);
      // dust: a fine grey bloom on what faces up, specks in it
      float upf = smoothstep(0.2, 0.8, dot(n, -normalize(uDown)));
      float dust = (0.35 + 0.65 * smoothstep(0.6, 0.72, nz2)) * upf * uAge * (0.5 + 0.5 * nz);
      o = over(o, uDust, dust * 0.4);
      o = over(o, vec3(0.32, 0.28, 0.3), uAge * 0.12);
    }

    if (uPass < 0.5) { gl_FragColor = vec4(glow, clamp(ga, 0.0, 1.0)); return; }
    if (o.a < 0.002) discard;
    gl_FragColor = vec4(o.rgb / o.a, o.a);
  }`;

// The afterimages of a shunted face: the face's own shape, slipped sideways, in blue or violet, sliced into bands.
const GHOST_VERT = `uniform vec3 uOff; varying vec3 vP;
  void main(){ vP = position; vec4 w = modelMatrix * vec4(position, 1.0); w.xyz += uOff; gl_Position = projectionMatrix * viewMatrix * w; }`;
const GHOST_FRAG = () => `${HASH} ${SHAPE} uniform int uGF; uniform float uG; uniform float uGSeed; uniform vec3 uC; varying vec3 vP;
  void main(){
    int fi = faceOf(vP);
    if (fi != uGF) discard;
    float band = floor(gl_FragCoord.y / 5.0);
    float h = h1(vec2(band, uGSeed + uC.r));
    if (h < 0.35) discard;
    vec3 ni = uPl[fi].xyz; float m = 1e9;
    for (int j = 0; j < 20; j++) { if (j >= uNP) break; if (j == fi) continue;
      vec3 q = uPl[j].xyz; float c = dot(ni, q); m = min(m, (uPl[j].w - dot(q, vP)) / sqrt(max(1e-3, 1.0 - c * c))); }
    float e = m / uR;
    float a = (0.22 + 0.9 * smoothstep(0.03, 0.0, e)) * uG * (0.6 + 0.4 * h);
    gl_FragColor = vec4(uC * a, a);
  }`;

// The crack: a V-groove cut into the face, dark at its lips, lit red-gold from inside (the sand of time).
const CRACK_VERT = `attribute float aD; attribute float aT; varying float vD; varying float vT;
  void main(){ vD = aD; vT = aT; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const CRACK_FRAG = `uniform float uOpen; uniform vec3 uLip; uniform vec3 uHot; uniform vec3 uEmber; uniform float uPass; uniform float uFade;
  varying float vD; varying float vT;
  void main(){
    if (vT > uOpen) discard;
    float head = exp(-pow((uOpen - vT) * 14.0, 2.0)) * step(uOpen, 0.999);
    vec3 c = mix(uLip, uEmber, smoothstep(0.25, 0.85, vD)) + uHot * pow(vD, 6.0) * 1.4 + uHot * head * 0.8;
    float a = mix(0.95, 1.0, vD) * uFade;
    if (uPass < 0.5) { float g = pow(vD, 4.0) * 0.9 + head; gl_FragColor = vec4(uEmber * g * uFade, g * uFade); return; }
    gl_FragColor = vec4(c, a);
  }`;

// A timeline rail: a fine gold line of light, moments running along it, dead branches fading out.
const RAIL_FRAG = `uniform vec3 uC; uniform vec3 uHot; uniform float uT; uniform float uI; uniform float uEnd; uniform float uFlare; uniform float uStop;
  varying float vU; varying vec3 vN; varying vec3 vV;
  void main(){
    float f = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
    float m = pow(0.5 + 0.5 * sin((vU * 9.0 - uT * 0.35) * 6.2832), 24.0);
    float tail = mix(1.0, 1.0 - smoothstep(0.35, 1.0, vU), uEnd);
    float a = f * (0.35 + 1.3 * m + 1.2 * uFlare) * uI * tail;
    vec3 c = mix(uC, uHot, clamp(m + uFlare * 0.6, 0.0, 1.0));
    c = mix(c, vec3(dot(c, vec3(0.33))), uStop * 0.8);
    gl_FragColor = vec4(c * a, a);
  }`;

// ---------------------------------------------------------------------------------------------------
// the builder
// ---------------------------------------------------------------------------------------------------
export function dunamancy(poly, o, geometry) {
  const g = new THREE.Group();
  const R = poly.R, inr = poly.inr;
  const cols = o.colors || ['#1c0d2e', '#6a32ae', '#e6ccff', '#f2cf72'];
  const C = (x) => new THREE.Color(x);
  const brass = C(o.brass || '#e2b65a'), elec = C(o.electrum || '#ecd08c'), hand = C(o.hand || '#fff0c4'), jewel = C(o.jewel || '#c98bff');
  const hot = C(o.hot || '#fff3cf'), blue = C(o.blue || '#7fa2ff'), violet = C(o.violet || '#b565f2');
  const TPS = o.tps ?? 2.5;
  const isD20 = poly.planes.length === 20;
  const inR = faceInradii(poly);
  const inArr = Array.from({ length: 20 }, (_, i) => inR[i] ?? 0.3);

  // ---------- 1) the glass's depth: aubergine, a violet veil, gold motes ----------
  const vol = volume(poly, geometry, DUNA_VOLUME, cols, o, o.steps ?? 7, { transmissionScale: o.transmissionScale ?? 0.5 });
  const VU = vol.material.uniforms;
  Object.assign(VU, { uTL: { value: 0 }, uStop: { value: 0 }, uFlare: { value: 0 }, uAge: { value: 0 } });
  g.add(vol);

  // ---------- 2) the skin ----------
  const SU = {
    uIn: { value: inArr }, uTicks: { value: 0 }, uTL: { value: 0 },
    uGold: { value: C(o.gold || '#e8c070') }, uHot: { value: hot }, uBlue: { value: blue }, uViolet: { value: violet }, uDeep: { value: C('#1a0f2a') },
    uPatina: { value: C(o.patina || '#5d5a3e') }, uDust: { value: C('#bdb2a2') },
    uStop: { value: 0 }, uFlare: { value: 0 }, uAge: { value: 0 }, uPass: { value: 1 },
    uGF: { value: -1 }, uG: { value: 0 }, uGSeed: { value: 0 },
  };
  const sk = bloom(skin(poly, geometry, DUNA_SKIN, SU, { scale: 1.003, order: 17 }));
  sk.material.extensions = { derivatives: true };
  const skTick = sk.onBeforeRender;
  sk.onBeforeRender = (...a) => { skTick(...a); SU.uPass.value = inBloom() ? 0 : 1; };
  g.add(sk);

  // ---------- 3) the movement: level inside the die like a gimballed compass ----------
  const lv = levelFrame(g);
  const M = inr * 0.86;                                // movement radius: inside the insphere, so inside any face
  const dieInv = new THREE.Matrix4();
  const PU = {
    ...shapeUniforms(poly), uDieInv: { value: dieInv }, uCamL: { value: new THREE.Vector3() }, uIn: { value: inArr },
    uPass: { value: 1 }, uAlpha: { value: o.alpha ?? 0.9 }, uScale: { value: M },
    uBrass: { value: brass }, uElec: { value: elec }, uHand: { value: hand }, uJewel: { value: jewel }, uHot: { value: hot },
    uStop: { value: 0 }, uFlare: { value: 0 }, uAge: { value: 0 },
  };
  const partMat = shaderMaterial({ uniforms: PU, vertexShader: PART_VERT, fragmentShader: PART_FRAG(), transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
  const mov = new THREE.Group(); lv.add(mov);
  const parts = {};
  let order = 16;
  const part = (name, geo, x, z, y) => {
    const m = bloom(new THREE.Mesh(geo, partMat));
    m.position.set(x * M, y * M, z * M); m.renderOrder = order++; m.frustumCulled = false; m.name = 'movement';
    mov.add(m); parts[name] = m; return m;
  };
  const P = (r, deg) => polar(r, (deg * Math.PI) / 180);
  // the chapter ring, a fine toothed band at the rim
  part('ring', merge([gearGeometry(M * 1.0, 150, { depth: 0.022, ring: 0.955, tone: 1 })]), 0, 0, -0.06);
  // the centre wheel (drives the train)
  part('centre', merge([gearGeometry(M * 0.5, 60, { depth: 0.06, spokes: 5, hub: 0.24, rim: 0.12, sw: 0.05, tone: 0 })]), 0, 0, -0.04);
  const [x3, z3] = P(0.705, 212), [x4, z4] = P(0.655, 32), [xe, ze] = P(0.6, -62), [xb, zb] = P(0.62, -122);
  part('third', merge([gearGeometry(M * 0.24, 30, { depth: 0.12, spokes: 4, hub: 0.3, rim: 0.16, sw: 0.07, tone: 0 }), disc(M * 0.028, 3)]), x3, z3, -0.02);
  part('fourth', merge([gearGeometry(M * 0.2, 24, { depth: 0.13, spokes: 4, hub: 0.3, rim: 0.16, sw: 0.075, tone: 1 }), disc(M * 0.026, 3)]), x4, z4, -0.02);
  part('escape', merge([gearGeometry(M * 0.17, 15, { kind: 'escape', depth: 0.3, spokes: 3, hub: 0.3, rim: 0.12, sw: 0.08, tone: 1 }), disc(M * 0.024, 3)]), xe, ze, 0);
  // the balance: a rim on two arms, its hairspring, a jewel
  const balS = new THREE.Shape(); balS.absarc(0, 0, M * 0.21, 0, TAU, false);
  const balH1 = new THREE.Path(); balH1.absarc(0, 0, M * 0.18, 0.12, Math.PI - 0.12, false); balH1.closePath();
  const balH2 = new THREE.Path(); balH2.absarc(0, 0, M * 0.18, Math.PI + 0.12, TAU - 0.12, false); balH2.closePath();
  balS.holes.push(balH1, balH2);
  part('balance', merge([flat(balS, 1, 24), disc(M * 0.03, 3)]), xb, zb, 0.01);
  part('spring', hairspring(M * 0.03, M * 0.15, 5, M * 0.0045, 0), xb, zb, 0.02);
  // the pallet fork between them, pointing from the balance to the escape wheel
  const pf = part('pallet', palletFork(M * 0.3, 0), (xb + xe) / 2, (zb + ze) / 2, 0.02);
  const palletBase = Math.atan2(-(ze - zb), xe - xb);
  // the hands, on top
  part('hour', breguetHand(M * 0.5, M * 0.016, 2), 0, 0, 0.05);
  part('minute', breguetHand(M * 0.8, M * 0.011, 2), 0, 0, 0.06);
  part('boss', disc(M * 0.035, 3), 0, 0, 0.07);

  // ---------- 4) the shunt's afterimages ----------
  const ghostMat = (col) => {
    const u = { ...shapeUniforms(poly), uOff: { value: new THREE.Vector3() }, uGF: SU.uGF, uG: SU.uG, uGSeed: SU.uGSeed, uC: { value: col } };
    return lightBlend(shaderMaterial({ uniforms: u, vertexShader: GHOST_VERT, fragmentShader: GHOST_FRAG(), transparent: true, depthTest: false, depthWrite: false }));
  };
  const ghosts = [blue, violet].map((col) => {
    const m = bloom(new THREE.Mesh(geometry, ghostMat(col)));
    m.renderOrder = 18; m.frustumCulled = false; m.visible = false; m.name = 'shunt';
    g.add(m); return m;
  });

  // ---------- 5) the flare's halo ----------
  const hm = halo(poly, o.haloColor || '#c58cff', { reach: 0.5, inner: 0.0, intensity: 0 });
  g.add(hm);
  const haloU = hm.material.uniforms;

  // ---------- 6) d20 only: two gold timeline rails orbiting, branching and rejoining ----------
  const rails = [];
  if (isD20 && o.rails !== false) {
    const railU = (end) => ({ uC: { value: C(o.rail || '#e9bf5c') }, uHot: { value: hot }, uT: { value: 0 }, uI: { value: 1 }, uEnd: { value: end }, uFlare: { value: 0 }, uStop: { value: 0 } });
    const railVert = `varying float vU; varying vec3 vN; varying vec3 vV;
      void main(){ vU = uv.x; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`;
    const specs = [
      { r: 1.36, tilt: [0.42, 0, 0.12], speed: 0.05, branches: [[0.3, 1.25, 1, 0.16], [2.6, 3.4, -1, 0.12], [4.3, 5.3, 1, 0.1]] },
      { r: 1.5, tilt: [-0.28, 0, 0.36], speed: -0.035, branches: [[1.2, 2.1, -1, 0.14], [3.7, 4.4, 1, 0.12]] },
    ];
    specs.forEach((sp, si) => {
      const tilt = new THREE.Group(); lv.add(tilt);
      tilt.rotation.set(...sp.tilt);
      const spin = new THREE.Group(); tilt.add(spin);
      const add = (pts, closed, end) => {
        const curve = new THREE.CatmullRomCurve3(pts, closed);
        const u = railU(end);
        const m = bloom(new THREE.Mesh(new THREE.TubeGeometry(curve, closed ? 240 : 60, 0.0075 * R * (end ? 0.8 : 1), 5, closed),
          lightBlend(shaderMaterial({ uniforms: u, vertexShader: railVert, fragmentShader: RAIL_FRAG, transparent: true, depthWrite: false }))));
        m.renderOrder = 14; m.frustumCulled = false; m.name = 'rail';
        spin.add(m); rails.push(u);
      };
      const rr = sp.r * R;
      add(Array.from({ length: 96 }, (_, i) => { const a = (i / 96) * TAU; return new THREE.Vector3(Math.cos(a) * rr, 0, Math.sin(a) * rr); }), true, 0);
      sp.branches.forEach(([a0, a1, sgn, dr], bi) => {
        // a branch leaves the rail, runs alongside a little higher or lower, then rejoins; one dies out instead
        const dead = bi === 1 && si === 0;
        const pts = [];
        const N = 24, span = dead ? 0.75 : 1;
        for (let i = 0; i <= N; i++) {
          const u = (i / N) * span, a = a0 + (a1 - a0) * u, bump = Math.pow(Math.sin(Math.PI * Math.min(u, dead ? 0.5 : u)), 1.2);
          const r2 = rr + dr * R * bump, y = sgn * 0.09 * R * bump;
          pts.push(new THREE.Vector3(Math.cos(a) * r2, y, Math.sin(a) * r2));
        }
        add(pts, false, dead ? 1 : 0);
      });
      spin.userData.speed = sp.speed;
      rails.spins = (rails.spins || []).concat(spin);
    });
  }

  // ---------- 7) red sand (the fumble) ----------
  const NS = 260;
  const sand = cloud(NS, { tex: glowTexture(), additive: false, order: 19 });
  sand.material.depthTest = true;
  lv.add(sand);
  const sandCols = ['#c4472c', '#e0703f', '#9a2e1c', '#f0a060'].map(C);
  const grains = Array.from({ length: NS }, () => ({ on: false, t0: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), rest: false, c: sandCols[0], s: 0 }));

  // ---------- 8) the crack (built when the die ages, on whichever face is up) ----------
  let crack = null, crackPts = null;
  const CU = { uOpen: { value: 0 }, uLip: { value: C('#24160e') }, uHot: { value: C('#ffd08a') }, uEmber: { value: C('#e0502a') }, uPass: { value: 1 }, uFade: { value: 1 } };
  const buildCrack = (fu) => {
    if (crack) { g.remove(crack); crack.geometry.dispose(); crack = null; }
    const pl = poly.planes[fu], n = pl.n;
    const vs = poly.verts.filter((v) => Math.abs(n.dot(v) - pl.d) < 1e-3 * R);
    if (vs.length < 3) return null;
    const ctr = vs.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(vs.length);
    // cut across one corner: from part way along one edge to part way along the next (clear of the numeral)
    const V0 = vs[Math.floor(Math.random() * vs.length)];
    const nbrs = vs.filter((v) => v !== V0).sort((a, b) => a.distanceTo(V0) - b.distanceTo(V0)).slice(0, 2);
    const A = V0.clone().lerp(nbrs[0], 0.12), B = V0.clone().lerp(nbrs[1], rnd(0.5, 0.62));
    const mid = V0.clone().lerp(ctr, 0.5);
    // a jagged path A -> mid -> B, in the face plane
    const path = [A];
    const legs = [[A, mid], [mid, B]];
    legs.forEach(([p, q]) => {
      const steps = 7, side = new THREE.Vector3().crossVectors(n, q.clone().sub(p)).normalize();
      for (let i = 1; i <= steps; i++) {
        const t = i / steps, pt = p.clone().lerp(q, t);
        if (i < steps) pt.addScaledVector(side, (Math.random() - 0.5) * 0.06 * R);
        path.push(pt);
      }
    });
    // V-groove: two walls from the lips (±w) down to a bottom line, deepest mid-crack
    const Pp = [], D = [], T = [];
    const L = path.length;
    const lift = n.clone().multiplyScalar(0.004 * R);
    for (let i = 0; i < L - 1; i++) {
      const p = path[i], q = path[i + 1];
      const dir = q.clone().sub(p).normalize(), side = new THREE.Vector3().crossVectors(n, dir).normalize();
      const tp = i / (L - 1), tq = (i + 1) / (L - 1);
      const wf = (t) => 0.02 * R * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0.04, t))), 0.6);
      const df = (t) => 0.07 * R * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0.04, t))), 0.7);
      const lp = [p.clone().addScaledVector(side, wf(tp)).add(lift), p.clone().addScaledVector(side, -wf(tp)).add(lift)];
      const lq = [q.clone().addScaledVector(side, wf(tq)).add(lift), q.clone().addScaledVector(side, -wf(tq)).add(lift)];
      const bp = p.clone().addScaledVector(n, -df(tp)), bq = q.clone().addScaledVector(n, -df(tq));
      for (const k of [0, 1]) {
        Pp.push(...lp[k].toArray(), ...lq[k].toArray(), ...bq.toArray(), ...lp[k].toArray(), ...bq.toArray(), ...bp.toArray());
        D.push(0, 0, 1, 0, 1, 1); T.push(tp, tq, tq, tp, tq, tp);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(Pp, 3));
    geo.setAttribute('aD', new THREE.Float32BufferAttribute(D, 1));
    geo.setAttribute('aT', new THREE.Float32BufferAttribute(T, 1));
    crack = bloom(new THREE.Mesh(geo, shaderMaterial({ uniforms: CU, vertexShader: CRACK_VERT, fragmentShader: CRACK_FRAG, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide })));
    crack.renderOrder = 18; crack.frustumCulled = false; crack.name = 'crack';
    crack.onBeforeRender = () => { CU.uPass.value = inBloom() ? 0 : 1; };
    g.add(crack);
    crackPts = path;
    return path;
  };

  // ---------- time ----------
  // tl is the die's own time: it runs, stops, runs backward, races, or grinds to a halt
  let tl = rnd(0, 100), last = null, mode = 'run', modeAt = -1e9, modeK = 1, ageAt = -1e9;
  let stopE = 0, flareE = 0;
  let nextGlitch = clock() + rnd(1.5, (o.glitch ?? 6)), gAt = -1e9, gDur = 0.4;
  const camW = new THREE.Vector3(), wq = new THREE.Quaternion(), inv = new THREE.Quaternion(), tmp = new THREE.Vector3(), nW = new THREE.Vector3();
  const offW = new THREE.Vector3(), right = new THREE.Vector3();
  let jitter = 0, holdGlitch = 0;
  g.userData.dunaMode = (m, k = 1) => { mode = m; modeAt = clock(); modeK = k; };
  /** Shunt a face out of time now (otherwise it happens on its own every few seconds). */
  g.userData.dunaShunt = (hold = 0) => { nextGlitch = 0; holdGlitch = hold; };
  g.userData.dunaAge = () => {
    ageAt = clock();
    // the face that looks up gets the crack
    g.getWorldQuaternion(wq);
    const upL = new THREE.Vector3(0, 1, 0).applyQuaternion(inv.copy(wq).invert());
    let fu = 0, best = -2;
    poly.planes.forEach((q, i) => { const d = q.n.dot(upL); if (d > best) { best = d; fu = i; } });
    buildCrack(fu);
    CU.uOpen.value = 0; CU.uFade.value = 1;
    grains.forEach((gr) => (gr.on = false));
  };
  const snap = (f) => { if (f >= 0.14) return 1; const x = f / 0.14 - 1; return 1 + 2.4 * x * x * x + 1.4 * x * x; };   // ease-out-back
  const tickPos = (T) => Math.floor(T) + snap(T - Math.floor(T));

  const frame = () => {
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    lv.level();
    // --- the rate of time
    const ma = t - modeAt;
    let rate = 1, stopT = 0, flareT = 0;
    if (mode === 'stop') { rate = 0; stopT = 1; }
    else if (mode === 'rewind') { rate = -14 * modeK * Math.min(1, ma / 0.25); stopT = 0.75; }
    else if (mode === 'burst') { rate = 1 + 16 * Math.pow(Math.max(0, 1 - ma / 1.6), 2); flareT = ma < 0.12 ? ma / 0.12 : ma < 0.9 ? 1 : Math.max(0, 1 - (ma - 0.9) / 1.4); if (ma > 2.5) mode = 'run'; }
    const aa = t - ageAt;
    let age = 0;
    if (aa >= 0 && aa < 9) {
      age = aa < 2.2 ? aa / 2.2 : aa < 6.5 ? 1 : Math.max(0, 1 - (aa - 6.5) / 2.5);
      // grinding: slowing, stuttering, a last shudder, stopped; then it slowly picks itself up
      const slow = aa < 1.9 ? Math.pow(1 - aa / 1.9, 1.5) : aa < 6.8 ? 0 : Math.min(1, (aa - 6.8) / 1.5);
      rate *= slow;
      jitter = aa < 2.1 ? (Math.random() - 0.5) * 0.06 * (0.4 + aa) : 0;
      if (aa < 1.9 && Math.random() < 0.08) rate = -0.8;      // a gear slips back a notch
    } else jitter = 0;
    stopE += (stopT - stopE) * Math.min(1, dt * (stopT > stopE ? 14 : 4));
    flareE = flareT || flareE * Math.max(0, 1 - dt * 3);
    tl += dt * rate;
    const T = tl * TPS, tp = tickPos(T);
    // --- uniforms
    VU.uTL.value = tl; VU.uStop.value = stopE; VU.uFlare.value = flareE; VU.uAge.value = age;
    SU.uTL.value = tl; SU.uTicks.value = Math.floor(T); SU.uStop.value = stopE; SU.uFlare.value = flareE; SU.uAge.value = age;
    PU.uStop.value = stopE; PU.uFlare.value = flareE; PU.uAge.value = age;
    haloU.uI.value = 0.95 * flareE;
    // --- the movement
    const step = TAU / 30;                                    // the escape wheel: half a tooth per tick
    parts.escape.rotation.y = -tp * step + jitter;
    parts.fourth.rotation.y = tp * step * (15 / 24) * 0.5 + jitter * 0.6;
    parts.centre.rotation.y = -tp * step * (15 / 24) * 0.5 * (24 / 60) * 1.6;
    parts.third.rotation.y = tp * step * (15 / 24) * 0.5 * (24 / 60) * 1.6 * (60 / 30) + jitter;
    parts.ring.rotation.y = tp * step * 0.04;
    const sw = Math.sin(Math.PI * T);                         // the balance swings once per tick
    parts.balance.rotation.y = 1.9 * sw;
    parts.spring.rotation.y = 1.9 * sw; parts.spring.scale.setScalar(1 + 0.06 * sw);
    pf.rotation.y = palletBase + 0.16 * Math.tanh(3 * sw);
    const secs = Math.floor(tl) + snap(tl - Math.floor(tl));
    parts.minute.rotation.y = -secs * (TAU / 60) + Math.PI / 2;
    parts.hour.rotation.y = -tl * (TAU / 720) + Math.PI / 2 + 1.3;
    // the die-local frame for the parts' numeral fade
    g.updateWorldMatrix(true, false);
    dieInv.copy(g.matrixWorld).invert();
    // --- rails
    rails.forEach((u) => { u.uT.value = tl; u.uFlare.value = flareE; u.uStop.value = stopE; u.uI.value = (inBloom() ? 0.4 : 1) * (1 - 0.6 * age); });
    (rails.spins || []).forEach((s) => (s.rotation.y = tl * s.userData.speed));
    // --- the Temporal Shunt: now and then a face facing us slips out of time
    if (t > nextGlitch && stopE < 0.05 && age < 0.05) {
      g.getWorldQuaternion(wq);
      const cands = [];
      poly.planes.forEach((q, i) => { nW.copy(q.n).applyQuaternion(wq); const fc = q.n.clone().multiplyScalar(q.d).applyMatrix4(g.matrixWorld); if (nW.dot(tmp.copy(camW).sub(fc).normalize()) > 0.35) cands.push(i); });
      if (cands.length) { SU.uGF.value = cands[Math.floor(Math.random() * cands.length)]; gAt = t; gDur = holdGlitch || rnd(0.28, 0.5); holdGlitch = 0; SU.uGSeed.value = rnd(0, 50); }
      nextGlitch = t + rnd(0.6, 1.4) * (o.glitch ?? 6);
    }
    const ga = t - gAt;
    let G = 0;
    if (ga >= 0 && ga < gDur) {
      G = (ga < 0.04 ? ga / 0.04 : 1) * (Math.random() < 0.82 ? 1 : 0.25);
      if (Math.random() < 0.18) SU.uGSeed.value = rnd(0, 50);    // the slices jump
    }
    SU.uG.value = G;
    ghosts.forEach((m, i) => {
      m.visible = G > 0;
      if (!m.visible) return;
      const off = (i ? -1 : 1) * R * g.matrixWorld.getMaxScaleOnAxis() * (0.08 + 0.09 * Math.random()) * G;
      m.material.uniforms.uOff.value.copy(right).multiplyScalar(off);
    });
    // --- the crack and the sand
    if (crack) {
      CU.uOpen.value = aa < 0.35 ? 0 : Math.min(1, (aa - 0.35) / 0.5);
      CU.uFade.value = aa < 7 ? 1 : Math.max(0, 1 - (aa - 7) / 2);
      if (aa > 9.2) { g.remove(crack); crack.geometry.dispose(); crack = null; }
    }
  };

  // the sand runs in the level frame (gravity is real); it is the last thing drawn per frame, so it drives the clock
  const floorFrom = new THREE.Vector3(), dieW = new THREE.Vector3();
  sand.onBeforeRender = (renderer, scene, camera) => {
    const t = clock(), aa = t - ageAt;
    const dt = Math.min(0.05, Math.max(0, sandLast == null ? 0 : t - sandLast)); sandLast = t;
    let n = 0;
    if (aa >= 0 && aa < 10 && crackPts) {
      g.getWorldQuaternion(wq); inv.copy(wq).invert();
      floorFrom.set(0, -1, 0).applyQuaternion(inv);
      const floorY = -floorDepth(poly, floorFrom) + 0.01 * R;
      // pour from the crack's outer end, falling clear of the die
      const src = tmp.copy(crackPts[Math.floor(crackPts.length * 0.15)]).applyQuaternion(wq);
      // toward the viewer's side (and a little right), so the trickle and its heap are seen, not hidden behind the die
      g.getWorldPosition(dieW);
      const outward = new THREE.Vector3(camW.x - dieW.x, 0, camW.z - dieW.z).normalize().multiplyScalar(0.5).addScaledVector(right.clone().setY(0).normalize(), 0.85).normalize();
      if (aa > 0.7 && aa < 4.2) {
        const per = Math.max(1, Math.round(dt * 80 * (aa < 1.2 ? 1.6 : 1)));
        for (let k = 0; k < per; k++) {
          const gr = grains.find((x) => !x.on);
          if (!gr) break;
          gr.on = true; gr.rest = false; gr.t0 = t;
          gr.p.copy(src).addScaledVector(outward, 0.02 * R);
          gr.v.copy(outward).multiplyScalar(rnd(0.7, 1.0) * R).add(new THREE.Vector3(rnd(-0.08, 0.08) * R, rnd(0.1, 0.35) * R, rnd(-0.08, 0.08) * R));
          gr.c = sandCols[Math.floor(Math.random() * sandCols.length)]; gr.s = rnd(0.04, 0.065) * R;
        }
      }
      const fade = aa < 8 ? 1 : Math.max(0, 1 - (aa - 8) / 2);
      grains.forEach((gr) => {
        if (!gr.on) { sand.fill(n++, 0, 0, 0, 0, 0, 0, 0, 0); return; }
        if (!gr.rest) {
          gr.v.y -= 5.5 * R * dt; gr.p.addScaledVector(gr.v, dt);
          if (gr.p.y < floorY) { gr.p.y = floorY + rnd(0, 0.03) * R; gr.rest = true; gr.p.x += rnd(-0.06, 0.06) * R; gr.p.z += rnd(-0.06, 0.06) * R; }
        }
        sand.fill(n++, gr.p.x, gr.p.y, gr.p.z, gr.c.r, gr.c.g, gr.c.b, 0.95 * fade, gr.s);
      });
    } else for (let i = 0; i < NS; i++) sand.fill(n++, 0, 0, 0, 0, 0, 0, 0, 0);
    sand.flush(renderer, camera);
  };
  let sandLast = null;
  // the first of our pieces to draw (the volume, also drawn into the glass buffer) runs the clock for the frame
  const pv = new THREE.Vector3();
  const volTick = vol.onBeforeRender;
  vol.onBeforeRender = (renderer, scene, camera, ...rest) => {
    volTick(renderer, scene, camera, ...rest);
    camW.setFromMatrixPosition(camera.matrixWorld);
    right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    frame();
    PU.uCamL.value.copy(pv.setFromMatrixPosition(camera.matrixWorld)).applyMatrix4(dieInv);
  };
  parts.ring.onBeforeRender = () => { PU.uPass.value = inBloom() ? 0 : 1; };
  g.mixer = { update() {} };
  return g;
}
