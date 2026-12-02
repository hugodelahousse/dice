// =====================================================================================================
// FENWICK, PYROMANCER'S GRIMOIRE (sculpt kind `grimoire`): a die bound like his red spellbook. Oxblood leather with
// a real pebbled grain (lit per pixel from the grain's own relief), a blind-tooled rule and a gold-tooled roll of
// lozenges set in from every edge; along every edge a gilt page-block (the fore-edge of a book: stacked pages,
// gilded), and a gold corner cap over every corner. Under the leather an ember heart beats (lub-dub): on each beat
// the tooling and the gaps between the pages glow like heated metal, singe creeps in from the corners with a live
// ember front, and glowing letters (clean constructed fire-runes) and sparks drift up out of the page edges (letters
// on the d20 only; the other dice keep their sparks on the skin).
// Hooks for the set pieces (fx-grimoire): userData.grimoireFlare(k) floods it (tooling white-hot, the grain's creases
// split with light, the page edges blaze); userData.grimoireSnap() is the fumble: the book snaps shut, the heart
// gutters, soot creeps over it, then it slowly rekindles.
//
// Options: { "kind": "grimoire", "leather": [hi, lo], "gold", "cream", "ember": [deep, ember, hot, white],
//   "beat" (s per heartbeat), "singe" 0..1 (how far it creeps), "cap" (corner cap size, die radii), "band" (page-block
//   width, die radii), "letters" 0..2 (how many rise; d20 only unless "outside": true), "glow" 0..2 }
// Note: matter.js imports this module and we import matter.js back (a cycle): only touch the imports inside
// functions, never at the top level (they are not initialised yet when this module is evaluated).
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';
import { clock, shaderMaterial, NOISE } from './sculpt.js';
import { skin, levelFrame, halo, bloom, rnd } from './matter.js';

/** Is the host rendering its glow (bloom) pass right now? (Dice So Nice's flag; Dice Forge mirrors it.) */
const inBloom = () => ((globalThis.game?.dice3d?.uniforms?.globalBloom || globalThis.diceScene?.globalBloom)?.value ?? 0) > 0.5;

// ---------- the glyph atlas: fire-runes (clean constructed strokes), sparks ----------
const GRID = 4;
export const GLYPHS = 12;          // cells 0..11 are runes; 12 = a round spark; 13 = a four-point glint
let glyphTex = null;
/** A 4x4 atlas of glowing glyphs, white on transparent (tint it). */
export function glyphTexture() {
  if (glyphTex) return glyphTex;
  const S = 64, c = document.createElement('canvas'); c.width = c.height = S * GRID;
  const x = c.getContext('2d');
  x.lineCap = 'round'; x.lineJoin = 'round';
  const P = (u, v) => [u * S, v * S];
  const draws = [
    (l) => { l.moveTo(...P(0.5, 0.2)); l.lineTo(...P(0.78, 0.74)); l.lineTo(...P(0.22, 0.74)); l.closePath(); },            // fire (alchemy)
    (l) => { l.arc(0.5 * S, 0.5 * S, 0.27 * S, 0, Math.PI * 2); l.moveTo(...P(0.53, 0.5)); l.arc(0.5 * S, 0.5 * S, 0.03 * S, 0, Math.PI * 2); }, // the sun
    (l) => { for (const [a, b] of [[[0.5, 0.18], [0.5, 0.82]], [[0.18, 0.5], [0.82, 0.5]], [[0.28, 0.28], [0.72, 0.72]], [[0.72, 0.28], [0.28, 0.72]]]) { l.moveTo(...P(...a)); l.lineTo(...P(...b)); } }, // compass star
    (l) => { l.moveTo(...P(0.36, 0.82)); l.lineTo(...P(0.36, 0.18)); l.moveTo(...P(0.36, 0.3)); l.lineTo(...P(0.66, 0.18)); l.moveTo(...P(0.36, 0.5)); l.lineTo(...P(0.66, 0.38)); }, // rune: wealth
    (l) => { l.moveTo(...P(0.22, 0.62)); l.lineTo(...P(0.5, 0.2)); l.lineTo(...P(0.78, 0.62)); l.moveTo(...P(0.28, 0.8)); l.lineTo(...P(0.72, 0.8)); }, // flame over hearth
    (l) => { l.arc(0.5 * S, 0.5 * S, 0.27 * S, 0, Math.PI * 2); l.moveTo(...P(0.5, 0.23)); l.lineTo(...P(0.5, 0.77)); l.moveTo(...P(0.23, 0.5)); l.lineTo(...P(0.77, 0.5)); }, // the world
    (l) => { l.moveTo(...P(0.5, 0.82)); l.lineTo(...P(0.5, 0.2)); l.moveTo(...P(0.26, 0.24)); l.quadraticCurveTo(...P(0.28, 0.56), ...P(0.5, 0.56)); l.quadraticCurveTo(...P(0.72, 0.56), ...P(0.74, 0.24)); }, // trident
    (l) => { l.arc(0.5 * S, 0.5 * S, 0.28 * S, -2.2, 2.2); },                                                                      // crescent
    (l) => { l.moveTo(...P(0.5, 0.18)); l.lineTo(...P(0.5, 0.82)); l.moveTo(...P(0.26, 0.3)); l.lineTo(...P(0.74, 0.7)); l.moveTo(...P(0.74, 0.3)); l.lineTo(...P(0.26, 0.7)); }, // spark-rune
    (l) => { l.moveTo(...P(0.5, 0.18)); l.lineTo(...P(0.78, 0.5)); l.lineTo(...P(0.5, 0.82)); l.lineTo(...P(0.22, 0.5)); l.closePath(); l.moveTo(...P(0.54, 0.5)); l.arc(0.5 * S, 0.5 * S, 0.04 * S, 0, Math.PI * 2); }, // lozenge
    (l) => { l.moveTo(...P(0.5, 0.82)); l.lineTo(...P(0.5, 0.22)); l.moveTo(...P(0.24, 0.2)); l.lineTo(...P(0.5, 0.46)); l.lineTo(...P(0.76, 0.2)); }, // rune: elk
    (l) => { l.moveTo(...P(0.22, 0.26)); l.lineTo(...P(0.78, 0.26)); l.lineTo(...P(0.5, 0.78)); l.closePath(); l.moveTo(...P(0.3, 0.44)); l.lineTo(...P(0.7, 0.44)); }, // air (alchemy)
  ];
  draws.forEach((d, i) => {
    x.save(); x.translate((i % GRID) * S, Math.floor(i / GRID) * S);
    x.strokeStyle = '#fff'; x.shadowColor = 'rgba(255,255,255,0.9)'; x.shadowBlur = 6; x.lineWidth = 0.075 * S;
    x.beginPath(); d(x); x.stroke();
    x.shadowBlur = 0; x.lineWidth = 0.05 * S; x.beginPath(); d(x); x.stroke();
    x.restore();
  });
  // 12: a round spark
  {
    const cx = (12 % GRID) * S + S / 2, cy = Math.floor(12 / GRID) * S + S / 2, g = x.createRadialGradient(cx, cy, 0, cx, cy, S / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,0.8)'); g.addColorStop(0.5, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(cx - S / 2, cy - S / 2, S, S);
  }
  // 13: a four-point glint
  {
    const ox = (13 % GRID) * S, oy = Math.floor(13 / GRID) * S, img = x.getImageData(ox, oy, S, S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const u = (i + 0.5) / S * 2 - 1, v = (j + 0.5) / S * 2 - 1, r = Math.hypot(u, v);
      const ray = (a, b) => Math.exp(-Math.abs(b) / (0.05 * Math.max(0.05, 1 - Math.abs(a)))) * Math.max(0, 1 - Math.abs(a));
      const a = Math.min(1, ray(u, v) + ray(v, u) + Math.exp(-r * r * 40));
      img.data.set([255, 255, 255, Math.round(255 * a)], (j * S + i) * 4);
    }
    x.putImageData(img, ox, oy);
  }
  glyphTex = new THREE.CanvasTexture(c);
  glyphTex.generateMipmaps = true; glyphTex.minFilter = THREE.LinearMipmapLinearFilter;
  return glyphTex;
}

