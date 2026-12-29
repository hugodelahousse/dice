// =====================================================================================================
// FENWICK, FIREBRAND (sculpt kind `firebrand`): a die that is a live coal out of Fenwick's fire. Charred black wood
// gone to charcoal, its fine grain still showing, dusted with pale ash; the coal has checked into plates like burnt
// timber (real V-shaped fissures cut into the faces, molten at the bottom and spilling light over their lips); its
// edges and corners are burning through, a crawling ember glow that breathes as if someone were blowing on it, with
// hot spots smouldering under the ash. Sparks crackle and spit out of the cracks now and then like a lit fuse; on the
// d20, a heat haze of embers rises off it.
//
// Hooks for the set pieces (fx-firebrand.js):
//   userData.brandFlare(k, rise, hold)  the coal gathers for `rise` s, then blazes white-hot (k), holds `hold` s, settles
//   userData.brandGutter(dur, fall, hold) the fire gutters almost out (ash-grey, a few red specks) over `fall` of dur,
//                                       stays out until `hold` of dur, then catches again
//   userData.brandDouse()               cancel any flare in progress (a crit that turns out not to be one)
//   userData.brandSpit(n, k)            a crackle: n sparks spat out of the cracks at once (k: speed)
//
// Options: { "kind": "firebrand", "colors": [white-hot, gold, orange, deep red], "char", "ash", "cracks" 0–2,
//   "breath" (s), "sparks" (per second), "glow" (the resting fire's brightness, default 0.86) }
// Note: matter.js imports this module and we import matter.js back (a cycle): only touch the imports inside
// functions, never at the top level (they are not initialised yet when this module is evaluated).
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { clock, glowTexture } from './sculpt.js';
import { skin, cloud, levelFrame, halo, bloom } from './matter.js';

/** Is the host rendering its glow (bloom) pass right now? (Dice So Nice's flag; Dice Forge mirrors it.) */
const inBloom = () => ((globalThis.game?.dice3d?.uniforms?.globalBloom || globalThis.diceScene?.globalBloom)?.value ?? 0) > 0.5;

