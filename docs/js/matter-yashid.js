// =====================================================================================================
// YASHID: a die made of an illuminated codex (sculpt kind `codex`). Its faces are vellum lit from within: a gold
// armillary turns inside around a lapis "eye of Ioun", and its rings show through the lit vellum as soft moving
// shadows. Every face is bordered in burnished gold leaf with lapis bosses at the corners, and in its margins gold script
// writes itself, line after line, a bright quill-point running ahead of the ink, then fades and is written again.
// On the d20 only, three Ioun stones (amber rhomboid, lapis prism, rose spindle; gold runes on their girdles) ride
// crossing orbits of light round the die, shedding sparks; motes
// of knowledge and scraps of paper drift up around it.
// A crit (fx-yashid `_yashidIlluminate`) calls userData.codexFlare(k): the stones spin up, the ring blazes, the vellum
// floods with light and every margin is written at once. A fumble (`_yashidInk`) calls userData.codexBlot(): ink
// bleeds through the vellum and the stones drop out of their orbit onto the table, then sheepishly float back up.
//
// Options: { "kind": "codex", "gold": leaf colour, "hot": fresh-ink / glint colour, "lapis": boss + orb colour,
//   "umber": shadow colour, "light": vellum glow colour, "amber": [hot, amber, deep] stones, "ring": ring colour,
//   "cycle": seconds per writing cycle, "orbit": orbit radius (die radii), "stones": count (default 3),
//   "motes": amount 0..2, "glow": inner light 0..2 }
// Note: matter.js imports this module and we import matter.js back (a cycle): only touch the imports inside
// functions, never at the top level (they are not initialised yet when this module is evaluated).
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';
import { clock, glowTexture, shaderMaterial } from './sculpt.js';
import { skin, cloud, levelFrame, halo, bloom, rnd, floorDepth } from './matter.js';

/** Is the host rendering its glow (bloom) pass right now? (Dice So Nice's flag; Dice Forge mirrors it.) */
const inBloom = () => ((globalThis.game?.dice3d?.uniforms?.globalBloom || globalThis.diceScene?.globalBloom)?.value ?? 0) > 0.5;