/** A Points cloud that draws cells of the glyph atlas, each tinted, sized and turned (additive light). */
export function glyphCloud(n, { order = 15, depthTest = true, logDepth = true } = {}) {
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 4), sz = new Float32Array(n), rot = new Float32Array(n), gl = new Float32Array(n);
  const g = new THREE.BufferGeometry();
  const dyn = (a, k) => new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', dyn(pos, 3)); g.setAttribute('aCol', dyn(col, 4)); g.setAttribute('aSize', dyn(sz, 1)); g.setAttribute('aRot', dyn(rot, 1)); g.setAttribute('aGlyph', dyn(gl, 1));
  const params = {
    uniforms: { uMap: { value: glyphTexture() }, uScale: { value: 1 }, uDim: { value: 1 } },
    vertexShader: `attribute vec4 aCol; attribute float aSize; attribute float aRot; attribute float aGlyph; uniform float uScale;
      varying vec4 vCol; varying float vRot; varying vec2 vCell;
      void main(){ vCol = aCol; vRot = aRot; vCell = vec2(mod(aGlyph, ${GRID}.0), floor(aGlyph / ${GRID}.0));
        vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uScale / max(0.001, -mv.z); }`,
    fragmentShader: `uniform sampler2D uMap; uniform float uDim; varying vec4 vCol; varying float vRot; varying vec2 vCell;
      void main(){ vec2 c = gl_PointCoord - 0.5; float s = sin(vRot), k = cos(vRot); c = mat2(k, -s, s, k) * c;
        if (abs(c.x) > 0.5 || abs(c.y) > 0.5) discard;
        vec2 uv = (vCell + vec2(c.x + 0.5, 0.5 - c.y)) / ${GRID}.0; uv.y = 1.0 - uv.y;
        float a = texture2D(uMap, uv).a * vCol.a * uDim; if (a < 0.003) discard;
        gl_FragColor = vec4(vCol.rgb, a); }`,
    transparent: true, depthWrite: false, depthTest,
  };
  const mat = logDepth ? shaderMaterial(params) : new THREE.ShaderMaterial(params);
  lightBlend(mat);
  const pts = new THREE.Points(g, mat);
  pts.name = 'glyphs'; pts.frustumCulled = false; pts.renderOrder = order;
  pts.fill = (i, x, y, z, r, gg, b, a, s, ro = 0, gi = 12) => {
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; col[i * 4] = r; col[i * 4 + 1] = gg; col[i * 4 + 2] = b; col[i * 4 + 3] = a; sz[i] = s; rot[i] = ro; gl[i] = gi;
  };
  pts.flush = (renderer, camera) => {
    for (const k of ['position', 'aCol', 'aSize', 'aRot', 'aGlyph']) g.attributes[k].needsUpdate = true;
    const h = renderer?.getDrawingBufferSize ? renderer.getDrawingBufferSize(new THREE.Vector2()).y : 800;
    mat.uniforms.uScale.value = pts.matrixWorld.getMaxScaleOnAxis() * h * 0.5 * (camera?.projectionMatrix?.elements[5] || 2.4);
  };
  return pts;
}