/** Seeded random, so the same die always checks the same way. */
function seeded(n) {
  let s = (n * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// shared GLSL: the face's inradius, and where the numerals sit (keep them clear)
const COMMON = `
  float faceInr(int fi){ return max(1e-3, edgeDist(uPl[fi].xyz * uPl[fi].w, fi)); }
  uniform float uD4; uniform float uE0;
  // distance to the nearest edge, measured from where the die's rounded edge actually is (in die radii)
  float edgeR(vec3 p, int fi){ return max(0.0, edgeDist(p, fi) - uE0); }
  // 1 where a numeral may sit: the middle of the face (the d4's numerals sit in its corners instead)
  float numeralZone(vec3 p, int fi, float x){
    if (uD4 > 0.5) return 1.0 - smoothstep(0.3, 0.52, cornerDist(p));
    return smoothstep(0.34, 0.6, x);
  }
  vec3 ramp(float h, vec3 c0, vec3 c1, vec3 c2, vec3 c3){ h = clamp(h, 0.0, 1.2);
    return h < 0.35 ? mix(c3 * 0.4, c3, h / 0.35) : h < 0.65 ? mix(c3, c2, (h - 0.35) / 0.3) : h < 0.9 ? mix(c2, c1, (h - 0.65) / 0.25) : mix(c1, c0, (h - 0.9) / 0.3); }`;

// ---------- the crust: charcoal grain and ash (normal blend over the dark body) ----------
const CRUST = `${COMMON}
  uniform vec3 uAsh; uniform vec3 uChar; uniform float uGutter; uniform float uFlare; uniform float uHide;
  void main(){
    if (uHide > 0.5) discard;                                   // the glow pass: let the numerals' glow through
    int fi = faceOf(vP); vec3 n = uPl[fi].xyz;
    float e = edgeR(vP, fi), inr = faceInr(fi), x = edgeDist(vP, fi) / inr;
    float zone = numeralZone(vP, fi, x);
    vec3 q = vP / uR;
    // the wood's grain, gone to charcoal: fine ridges along one direction per die, a little wavy, catching the light
    vec3 gdir = normalize(vec3(0.35, 1.0, 0.2));
    float along = dot(q, gdir);
    float wav = fn(q * 3.0) * 0.6;
    float grain = pow(0.5 + 0.5 * sin((dot(q, normalize(cross(gdir, vec3(1.0, 0.0, 0.0)))) + wav) * 90.0), 6.0) * (0.5 + 0.5 * fn(vec3(along * 4.0, q.zx * 9.0)));
    vec3 N = normalize(vWN), V = normalize(vWV);
    float sheen = pow(1.0 - max(0.0, dot(N, V)), 2.0);
    // matte black char outside the numerals (the lit body reads grey under the table's lights), a faint grain sheen
    vec4 col = vec4(uChar * 0.25, 0.6 * (1.0 - zone));
    col = mix(col, vec4(mix(uChar, uAsh, 0.25), 1.0), grain * (0.06 + 0.16 * sheen) * (1.0 - 0.6 * zone));
    // ash: pale, powdery, drifted along the edges and in the corners, thin over the numerals
    float a = fbm(q * 5.0 + 3.0) + 0.35 * fn(q * 17.0);
    float drift = smoothstep(0.32, 0.02, e) * 0.55 + smoothstep(0.35, 0.0, cornerDist(vP)) * 0.5;
    float ash = smoothstep(0.86, 1.05, a + drift * 0.4) * (1.0 - 0.9 * zone);
    ash = max(ash, uGutter * smoothstep(0.55, 0.85, a + 0.25) * (1.0 - 0.5 * zone));   // guttering: the coal greys over
    col = mix(col, vec4(uAsh * (0.7 + 0.45 * fn(q * 30.0)), 1.0), clamp(ash * 0.6, 0.0, 0.6));
    col.a *= 1.0 - 0.7 * uFlare;                                                         // white-hot: the ash burns off
    gl_FragColor = col;
  }`;

// ---------- the burning: edges and corners glowing through, hot spots under the ash (additive, glows) ----------
const EMBER = `${COMMON}
  uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3;
  uniform float uLevel; uniform float uFlare; uniform float uPass; uniform float uGutter;
  void main(){
    int fi = faceOf(vP);
    float e = edgeR(vP, fi), inr = faceInr(fi), x = edgeDist(vP, fi) / inr;
    float cd = cornerDist(vP);
    float zone = numeralZone(vP, fi, x);
    vec3 wp = uWRot * (vP / uR);                                        // the fire crawls in the world, not with the die
    float t = uTime;
    // the burning front along the edges: ragged, crawling, wider at the corners
    float crawl = fbm(wp * 4.2 + vec3(0.0, -t * 0.35, t * 0.12));
    float flick = fn(wp * 9.0 + vec3(0.0, -t * 1.6, 0.0));
    float corner = smoothstep(0.38, 0.0, cd);
    float w = 0.012 + 0.022 * crawl + 0.045 * corner;
    float edge = exp(-e / w) * smoothstep(0.38, 0.68, crawl + 0.3 * corner);   // burning through in stretches, not a neat outline
    // smouldering hot spots: small patches of the crust burning through near the edges
    float spot = smoothstep(0.68, 0.84, fbm(wp * 3.4 + vec3(t * 0.05, -t * 0.12, 0.0))) * smoothstep(0.24, 0.03, e);
    float heat = (edge + spot * 0.7) * (0.8 + 0.35 * flick) * (1.0 - 0.9 * zone);
    float L = uLevel * (1.0 - 0.92 * uGutter);
    float h = heat * L;
    // the crit: the whole coal goes white-hot from the edges in (it stays a touch cooler over the numerals)
    float flood = uFlare * (0.45 + 0.55 * exp(-e * 6.0)) * (0.75 + 0.4 * crawl) * (1.0 - 0.55 * zone);
    vec3 c = ramp(0.3 + h * 0.85, uC0, uC1, uC2, uC3) * h * smoothstep(0.1, 0.55, h) * 1.2 + ramp(0.75 + 0.45 * flood, uC0, uC1, uC2, uC3) * flood * 1.4;
    gl_FragColor = vec4(c * uPass, 1.0);
  }`;

// ---------- the fissures: real V-shaped cracks, molten at the bottom (after matter-marxim's) ----------
const FISSURE_VERT = `attribute vec3 aA; attribute vec3 aB; attribute vec2 aW; attribute vec3 aN; attribute vec3 aWN; attribute float aT;
  varying vec3 vL; varying vec3 vCam; varying vec3 vA; varying vec3 vB; varying vec2 vWd; varying vec3 vN; varying vec3 vWN; varying float vT;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main(){
    vL = position; vCam = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
    vA = aA; vB = aB; vWd = aW; vN = aN; vWN = aWN; vT = aT;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }`;
const FISSURE_FRAG = `uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uChar; uniform float uLevel; uniform float uFlare; uniform float uPass; uniform float uTime; uniform float uGutter;
  varying vec3 vL; varying vec3 vCam; varying vec3 vA; varying vec3 vB; varying vec2 vWd; varying vec3 vN; varying vec3 vWN; varying float vT;
  #include <logdepthbuf_pars_fragment>
  void main(){
    #include <logdepthbuf_fragment>
    vec3 N = normalize(vN), WN = normalize(vWN);
    vec3 rd = normalize(vL - vCam);
    if (dot(WN, -rd) <= 0.0) discard;                          // the near wall: seen from behind, hidden
    float dn = dot(rd, N); if (dn > -1e-4) discard;            // the ray must go into the coal
    vec3 sp = vCam + rd * (dot(vA - vCam, N) / dn);            // where it crosses the surface
    vec3 ba = vB - vA; float h = clamp(dot(sp - vA, ba) / max(1e-8, dot(ba, ba)), 0.0, 1.0);
    vec3 dv = sp - vA - ba * h; dv -= N * dot(dv, N);
    if (length(dv) > mix(vWd.x, vWd.y, h) * 1.05) discard;    // only through this crack's opening
    float g = pow(clamp(vT, 0.0, 1.0), 1.6);                   // hotter toward the molten seam at the bottom
    float pulse = 0.8 + 0.2 * sin(uTime * 2.3 + dot(vL, vec3(31.0, 17.0, 23.0))) * sin(uTime * 3.7 + dot(vL, vec3(-13.0, 29.0, 7.0)));
    float L = (uLevel * 1.5 * (1.0 - 0.85 * uGutter) + 2.6 * uFlare) * pulse;
    vec3 hot = g > 0.6 ? mix(uC1, uC0, (g - 0.6) / 0.4) : mix(uC2, uC1, g / 0.6);
    vec3 light = hot * (0.35 + 2.1 * g) * L;
    vec3 c = uChar * 0.6 * (1.0 - g) + light;
    gl_FragColor = vec4(uPass < 0.5 ? light * 0.5 : c, 1.0);
  }`;
// the light spilling out over each crack's lips (additive, on the surface)
const LIP_VERT = `attribute float aX; attribute float aW; varying float vX; varying float vW; varying vec3 vP;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main(){ vX = aX; vW = aW; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }`;
const LIP_FRAG = `uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3; uniform float uLevel; uniform float uFlare; uniform float uPass; uniform float uTime; uniform float uGutter;
  varying float vX; varying float vW; varying vec3 vP;
  #include <logdepthbuf_pars_fragment>
  void main(){
    #include <logdepthbuf_fragment>
    float x = abs(vX);
    float g = exp(-x * 3.2) * smoothstep(1.0, 0.7, x) * vW;
    float pulse = 0.8 + 0.2 * sin(uTime * 2.3 + dot(vP, vec3(31.0, 17.0, 23.0)));
    float L = (uLevel * (1.0 - 0.85 * uGutter) + 1.8 * uFlare) * pulse;
    vec3 c = mix(uC3, mix(uC2, uC1, exp(-x * 5.0)), clamp(g * 1.4, 0.0, 1.0)) * g * L * 0.9;
    gl_FragColor = vec4(c * uPass, 1.0);
  }`;

function fissureGeometry(poly, segs, onPlate) {
  const P = [], A = [], B = [], W = [], N = [], WN = [], T = [];
  const LP = [], LX = [], LW = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), perp = new THREE.Vector3();
  const push = (p, n, wn, t, wA, wB) => { P.push(p.x, p.y, p.z); A.push(a.x, a.y, a.z); B.push(b.x, b.y, b.z); W.push(wA, wB); N.push(n.x, n.y, n.z); WN.push(wn.x, wn.y, wn.z); T.push(t); };
  // segments can run over an edge: cut each into short pieces, each laid on the face under its middle
  const pieces = [];
  for (const [sa, sb, w0, w1] of segs) {
    const K = 3;
    for (let j = 0; j < K; j++) {
      const p0 = sa.clone().lerp(sb, j / K), p1 = sa.clone().lerp(sb, (j + 1) / K);
      const mid = p0.clone().add(p1).multiplyScalar(0.5), pl = onPlate(mid);
      const flat = (q) => q.addScaledVector(pl.n, -(pl.n.dot(q) - pl.d));
      pieces.push([flat(p0), flat(p1), THREE.MathUtils.lerp(w0, w1, j / K), THREE.MathUtils.lerp(w0, w1, (j + 1) / K), pl.n]);
    }
  }
  for (const [pa, pb, w0, w1, n] of pieces) {
    if ((w0 <= 0 && w1 <= 0) || !Number.isFinite(pa.x + pa.y + pa.z + pb.x + pb.y + pb.z) || pa.distanceTo(pb) < poly.R * 1e-3) continue;
    a.copy(pa); b.copy(pb);
    const wA = Math.max(w0, poly.R * 0.002), wB = Math.max(w1, poly.R * 0.002);
    perp.crossVectors(n, b.clone().sub(a)).normalize();
    const dA = wA * 2.4, dB = wB * 2.4, lift = poly.R * 0.001;
    const fa = a.clone().addScaledVector(n, -dA), fb = b.clone().addScaledVector(n, -dB);
    for (const sgn of [1, -1]) {
      const la = a.clone().addScaledVector(perp, sgn * wA).addScaledVector(n, lift), lb = b.clone().addScaledVector(perp, sgn * wB).addScaledVector(n, lift);
      const wn = perp.clone().multiplyScalar(-sgn * dA).addScaledVector(n, wA).normalize();
      for (const [p, t] of [[la, 0], [lb, 0], [fb, 1], [la, 0], [fb, 1], [fa, 1]]) push(p, n, wn, t, wA, wB);
    }
    // the lip glow: a band a few crack-widths wide either side, lying on the surface
    const sA = wA * 5, sB = wB * 5, lf = poly.R * 0.003;
    const q = [
      [a.clone().addScaledVector(perp, sA).addScaledVector(n, lf), 1, wA], [a.clone().addScaledVector(perp, -sA).addScaledVector(n, lf), -1, wA],
      [b.clone().addScaledVector(perp, sB).addScaledVector(n, lf), 1, wB], [b.clone().addScaledVector(perp, -sB).addScaledVector(n, lf), -1, wB],
    ];
    const wmax = poly.R * 0.03;
    for (const j of [0, 1, 2, 2, 1, 3]) { const [p, x, ww] = q[j]; LP.push(p.x, p.y, p.z); LX.push(x); LW.push(Math.min(1, ww / wmax) * 0.7 + 0.3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(A, 3)); g.setAttribute('aB', new THREE.Float32BufferAttribute(B, 3));
  g.setAttribute('aW', new THREE.Float32BufferAttribute(W, 2)); g.setAttribute('aN', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('aWN', new THREE.Float32BufferAttribute(WN, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(T, 1));
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(LP, 3));
  lg.setAttribute('aX', new THREE.Float32BufferAttribute(LX, 1)); lg.setAttribute('aW', new THREE.Float32BufferAttribute(LW, 1));
  return { walls: g, lips: lg };
}

export function firebrand(poly, o, geometry) {
  const g = new THREE.Group();
  const R = poly.R, k = R / 1.25;
  const d4 = poly.planes.length === 4, d10 = poly.planes.length === 10, d20 = poly.planes.length === 20;
  const rand = seeded(poly.verts.length * 37 + poly.planes.length * 11 + 3);
  const cols = (o.colors || ['#fff4d6', '#ffc44d', '#ff6a14', '#8a1404']).map((c) => new THREE.Color(c));
  const charC = new THREE.Color(o.char || '#2a1d18'), ashC = new THREE.Color(o.ash || '#6e6660');

  // ---- the checking: cracks walked over the coal from its edges, steering clear of the numerals ----
  const onPlate = (q) => { let bi = 0, bs = -1e9; poly.planes.forEach((pl, i) => { const s2 = pl.n.dot(q) - pl.d; if (s2 > bs) { bs = s2; bi = i; } }); const pl = poly.planes[bi]; q.addScaledVector(pl.n, -(pl.n.dot(q) - pl.d)); return pl; };
  const inrOf = (pl) => { if (pl.inr != null) return pl.inr; const c = pl.n.clone().multiplyScalar(pl.d); let m = 1e9;
    for (const q of poly.planes) {
      // Parallel planes never meet this face. Opposite normals can round below -1.
      const cc = pl.n.dot(q.n);
      if (Math.abs(cc) > 0.9999) continue;
      m = Math.min(m, (q.d - q.n.dot(c)) / Math.sqrt(1 - cc * cc));
    }
    return (pl.inr = m); };
  // Where each face's numeral sits, and a keep-out round it a little bigger than the numeral: the face polygon's centre
  // (the d10 / d%'s kites carry their numerals up toward the apex, as geometry.js lays them out, in an oval: two-digit
  // labels run wide there). Cracks never enter it, and never end or branch just beside it: a crack skirting a numeral and
  // ending in a hook reads as one more character ("0Γ").
  const zoneOf = (pl) => {
    if (pl.zone) return pl.zone;
    const vs = poly.verts.filter((v) => Math.abs(pl.n.dot(v) - pl.d) < 1e-3 * R);
    const c = vs.reduce((a, v) => a.add(v), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, vs.length));
    const fr = Math.max(...vs.map((v) => v.distanceTo(c)));
    const upv = new THREE.Vector3();
    let a, b;
    if (d10) {
      const apex = vs.reduce((m, v) => (v.distanceTo(c) > m.distanceTo(c) ? v : m));
      upv.copy(apex).sub(c); upv.addScaledVector(pl.n, -upv.dot(pl.n)).normalize();
      c.addScaledVector(upv, 0.213 * fr);                         // geometry.js: labelOffset 0.2 of the face's texture
      a = 0.5 * fr; b = 0.4 * fr;
    } else {
      upv.copy(vs[0] || pl.n).sub(c); upv.addScaledVector(pl.n, -upv.dot(pl.n)).normalize();
      a = b = 0.68 * inrOf(pl);
    }
    // where cracks head for: the face's middle, or on the kites the open plate under the numeral
    const aim = d10 ? c.clone().addScaledVector(upv, -0.62 * fr) : c.clone();
    return (pl.zone = { c, up: upv, rt: new THREE.Vector3().crossVectors(upv, pl.n).normalize(), a, b, aim });
  };
  // how far p is from the numerals, in keep-outs (< 1: inside one), and which way is away from them (in `out`)
  const zr = (p, pl, out) => {
    if (d4) {
      let best = null, bd = 1e9; for (const v of poly.verts) { const d = v.distanceTo(p); if (d < bd) { bd = d; best = v; } }
      out.copy(p).sub(best).addScaledVector(pl.n, -out.dot(pl.n)).normalize(); return bd / (0.5 * R);
    }
    const z = zoneOf(pl), dx = p.x - z.c.x, dy = p.y - z.c.y, dz = p.z - z.c.z;
    const x = (dx * z.rt.x + dy * z.rt.y + dz * z.rt.z) / z.a, y = (dx * z.up.x + dy * z.up.y + dz * z.up.z) / z.b;
    out.copy(z.rt).multiplyScalar(x / z.a).addScaledVector(z.up, y / z.b).normalize();
    return Math.hypot(x, y);
  };
  const segs = [];
  const amount = o.cracks ?? 1;
  const starts = [];
  for (const [i, j] of poly.edges) {
    // (the kites' numerals leave less room: give them more tries)
    const n = d4 ? 1 : (d10 ? 2 : 1) + (rand() < 0.5 * amount ? 1 : 0);
    for (let m = 0; m < n; m++) starts.push(poly.verts[i].clone().lerp(poly.verts[j], 0.22 + rand() * 0.56));
  }
  const away = new THREE.Vector3(), jit = new THREE.Vector3();
  for (const st of starts) {
    if (rand() > 0.85 * Math.min(1, amount)) continue;
    const branches = 1 + (rand() < 0.5 ? 1 : 0);
    for (let b = 0; b < branches; b++) {
      const p0 = st.clone(); let pl = onPlate(p0);
      // in from the edge, toward the face's middle (alligator checks run across the grain of the burning edge)
      const dir = zoneOf(pl).aim.clone().sub(p0).normalize().add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(1.1));
      if (d4) dir.set(rand() - 0.5, rand() - 0.5, rand() - 0.5);
      const steps = 4 + Math.floor(rand() * 4), step = R * (0.055 + rand() * 0.03);
      let w = R * (0.024 + rand() * 0.016) * Math.sqrt(amount);
      if (zr(p0, pl, away) < 1.15) continue;                         // starts right beside a numeral: no crack here
      let last = null;
      for (let s = 0; s < steps; s++) {
        dir.addScaledVector(pl.n, -dir.dot(pl.n));
        // nearing a numeral, bend gently away from it
        const steer = Math.max(0, Math.min(1, (1.6 - zr(p0, pl, away)) / 0.6));
        jit.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.5);
        dir.normalize().add(jit).addScaledVector(away, steer * 1.1);
        dir.addScaledVector(pl.n, -dir.dot(pl.n)).normalize();
        const p1 = p0.clone().addScaledVector(dir, step); pl = onPlate(p1);
        // it would run into (or end right beside) a numeral: the crack stops short, tapering out where it is
        if (zr(p1, pl, jit) < 1.15) { if (last) last[3] = 0; break; }
        const w1 = w * (s + 1 >= steps ? 0 : 0.85);
        segs.push((last = [p0.clone(), p1.clone(), w, w1]));
        if (rand() < 0.4 && s + 1 < steps && zr(p1, pl, jit) > 1.5) {   // a check across: the alligator pattern
          const bd = dir.clone().applyAxisAngle(pl.n, (rand() < 0.5 ? -1 : 1) * (1.2 + rand() * 0.4));
          const p2 = p1.clone().addScaledVector(bd, step * (0.6 + rand() * 0.5)); const pl2 = onPlate(p2);
          if (zr(p2, pl2, jit) > 1.5) segs.push([p1.clone(), p2, w1 * 0.75, 0]);
        }
        p0.copy(p1); w = w1;
      }
    }
  }

  // where the rounded edge really is: the edge distance (as the shaders measure it) of the mesh's crest points
  let e0 = 1e9;
  const pa = geometry.attributes.position, pv = new THREE.Vector3();
  for (let i = 0; i < pa.count; i++) {
    pv.fromBufferAttribute(pa, i);
    let f = 0, fs = -1e9; poly.planes.forEach((pl, j) => { const s2 = pl.n.dot(pv) - pl.d; if (s2 > fs) { fs = s2; f = j; } });
    const ni = poly.planes[f].n; let m = 1e9;
    poly.planes.forEach((pl, j) => { if (j === f) return; const c = ni.dot(pl.n); m = Math.min(m, (pl.d - pl.n.dot(pv)) / Math.sqrt(Math.max(1e-3, 1 - c * c))); });
    e0 = Math.min(e0, Math.max(0, m));
  }
  e0 = Math.min(0.12, e0 / R);
  const U = { uLevel: { value: 1 }, uFlare: { value: 0 }, uGutter: { value: 0 }, uD4: { value: d4 ? 1 : 0 }, uE0: { value: e0 } };
  const C = { uC0: { value: cols[0] }, uC1: { value: cols[1] }, uC2: { value: cols[2] }, uC3: { value: cols[3] } };

  // 1) the crust
  // (it takes part in the glow pass, where it hides itself: otherwise the host draws it black over the glowing numerals)
  const crustU = { ...U, uAsh: { value: ashC }, uChar: { value: charC }, uHide: { value: 0 } };
  const crust = bloom(skin(poly, geometry, CRUST, crustU, { scale: 1.002, order: 10 }));
  const crustTick = crust.onBeforeRender;
  crust.onBeforeRender = (...a) => { crustTick(...a); crustU.uHide.value = inBloom() ? 1 : 0; };
  g.add(crust);

  // 2) the burning edges (glow)
  const emberU = { ...U, ...C, uPass: { value: 1 } };
  const ember = bloom(skin(poly, geometry, EMBER, emberU, { scale: 1.003, blend: 'light', order: 12 }));
  const emberTick = ember.onBeforeRender;
  ember.onBeforeRender = (...a) => { emberTick(...a); emberU.uPass.value = inBloom() ? 0.04 + 0.2 * U.uFlare.value : 1; };
  g.add(ember);

  // 3) the fissures and the light over their lips
  const { walls, lips } = fissureGeometry(poly, segs, onPlate);
  const fisU = { ...C, uChar: { value: charC }, uLevel: U.uLevel, uFlare: U.uFlare, uGutter: U.uGutter, uPass: { value: 1 }, uTime: { value: 0 } };
  const fissures = bloom(new THREE.Mesh(walls, new THREE.ShaderMaterial({ uniforms: fisU, vertexShader: FISSURE_VERT, fragmentShader: FISSURE_FRAG,
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide })));
  fissures.renderOrder = 11; fissures.frustumCulled = false; fissures.name = 'fissures';
  fissures.onBeforeRender = () => { fisU.uPass.value = inBloom() ? 0 : 1; fisU.uTime.value = clock(); };
  g.add(fissures);
  const lipU = { ...C, uLevel: U.uLevel, uFlare: U.uFlare, uGutter: U.uGutter, uPass: { value: 1 }, uTime: fisU.uTime };
  const lipMat = new THREE.ShaderMaterial({ uniforms: lipU, vertexShader: LIP_VERT, fragmentShader: LIP_FRAG, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const lipMesh = bloom(new THREE.Mesh(lips, lipMat));
  lipMesh.renderOrder = 12; lipMesh.frustumCulled = false; lipMesh.name = 'lips';
  lipMesh.onBeforeRender = () => { lipU.uPass.value = inBloom() ? 0.15 : 1; };
  g.add(lipMesh);

  // 4) the heat round it
  const hm = halo(poly, cols[2], { reach: 0.32, inner: 0.0, intensity: 0 });
  g.add(hm);
  const haloU = hm.material.uniforms;   // (kept: Dice So Nice's glow pass swaps materials while it renders)
  // the halo takes part in the glow pass but draws nothing there: left out, the host would draw it as an opaque black
  // ball over the die, and the numerals' own glow would never get out
  bloom(hm);
  let haloI = 0;
  const haloTick = hm.onBeforeRender;
  hm.onBeforeRender = (...a) => { haloTick(...a); haloU.uI.value = inBloom() ? 0 : haloI; };

  // 5) sparks spat out of the cracks (in a level frame: they rise in the world)
  const lv = levelFrame(g);
  const NS = d20 ? 40 : 18;
  const sparks = cloud(NS, { tex: glowTexture(), additive: true, order: 16 });
  lv.add(bloom(sparks));
  const S = Array.from({ length: NS }, () => ({ age: 9, life: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, c: 0 }));
  const mids = segs.filter((s) => s[2] > 0).map(([a, b]) => a.clone().lerp(b, 0.5));
  const wq = new THREE.Quaternion(), tmp = new THREE.Vector3(), nrm = new THREE.Vector3();
  const spawn = (sp, speed = 1) => {
    if (!mids.length) return;
    const m = mids[Math.floor(Math.random() * mids.length)];
    sp.age = 0; sp.life = 0.5 + Math.random() * 0.9;
    sp.p.copy(m).applyQuaternion(wq);
    nrm.copy(onPlate(tmp.copy(m)).n).applyQuaternion(wq);
    sp.v.copy(nrm).multiplyScalar((0.5 + Math.random() * 0.9) * speed).add(tmp.set((Math.random() - 0.5) * 0.5, 0.7 + Math.random() * 0.8, (Math.random() - 0.5) * 0.5)).multiplyScalar(k);
    sp.s = (0.018 + Math.random() * 0.022) * R; sp.c = Math.random();
  };
  const rate = (o.sparks ?? (d20 ? 7 : 2.2));
  let owed = 0, last = null, popAt = clock() + 1 + Math.random() * 3;

  // ---- life ----
  const breath = o.breath ?? 3.4, ph = rand() * 6.28;
  const glow = o.glow ?? 0.86;                       // the resting fire's brightness (the crit's flare is not scaled)
  const flares = []; let gutAt = -1e9, gutDur = 0, gutFall = 0.12, gutHold = 0.6;
  g.userData.brandFlare = (kk = 1, rise = 0, hold = 0.5) => { flares.push({ at: clock(), k: kk, rise, hold }); if (flares.length > 6) flares.shift(); };
  g.userData.brandGutter = (dur = 2.6, fall = 0.12, hold = 0.6) => { gutAt = clock(); gutDur = dur; gutFall = fall; gutHold = Math.max(fall, hold); };
  g.userData.brandDouse = () => { flares.length = 0; };
  g.userData.brandSpit = (n = 12, kk = 1.6) => { g.getWorldQuaternion(wq); let c = 0; for (const sp of S) { if (sp.age < sp.life) continue; spawn(sp, kk); if (++c >= n) break; } };
  const flareEnv = (t) => {
    let f = 0;
    for (const F of flares) {
      const a = t - F.at - F.rise;
      let v = 0;
      if (a < 0) { const r = 1 + a / Math.max(1e-3, F.rise); v = r > 0 ? 0.35 * r * r : 0; }
      else if (a < 0.08) v = 0.35 + 0.65 * (a / 0.08);
      else if (a < 0.08 + F.hold) v = 1;
      else v = Math.pow(Math.max(0, 1 - (a - 0.08 - F.hold) / 1.6), 2.2);
      f = Math.max(f, v * F.k);
    }
    return f;
  };
  const gutter = (t) => {
    const a = t - gutAt; if (a < 0 || a > gutDur) return 0;
    const u = a / gutDur;
    return Math.min(1, u / gutFall) * (u < gutHold ? 1 : 1 - (u - gutHold) / (1 - gutHold));
  };
  const hot = cols[1], mid = cols[2], white = cols[0];
  sparks.onBeforeRender = (renderer, scene, camera) => {
    lv.level();
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    const f = flareEnv(t), gu = gutter(t);
    // the coal breathes (someone blowing on it), with a quicker flutter on top
    const level = 0.72 + 0.2 * Math.sin((t / breath) * Math.PI * 2 + ph) + 0.08 * Math.sin(t * 5.3 + ph * 3) * Math.sin(t * 2.1);
    U.uLevel.value = level * glow + 1.2 * f;
    U.uFlare.value = f;
    U.uGutter.value = gu;
    haloI = (0.16 + 0.1 * (level - 0.72)) * (1 - 0.8 * gu) * glow + 0.45 * f;
    g.getWorldQuaternion(wq);
    // a steady crackle, and now and then a pop (a little fuse of sparks)
    owed += rate * dt * (1 - gu) * (1 + 3 * f);
    if (t > popAt) { owed += 4 + Math.random() * 5; popAt = t + 2 + Math.random() * 4; }
    for (const sp of S) {
      if (owed < 1) break;
      if (sp.age < sp.life) continue;
      spawn(sp, 1 + f); owed -= 1;
    }
    owed = Math.min(owed, 3);
    let n = 0;
    for (const sp of S) {
      sp.age += dt;
      if (sp.age >= sp.life) { sparks.fill(n++, 0, 0, 0, 0, 0, 0, 0, 0); continue; }
      const u = sp.age / sp.life;
      sp.v.y += 0.6 * k * dt; sp.v.multiplyScalar(1 - 1.4 * dt);
      sp.v.x += Math.sin(t * 9 + sp.c * 20) * 0.6 * k * dt;
      sp.p.addScaledVector(sp.v, dt);
      const c = u < 0.25 ? white : u < 0.6 ? hot : mid;
      const tw = 0.65 + 0.35 * Math.sin(t * 40 + sp.c * 50);
      sparks.fill(n++, sp.p.x, sp.p.y, sp.p.z, c.r, c.g, c.b, (1 - u) * tw, sp.s * (1 - 0.5 * u));
    }
    sparks.flush(renderer, camera);
  };
  return g;
}