const CODEX_SKIN = `uniform float uIn[20]; uniform float uHalf; uniform float uCycle;
  uniform vec3 uGold; uniform vec3 uHot; uniform vec3 uLapis; uniform vec3 uUmber; uniform vec3 uLight;
  uniform vec3 uRingN[3]; uniform float uRingR[3]; uniform float uGlow;
  uniform float uFlare; uniform float uPass; uniform float uBlot; uniform vec3 uBlotO; uniform vec3 uInk;
  // distance (radii) to the nearest edge of face fi, and the face across it
  float edgeNear(vec3 p, int fi, out int nj){ vec3 ni = uPl[fi].xyz; float m = 1e9; nj = fi;
    for (int j = 0; j < 20; j++) { if (j >= uNP) break; if (j == fi) continue;
      vec3 q = uPl[j].xyz; float c = dot(ni, q); float d = (uPl[j].w - dot(q, p)) / sqrt(max(1e-3, 1.0 - c * c));
      if (d < m) { m = d; nj = j; } }
    return max(m, 0.0) / uR; }
  float seg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
  // a line of Ioun's script: clean constructed glyphs (a stem plus one or two strokes: bars, a diagonal, an arm, a
  // ring) at an even stroke width, like an inscription band. X runs along the line in x-heights, y = 0 on the
  // baseline, 1 at the x-height.
  float script(float X, float y, float seed, float w){
    float cell = floor(X / 0.95), lx = fract(X / 0.95) * 0.95;
    vec3 r = h3(vec3(cell, seed, 3.1)), r2 = h3(vec3(cell, seed, 7.3));
    if (r.x > 0.84) return 0.0;                                    // a space between words
    vec2 p = vec2(lx, y);
    float L = 0.16, Rt = 0.66, M = 0.41;
    float top = r2.z > 0.78 ? 1.42 : 1.0;                          // an occasional tall letter
    float sx = r.y < 0.42 ? L : r.y < 0.84 ? Rt : M;
    float d = seg(p, vec2(sx, 0.0), vec2(sx, top));
    if (r2.x < 0.4) d = min(d, seg(p, vec2(L, 1.0), vec2(Rt, 1.0)));                       // top bar
    else if (r2.x < 0.62) d = min(d, seg(p, vec2(L, 0.0), vec2(Rt, 1.0)));                 // diagonal
    else if (r2.x < 0.8) d = min(d, abs(length((p - vec2(M, 0.5)) * vec2(1.0, 1.15)) - 0.27));  // ring
    if (r2.y < 0.3) d = min(d, seg(p, vec2(L, 0.5), vec2(Rt, 0.5)));                       // middle bar
    else if (r2.y < 0.52) d = min(d, seg(p, vec2(L, 0.0), vec2(Rt, 0.0)));                 // base bar
    else if (r2.y < 0.7) d = min(d, seg(p, vec2(sx, 1.0), vec2(sx < M ? Rt : L, 0.45)));   // an arm
    float ink = smoothstep(0.07 + w, 0.07 - w, d);
    if (r.z > 0.9) ink = max(ink, smoothstep(0.085 + w, 0.085 - w, length(p - vec2(M, 1.32))));   // a dot above
    return ink;
  }
  vec4 over(vec4 dst, vec3 c, float a){ return vec4(c * a + dst.rgb * (1.0 - a), a + dst.a * (1.0 - a)); }
  void main(){
    int fi = faceOf(vP); vec3 n = uPl[fi].xyz;
    int nj; float e = edgeNear(vP, fi, nj);
    float inr = uIn[fi];
    vec3 nb = uPl[nj].xyz;
    vec3 up = normalize(nb - n * dot(n, nb));                     // toward the nearest edge (up, for its margin line)
    vec3 rt = cross(up, n);                                        // along it (the writing direction)
    float s = dot(vP, rt) / uR;
    float cd = cornerDist(vP);
    vec3 dl = normalize(vP - uCam);                                // the view ray, going into the die
    float calm = smoothstep(inr * 0.34, inr * 0.62, e);           // 1 over the numeral
    float t = uTime;
    vec3 wn = normalize(vWN), wv = normalize(vWV);
    float lit = 0.7 + 0.3 * max(0.0, dot(wn, normalize(vec3(0.3, 1.0, 0.25))));
    float spec = pow(max(0.0, dot(reflect(-wv, wn), normalize(vec3(-0.25, 1.0, 0.35)))), 18.0);
    vec4 o = vec4(0.0); vec3 glow = vec3(0.0); float ga = 0.0;

    // 1) light through the vellum: the thin margins glow, breathing; the armillary inside throws its shadow on it
    float breath = 0.85 + 0.15 * sin(t * 1.1);
    float L = uGlow * breath * (0.1 + 0.5 * exp(-e * 11.0)) * (1.0 - 0.97 * calm) + uFlare * (0.55 + 0.35 * exp(-e * 8.0)) * (1.0 - 0.45 * calm);
    float sh = 0.0;
    for (int i = 0; i < 3; i++) {
      vec3 N = uRingN[i]; float dn = dot(N, dl);
      if (abs(dn) < 1e-3) continue;
      float tau = -dot(N, vP) / dn;
      if (tau <= 0.0) continue;
      vec3 x = vP + dl * tau;
      float d = abs(length(x) / uR - uRingR[i]);
      float w = 0.012 + 0.03 * tau / uR;                           // deeper = softer
      sh = max(sh, smoothstep(w, w * 0.25, d) * exp(-tau / uR * 0.6));
    }
    // the lapis eye at the heart of it
    float dc = length(vP - dl * dot(vP, dl)) / uR;
    float orb = smoothstep(0.24, 0.17, dc);
    o = over(o, uLight, clamp(L, 0.0, 0.85));
    // the armillary's rings, gold lit by the core, seen softly through the vellum; the lapis eye shows when it blazes
    o = over(o, mix(uUmber, uGold, 0.6 + 0.4 * uFlare), sh * (0.3 + 0.4 * uFlare) * (1.0 - 0.7 * calm));
    o = over(o, uLapis * (1.0 + uFlare), orb * 0.75 * uFlare * (1.0 - 0.35 * calm));
    glow += uLight * L * 0.25 * (1.0 - calm); ga += L * 0.15 * (1.0 - calm);

    // 2) illumination: a gold rule round every face, lapis bosses ringed in gold at the corners
    float r1 = smoothstep(0.032, 0.024, e), r2 = 0.0;                         // one gold line on each edge (both faces meet in it)
    vec3 q = vP / uR * 60.0; vec3 ci = floor(q); vec3 hr = h3(ci + float(fi));
    float tw = pow(max(0.0, sin(t * (1.2 + 2.5 * hr.y) + hr.z * 40.0)), 8.0) * step(0.6, hr.x);
    float leaf = 0.82 + 0.25 * fn(q * 0.6) ;
    vec3 gc = uGold * lit * leaf + uHot * (spec * 1.3 + tw * 0.9);
    float rules = max(r1, r2) * (1.0 - smoothstep(0.055, 0.03, cd));
    o = over(o, gc, rules);
    float bk = uNP < 5 ? 0.0 : 1.0;                                // (no bosses on the d4: its numerals sit at the corners)
    float boss = smoothstep(0.05, 0.043, cd) * bk, bossRim = smoothstep(0.006, 0.0025, abs(cd - 0.057));
    bossRim *= bk;
    vec3 lap = uLapis * (0.7 + 0.5 * fn(q * 0.8)) + vec3(1.0) * spec * 0.6 + uHot * step(0.92, hr.y) * 0.5;
    o = over(o, lap, boss);
    o = over(o, gc, clamp(bossRim, 0.0, 1.0));
    glow += uHot * (spec + tw) * (rules + bossRim) * 0.6; ga += (spec + tw) * (rules + bossRim) * 0.4;

    // 3) the script, writing itself along the margins, line after line
    float h = 0.036;                                               // x-height (radii)
    float aa = clamp(fwidth(e) / h, 0.02, 0.4) * 0.8;
    float hd = 0.0, inkA = 0.0, fresh = 0.0;
    float seed = float(fi) * 7.0 + float(nj) * 13.0;
    float ph = fract(sin(seed * 12.9898) * 43758.5453);
    float tau = mod(t + ph * uCycle, uCycle);
    float tw2 = uCycle * 0.28;                                     // seconds to write one line
    for (int k = 0; k < 3; k++) {
      float base = 0.092 + float(k) * 0.072;
      if (base + 0.02 > inr * 0.4 || k > 0 || uNP < 5) break;            // (the d4's numerals live by its edges)
      float y = (base - e) / h;
      if (y < -0.9 || y > 1.9) continue;
      float u = (tau - float(k) * tw2) / tw2;                      // 0..1 while this line is being written
      float head = -uHalf + clamp(u, 0.0, 1.2) * 2.0 * uHalf;
      float fade = 1.0 - smoothstep(uCycle * 0.82, uCycle * 0.97, tau);
      float written = step(s, head) * step(0.0, u);
      float allIn = clamp(uFlare * 1.5, 0.0, 1.0);                 // a crit writes every margin at once
      written = max(written, allIn);
      float X = s / (h * 1.2) + seed * 3.7 + float(k) * 11.0;
      float ink = script(X, y, seed + float(k), aa);
      float fr = exp(-max(head - s, 0.0) * 30.0) * step(0.0, u) * step(u, 1.0);
      inkA = max(inkA, ink * written * max(fade, allIn));
      fresh = max(fresh, ink * written * fr + allIn * ink * 0.8);
      // the quill's point: a spark running ahead of the ink
      float yp = 0.5 + 0.36 * sin(head / h * 5.65 + 1.7 * sin((head / h + seed * 3.7 + float(k) * 11.0) * 1.3 + seed + float(k)));
      float sp = exp(-pow(length(vec2((s - head) / h, y - 0.5)) * 1.6, 2.0)) * step(0.0, u) * step(u, 1.0);
      hd = max(hd, sp);
    }
    vec3 inkC = mix(uGold * 0.82 * lit, uHot * 1.5, fresh);
    o = over(o, inkC, inkA);
    o = over(o, uHot * 1.6, clamp(hd, 0.0, 1.0) * 0.9);
    glow += uHot * (fresh * inkA * 1.2 + hd * 2.0); ga += fresh * inkA + hd;

    // 4) a fumble: ink bleeds through the vellum from one point, spreads, then soaks away
    if (uBlot > 0.0) {
      float ang = acos(clamp(dot(normalize(vP), uBlotO), -1.0, 1.0));
      float grow = 0.75 * (1.0 - exp(-uBlot * 2.4));
      vec3 bq = vP / uR * 3.5 + uBlotO * 5.0;
      float edge = grow * (0.7 + 0.5 * fbm(bq));
      float soak = 1.0 - smoothstep(1.7, 2.8, uBlot);
      float ink = smoothstep(edge, edge - 0.05, ang) * soak;
      // it bleeds into the vellum's fibres: a feathered blue stain beyond the wet edge
      float fibre = fn(vec3(s * 40.0, e * 6.0, float(fi)));
      float bleed = smoothstep(edge + 0.14 * (0.4 + fibre), edge, ang) * soak * (1.0 - ink);
      float sheen = pow(max(0.0, dot(reflect(-wv, wn), normalize(vec3(0.2, 1.0, 0.3)))), 30.0);
      o = over(o, mix(uInk, uLapis * 0.55, 0.35), bleed * 0.55);
      o = over(o, mix(uInk, uLapis * 0.5, 0.3 * fbm(bq * 2.0)) + vec3(0.45, 0.5, 0.7) * sheen, ink * 0.88);
    }

    if (uPass < 0.5) { gl_FragColor = vec4(glow, clamp(ga, 0.0, 1.0)); return; }
    if (o.a < 0.002) discard;
    gl_FragColor = vec4(o.rgb / o.a, o.a);
  }`;

