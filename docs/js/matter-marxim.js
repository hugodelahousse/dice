// =====================================================================================================
// MARXIM (sculpt kind `oath`): a die of battered holy plate. Worn steel, hammered and dented where blows landed, its
// edges trimmed in gold inlay; Ilmater's red cord binds it round its seams, its ends meeting under a gold clasp at one
// corner; still wet from the shower (he showers in his armour):
// beads on the steel, drops running down whichever way it lies, a drop now and then falling off its lowest corner.
// And his oath burns inside it: light pours through every dent and crack, breathing like a man at prayer. The crit
// (fx-marxim `_oathbreaker`) floods it through the cracks; userData.oathFlare(k) / userData.oathSoak(k) are its hooks.
//
// Options: { "kind": "oath", "steel", "gold", "cord", "light": [hot, glow], "dents" (count), "cracks" 0–1, "wet" 0–1,
//   "cordOn" (false = no cord), "breath" (s) }
// Note: matter.js imports this module and we import matter.js back (a cycle): only touch the imports inside
// functions, never at the top level (they are not initialised yet when this module is evaluated).
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { skin, cloud, levelFrame, bloom, halo, floorDepth, wispTexture } from './matter.js';
import { clock, glowTexture } from './sculpt.js';

const inBloom = () => ((globalThis.game?.dice3d?.uniforms?.globalBloom || globalThis.diceScene?.globalBloom)?.value ?? 0) > 0.5;
const ND = 8, NSEG = 64;