/** The heart's rhythm: lub-dub, then rest. 0..1. */
export function heartbeat(t, period = 1.7) {
  const ph = (t / period) % 1 * period;
  const pulse = (x) => (x < 0 ? Math.exp(-((x / 0.035) ** 2)) : Math.exp(-x / 0.2));
  return Math.min(1, pulse(ph - 0.05) + 0.65 * pulse(ph - 0.31) + 0.65 * pulse(ph - 0.05 - period) * 0);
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

// ---------- 1) the leather: grain, tooling, singe, the heart's light (normal blend over the body) ----------
const LEATHER = `uniform float uIn[20]; uniform vec3 uHi; uniform vec3 uLo; uniform vec3 uGold; uniform vec3 uDeep; uniform vec3 uEmber; uniform vec3 uHot; uniform vec3 uWhite;
  uniform float uHeat; uniform float uFlare; uniform float uSnap; uniform float uSinge; uniform float uPass; uniform float uRule; uniform float uRoll; uniform float uCap; uniform float uGlow;
  float edgeNear(vec3 p, int fi, out int nj){ vec3 ni = uPl[fi].xyz; float m = 1e9; nj = fi;
    for (int j = 0; j < 20; j++) { if (j >= uNP) break; if (j == fi) continue;
      vec3 q = uPl[j].xyz; float c = dot(ni, q); float d = (uPl[j].w - dot(q, p)) / sqrt(max(1e-3, 1.0 - c * c));
      if (d < m) { m = d; nj = j; } }
    return max(m, 0.0) / uR; }
  // the leather's relief: pebbles with creases between them, a finer tooth on top
  float grain(vec3 q){ float a = fn(q * 58.0), b = fn(q * 140.0 + 7.1);
    return smoothstep(0.28, 0.72, a) * 0.75 + b * 0.25; }
  vec4 over(vec4 dst, vec3 c, float a){ return vec4(c * a + dst.rgb * (1.0 - a), a + dst.a * (1.0 - a)); }
  // heated metal: deep red, ember, gold, white-hot
  vec3 heatCol(float h){ return h < 0.4 ? mix(uDeep, uEmber, h / 0.4) : h < 0.8 ? mix(uEmber, uHot, (h - 0.4) / 0.4) : mix(uHot, uWhite, clamp((h - 0.8) / 0.4, 0.0, 1.0)); }
  void main(){
    int fi = faceOf(vP); vec3 n = uPl[fi].xyz;
    int nj; float e = edgeNear(vP, fi, nj);
    float inr = uIn[fi];
    vec3 nb = uPl[nj].xyz;
    vec3 up = normalize(nb - n * dot(n, nb));                     // toward the nearest edge
    vec3 rt = cross(up, n);                                        // along it
    float s = dot(vP, rt) / uR;
    float cd = cornerDist(vP);
    float t = uTime;
    vec3 L = transpose(uWRot) * normalize(vec3(0.35, 0.9, 0.25));  // the key light, in the die's frame
    vec3 fu = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), fv = cross(n, fu);
    vec3 q = vP / uR;
    float calm = smoothstep(inr * 0.42, inr * 0.7, e);             // 1 over the numeral
    vec4 o = vec4(0.0); vec3 glow = vec3(0.0); float ga = 0.0;
    float heat = uHeat * uGlow;

    // grain: relief from three taps, lit by the key light
    float eps = 0.004;
    float h0 = grain(q), hu = grain(q + fu * eps), hv = grain(q + fv * eps);
    vec3 gN = normalize(n - (fu * (hu - h0) + fv * (hv - h0)) / eps * 0.012);
    float dl = dot(gN, L) - dot(n, L);
    float crease = smoothstep(0.32, 0.08, h0);
    // the cover is rubbed paler toward its edges and corners, darker in the middle
    float rub = exp(-e * 9.0) * 0.5 + 0.25 * smoothstep(0.35, 0.65, fn(q * 3.0));
    o = over(o, uLo, crease * 0.55 * (1.0 - 0.45 * calm));
    o = over(o, dl > 0.0 ? uHi : uLo, clamp(abs(dl) * 3.2, 0.0, 0.6) * (1.0 - 0.55 * calm));
    o = over(o, uHi * 1.15, rub * 0.12 * (1.0 - calm));
    // a crit splits the creases with light
    float split = crease * (uFlare + 0.22 * heat * smoothstep(0.5, 0.9, fn(q * 4.0 + vec3(0.0, t * 0.15, 0.0)))) * (1.0 - 0.85 * calm);
    glow += heatCol(0.7 + 0.5 * uFlare) * split * 1.6; ga += split;

    // the tooling: one blind rule (a V-groove: one wall lit, one in shadow, the heat at its bottom), and inside it a
    // gold-tooled roll of lozenges
    float bk = uNP < 5 ? 0.0 : 1.0;                                // (the d4's numerals sit by its edges: rule only)
    float d = e - uRule, gw = 0.0105;
    float groove = smoothstep(gw, gw * 0.35, abs(d));
    float wall = sign(d) * dot(up, L);                              // the wall that faces the light
    float cut = groove * step(0.0, uCap * 0.0 + cd - uCap * 0.75);
    o = over(o, uLo * 0.35, cut * 0.75);
    o = over(o, uHi * 1.6, cut * smoothstep(0.0, 0.5, -wall) * smoothstep(gw * 0.2, gw, abs(d)) * 0.55);
    float bottom = smoothstep(gw * 0.6, 0.0, abs(d)) * cut;
    vec3 hc = heatCol(0.12 + heat * 0.62 + uFlare * 0.9);
    o = over(o, hc, bottom * clamp(heat * 1.3 + uFlare, 0.0, 1.0));
    glow += hc * bottom * (heat * 3.5 + uFlare * 3.0); ga += bottom * (heat + uFlare);
    float bleed = exp(-abs(d) / 0.018) * step(uCap * 0.75, cd) * (1.0 - calm) * (heat * heat * 0.8 + uFlare * 0.8);
    o = over(o, heatCol(0.35 + 0.4 * heat), bleed * 0.35); glow += uEmber * bleed * 1.6; ga += bleed * 0.4;
    // the roll: lozenges stamped along the edge, gold in their hollows
    float dr = e - uRoll, cell = fract(s / 0.034) - 0.5;
    float loz = (abs(cell) * 0.034 / 0.0125 + abs(dr) / 0.0085);
    float roll = smoothstep(1.0, 0.75, loz) * bk * step(uCap * 0.9, cd) * step(uRoll + 0.03, inr);
    float spec = pow(max(0.0, dot(reflect(-normalize(vWV), normalize(vWN)), normalize(vec3(-0.25, 1.0, 0.35)))), 14.0);
    vec3 gc = uGold * (0.62 + 0.38 * max(0.0, dot(n, L))) * (0.85 + 0.3 * fn(q * 50.0)) + uWhite * spec * 0.8;
    o = over(o, mix(gc, heatCol(0.55 + heat * 0.5), clamp(heat * 0.55 + uFlare, 0.0, 1.0)), roll * 0.95);
    glow += heatCol(0.6 + heat * 0.4) * roll * (heat * 0.7 + uFlare * 1.5); ga += roll * (heat * 0.5 + uFlare);

    // singe: charring crept in from the corners, a live ember front, breathing with the heart
    float reach = uSinge * (0.24 + 0.02 * sin(t * 0.37 + float(fi))) + uSnap * 0.2;
    float qd = cd + 0.09 * (fbm(q * 5.0 + vec3(0.0, t * 0.03, 0.0)) - 0.5) + 0.03 * (fn(q * 22.0) - 0.5);
    float chr = smoothstep(reach, reach - 0.07, qd);
    o = over(o, vec3(0.05, 0.015, 0.01), chr * 0.85);
    float front = exp(-pow((qd - reach + 0.004) / 0.007, 2.0)) * smoothstep(0.45, 0.75, fn(q * 9.0 + vec3(t * 0.25)));
    front *= step(uCap * 0.8, cd);
    float fh = clamp(0.35 + heat * 0.6 + uFlare, 0.0, 1.4) * (1.0 - 0.8 * smoothstep(0.0, 0.6, uSnap));
    o = over(o, heatCol(fh * 0.8), front * clamp(fh, 0.0, 1.0) * 0.9);
    glow += heatCol(fh) * front * fh * 1.3; ga += front * fh;

    // the heart's light leaks out along the edges, under the page-block
    float leak = exp(-e * 40.0) * (heat * 0.6 + uFlare * 1.5);
    glow += uEmber * leak; ga += leak * 0.5;
    // the fumble: soot over everything for a moment
    o = over(o, vec3(0.04, 0.03, 0.03), smoothstep(0.0, 0.5, uSnap) * 0.5 * (1.0 - 0.4 * calm));

    if (uPass < 0.5) { gl_FragColor = vec4(glow, clamp(ga, 0.0, 1.0)); return; }
    o.rgb += glow * 0.35 * (1.0 - o.a * 0.3); o.a = max(o.a, clamp(ga * 0.5, 0.0, 1.0));
    if (o.a < 0.002) discard;
    gl_FragColor = vec4(o.rgb / max(o.a, 1e-3), o.a);
  }`;

// ---------- 2) the gilt page-block along every edge ----------
const BAND_VERT = `attribute vec2 aUV; attribute float aSeed; varying vec2 vUV; varying float vSeed; varying vec3 vN; varying vec3 vV;
  void main(){ vUV = aUV; vSeed = aSeed; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz);
    gl_Position = projectionMatrix * viewMatrix * w; }`;
const BAND_FRAG = () => `uniform vec3 uGold; uniform vec3 uCream; uniform vec3 uDeep; uniform vec3 uEmber; uniform vec3 uHot; uniform vec3 uWhite;
  uniform float uHeat; uniform float uFlare; uniform float uSnap; uniform float uPass; uniform float uTime; uniform float uPages;
  varying vec2 vUV; varying float vSeed; varying vec3 vN; varying vec3 vV;
  ${NOISE}
  vec3 heatCol(float h){ return h < 0.4 ? mix(uDeep, uEmber, h / 0.4) : h < 0.8 ? mix(uEmber, uHot, (h - 0.4) / 0.4) : mix(uHot, uWhite, clamp((h - 0.8) / 0.4, 0.0, 1.0)); }
  void main(){
    vec3 N = normalize(vN), V = normalize(vV);
    vec3 Lw = normalize(vec3(0.35, 0.9, 0.25));
    float u = vUV.x, y = vUV.y;                                     // along the edge (radii), across the block (-1..1)
    // the pages: thin leaves stacked across the block, each a little out of true
    float k = (y * 0.5 + 0.5) * uPages + 0.35 * (fn(vec3(u * 2.5, vSeed * 13.0, 0.0)) - 0.5) + 0.12 * sin(u * 9.0 + vSeed * 5.0);
    float leaf = floor(k), f = fract(k);
    float gap = smoothstep(0.2, 0.0, min(f, 1.0 - f));              // the dark seam between two leaves
    float lh = fract(sin((leaf + vSeed * 31.0) * 12.9898) * 43758.5453);
    float diff = max(0.0, dot(N, Lw));
    float spec = pow(max(0.0, dot(reflect(-V, N), normalize(vec3(-0.2, 1.0, 0.3)))), 28.0);
    // gilt, worn back to cream here and there (the leaves catch the light a touch differently)
    float wear = smoothstep(0.55, 0.8, fn(vec3(u * 5.0, y * 2.0, vSeed * 7.0)));
    vec3 leafC = mix(uGold * (0.85 + 0.3 * lh), uCream, wear * 0.55);
    vec3 col = leafC * (0.38 + 0.75 * diff) + uWhite * spec * (1.0 - wear * 0.6) * 0.9;
    col = mix(col, uDeep * 0.25, gap * 0.85);
    float ends = smoothstep(0.0, 0.06, min(u, vUV.x * 0.0 + 1e3));   // (the caps cover the ends)
    // the heart: the seams glow like heated metal on each beat; a crit blazes the whole block
    float h = uHeat * (0.6 + 0.4 * fn(vec3(u * 3.0 - uTime * 0.6, leaf * 0.7, vSeed)));
    vec3 hc = heatCol(0.25 + 0.75 * h + uFlare * 0.8);
    float glowA = gap * (h * 2.0 + uFlare * 1.5) + (1.0 - gap) * h * 0.12 + (1.0 - gap) * uFlare * 0.55;
    col = mix(col, hc * 1.25, clamp(glowA, 0.0, 1.0));
    col *= 1.0 - 0.6 * smoothstep(0.0, 0.5, uSnap);
    if (uPass < 0.5) { gl_FragColor = vec4(hc * glowA * 2.2, 1.0); return; }
    gl_FragColor = vec4(col, 1.0);
  }`;

/** A raised strip along every edge (a fillet hugging it, proud of the faces), with page coordinates. */
function bandGeometry(poly, w, capC) {
  const P = [], N = [], UV = [], S = [], I = [];
  const R = poly.R, NA = 10, lift = 0.004 * R;
  poly.edges.forEach(([i, j, sh], ei) => {
    const A = poly.verts[i], B = poly.verts[j], L = A.distanceTo(B), dir = B.clone().sub(A).normalize();
    const [p1, p2] = [poly.planes[sh[0]], poly.planes[sh[1]]];
    const inward = (pl) => { const t = new THREE.Vector3().crossVectors(pl.n, dir).normalize(); const c = pl.n.clone().multiplyScalar(pl.d); return t.dot(c.sub(A)) < 0 ? t.negate() : t; };
    const t1 = inward(p1), t2 = inward(p2);
    const cosN = THREE.MathUtils.clamp(p1.n.dot(p2.n), -1, 1);
    const alpha = Math.PI - Math.acos(cosN);                         // interior dihedral angle
    const r = w * Math.tan(alpha / 2);
    const recess = r / Math.sin(alpha / 2) - r;                      // how far the fillet sits inside the sharp edge
    const tb = recess + 0.0025 * R;
    const seed = (ei * 0.6180339) % 1;
    // the cross-section, from face 1 across the edge to face 2: (offset from the edge point, normal, y)
    const sec = [];
    const C0 = t1.clone().multiplyScalar(w).addScaledVector(p1.n, -r); // fillet centre, relative to the edge point
    const ramp = 0.45 * w;
    for (let k = 0; k < 3; k++) {                                    // the ramp up off face 1
      const f = k / 3;
      sec.push([t1.clone().multiplyScalar(w + ramp * (1 - f)).addScaledVector(p1.n, lift + (tb - lift) * f * f * 0 + (tb) * (f)), p1.n.clone().addScaledVector(t1, -0.6 * (1 - f) * 0).normalize(), -1 + 0.12 * f]);
    }
    for (let k = 0; k <= NA; k++) {                                  // the arc of pages
      const f = k / NA;
      const nn = p1.n.clone().multiplyScalar(Math.sin((1 - f) * (Math.PI - alpha))).add(p2.n.clone().multiplyScalar(Math.sin(f * (Math.PI - alpha)))).normalize();
      sec.push([C0.clone().addScaledVector(nn, r + tb), nn, -0.88 + 1.76 * f]);
    }
    for (let k = 2; k >= 0; k--) {
      const f = k / 3;
      sec.push([t2.clone().multiplyScalar(w + ramp * (1 - f)).addScaledVector(p2.n, lift + tb * f), p2.n.clone(), 1 - 0.12 * f]);
    }
    const u0 = capC * 0.55, u1 = L - capC * 0.55, NU = 4;
    const base = P.length / 3;
    for (let a = 0; a <= NU; a++) {
      const u = u0 + (u1 - u0) * (a / NU);
      const E = A.clone().addScaledVector(dir, u);
      for (const [off, nn, y] of sec) {
        const p = E.clone().add(off);
        P.push(p.x, p.y, p.z); N.push(nn.x, nn.y, nn.z); UV.push(u / R, y); S.push(seed);
      }
    }
    const ns = sec.length;
    for (let a = 0; a < NU; a++) for (let b = 0; b + 1 < ns; b++) {
      const v0 = base + a * ns + b, v1 = v0 + ns;
      I.push(v0, v1, v0 + 1, v1, v1 + 1, v0 + 1);
    }
    // close the ends (caps hide them, but not from every angle)
    for (const a of [0, NU]) {
      const c = base + a * ns;
      for (let b = 1; b + 1 < ns; b++) I.push(c, c + b, c + b + 1);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('aUV', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(S, 1));
  g.setIndex(I);
  return g;
}

/** A gold cap over every corner: the corner's own faces lifted off the die, cut back in a concave scallop. */
function capGeometry(poly, c, t) {
  const parts = [];
  const tol = 1e-3 * poly.R;
  poly.verts.forEach((V, vi) => {
    const nb = poly.edges.filter(([i, j]) => i === vi || j === vi).map(([i, j]) => poly.verts[i === vi ? j : i].clone().sub(V).normalize());
    const faces = poly.planes.filter((pl) => Math.abs(pl.n.dot(V) - pl.d) < tol);
    if (nb.length < 3) return;
    const ax = V.clone().normalize();
    const X = ax.clone().divideScalar(faces.reduce((s, pl) => s + pl.n.dot(ax), 0) / faces.length);
    const apex = V.clone().addScaledVector(X, t);
    // order the edges round the corner
    const ref = new THREE.Vector3().crossVectors(ax, Math.abs(ax.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize(), ref2 = new THREE.Vector3().crossVectors(ax, ref);
    nb.sort((a, b) => Math.atan2(a.dot(ref2), a.dot(ref)) - Math.atan2(b.dot(ref2), b.dot(ref)));
    const P = [];
    const tri = (a, b, cc) => P.push(a.x, a.y, a.z, b.x, b.y, b.z, cc.x, cc.y, cc.z);
    for (let k = 0; k < nb.length; k++) {
      const ea = nb[k], eb = nb[(k + 1) % nb.length];
      const mid = ea.clone().add(eb);
      const pl = faces.find((q) => Math.abs(q.n.dot(ea)) < 1e-3 && Math.abs(q.n.dot(eb)) < 1e-3) || faces.reduce((best, q) => (Math.abs(q.n.dot(mid)) < Math.abs(best.n.dot(mid)) ? q : best), faces[0]);
      const NS = 7, rim = [];
      for (let s = 0; s <= NS; s++) {
        const f = s / NS;
        const dd = ea.clone().multiplyScalar(1 - f).addScaledVector(eb, f);
        const scal = 1 + 0.08 * Math.sin(Math.PI * f);
        rim.push(apex.clone().addScaledVector(dd, c * scal));
      }
      for (let s = 0; s < NS; s++) tri(apex, rim[s], rim[s + 1]);
      // the wall: the rim dropped back to the face
      const drop = pl.n.clone().multiplyScalar(-(t + 0.004 * poly.R));
      for (let s = 0; s < NS; s++) {
        const a = rim[s], b = rim[s + 1], a2 = a.clone().add(drop), b2 = b.clone().add(drop);
        tri(a, a2, b); tri(b, a2, b2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    parts.push(g);
  });
  // merge
  let n = 0; parts.forEach((p) => (n += p.attributes.position.count));
  const all = new Float32Array(n * 3); let o = 0;
  parts.forEach((p) => { all.set(p.attributes.position.array, o); o += p.attributes.position.array.length; });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(all, 3));
  g.computeVertexNormals();
  return g;
}

export function grimoire(poly, o, geometry) {
  const g = new THREE.Group();
  const R = poly.R;
  const [hiC, loC] = o.leather || ['#8e1f1e', '#1e0405'];
  const gold = o.gold || '#d9ad55', cream = o.cream || '#f3e4c0';
  const [deep, ember, hot, white] = o.ember || ['#5a0d06', '#ff7a2e', '#ffc15a', '#fff4d6'];
  const isD4 = poly.planes.length === 4;
  const capC = (o.cap ?? (isD4 ? 0.11 : poly.planes.length >= 10 && poly.planes.length <= 12 ? 0.13 : 0.18)) * R, capT = 0.016 * R;
  const bandW = (o.band ?? 0.026) * R;
  const period = o.beat ?? 1.7;
  const col = (c) => new THREE.Color(c);

  // ---------- 1) the leather ----------
  const inr = faceInradii(poly);
  const heatU = { value: 0 }, flareU = { value: 0 }, snapU = { value: 0 };
  const LU = {
    uIn: { value: Array.from({ length: 20 }, (_, i) => inr[i] ?? 0.3) },
    uHi: { value: col(hiC) }, uLo: { value: col(loC) }, uGold: { value: col(gold) }, uDeep: { value: col(deep) }, uEmber: { value: col(ember) }, uHot: { value: col(hot) }, uWhite: { value: col(white) },
    uHeat: heatU, uFlare: flareU, uSnap: snapU, uSinge: { value: o.singe ?? 1 }, uPass: { value: 1 },
    uRule: { value: (isD4 ? 0.05 : 0.075) }, uRoll: { value: 0.108 }, uCap: { value: capC / R }, uGlow: { value: o.glow ?? 1 },
  };
  const sk = bloom(skin(poly, geometry, LEATHER, LU, { scale: 1.002, order: 10 }));
  const skTick = sk.onBeforeRender;
  sk.onBeforeRender = (...a) => { skTick(...a); LU.uPass.value = inBloom() ? 0 : 1; };
  g.add(sk);

  // ---------- 2) the page-block ----------
  const BU = {
    uGold: LU.uGold, uCream: { value: col(cream) }, uDeep: LU.uDeep, uEmber: LU.uEmber, uHot: LU.uHot, uWhite: LU.uWhite,
    uHeat: heatU, uFlare: flareU, uSnap: snapU, uPass: { value: 1 }, uTime: { value: 0 }, uPages: { value: o.pages ?? 9 },
  };
  const band = bloom(new THREE.Mesh(bandGeometry(poly, bandW, capC), shaderMaterial({ uniforms: BU, vertexShader: BAND_VERT, fragmentShader: BAND_FRAG() })));
  band.name = 'pages'; band.castShadow = false;
  band.onBeforeRender = () => { BU.uPass.value = inBloom() ? 0 : 1; BU.uTime.value = clock(); };
  g.add(band);

  // ---------- 3) the corner caps ----------
  const capMat = new THREE.MeshStandardMaterial({ color: gold, metalness: 0.85, roughness: 0.3, emissive: col('#3a1a00'), emissiveIntensity: 1 });
  const caps = new THREE.Mesh(capGeometry(poly, capC, capT), capMat);
  caps.name = 'caps'; caps.castShadow = true;
  g.add(caps);

  // ---------- 4) a soft ember glow round the die (breathing; the crit blooms it) ----------
  const hm = halo(poly, ember, { reach: 0.45, inner: 0.0, intensity: 0 });
  g.add(hm);
  const haloU = hm.material.uniforms;

  // ---------- 5) letters and sparks rising out of the page edges ----------
  const lv = levelFrame(g);
  const outside = o.outside ?? poly.planes.length === 20;
  const NLt = outside ? Math.round(16 * (o.letters ?? 1)) : 0, NSp = outside ? 22 : 10, NB = outside ? 60 : 24;
  const pts = glyphCloud(NLt + NSp + NB, { order: 15 });
  lv.add(pts);
  const cE = col(ember), cH = col(hot), cW = col(white), cG = col(gold), cV = col(o.violet || '#c98cff');
  const Lt = Array.from({ length: NLt }, () => ({ age: rnd(0, 3), life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, r: 0, w: 0, gi: 0, c: cH }));
  const Sp = Array.from({ length: NSp + NB }, (_, i) => ({ age: 9, life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, c: cE, burst: i >= NSp }));
  const wq = new THREE.Quaternion(), tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(); const scrUp = new THREE.Vector3();
  // a point on an edge that looks up (world), lifted just off it
  const edgePoint = (out, upOnly = true) => {
    for (let tries = 0; tries < 8; tries++) {
      const [i, j] = poly.edges[Math.floor(Math.random() * poly.edges.length)];
      out.copy(poly.verts[i]).lerp(poly.verts[j], rnd(0.2, 0.8));
      out.addScaledVector(tmp2.copy(out).normalize(), 0.02 * R).applyQuaternion(wq);
      if (!upOnly || out.y > -0.1 * R) return out;
    }
    return out;
  };

  // ---------- life ----------
  let flareAt = -1e9, flareK = 1, snapAt = -1e9, last = null, burstOwed = 0, lastBeat = 0;
  const flareEnv = (t) => { const a = t - flareAt; if (a < 0 || a > 3.4) return 0; return a < 0.2 ? a / 0.2 : a < 1.0 ? 1 : Math.pow(1 - (a - 1.0) / 2.4, 2); };
  const snapEnv = (t) => { const a = t - snapAt; if (a < 0 || a > 4) return 0; return a < 0.08 ? a / 0.08 : a < 1.0 ? 1 : 1 - (a - 1.0) / 3.0; };
  /** The crit: the heart floods, the tooling goes white-hot, the edges blaze; letters burst up. */
  g.userData.grimoireFlare = (k = 1) => { flareAt = clock(); flareK = k; burstOwed = NB; };
  /** The fumble: the book snaps shut, the heart gutters under soot, then rekindles. */
  g.userData.grimoireSnap = () => { snapAt = clock(); };

  pts.onBeforeRender = (renderer, scene, camera) => {
    // "up the screen", level with the table: from a top-down camera, letters rising straight up would sit on the die
    scrUp.set(0, 1, 0).applyQuaternion(camera.quaternion).setY(0); if (scrUp.lengthSq() < 1e-6) scrUp.set(0, 0, -1); scrUp.normalize();
    lv.level();
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    const bl = inBloom();
    pts.material.uniforms.uDim.value = bl ? 0.35 : 1;
    const f = flareEnv(t) * flareK, sn = snapEnv(t);
    const beat = heartbeat(t, period);
    const heat = (0.22 + 0.78 * beat) * (1 - 0.95 * sn);
    heatU.value = heat; flareU.value = f; snapU.value = sn;
    haloU.uI.value = (0.14 + 0.22 * beat) * (1 - sn) + 1.1 * f;
    capMat.emissive.setRGB(0.23 + 0.35 * heat * 0.5 + 0.9 * f, 0.08 + 0.1 * heat * 0.5 + 0.45 * f, 0.0 + 0.15 * f);
    capMat.emissiveIntensity = (1 - 0.7 * sn);
    g.getWorldQuaternion(wq);
    let n = 0;
    // letters: a few drift up out of the page edges on each beat, turning slowly, flickering out
    const onBeat = beat > 0.85 && lastBeat <= 0.85; lastBeat = beat;
    let toLaunch = onBeat ? 3 : (Math.random() < dt * 0.6 ? 1 : 0);
    Lt.forEach((m) => {
      m.age += dt;
      if (m.age > m.life && (toLaunch > 0 || (f > 0.3 && Math.random() < 0.3)) && sn < 0.2) {
        toLaunch--;
        m.age = 0; m.life = rnd(1.8, 2.8);
        edgePoint(m.p);
        m.v.set(rnd(-0.08, 0.08), rnd(0.22, 0.38), rnd(-0.08, 0.08)).addScaledVector(scrUp, rnd(0.25, 0.45)).multiplyScalar(R * (1 + 2 * f));
        m.s = rnd(0.2, 0.28) * R; m.r = rnd(-0.4, 0.4); m.w = rnd(-0.6, 0.6); m.gi = Math.floor(Math.random() * GLYPHS);
        m.c = Math.random() < 0.25 ? cV : Math.random() < 0.5 ? cH : cG;
      }
      if (m.age > m.life) { pts.fill(n++, 0, 0, 0, 0, 0, 0, 0, 0); return; }
      m.p.addScaledVector(m.v, dt); m.v.multiplyScalar(1 - 0.25 * dt);
      const u = m.age / m.life, a = Math.min(1, u * 6) * Math.pow(1 - u, 1.4);
      const flick = 0.75 + 0.25 * Math.sin(t * 13 + m.s * 300);
      pts.fill(n++, m.p.x + Math.sin(t * 1.3 + m.s * 77) * 0.06 * R, m.p.y, m.p.z, m.c.r, m.c.g, m.c.b, a * flick, m.s * (1 - 0.3 * u), m.r + m.w * m.age, m.gi);
    });
    // sparks: spat from the seams on the beat (on the small dice they stay on the skin); a crit sends a burst up
    let sparks = onBeat ? (outside ? 5 : 3) : (Math.random() < dt * 3 ? 1 : 0);
    Sp.forEach((m) => {
      m.age += dt;
      if (m.age > m.life) {
        if (m.burst) { if (burstOwed <= 0) { pts.fill(n++, 0, 0, 0, 0, 0, 0, 0, 0); return; } burstOwed--; }
        else if (sparks <= 0 || sn > 0.2) { pts.fill(n++, 0, 0, 0, 0, 0, 0, 0, 0); return; } else sparks--;
        m.age = 0;
        edgePoint(m.p);
        if (m.burst) {
          m.life = rnd(0.8, 1.8);
          tmp.copy(m.p).setY(0).normalize();
          m.v.set(tmp.x * rnd(0.3, 1.2), rnd(0.8, 2.2), tmp.z * rnd(0.3, 1.2)).multiplyScalar(R);
          m.s = rnd(0.05, 0.1) * R;
        } else {
          m.life = outside ? rnd(0.6, 1.2) : rnd(0.25, 0.5);
          m.v.set(rnd(-0.15, 0.15), rnd(0.2, 0.5) * (outside ? 1 : 0.4), rnd(-0.15, 0.15)).multiplyScalar(R);
          m.s = rnd(0.03, 0.055) * R;
        }
        m.c = Math.random() < 0.5 ? cE : cH;
      }
      m.v.y -= (m.burst ? 0.9 : 0.1) * R * dt; m.v.multiplyScalar(1 - 0.8 * dt);
      m.p.addScaledVector(m.v, dt);
      const u = m.age / m.life, a = Math.pow(1 - u, 1.2) * (0.7 + 0.3 * Math.sin(t * 30 + m.s * 900));
      const c = u < 0.3 ? cW.clone().lerp(m.c, u / 0.3) : m.c;
      pts.fill(n++, m.p.x, m.p.y, m.p.z, c.r, c.g, c.b, a, m.s * (1 - 0.5 * u), 0, 12);
    });
    pts.flush(renderer, camera);
  };
  g.mixer = { update() {} };
  return g;
}