// The Ioun stones: amber pebbles, brightest at their heart, a girdle of gold runes, a hard glint.
const STONE_VERT = `varying vec3 vN; varying vec3 vV; varying vec3 vO;
  void main(){ vO = position; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz);
    gl_Position = projectionMatrix * viewMatrix * w; }`;
const STONE_FRAG = `uniform vec3 uHot; uniform vec3 uAmber; uniform vec3 uDeep; uniform vec3 uRune; uniform float uF; uniform float uPass; uniform float uSeed; uniform float uS;
  varying vec3 vN; varying vec3 vV; varying vec3 vO;
  float hh(float x){ return fract(sin(x * 91.3458) * 47453.5453); }
  void main(){
    vec3 N = normalize(vN), V = normalize(vV);
    float ndv = abs(dot(N, V));
    vec3 c = mix(uDeep, uAmber, smoothstep(0.1, 0.8, ndv)) + uHot * pow(ndv, 5.0) * 0.9;
    float spec = pow(max(0.0, dot(reflect(-V, N), normalize(vec3(0.3, 1.0, 0.2)))), 40.0);
    // a ruled band of runes round its girdle, in Ioun's script (a stem plus one or two strokes per glyph)
    float a = atan(vO.z, vO.x) / 6.2832 + 0.5;
    float hb = uS * 0.24, yb = vO.y / hb;                        // -1..1 across the band
    float r = 0.0;
    float rule = smoothstep(0.16, 0.06, abs(abs(yb) - 1.0));
    if (abs(yb) < 0.85) {
      float cells = 9.0, cell = floor(a * cells), u = fract(a * cells);
      vec2 p = vec2((u - 0.18) / 0.64, (yb + 0.72) / 1.44);       // the glyph box, 0..1
      float k1 = hh(cell + uSeed * 7.0), k2 = hh(cell * 3.7 + uSeed * 1.3), k3 = hh(cell * 5.1 + uSeed * 2.9);
      float sx = k1 < 0.42 ? 0.1 : k1 < 0.84 ? 0.9 : 0.5;
      vec2 q; float d;
      #define SEG(pa, pb) q = p - (pa); d = min(d, length(q - ((pb) - (pa)) * clamp(dot(q, (pb) - (pa)) / dot((pb) - (pa), (pb) - (pa)), 0.0, 1.0)));
      d = 9.0;
      SEG(vec2(sx, 0.0), vec2(sx, 1.0))
      if (k2 < 0.4) { SEG(vec2(0.1, 1.0), vec2(0.9, 1.0)) } else if (k2 < 0.65) { SEG(vec2(0.1, 0.0), vec2(0.9, 1.0)) } else if (k2 < 0.85) { d = min(d, abs(length((p - vec2(0.5, 0.5)) * vec2(1.0, 1.2)) - 0.32)); }
      if (k3 < 0.35) { SEG(vec2(0.1, 0.5), vec2(0.9, 0.5)) } else if (k3 < 0.6) { SEG(vec2(0.1, 0.0), vec2(0.9, 0.0)) } else if (k3 < 0.8) { SEG(vec2(sx, 1.0), vec2(sx < 0.5 ? 0.9 : 0.1, 0.45)) }
      r = smoothstep(0.13, 0.07, d);
    }
    r = max(r, rule);
    float runes = r;
    vec3 col = c * (1.0 + uF * 1.5) + uRune * runes * (1.1 + 2.5 * uF) + vec3(1.0, 0.95, 0.85) * spec * 1.4;
    if (uPass < 0.5) col = (uHot * pow(ndv, 3.0) * 0.5 + uRune * runes * 0.8) * (0.4 + 1.6 * uF);
    gl_FragColor = vec4(col, 1.0);
  }`;