/** Seeded random, so the same die is always battered the same way. */
function seeded(n) {
  let s = (n * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// shared GLSL: face frame, the inradius of a face, the dents
const COMMON = `uniform vec4 uDent[${ND}];
  float faceInr(int fi){ return max(1e-3, edgeDist(uPl[fi].xyz * uPl[fi].w, fi)); }
  // the nearest edge's other face (for coordinates along that edge)
  int nearOther(vec3 p, int fi){ vec3 ni = uPl[fi].xyz; float m = 1e9; int best = fi;
    for (int j = 0; j < ${20}; j++) { if (j >= uNP) break; if (j == fi) continue;
      vec3 nj = uPl[j].xyz; float c = dot(ni, nj); float d = (uPl[j].w - dot(nj, p)) / sqrt(max(1e-3, 1.0 - c * c)); if (d < m) { m = d; best = j; } }
    return best; }
  void faceBasis(vec3 n, out vec3 u, out vec3 v){ u = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))); v = cross(n, u); }
  uniform vec4 uSegA[${NSEG}]; uniform vec4 uSegB[${NSEG}]; uniform int uNSeg; uniform float uCracks;
  // the cracks: jagged polylines walked over the plate from the dents (xyz, width at that end). wid > 1: the dark
  // scorched margin round them. heart: the dents' hot centres.
  float fracture(vec3 p, vec3 n, vec3 fu, vec3 fv, float wid, out float heart){
    float crack = 0.0; heart = 0.0;
    for (int i = 0; i < ${NSEG}; i++) {
      if (i >= uNSeg) break;
      vec4 A = uSegA[i], B = uSegB[i];
      vec3 pa = p - A.xyz, ba = B.xyz - A.xyz;
      float h = clamp(dot(pa, ba) / max(1e-6, dot(ba, ba)), 0.0, 1.0);
      float d = length(pa - ba * h);
      float w = mix(A.w, B.w, h) * wid * uCracks;
      if (w <= 0.0) continue;
      crack = max(crack, smoothstep(w, w * 0.2, d) + 0.35 * exp(-d / (w * 2.5)));
    }
    for (int i = 0; i < ${ND}; i++) {
      vec4 dn = uDent[i]; if (dn.w <= 0.0) continue;
      float dl = length(p - dn.xyz) / dn.w;
      heart += exp(-dl * dl * 9.0 / (wid * wid));
    }
    return crack;
  }
  float dentHeat(vec3 p, float wid){ float heart = 0.0;
    for (int i = 0; i < ${ND}; i++) { vec4 dn = uDent[i]; if (dn.w <= 0.0) continue; float dl = length(p - dn.xyz) / dn.w; heart += exp(-dl * dl * 9.0 / (wid * wid)); }
    return heart; }
  // the nearest crack: its distance, its half-width there, and the direction from it to p (along the plate)
  float crackNear(vec3 p, vec3 n, out vec3 away, out float w){
    float best = 1e9; away = vec3(0.0); w = 0.0;
    for (int i = 0; i < ${NSEG}; i++) {
      if (i >= uNSeg) break;
      vec4 A = uSegA[i], B = uSegB[i];
      vec3 pa = p - A.xyz, ba = B.xyz - A.xyz;
      float h = clamp(dot(pa, ba) / max(1e-6, dot(ba, ba)), 0.0, 1.0);
      vec3 dv = pa - ba * h;
      float ww = mix(A.w, B.w, h) * uCracks;
      if (ww <= 0.0) continue;
      float d = length(dv) / ww;                                   // in widths: the widest crack nearby wins
      if (d < best) { best = d; away = dv / max(1e-6, length(dv)); w = ww; }
    }
    return best;
  }`;

// ---------- the plate: dents, scratches, gold inlay, water (normal blend over the steel body) ----------
const PLATE = `${COMMON}
  uniform vec3 uGold; uniform vec3 uSteelHi; uniform vec3 uSteelLo; uniform float uWet; uniform float uSoak; uniform float uLevel;
  void main(){
    int fi = faceOf(vP); vec3 n = uPl[fi].xyz;
    float e = edgeDist(vP, fi), inr = faceInr(fi), x = e / inr;
    float cd = cornerDist(vP);
    vec3 N = normalize(vWN), V = normalize(vWV);
    vec3 Lw = normalize(vec3(0.35, 0.9, 0.25));
    vec3 L = transpose(uWRot) * Lw;                              // the key light, in the die's frame
    vec3 fu, fv; faceBasis(n, fu, fv);
    vec2 uv = vec2(dot(vP, fu), dot(vP, fv)) / uR;
    vec4 col = vec4(0.0);

    // scratches: fine bright lines in a few directions, in short runs
    float scr = 0.0;
    for (int k = 0; k < 3; k++) {
      vec3 hk = h3(vec3(float(fi), float(k), 7.0));
      float a = hk.x * 3.1416; vec2 d = vec2(cos(a), sin(a)), pp = vec2(-d.y, d.x);
      float q = dot(uv, pp) * 60.0 + fn(vec3(uv * 3.0, float(k))) * 3.0;
      float id = floor(q);
      float on = step(0.88, fract(sin(id * 12.9898 + float(fi) * 78.233 + float(k)) * 43758.5453));
      float run = smoothstep(0.58, 0.72, fn(vec3(dot(uv, d) * 4.0, id * 0.37, float(k) * 5.0)));
      scr = max(scr, on * run * smoothstep(0.2, 0.0, abs(fract(q) - 0.5)));
    }
    col = mix(col, vec4(uSteelHi, 1.0), scr * 0.35);

    // hammered: soft mottling, and the dents (a lit crater: shadowed toward the light, a bright far wall and rim)
    float mott = fn(vP / uR * 7.0) - 0.5;
    col = mix(col, vec4(mott > 0.0 ? uSteelHi : uSteelLo, 1.0), abs(mott) * 0.14);
    for (int i = 0; i < ${ND}; i++) {
      vec4 dn = uDent[i]; if (dn.w <= 0.0) continue;
      vec3 d = vP - dn.xyz; float dl = length(d) / dn.w;
      if (dl > 1.3) continue;
      vec3 t = d - n * dot(d, n); float tl = length(t);
      float s = tl > 1e-5 ? dot(t / tl, normalize(L - n * dot(L, n) + 1e-4)) : 0.0;
      float bowl = clamp(1.0 - dl * dl, 0.0, 1.0);
      float rim = exp(-pow((dl - 1.05) * 6.0, 2.0));
      float lit = s * sqrt(bowl) * 1.1 - rim * 0.6 * s;              // the far wall catches the light, the near one is in shadow
      vec3 c = lit > 0.0 ? mix(uSteelLo * 2.0, uSteelHi, clamp(lit, 0.0, 1.0)) : mix(uSteelLo * 2.0, uSteelLo * 1.3, clamp(-lit, 0.0, 1.0));
      col = mix(col, vec4(c, 1.0), clamp(bowl * 0.3 + rim * 0.2, 0.0, 0.35));   // soft: hammered, not holes
    }

    // the plate is scorched dark round its cracks and dents (the light inside shows through them)
    vec3 away; float cw; float cdw = crackNear(vP, n, away, cw);
    float hh = dentHeat(vP, 2.2);
    float scorch = cw > 0.0 ? smoothstep(2.2, 0.44, cdw) + 0.35 * exp(-cdw / 5.5) : 0.0;
    col = mix(col, vec4(uSteelLo * 0.5, 1.0), clamp(scorch * 0.18, 0.0, 0.25));
    // the cracks are cut into the plate: torn lips bevelled down into each fissure, lit on one side and shadowed on
    // the other, and the walls falling away into the dark (the light at the bottom is the oath layer's)
    if (cw > 0.0 && cdw < 4.0) {
      float lip = smoothstep(4.0, 1.0, cdw) * step(0.85, cdw);
      vec3 Nb = normalize(n - away * 1.1);                         // the plate slopes down into the crack
      float sh = dot(Nb, L) - dot(n, L);
      float hiEdge = exp(-pow((cdw - 1.15) * 3.5, 2.0)) * max(0.0, dot(normalize(n + away * 0.8), L));   // the torn edge catching light
      col = mix(col, vec4(sh > 0.0 ? uSteelHi * 1.25 : uSteelLo * 0.25, 1.0), lip * clamp(abs(sh) * 1.8, 0.0, 0.85));
      col = mix(col, vec4(uSteelHi * 1.4, 1.0), clamp(hiEdge * 0.9, 0.0, 0.9));
      col = mix(col, vec4(uSteelLo * 0.3, 1.0), smoothstep(1.0, 0.7, cdw) * 0.6);   // the opening (the fissure's walls draw over it)
    }

    // gold inlay: a bevel along every edge, a fine engraved line inside it, caps on the corners
    float g = 1.0 - smoothstep(0.016, 0.022, e);
    float line = smoothstep(0.004, 0.0015, abs(e - 0.045)) * smoothstep(0.08, 0.12, cd);
    float cap = 1.0 - smoothstep(0.07, 0.08, cd);
    // a fleur of gold in each corner of each face: a small leaf pointing in, two curls beside it
    float fl = 0.0;
    for (int i = 0; i < ${20}; i++) { if (i >= uNV) break;
      vec3 dv = vP - uVt[i]; float dd = length(dv) / uR;
      if (dd > 0.26 || abs(dot(uVt[i], n) - uPl[fi].w) > 1e-3 * uR) continue;
      vec3 ax = normalize((n * uPl[fi].w) - uVt[i]);                  // toward the face's centre
      vec3 ay = cross(n, ax);
      vec2 q = vec2(dot(dv, ax), dot(dv, ay)) / uR;
      float leaf = length(vec2((q.x - 0.15) / 2.2, q.y)) - 0.022;      // a long drop pointing into the face
      float curl = abs(length(vec2(q.x - 0.12, abs(q.y) - 0.045)) - 0.03) - 0.0035;
      curl = max(curl, -(q.x - 0.115));                                  // half curls, opening outward
      fl = max(fl, max(smoothstep(0.004, 0.0, leaf), smoothstep(0.003, 0.0, curl)));
    }
    g = max(max(g, cap), max(line, fl));
    if (g > 0.0) {
      float diff = 0.5 + 0.5 * max(0.0, dot(N, Lw));
      float spec = pow(max(0.0, dot(reflect(-V, N), Lw)), 14.0);
      float fres = pow(1.0 - max(0.0, dot(N, V)), 3.0);
      vec3 gc = uGold * diff * 0.9 + vec3(1.0, 0.93, 0.75) * (spec * 0.8 + fres * 0.3) + uGold * 0.2 * uLevel;
      col = mix(col, vec4(gc, 1.0), g);
    }

    // water: beads sitting on the steel, drops running downhill (the world's down, however it lies)
    float wet = clamp(uWet + uSoak, 0.0, 1.5);
    if (wet > 0.01) {
      vec2 bc = uv * 11.0; vec2 bi = floor(bc); vec2 bf = fract(bc) - 0.5;
      vec3 hb = h3(vec3(bi, float(fi) + 3.0));
      float br = mix(0.1, 0.26, hb.z * hb.z);
      vec2 bo = (hb.xy - 0.5) * (0.9 - 2.0 * br);
      vec2 bq = (bf - bo) / br; float bd = length(bq);
      float on = step(fract(hb.x * 7.13 + hb.y * 3.1), 0.22 * wet);
      float bead = on * (1.0 - smoothstep(0.8, 1.0, bd));
      // runs: columns across the face, a drop sliding down each, a glossy trail above it
      vec3 dn = uDown - n * dot(uDown, n); float dlen = length(dn);
      float run = 0.0, trail = 0.0; vec2 rq = vec2(9.0);
      if (dlen > 0.3) {
        dn /= dlen; vec3 sd = cross(n, dn);
        float s = dot(vP, sd) / uR * 8.0, tt = dot(vP, dn) / uR;
        float ci = floor(s); float cf = fract(s) - 0.5;
        vec3 hc = h3(vec3(ci, float(fi), 11.0));
        float isOn = step(hc.x, 0.3 * wet);
        float sp = mix(0.1, 0.25, hc.y) * (1.0 + 2.0 * uSoak);
        float head = mod(uTime * sp + hc.z * 7.0, 2.6) - 1.3;
        float wob = 0.1 * sin(tt * 12.0 + hc.z * 6.0);
        rq = vec2((cf - wob) / 0.14, (tt - head) / 0.024);
        run = isOn * (1.0 - smoothstep(0.75, 1.0, length(rq)));
        trail = isOn * step(tt, head) * exp(-(head - tt) * 4.0) * smoothstep(0.06, 0.0, abs(cf - wob));
      }
      // a drop: the steel seen through it (a little darker), a sharp point of light, a bright lower rim
      vec2 q = bead > run ? bq : rq;
      float hl = smoothstep(0.38, 0.05, length(q - vec2(-0.25, 0.3)));
      float lowRim = smoothstep(0.55, 0.95, length(q)) * smoothstep(0.0, 0.5, -q.y);
      float drop = max(bead, run);
      col = mix(col, vec4(uSteelLo * 0.7, 1.0), drop * 0.35);
      col = mix(col, vec4(1.0, 1.0, 1.0, 1.0), drop * clamp(hl * 0.95 + lowRim * 0.35, 0.0, 1.0));
      col = mix(col, vec4(uSteelHi * 1.1, 1.0), trail * 0.3 * (1.0 - drop));
      col = mix(col, vec4(uSteelLo * 0.6, 1.0), clamp(uSoak, 0.0, 1.0) * 0.2 * (1.0 - drop));
    }
    gl_FragColor = vec4(col.rgb, clamp(col.a, 0.0, 1.0));
  }`;

// ---------- the oath: light through the dents and cracks (additive, glows in the bloom pass) ----------
const LIGHT = `${COMMON}
  uniform vec3 uHot; uniform vec3 uGlow; uniform float uLevel; uniform float uFlare; uniform float uPass;
  void main(){
    int fi = faceOf(vP); vec3 n = uPl[fi].xyz;
    float e = edgeDist(vP, fi), inr = faceInr(fi), x = e / inr;
    vec3 fu, fv; faceBasis(n, fu, fv);
    float glow = 0.0;
    // (the cracks' own light comes from the fissure geometry; here: the dents' hot hearts, and the crit's flood)
    glow = dentHeat(vP, 1.0);
    float crack = 0.0;
    // the light breathes; a crit floods it, forcing the cracks wide and spilling over the plate
    float L = uLevel;
    vec3 wp = uWRot * vP / uR;
    float shim = 0.8 + 0.4 * fn(wp * 6.0 - vec3(0.0, uTime * 0.7, 0.0));
    float k1 = (crack * 2.6 + glow * 1.3) * L * shim;
    float flood = uFlare * (0.25 + 0.75 * exp(-e * 9.0)) * shim * (1.0 - 0.6 * smoothstep(0.4, 0.9, x));
    vec3 c = mix(uGlow, uHot, clamp(crack * 0.8 + glow * 0.4, 0.0, 1.0)) * k1 + mix(uGlow, uHot, 0.5) * flood;
    gl_FragColor = vec4(c * uPass, 1.0);
  }`;

// ---------- the fissures: real V-shaped cracks cut down into the plate, a seam of light at the bottom ----------
// Each crack segment is two walls meeting at a floor line below the surface. They are drawn after the plate without
// a depth test, and only where the view ray enters through that crack's opening; the near wall faces away and hides
// itself, so the far wall and the glowing seam read as a real fissure from any angle.
const FISSURE_VERT = `attribute vec3 aA; attribute vec3 aB; attribute vec2 aW; attribute vec3 aN; attribute vec3 aWN; attribute float aT;
  varying vec3 vL; varying vec3 vCam; varying vec3 vA; varying vec3 vB; varying vec2 vWd; varying vec3 vN; varying vec3 vWN; varying float vT;
  #include <common>
  #include <logdepthbuf_pars_vertex>
  void main(){
    // everything in the die's own frame: the camera is brought into it
    vL = position; vCam = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
    vA = aA; vB = aB; vWd = aW; vN = aN; vWN = aWN; vT = aT;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }`;
const FISSURE_FRAG = `uniform vec3 uHot; uniform vec3 uGlow; uniform vec3 uSteelLo; uniform float uLevel; uniform float uFlare; uniform float uPass; uniform float uTime;
  varying vec3 vL; varying vec3 vCam; varying vec3 vA; varying vec3 vB; varying vec2 vWd; varying vec3 vN; varying vec3 vWN; varying float vT;
  #include <logdepthbuf_pars_fragment>
  void main(){
    #include <logdepthbuf_fragment>
    vec3 N = normalize(vN), WN = normalize(vWN);
    vec3 rd = normalize(vL - vCam);
    if (dot(WN, -rd) <= 0.0) discard;                          // the near wall: seen from behind, hidden
    float dn = dot(rd, N); if (dn > -1e-4) discard;            // the ray must go into the plate
    vec3 sp = vCam + rd * (dot(vA - vCam, N) / dn);            // where it crosses the surface
    vec3 ba = vB - vA; float h = clamp(dot(sp - vA, ba) / max(1e-8, dot(ba, ba)), 0.0, 1.0);
    vec3 dv = sp - vA - ba * h; dv -= N * dot(dv, N);
    if (length(dv) > mix(vWd.x, vWd.y, h) * 1.05) discard;    // only through this crack's opening
    float g = pow(clamp(vT, 0.0, 1.0), 2.2);                   // brighter toward the seam at the bottom
    float shim = 0.85 + 0.15 * sin(uTime * 3.0 + dot(vL, vec3(37.0, 21.0, 13.0)));
    float L = (uLevel * 1.4 + 2.5 * uFlare) * shim;
    vec3 light = mix(uGlow, uHot, g) * (0.25 + 2.2 * g) * L;
    vec3 c = uSteelLo * 0.35 * (1.0 - g) + light;
    gl_FragColor = vec4(uPass < 0.5 ? light * 0.9 : c, 1.0);
  }`;

function fissureGeometry(poly, segA, segB, nSeg, k, onPlate) {
  const P = [], A = [], B = [], W = [], N = [], WN = [], T = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), m = new THREE.Vector3(), perp = new THREE.Vector3();
  const push = (p, n, wn, t, wA, wB) => { P.push(p.x, p.y, p.z); A.push(a.x, a.y, a.z); B.push(b.x, b.y, b.z); W.push(wA, wB); N.push(n.x, n.y, n.z); WN.push(wn.x, wn.y, wn.z); T.push(t); };
  // segments can run over an edge: cut each into short pieces, each laid on the face under its middle
  const pieces = [];
  const sa = new THREE.Vector3(), sb = new THREE.Vector3();
  for (let i = 0; i < nSeg; i++) {
    sa.set(segA[i].x, segA[i].y, segA[i].z); sb.set(segB[i].x, segB[i].y, segB[i].z);
    const K = 4;
    for (let j = 0; j < K; j++) {
      const p0 = sa.clone().lerp(sb, j / K), p1 = sa.clone().lerp(sb, (j + 1) / K);
      const mid = p0.clone().add(p1).multiplyScalar(0.5), pl = onPlate(mid);
      const flat = (q) => q.addScaledVector(pl.n, -(pl.n.dot(q) - pl.d));     // onto that face's plane
      pieces.push([flat(p0), flat(p1), THREE.MathUtils.lerp(segA[i].w, segB[i].w, j / K), THREE.MathUtils.lerp(segA[i].w, segB[i].w, (j + 1) / K), pl.n]);
    }
  }
  for (const [pa, pb, w0, w1, n] of pieces) {
    a.copy(pa); b.copy(pb);
    const wA = Math.max(w0 * k, poly.R * 0.002), wB = Math.max(w1 * k, poly.R * 0.002);
    if (w0 <= 0 && w1 <= 0) continue;
    perp.crossVectors(n, b.clone().sub(a)).normalize();
    const dA = wA * 2.2, dB = wB * 2.2, lift = poly.R * 0.001;
    const fa = a.clone().addScaledVector(n, -dA), fb = b.clone().addScaledVector(n, -dB);
    for (const sgn of [1, -1]) {
      const la = a.clone().addScaledVector(perp, sgn * wA).addScaledVector(n, lift), lb = b.clone().addScaledVector(perp, sgn * wB).addScaledVector(n, lift);
      // the wall's inner face looks across the crack (toward the other lip) and up
      const wn = perp.clone().multiplyScalar(-sgn * dA).addScaledVector(n, wA).normalize();
      for (const [p, t] of [[la, 0], [lb, 0], [fb, 1], [la, 0], [fb, 1], [fa, 1]]) push(p, n, wn, t, wA, wB);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(A, 3)); g.setAttribute('aB', new THREE.Float32BufferAttribute(B, 3));
  g.setAttribute('aW', new THREE.Float32BufferAttribute(W, 2)); g.setAttribute('aN', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('aWN', new THREE.Float32BufferAttribute(WN, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(T, 1));
  return g;
}

/** The faces whose normals face `axis`: their outline is one closed loop of edges round the die (a belt). */
function belt(poly, axis) {
  const up = poly.planes.map((p) => p.n.dot(axis) > 0);
  const E = poly.edges.filter(([, , sh]) => up[sh[0]] !== up[sh[1]]).map(([i, j]) => [i, j]);
  if (!E.length) return [];
  const loop = [E[0][0], E[0][1]], used = new Set([0]);
  while (used.size < E.length) {
    const last = loop[loop.length - 1];
    const k = E.findIndex((e, idx) => !used.has(idx) && (e[0] === last || e[1] === last));
    if (k < 0) break;
    used.add(k); const nx = E[k][0] === last ? E[k][1] : E[k][0];
    if (nx === loop[0]) break;
    loop.push(nx);
  }
  return loop;
}

/** A crimson cord texture: two strands twisted together. */
let cordTex = null;
function cordTexture() {
  if (cordTex) return cordTex;
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#b3261e'; x.fillRect(0, 0, 64, 64);
  for (let i = -64; i < 128; i += 16) {
    const gr = x.createLinearGradient(i, 0, i + 16, 0);
    gr.addColorStop(0, 'rgba(60,0,0,0.75)'); gr.addColorStop(0.35, 'rgba(255,120,100,0.25)'); gr.addColorStop(0.6, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(60,0,0,0.75)');
    x.save(); x.translate(i, 0); x.transform(1, 0, 0.9, 1, 0, 0); x.fillStyle = gr; x.fillRect(0, -64, 16, 192); x.restore();
  }
  // fine fibres
  x.globalAlpha = 0.18; x.strokeStyle = '#ffd0c0';
  for (let i = 0; i < 40; i++) { const y = Math.random() * 64, xx = Math.random() * 64; x.beginPath(); x.moveTo(xx, y); x.lineTo(xx + 6, y + 5); x.stroke(); }
  cordTex = new THREE.CanvasTexture(c);
  cordTex.wrapS = cordTex.wrapT = THREE.RepeatWrapping;
  cordTex.colorSpace = THREE.SRGBColorSpace;
  return cordTex;
}

/** A tube of fixed topology whose spine moves every frame (the cord's loose ends). */
function liveTube(nPts, radius, radial, mat) {
  const nv = nPts * (radial + 1);
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = [];
  for (let i = 0; i < nPts; i++) for (let r = 0; r <= radial; r++) { const k = i * (radial + 1) + r; uv[k * 2] = i / (nPts - 1); uv[k * 2 + 1] = r / radial; }
  for (let i = 0; i + 1 < nPts; i++) for (let r = 0; r < radial; r++) {
    const a = i * (radial + 1) + r, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  const T = new THREE.Vector3(), Nn = new THREE.Vector3(), B = new THREE.Vector3(), P = new THREE.Vector3();
  m.setSpine = (pts, taper = 1) => {
    Nn.set(0, 0, 1);
    for (let i = 0; i < nPts; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(nPts - 1, i + 1)];
      T.copy(b).sub(a).normalize();
      B.crossVectors(T, Nn); if (B.lengthSq() < 1e-6) B.crossVectors(T, P.set(1, 0, 0));
      B.normalize(); Nn.crossVectors(B, T).normalize();
      const rr = radius * (1 - (1 - taper) * (i / (nPts - 1)));
      for (let r = 0; r <= radial; r++) {
        const an = (r / radial) * Math.PI * 2, c = Math.cos(an), s = Math.sin(an), k = (i * (radial + 1) + r) * 3;
        const nx = Nn.x * c + B.x * s, ny = Nn.y * c + B.y * s, nz = Nn.z * c + B.z * s;
        nor[k] = nx; nor[k + 1] = ny; nor[k + 2] = nz;
        pos[k] = pts[i].x + nx * rr; pos[k + 1] = pts[i].y + ny * rr; pos[k + 2] = pts[i].z + nz * rr;
      }
    }
    g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true;
  };
  return m;
}

export function oath(poly, o, geometry) {
  const g = new THREE.Group();
  const R = poly.R, k = R / 1.25;
  const rand = seeded(poly.verts.length * 31 + poly.planes.length * 7 + 5);
  const [hot, glowC] = o.light || ['#fff6dc', '#ffc85a'];

  // dents: where the blows landed (near the corners and edges, never in the middle of a face)
  const dents = Array.from({ length: ND }, () => new THREE.Vector4(0, 0, 0, 0));
  const nDent = Math.min(ND, o.dents ?? Math.max(3, Math.round(poly.planes.length * 0.4)));
  // spread over the die (farthest-point sampling): on an edge (a blow that caught the ridge) or near a corner
  const cand = [];
  for (const [i, j] of poly.edges) for (const u of [0.3, 0.5, 0.7]) cand.push(poly.verts[i].clone().lerp(poly.verts[j], u));
  const chosen = [];
  for (let i = 0; i < nDent && cand.length; i++) {
    let best = null, bd = -1;
    for (let c = 0; c < cand.length; c++) {
      const d = chosen.length ? Math.min(...chosen.map((q) => q.distanceTo(cand[c]))) : rand();
      const score = d * (0.75 + 0.5 * rand());
      if (score > bd) { bd = score; best = c; }
    }
    chosen.push(cand.splice(best, 1)[0]);
  }
  chosen.forEach((p, i) => dents[i].set(p.x, p.y, p.z, R * (0.09 + rand() * 0.06)));
  // cracks: from each dent a few jagged branches walk over the plate (over its edges too), steering round the middle
  // of every face where the numeral sits, tapering to nothing
  const segA = Array.from({ length: NSEG }, () => new THREE.Vector4()), segB = Array.from({ length: NSEG }, () => new THREE.Vector4());
  let nSeg = 0;
  const onPlate = (q) => { let bi = 0, bs = -1e9; poly.planes.forEach((pl, i) => { const s2 = pl.n.dot(q) - pl.d; if (s2 > bs) { bs = s2; bi = i; } }); const pl = poly.planes[bi]; q.addScaledVector(pl.n, -(pl.n.dot(q) - pl.d)); return pl; };
  const inrOf = (pl) => { if (pl.inr != null) return pl.inr; const c = pl.n.clone().multiplyScalar(pl.d); let m = 1e9;
    for (const q of poly.planes) {
      // Parallel planes never meet this face. Opposite normals can round below -1.
      const cc = pl.n.dot(q.n);
      if (Math.abs(cc) > 0.9999) continue;
      m = Math.min(m, (q.d - q.n.dot(c)) / Math.sqrt(1 - cc * cc));
    }
    return (pl.inr = m); };
  const perDent = Math.max(2, Math.floor(NSEG / Math.max(1, chosen.length) / 7));
  for (const c of chosen) {
    for (let b = 0; b < perDent && nSeg < NSEG; b++) {
      const p0 = c.clone(); let pl = onPlate(p0);
      const dir = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5);
      const steps = 5 + Math.floor(rand() * 4), step = R * (0.075 + rand() * 0.03);
      let w = R * (0.022 + rand() * 0.01);
      for (let s2 = 0; s2 < steps && nSeg < NSEG; s2++) {
        dir.addScaledVector(pl.n, -dir.dot(pl.n));
        // steer away from the face's middle
        const ctr = pl.n.clone().multiplyScalar(pl.d), away = p0.clone().sub(ctr);
        const dc = away.length() / inrOf(pl); away.normalize();
        dir.normalize().add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.8)).addScaledVector(away, dc < 0.7 ? 2.0 * (1 - dc / 0.7) : 0);
        dir.addScaledVector(pl.n, -dir.dot(pl.n)).normalize();
        const p1 = p0.clone().addScaledVector(dir, step); pl = onPlate(p1);
        const w1 = w * (s2 + 1 >= steps ? 0 : 0.82);
        segA[nSeg].set(p0.x, p0.y, p0.z, w); segB[nSeg].set(p1.x, p1.y, p1.z, w1); nSeg++;
        // a short side branch now and then
        if (rand() < 0.35 && nSeg < NSEG && s2 + 1 < steps) {
          const bd = dir.clone().applyAxisAngle(pl.n, (rand() < 0.5 ? -1 : 1) * (0.6 + rand() * 0.5));
          const p2 = p1.clone().addScaledVector(bd, step * 0.8); onPlate(p2);
          segA[nSeg].set(p1.x, p1.y, p1.z, w1 * 0.7); segB[nSeg].set(p2.x, p2.y, p2.z, 0); nSeg++;
        }
        p0.copy(p1); w = w1;
      }
    }
  }
  const U = { uDent: { value: dents }, uSegA: { value: segA }, uSegB: { value: segB }, uNSeg: { value: nSeg }, uCracks: { value: o.cracks ?? 1 }, uLevel: { value: 1 } };

  // 1) the plate
  const plateU = {
    ...U, uGold: { value: new THREE.Color(o.gold || '#c9a04a') }, uSteelHi: { value: new THREE.Color(o.steelHi || '#e4e8ee') }, uSteelLo: { value: new THREE.Color(o.steelLo || '#3b3f46') },
    uWet: { value: o.wet ?? 0.6 }, uSoak: { value: 0 },
  };
  g.add(skin(poly, geometry, PLATE, plateU, { scale: 1.002, order: 10 }));

  // 2) the oath-light
  const lightU = { ...U, uHot: { value: new THREE.Color(hot) }, uGlow: { value: new THREE.Color(glowC) }, uFlare: { value: 0 }, uPass: { value: 1 } };
  const light = bloom(skin(poly, geometry, LIGHT, lightU, { scale: 1.003, blend: 'light', order: 12 }));
  const lightTick = light.onBeforeRender;
  light.onBeforeRender = (...a) => { lightTick(...a); lightU.uPass.value = inBloom() ? 0.9 + 0.8 * lightU.uFlare.value : 1; };
  g.add(light);
  // 2b) the fissures: the cracks cut for real, light at the bottom of each
  const fisU = { uHot: lightU.uHot, uGlow: lightU.uGlow, uSteelLo: plateU.uSteelLo, uLevel: U.uLevel, uFlare: lightU.uFlare, uPass: { value: 1 }, uTime: { value: 0 } };
  const fissures = bloom(new THREE.Mesh(fissureGeometry(poly, segA, segB, nSeg, o.cracks ?? 1, onPlate),
    new THREE.ShaderMaterial({ uniforms: fisU, vertexShader: FISSURE_VERT, fragmentShader: FISSURE_FRAG, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide })));
  fissures.renderOrder = 11; fissures.frustumCulled = false; fissures.name = 'fissures';
  fissures.onBeforeRender = () => { fisU.uPass.value = inBloom() ? 0 : 1; fisU.uTime.value = clock(); };
  g.add(fissures);
  const hm = halo(poly, glowC, { reach: 0.4, inner: 0.0, intensity: 0 });
  g.add(hm);
  const haloU = hm.material.uniforms;   // (kept: Dice So Nice's glow pass swaps materials while it renders)

  // 3) the cord: round the die's seams, knotted at a corner, the ends hanging
  const lv = levelFrame(g);
  let tails = [], knotLocal = null;
  if (o.cordOn !== false) {
    const axis = new THREE.Vector3(0.31, 0.83, 0.47).normalize();
    const loop = belt(poly, axis);
    if (loop.length >= 3) {
      const cr = 0.032 * k;
      const pts = loop.map((vi) => {
        const v = poly.verts[vi];
        return v.clone().add(v.clone().normalize().multiplyScalar(cr * 0.6));
      });
      // round the corners off a little (the cord bends over them), sitting on the edge ridge
      const path = [];
      const vn = (v) => v.clone();
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const mid = a.clone().lerp(b, 0.5), out = mid.clone().normalize();
        // bulge a hair outward mid-edge (the cord is taut over the ridge)
        for (let s = 0; s < 8; s++) { const u = s / 8; path.push(vn(a).lerp(b, u).addScaledVector(out, cr * 0.3 * Math.sin(Math.PI * u))); }
      }
      const curve = new THREE.CatmullRomCurve3(path, true, 'centripetal');
      const len = curve.getLength();
      const tex = cordTexture().clone(); tex.needsUpdate = true;
      tex.repeat.set(len / (0.05 * k), 1);
      const cordMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: tex, roughness: 0.72, metalness: 0, bumpMap: tex, bumpScale: 1.5 });
      if (o.cord) cordMat.color.set(o.cord);
      const band = new THREE.Mesh(new THREE.TubeGeometry(curve, loop.length * 16, cr, 7, true), cordMat);
      band.castShadow = true; band.name = 'cord';
      g.add(band);
      // where the cord's ends meet, on the loop's highest corner (seen from `axis`): a gold clasp, a low domed boss
      // with a fine rim, tucked over the corner (no loose ends: hanging tails read as untidy)
      const kv = pts.reduce((best, p) => (p.dot(axis) > best.dot(axis) ? p : best), pts[0]);
      const nk = kv.clone().normalize();
      const goldMat = new THREE.MeshStandardMaterial({ color: o.gold || '#c9a04a', metalness: 0.85, roughness: 0.3, emissive: new THREE.Color('#3a2400') });
      const clasp = new THREE.Group();
      const dome = new THREE.Mesh(new THREE.SphereGeometry(cr * 2.1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.45, 1), goldMat);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(cr * 2.1, cr * 0.32, 8, 32).rotateX(Math.PI / 2), goldMat);
      dome.castShadow = rim.castShadow = true;
      clasp.add(dome, rim);
      clasp.position.copy(kv).addScaledVector(nk, cr * 0.35);
      clasp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nk);
      g.add(clasp);
    }
  }

  // 4) drops falling off the lowest corner, and (crit) steam
  const ND2 = 6, NS = 24;
  const drops = cloud(ND2, { tex: glowTexture(), order: 15 });
  const steam = cloud(NS, { tex: wispTexture(), order: 16 });
  lv.add(drops, steam);
  const D = Array.from({ length: ND2 }, () => ({ age: rnd01() * 3, life: 0, p: new THREE.Vector3(), vy: 0, phase: 0 }));
  const S = Array.from({ length: NS }, () => ({ age: 9, life: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, rot: 0 }));
  const steamTex = null;

  // ---------- life ----------
  const breath = o.breath ?? 6, ph = rand() * 6.28;
  let flareAt = -1e9, flareK = 1, flareRise = 0, soakAt = -1e9, soakK = 0, steamAt = -1e9, steamK = 1, sputAt = -1e9, sputDur = 0, last = null;
  const flares = [];
  /** The crit: the light gathers for `rise` seconds, then blazes (k), holds a moment and settles. Several can overlap. */
  g.userData.oathFlare = (kk = 1, rise = 0) => { flares.push({ at: clock(), k: kk, rise }); if (flares.length > 6) flares.shift(); };
  g.userData.oathSoak = (kk = 1) => { soakAt = clock(); soakK = kk; };
  g.userData.oathSteam = (kk = 1) => { steamAt = clock(); steamK = kk; };
  /** The fumble: the light gutters like a wet candle for `dur` seconds, then comes back. */
  g.userData.oathSputter = (dur = 2.5) => { sputAt = clock(); sputDur = dur; };
  const flareEnv = (t) => {
    let f = 0;
    for (const F of flares) {
      const a = t - F.at - F.rise;
      let v = 0;
      if (a < 0) { const r = 1 + a / Math.max(1e-3, F.rise); v = r > 0 ? 0.3 * r * r : 0; }
      else if (a < 0.08) v = 0.3 + 0.7 * (a / 0.08);
      else if (a < 0.5) v = 1;
      else if (a < 2.3) v = Math.pow(1 - (a - 0.5) / 1.8, 2.5);
      f = Math.max(f, v * F.k);
    }
    return f;
  };
  const sputter = (t) => {
    const a = t - sputAt; if (a < 0 || a > sputDur) return 1;
    const u = a / sputDur, dip = Math.sin(Math.PI * Math.min(1, u * 1.15));
    const flick = 0.55 + 0.45 * Math.sin(t * 31) * Math.sin(t * 17.3 + 1.0);
    return 1 - dip * (0.85 - 0.3 * flick * (1 - u));
  };
  const wq = new THREE.Quaternion(), iq = new THREE.Quaternion(), tmp = new THREE.Vector3(), lp = new THREE.Vector3(), down = new THREE.Vector3(), inv = new THREE.Matrix4();
  const wpos = new THREE.Vector3(), lastW = new THREE.Vector3(); let haveW = false;
  const waterC = new THREE.Color('#dff1ff'), steamC = new THREE.Color('#f4f1ea');

  const pushOut = (p, margin) => {
    // p in level frame -> die frame, push outside every face, back
    lp.copy(p).applyQuaternion(iq);
    let worst = -1e9, wi = -1;
    for (let i = 0; i < poly.planes.length; i++) { const s = poly.planes[i].n.dot(lp) - poly.planes[i].d - margin; if (s > worst) { worst = s; wi = i; } }
    if (worst < 0) lp.addScaledVector(poly.planes[wi].n, -worst);
    p.copy(lp.applyQuaternion(wq));
  };

  drops.onBeforeRender = (renderer, scene, camera) => {
    lv.level();
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    const f = flareEnv(t) * flareK;
    const level = (0.78 + 0.22 * Math.sin((t / breath) * Math.PI * 2 + ph)) * sputter(t) + 2.6 * f;
    U.uLevel.value = level;
    lightU.uFlare.value = f;
    haloU.uI.value = 0.9 * f + 0.22 * level;
    const sa = t - soakAt;
    plateU.uSoak.value = sa >= 0 && sa < 6 ? soakK * (sa < 0.3 ? sa / 0.3 : Math.max(0, 1 - (sa - 0.3) / 5.7)) : 0;

    g.getWorldQuaternion(wq); iq.copy(wq).invert();
    inv.copy(g.matrixWorld).invert();
    down.set(0, -1, 0).transformDirection(inv);
    const floor = -floorDepth(poly, down);
    const sc = g.matrixWorld.getMaxScaleOnAxis() || 1;
    g.getWorldPosition(wpos);
    tmp.copy(wpos).sub(lastW).divideScalar(sc);
    const moved = haveW ? tmp.clone() : new THREE.Vector3();
    lastW.copy(wpos); haveW = true;

    // the cord's loose ends: verlet chains hanging from the knot
    if (knotLocal) {
      const anchor = knotLocal.clone().applyQuaternion(wq);
      for (const tl of tails) {
        const { P, Q, L } = tl;
        if (!tl.init) { P.forEach((p, i) => { p.copy(anchor).add(tmp.set(tl.side * 0.3 * L * i, -L * i * 0.8, 0.2 * L * i)); Q[i].copy(p); }); tl.init = true; }
        const sway = Math.sin(t * 0.9 + tl.side) * 0.0004 * k;
        for (let i = 1; i < P.length; i++) {
          const p = P[i], q = Q[i];
          const vx = (p.x - q.x) * 0.96 - moved.x, vy = (p.y - q.y) * 0.96 - moved.y, vz = (p.z - q.z) * 0.96 - moved.z;
          q.copy(p);
          p.x += vx + sway * tl.side; p.y += vy - 9.8 * dt * dt * 1.2; p.z += vz;
        }
        P[0].copy(anchor); Q[0].copy(anchor);
        for (let it = 0; it < 4; it++) {
          for (let i = 1; i < P.length; i++) {
            const a = P[i - 1], b = P[i];
            tmp.copy(b).sub(a); const d = tmp.length() || 1e-6, diff = (d - L) / d;
            if (i === 1) b.addScaledVector(tmp, -diff); else { a.addScaledVector(tmp, diff * 0.5); b.addScaledVector(tmp, -diff * 0.5); }
          }
          for (let i = 1; i < P.length; i++) { pushOut(P[i], 0.03 * k); if (P[i].y < floor + 0.03 * k) P[i].y = floor + 0.03 * k; }
        }
        // the first link leaves the knot sideways, not straight down (it is tied)
        tl.mesh.setSpine(P, 0.85);
        const e1 = P[P.length - 1], e0 = P[P.length - 2];
        tl.tip.position.copy(e1);
        tl.tip.quaternion.setFromUnitVectors(tmp.set(0, 1, 0), lp.copy(e0).sub(e1).normalize());
      }
    }

    // a drop gathers on the lowest corner, swells, lets go
    let n = 0;
    let lowV = poly.verts[0], lowD = -1e9;
    for (const v of poly.verts) { const d = v.dot(down); if (d > lowD) { lowD = d; lowV = v; } }
    const wet = plateU.uWet.value + plateU.uSoak.value;
    D.forEach((d, i) => {
      d.age += dt;
      if (d.age > d.life) {
        d.age = 0; d.life = 1.6 + rnd01() * 2.5; d.phase = 0; d.vy = 0;
        // gather on a low corner (the lowest, or one of the lower ones)
        const v = i === 0 ? lowV : poly.verts[Math.floor(rnd01() * poly.verts.length)];
        d.p.copy(v).applyQuaternion(wq);
        if (i !== 0 && d.p.y > floor + R * 0.9) d.life = 0.01;           // only corners low on the die drip
        d.p.y -= 0.02 * k;
      }
      const u = d.age / d.life;
      let s = 0, a = 0;
      if (u < 0.7) { s = (0.02 + 0.05 * (u / 0.7)) * k; a = 0.9; }        // swelling
      else { d.vy -= 9.8 * dt * 0.6; d.p.y += d.vy * dt; s = 0.06 * k; a = d.p.y > floor ? 0.9 : 0; }
      a *= Math.min(1, wet * 1.5);
      drops.fill(n++, d.p.x, d.p.y - s * 0.4, d.p.z, waterC.r, waterC.g, waterC.b, a * 0.9, s * 1.6);
    });
    // steam off the hot plate after the crit
    const st = t - steamAt;
    let ns = 0;
    S.forEach((m) => {
      m.age += dt;
      if (m.age > m.life && st >= 0 && st < 2.6 * steamK && rnd01() < 0.4 + 0.6 * steamK) {
        m.age = 0; m.life = 1.2 + rnd01() * 1.4;
        const v = poly.verts[Math.floor(rnd01() * poly.verts.length)];
        m.p.copy(v).multiplyScalar(0.6 + rnd01() * 0.4).applyQuaternion(wq);
        if (m.p.y < floor + 0.3 * R) m.p.y += 0.5 * R;
        m.v.set((rnd01() - 0.5) * 0.15, 0.35 + rnd01() * 0.3, (rnd01() - 0.5) * 0.15).multiplyScalar(R);
        m.s = R * (0.35 + rnd01() * 0.3); m.rot = rnd01() * 6;
      }
      if (m.age > m.life) { steam.fill(ns++, 0, 0, 0, 0, 0, 0, 0, 0); return; }
      m.p.addScaledVector(m.v, dt); m.v.x += Math.sin(t * 2 + m.rot) * 0.02 * R * dt;
      const u = m.age / m.life;
      steam.fill(ns++, m.p.x, m.p.y, m.p.z, steamC.r, steamC.g, steamC.b, Math.sin(Math.PI * u) * 0.16 * Math.min(1, steamK), m.s * (0.5 + 0.9 * u), m.rot + u);
    });
    drops.flush(renderer, camera);
    steam.flush(renderer, camera);
  };
  return g;
}

function rnd01() { return Math.random(); }