// The ring of light the stones ride: a fine line, brighter in the wake of each stone.
const RING_FRAG = `uniform vec3 uC; uniform vec3 uHot; uniform float uA[3]; uniform float uOn[3]; uniform float uI; uniform float uF; varying float vA; varying vec3 vN; varying vec3 vV;
  void main(){
    float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
    float trail = 0.0;
    for (int i = 0; i < 3; i++) { float d = mod(uA[i] - vA, 6.2832); trail += uOn[i] * (exp(-d * 2.2) + 0.6 * exp(-pow((6.2832 - d) * 9.0, 2.0))); }
    float a = f * (0.22 + 0.9 * trail) * uI * (1.0 + 2.5 * uF);
    gl_FragColor = vec4(mix(uC, uHot, clamp(trail * 0.6 + uF, 0.0, 1.0)) * a, a);
  }`;

/** A scrap of vellum with a few lines of script on it (drawn as light: the lines glow, the paper is faint). */
let scrapTex = null;
function scrapTexture() {
  if (scrapTex) return scrapTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(255,255,255,0.4)';   // additive: alpha is brightness (paper faint, its lines bright)
  x.beginPath(); x.moveTo(14, 10); x.lineTo(52, 14); x.lineTo(50, 54); x.lineTo(18, 51); x.lineTo(12, 30); x.closePath(); x.fill();
  x.strokeStyle = 'rgba(255,255,255,1)'; x.lineWidth = 2.2;
  for (const yy of [22, 30, 38, 46]) { x.beginPath(); x.moveTo(18, yy); for (let xx = 18; xx < 46; xx += 3) x.lineTo(xx, yy + Math.sin(xx * 0.9 + yy) * 1.6); x.stroke(); }
  return (scrapTex = new THREE.CanvasTexture(c));
}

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

export function codex(poly, o, geometry) {
  const g = new THREE.Group();
  const R = poly.R;
  const gold = o.gold || '#d9a83e', hot = o.hot || '#fff1bf', lapis = o.lapis || '#2a4f9e';
  const [aHot, aAmber, aDeep] = o.amber || ['#fff0b8', '#f5a630', '#6e2d06'];
  const ringCol = o.ring || '#ffd98a';
  const cycle = o.cycle ?? 9;

  // ---------- 1) the skin: vellum light, armillary shadows, gold leaf, script, ink ----------
  const inr = faceInradii(poly);
  const halfEdge = Math.max(...poly.edges.map(([i, j]) => poly.verts[i].distanceTo(poly.verts[j]))) / 2 / R;
  const ringN = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const U = {
    uIn: { value: Array.from({ length: 20 }, (_, i) => inr[i] ?? 0.3) }, uHalf: { value: halfEdge }, uCycle: { value: cycle },
    uGold: { value: new THREE.Color(gold) }, uHot: { value: new THREE.Color(hot) }, uLapis: { value: new THREE.Color(lapis) },
    uUmber: { value: new THREE.Color(o.umber || '#6b4316') }, uLight: { value: new THREE.Color(o.light || '#fff4d2') },
    uRingN: { value: ringN }, uRingR: { value: [0.58, 0.5, 0.42] }, uGlow: { value: o.glow ?? 1 },
    uFlare: { value: 0 }, uPass: { value: 1 }, uBlot: { value: 0 }, uBlotO: { value: new THREE.Vector3(0, 1, 0) }, uInk: { value: new THREE.Color(o.ink || '#121528') },
  };
  const sk = bloom(skin(poly, geometry, CODEX_SKIN, U, { scale: 1.003, order: 11 }));
  const skTick = sk.onBeforeRender;
  sk.onBeforeRender = (...a) => { skTick(...a); U.uPass.value = inBloom() ? 0 : 1; };
  g.add(sk);

  // ---------- 2) a soft glow around the die (off at rest; the crit blooms it) ----------
  const hm = halo(poly, ringCol, { reach: 0.45, inner: 0.0, intensity: 0 });
  g.add(hm);
  const haloU = hm.material.uniforms;

  // ---------- 3) the Ioun stones, d20 only (on every die they were too busy), in a level frame (world up) ----------
  // Three different stones, as in the books: an amber rhomboid, a lapis prism and a dusty-rose spindle, faceted, each
  // on its own tilted orbit (they cross like the rings of an armillary), each orbit a fine line of light brightest in
  // its stone's wake.
  const lv = levelFrame(g);
  const outside = o.outside ?? poly.planes.length === 20;
  const orbit = (o.orbit ?? 1.32) * R, lift = 0.22 * R, NS = outside ? Math.min(3, o.stones ?? 3) : 0;
  const stoneS = 0.19 * R;
  const STONES = o.stoneColors || [[aHot, aAmber, aDeep], ['#d8e6ff', '#3f6fe0', '#101c52'], ['#ffe6ee', '#d97a93', '#4f1428']];
  const faceted = (geo) => { const n = geo.toNonIndexed(); n.computeVertexNormals(); return n; };
  const lathe = (pts, seg) => faceted(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x * stoneS, y * stoneS)), seg));
  const CUTS = [
    // amber: a long faceted spindle with a flat girdle for its runes
    () => lathe([[0, -1.45], [0.5, -0.55], [0.62, -0.25], [0.62, 0.25], [0.5, 0.55], [0, 1.45]], 8),
    // lapis: a polished sphere, a little flattened (its rune band rides the equator)
    () => { const g2 = new THREE.SphereGeometry(stoneS * 0.82, 40, 24).scale(1, 0.9, 1); g2.computeVertexNormals(); return g2; },
    // rose: a crystal: a six-sided prism with pointed terminations
    () => lathe([[0, -1.5], [0.5, -0.8], [0.5, 0.8], [0, 1.5]], 6),
  ];
  const ringU = { uC: { value: new THREE.Color(ringCol) }, uHot: { value: new THREE.Color(hot) }, uA: { value: [0, 0, 0] }, uI: { value: (o.ringGlow ?? 1) * 1.8 }, uF: { value: 0 } };
  const ringVert = `varying float vA; varying vec3 vN; varying vec3 vV;
      void main(){ vA = uv.x * 6.2832; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`;
  const tilts = [], rings = [];
  for (let i = 0; i < NS; i++) {
    const tilt = new THREE.Group(); lv.add(tilt);
    tilt.userData = { base: new THREE.Euler(0.42 + 0.12 * i, (i / NS) * Math.PI * 2 + 0.4, 0.18 * (i - 1)), r: orbit * [1, 0.9, 1.1][i], ph: rnd(0, 6) };
    const own = { ...ringU, uOn: { value: [0, 1, 2].map((j) => (j === i ? 1 : 0)) }, uC: { value: new THREE.Color(STONES[i][1]).lerp(new THREE.Color(ringCol), 0.6) } };
    const ring = bloom(new THREE.Mesh(new THREE.TorusGeometry(tilt.userData.r, 0.014 * R, 6, 160), lightBlend(shaderMaterial({ uniforms: own, vertexShader: ringVert, fragmentShader: RING_FRAG, transparent: true, depthWrite: false }))));
    ring.rotation.x = Math.PI / 2; ring.renderOrder = 14; ring.frustumCulled = false;
    tilt.add(ring);
    tilts.push(tilt); rings.push(ring);
  }
  const stones = Array.from({ length: NS }, (_, i) => {
    const [h, m0, d] = STONES[i];
    const su = { uHot: { value: new THREE.Color(h) }, uAmber: { value: new THREE.Color(m0) }, uDeep: { value: new THREE.Color(d) }, uRune: { value: new THREE.Color(o.rune || '#ffe7a0') }, uF: { value: 0 }, uPass: { value: 1 }, uSeed: { value: i + 1 }, uS: { value: stoneS } };
    const m = bloom(new THREE.Mesh(CUTS[i](), shaderMaterial({ uniforms: su, vertexShader: STONE_VERT, fragmentShader: STONE_FRAG })));
    m.renderOrder = 13; m.frustumCulled = false;
    m.onBeforeRender = () => { su.uPass.value = inBloom() ? 0 : 1; };
    lv.add(m);
    return { m, su, a: (i / NS) * Math.PI * 2, spin: rnd(0.6, 1.2) * (i % 2 ? -1 : 1), wob: rnd(0, 6), fall: null, speed: [1, 1.27, 0.83][i] };
  });

  // ---------- 4) sparks off the stones, motes of knowledge, scraps of paper ----------
  const NT = 14 * NS, NM = Math.round(18 * (o.motes ?? 1)), NB = 40;
  const pts = cloud(NT + NM + NB, { tex: glowTexture(), additive: true, order: 15 });
  lv.add(pts);
  const pm = pts.material;
  pm.uniforms.uDim = { value: 1 };
  pm.fragmentShader = pm.fragmentShader.replace('uniform sampler2D uMap;', 'uniform sampler2D uMap; uniform float uDim;').replace(/, a\); \}\s*$/, ', a * uDim); }');
  const NP = Math.round(5 * (o.motes ?? 1));
  const scraps = cloud(NP, { tex: scrapTexture(), additive: true, order: 14 });
  lv.add(scraps);
  const cHot = new THREE.Color(hot), cGold = new THREE.Color(gold), cAmber = new THREE.Color(aAmber), cRing = new THREE.Color(ringCol);
  const T = Array.from({ length: NT }, () => ({ age: 9, life: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, c: cHot }));
  const M = Array.from({ length: NM + NB }, (_, i) => ({ age: rnd(0, 4), life: i < NM ? rnd(2.5, 4.5) : 0, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, burst: i >= NM }));
  const P = Array.from({ length: NP }, () => ({ age: rnd(0, 6), life: rnd(4, 6.5), p: new THREE.Vector3(), v: new THREE.Vector3(), r: 0, w: 0, s: 0 }));
  let tNext = 0;

  // ---------- life ----------
  const down = new THREE.Vector3(), inv = new THREE.Quaternion(), wq = new THREE.Quaternion(), tmp = new THREE.Vector3(), axis = new THREE.Vector3();
  const ringQ = [0, 1, 2].map(() => new THREE.Quaternion());
  const ringAx = [new THREE.Vector3(1, 0.2, 0).normalize(), new THREE.Vector3(0.1, 0.3, 1).normalize(), new THREE.Vector3(0.7, 1, 0.3).normalize()];
  const ringBase = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0.3, 1).normalize()];
  let flareAt = -1e9, flareK = 1, blotAt = -1e9, last = null, burstOwed = 0, flareNow = 0;
  const flareEnv = (t) => { const a = t - flareAt; if (a < 0 || a > 3.6) return 0; return a < 0.25 ? a / 0.25 : a < 1.5 ? 1 : Math.pow(1 - (a - 1.5) / 2.1, 2); };
  /** Called by the crit: everything blazes for ~1.5 s, then settles. */
  g.userData.codexFlare = (k = 1) => { flareAt = clock(); flareK = k; burstOwed = NB; M.forEach((m) => { if (m.burst) m.life = 0; }); };
  /** Called by the fumble: ink bleeds through the vellum, the stones fall. */
  g.userData.codexBlot = () => {
    blotAt = clock();
    // the ink wells up on the upper side, off to one side of the result (which must stay readable)
    g.getWorldQuaternion(wq);
    const a = rnd(0, Math.PI * 2);
    U.uBlotO.value.set(Math.cos(a), 0.75, Math.sin(a)).normalize().applyQuaternion(inv.copy(wq).invert());
    stones.forEach((s) => (s.fall = { at: blotAt + rnd(0, 0.25), y: 0, v: 0, x: 0, z: 0, vx: 0, vz: 0 }));
  };
  let spinA = 0, downNow = 0;

  pts.onBeforeRender = (renderer, scene, camera) => {
    lv.level();
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    const bl = inBloom();
    pm.uniforms.uDim.value = bl ? 0.3 : 1;
    const f = flareEnv(t) * flareK; flareNow = f;
    U.uFlare.value = f;
    const ba = t - blotAt; U.uBlot.value = ba > 0 && ba < 3 ? ba : 0;
    haloU.uI.value = 0.9 * f;
    ringU.uF.value = f; ringU.uI.value = (o.ringGlow ?? 1) * 1.8 * (bl ? 0.35 : 1) * (1 - 0.85 * downNow);
    // the armillary turns (die-local: it is inside the die)
    for (let i = 0; i < 3; i++) {
      ringQ[i].setFromAxisAngle(ringAx[i], t * (0.35 + 0.17 * i) * (1 + 3 * f) + i * 2.1);
      ringN[i].copy(ringBase[i]).applyQuaternion(ringQ[i]);
    }
    // the orbit: tilted, slowly precessing; the stones speed up hugely on a crit
    tilts.forEach((tl, i) => {
      const B = tl.userData.base, ph = tl.userData.ph;
      tl.rotation.set(B.x + 0.06 * Math.sin(t * 0.3 + ph), B.y + t * 0.09 * (i % 2 ? -1 : 1), B.z + 0.08 * Math.cos(t * 0.23 + ph));
      tl.position.y = lift;
      tl.scale.setScalar(1 + 0.12 * f);
    });
    spinA += dt * (0.55 + 7 * f);
    g.getWorldQuaternion(wq);
    down.set(0, -1, 0);
    const floorY = -floorDepth(poly, down.clone().applyQuaternion(inv.copy(wq).invert())) + 0.09 * R;   // the table, in the level frame
    stones.forEach((s, i) => {
      const a = spinA * s.speed + s.a;
      ringU.uA.value[i] = ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const tl = tilts[i], rr = tl.userData.r;
      tmp.set(Math.cos(a) * rr, Math.sin(t * 1.3 + s.wob) * 0.03 * R, -Math.sin(a) * rr).applyEuler(tl.rotation).multiplyScalar(tl.scale.x);
      tmp.y += lift;
      // fumble: drop onto the table, bounce, lie there, then float back up into orbit
      const F = s.fall;
      if (F) {
        const fa = t - F.at;
        if (fa < 0) { F.x = tmp.x; F.y = tmp.y; F.z = tmp.z; }
        else if (fa < 2.6) {
          F.v -= 9.8 * R * 0.9 * dt; F.y += F.v * dt;
          F.x += F.vx * dt; F.z += F.vz * dt; F.vx *= 1 - 2.5 * dt; F.vz *= 1 - 2.5 * dt;
          if (F.y < floorY) {
            if (F.vx === 0 && F.vz === 0) { const h = Math.hypot(F.x, F.z) || 1; F.vx = (F.x / h) * rnd(0.6, 1.2) * R; F.vz = (F.z / h) * rnd(0.6, 1.2) * R; }   // clatter, roll outward
            F.y = floorY; F.v = -F.v * 0.35; if (Math.abs(F.v) < 0.3 * R) F.v = 0;
          }
          tmp.set(F.x, F.y, F.z);
        } else if (fa < 3.8) {
          const u = (fa - 2.6) / 1.2, e = u * u * (3 - 2 * u);
          tmp.set(F.x + (tmp.x - F.x) * e, F.y + (tmp.y - F.y) * e, F.z + (tmp.z - F.z) * e);
        } else s.fall = null;
      }
      s.m.position.copy(tmp);
      s.m.rotation.set(t * s.spin * 0.7 + s.wob, t * s.spin + i, 0.3 * Math.sin(t + s.wob));
      s.su.uF.value = f;
    });
    downNow = stones.reduce((m, s) => { if (!s.fall) return m; const fa = t - s.fall.at; return Math.max(m, fa < 0 ? 0 : fa < 0.4 ? fa / 0.4 : fa < 2.6 ? 1 : Math.max(0, 1 - (fa - 2.6) / 1.2)); }, 0);
    let n = 0;
    // sparks shed in the stones' wake
    if (t > tNext) {
      tNext = t + (f > 0 ? 0.02 : 0.09);
      stones.forEach((s) => {
        const tr = T.find((x) => x.age > x.life);
        if (!tr || s.fall) return;
        tr.age = 0; tr.life = rnd(0.5, 1.1) * (1 + f);
        tr.p.copy(s.m.position).add(tmp.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(0.05 * R));
        tr.v.set(rnd(-0.1, 0.1), rnd(0.05, 0.25), rnd(-0.1, 0.1)).multiplyScalar(R * (1 + 3 * f));
        tr.s = rnd(0.05, 0.09) * R; tr.c = Math.random() < 0.5 ? cHot : cAmber;
      });
    }
    T.forEach((m) => {
      m.age += dt;
      if (m.age > m.life) { pts.fill(n++, 0, 0, 0, 0, 0, 0, 0, 0); return; }
      m.p.addScaledVector(m.v, dt);
      const u = m.age / m.life;
      pts.fill(n++, m.p.x, m.p.y, m.p.z, m.c.r, m.c.g, m.c.b, (1 - u) * 0.85, m.s * (1 - 0.5 * u));
    });
    // motes of knowledge: rise from the die, drift, twinkle; a crit sends a burst of them up
    M.forEach((m) => {
      m.age += dt;
      if (m.age > m.life) {
        if (m.burst) { if (burstOwed <= 0) { pts.fill(n++, 0, 0, 0, 0, 0, 0, 0, 0); return; } burstOwed--; }
        m.age = 0; m.life = m.burst ? rnd(1.2, 2.4) : rnd(2.5, 4.5);
        const a = rnd(0, Math.PI * 2), r = rnd(0.3, 1.1) * R;
        m.p.set(Math.cos(a) * r, rnd(-0.2, 0.6) * R, Math.sin(a) * r);
        m.v.set(Math.cos(a) * rnd(0, 0.1), rnd(0.12, 0.3), Math.sin(a) * rnd(0, 0.1)).multiplyScalar(R);
        if (m.burst) m.v.set(Math.cos(a) * rnd(0.4, 1.4), rnd(0.6, 1.8), Math.sin(a) * rnd(0.4, 1.4)).multiplyScalar(R);
        m.s = rnd(0.04, 0.08) * R * (m.burst ? 1.4 : 1);
      }
      m.v.multiplyScalar(1 - 0.5 * dt);
      m.p.addScaledVector(m.v, dt);
      const u = m.age / m.life, a = Math.min(1, u * 4) * Math.pow(1 - u, 1.5);
      const c = m.burst ? (Math.random() < 0.5 ? cHot : cGold) : cRing;
      const flick = 0.65 + 0.35 * Math.sin(t * 9 + m.s * 500);
      pts.fill(n++, m.p.x + Math.sin(t * 1.1 + m.s * 90) * 0.05 * R, m.p.y, m.p.z, c.r, c.g, c.b, a * flick * 0.85, m.s);
    });
    pts.flush(renderer, camera);
    // scraps of vellum, drifting up and turning
    P.forEach((p, i) => {
      p.age += dt * (1 + 2 * f);
      if (p.age > p.life) {
        p.age = 0; p.life = rnd(4, 6.5);
        const a = rnd(0, Math.PI * 2), r = rnd(0.9, 1.7) * R;
        p.p.set(Math.cos(a) * r, rnd(-0.3, 0.3) * R, Math.sin(a) * r);
        p.v.set(rnd(-0.05, 0.05), rnd(0.08, 0.16), rnd(-0.05, 0.05)).multiplyScalar(R);
        p.r = rnd(0, 6.28); p.w = rnd(-1.5, 1.5); p.s = rnd(0.14, 0.2) * R;
      }
      p.p.addScaledVector(p.v, dt * (1 + 3 * f));
      const u = p.age / p.life, a = Math.min(1, u * 5) * Math.pow(1 - u, 1.2);
      const flutter = 0.55 + 0.45 * Math.abs(Math.cos(t * 2.3 + i * 1.7));   // turning edge-on and back
      scraps.fill(i, p.p.x + Math.sin(t * 0.9 + i) * 0.1 * R, p.p.y, p.p.z, 1, 0.93, 0.78, a * (bl ? 0 : 0.6), p.s * flutter, p.r + t * p.w);
    });
    scraps.flush(renderer, camera);
  };
  g.mixer = { update() {} };
  return g;
}
