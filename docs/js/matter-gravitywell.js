// =====================================================================================================
// GRAVITYWELL (Vorthug the Fury, once Ruthov, Varkasel's apprentice): a die made of a gravity well. Dark lapis glass
// with a tiny collapsed star at its heart: black at the centre, space around it turning faster the closer it gets,
// a thin accretion disc of cyan light spiralling in, and runes caught in the disc, dragged round and down. Around
// every face, just inside the gold trim, a ruled band of his cipher in cyan: constructed glyphs that re-cipher
// themselves one by one, and brighten in a wave whenever the well pulls. On the d20 only, three of his
// prestidigitation stones orbit the die on tilted paths.
// A crit (fx-gravitywell `_vorthugGravityCrush`) drives it (userData.wellPulse); fumbles dim it (userData.wellOut) or
// drop the stones (userData.stonesDrop).
//
// Reusable: { "kind": "gravitywell",
//   "colors": [hot, cyan, lapis, void] disc light + glass depths, "rune": cipher colour, "gold": disc's inner rim,
//   "spin": how fast space turns (1), "band": cipher band width (die radii, 0.06), "halo": glow round it (0.14),
//   "stones": prestidigitation stones on the d20 (3, 0 = none) }
// matter.js imports this module and we import matter.js back (a cycle): only touch those imports inside functions,
// never at the top level (they are not initialised yet when this module is evaluated).
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { volume, skin, halo, bloom, levelFrame, HASH } from './matter.js';
import { clock, shaderMaterial } from './sculpt.js';
import { lightBlend } from './particles.js';
import { drawWardGlyph } from './matter-deathward.js';

// shared by every layer: the crit's pull (uPull 0..1+) and the fumble's dimming (uOut 0..1)
const LIFE = `uniform float uPull; uniform float uOut; uniform float uSpin;`;

/** A constructed glyph as a distance field in a unit cell (x, y in 0..1): stem, bars, diagonal, ring, chevron. */
const GLYPH = `
  float segD(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
  float glyphD(vec2 p, vec3 r, vec3 r2){
    float d = segD(p, vec2(0.5, 0.12), vec2(0.5, 0.88));                                         // the stem
    if (r.x < 0.55) d = min(d, segD(p, vec2(0.24, 0.72), vec2(0.76, 0.72)));                     // upper bar
    if (r.y < 0.4) d = min(d, segD(p, vec2(0.3, 0.3), vec2(0.7, 0.3)));                          // lower bar
    if (r.z < 0.35) d = min(d, segD(p, vec2(0.5, 0.5), vec2(0.82, 0.86)));                       // branch
    else if (r.z < 0.6) d = min(d, segD(p, vec2(0.5, 0.45), vec2(0.18, 0.14)));
    if (r2.x < 0.4) { d = min(d, segD(p, vec2(0.22, 0.88), vec2(0.5, 0.66))); d = min(d, segD(p, vec2(0.5, 0.66), vec2(0.78, 0.88))); }  // chevron cap
    if (r2.y < 0.3) d = min(d, abs(length(p - vec2(0.5, 0.5)) - 0.17));                          // ring on the stem
    return d;
  }`;

// ---------- 1) the well: lapis depths, space turning round a black heart, a disc of light (refracted) ----------
const WELL = `${LIFE}
  vec3 rotA(vec3 v, vec3 k, float a){ return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a)); }
  vec3 sampleK(vec3 q, vec3 p){
    float r = length(q);
    vec3 ax = normalize(vec3(0.28, 1.0, 0.16));
    float ang = uTime * uSpin * (0.35 + 0.5 * uPull) / (0.08 + r * r * 1.6);       // faster near the heart
    vec3 qr = rotA(q, ax, ang);
    float h = fbm(qr * 2.3 + 1.7);
    float y = dot(q, ax);
    float disc = exp(-pow(y * (9.0 - 3.0 * uPull), 2.0)) * smoothstep(0.1, 0.26, r) * (1.0 - smoothstep(0.5, 0.92, r));
    // spiral arms in the disc
    vec3 t1 = normalize(cross(ax, vec3(0.0, 0.0, 1.0))), t2 = cross(ax, t1);
    float th = atan(dot(qr, t2), dot(qr, t1));
    float arm = pow(0.5 + 0.5 * sin(th * 3.0 + log(max(r, 0.02)) * 9.0), 3.0);
    vec3 c = uC3 * (0.6 + 0.5 * h) + uC2 * pow(h, 2.0) * 0.55;
    c += (uC1 * (0.35 + 0.9 * arm * h) + uC0 * pow(h * arm, 3.0) * 1.4) * disc * (1.0 + 1.5 * uPull);
    // the dark heart: a sphere of nothing, the light bending round its rim
    float horizon = smoothstep(0.1, 0.15, r);
    c = c * horizon + uC1 * exp(-pow((r - 0.15) * 30.0, 2.0)) * (0.5 + 1.2 * uPull);
    return c * (1.0 - 0.6 * uOut);
  }`;

// ---------- 2) the disc's light, drawn over the glass (glass caps how bright an inside can look): runes dragged in ----------
const DISC_FRAG = () => `${LIFE} uniform float uTime; uniform vec3 uCyan; uniform vec3 uHot; uniform vec3 uGold; uniform float uR0; uniform float uR1;
  varying vec2 vXY; varying vec3 vWN; varying vec3 vWV;
  ${HASH} ${GLYPH}
  void main(){
    float r = length(vXY), th = atan(vXY.y, vXY.x);
    float u = (r - uR0) / (uR1 - uR0);
    if (u < 0.0 || u > 1.0) discard;
    float w = uSpin * (0.5 + 0.9 * uPull) / pow(max(r, 0.05), 1.5) * 0.06;   // Kepler: the inside turns faster
    float phi = th + 2.2 * log(r) - uTime * w;
    // glyph cells along the spiral: rows in log r, columns round it
    float rows = 3.0, cols = 13.0;
    vec2 g = vec2(phi / 6.28318 * cols, (log(r) - log(uR0)) / (log(uR1) - log(uR0)) * rows - uTime * 0.25 * (1.0 + 2.0 * uPull));
    vec2 ci = floor(g), f = fract(g);
    vec3 rr = h3(vec3(ci, 3.0)), r2 = h3(vec3(ci, 9.0));
    float gd = rr.x < 0.7 ? glyphD(f, rr, r2) : 1.0;
    float glyph = smoothstep(0.075, 0.03, gd);
    float streak = pow(0.5 + 0.5 * sin(phi * 3.0), 6.0) * 0.5 + pow(h3(vec3(floor(phi * 20.0), floor(r * 40.0), 1.0)).x, 8.0) * 0.6;
    float edgeIn = exp(-u * 6.0), fade = smoothstep(0.0, 0.08, u) * (1.0 - smoothstep(0.65, 1.0, u));
    vec3 c = uCyan * (glyph * 0.9 + streak * 0.5) * fade + uGold * edgeIn * smoothstep(0.0, 0.03, u) * 1.1 + uHot * edgeIn * edgeIn * 0.6;
    c *= (0.55 + 1.6 * uPull) * (1.0 - 0.75 * uOut);
    gl_FragColor = vec4(c, 1.0);
  }`;

// ---------- 3) the skin: his cipher in a ruled band round every face, just inside the gold trim ----------
const CIPHER = `${LIFE} uniform vec3 uRune; uniform vec3 uGold; uniform float uBand; ${GLYPH}
  void main(){
    int fi = faceOf(vP); vec3 ni = uPl[fi].xyz;
    // the nearest edge, and the direction along it
    float m = 1e9; vec3 nb = vec3(0.0, 1.0, 0.0);
    for (int j = 0; j < ${20}; j++) { if (j >= uNP) break; if (j == fi) continue;
      vec3 nj = uPl[j].xyz; float c = dot(ni, nj); float d = (uPl[j].w - dot(nj, vP)) / sqrt(max(1e-3, 1.0 - c * c));
      if (d < m) { m = d; nb = nj; } }
    float e = max(m, 0.0) / uR;
    vec3 along = normalize(cross(ni, nb));
    float s = dot(vP, along) / uR;
    float b0 = 0.028, b1 = b0 + uBand;
    float inBand = smoothstep(b0 - 0.004, b0, e) * (1.0 - smoothstep(b1, b1 + 0.004, e));
    // ruling: a hairline each side of the band
    float rule = exp(-pow((e - b0) / 0.0035, 2.0)) + exp(-pow((e - b1) / 0.0035, 2.0));
    // glyphs along the band, re-ciphering one at a time
    float cw = uBand * 0.8;
    vec2 g = vec2(s / cw, (e - b0) / uBand);
    float ci = floor(g.x);
    vec3 sd = h3(vec3(ci, float(fi), 2.0));
    float epoch = floor(uTime * 0.35 + sd.x * 17.0);
    vec3 rr = h3(vec3(ci, float(fi), epoch)), r2 = h3(vec3(ci, float(fi), epoch + 0.5));
    vec2 f = vec2(fract(g.x), g.y);
    f = (f - 0.5) * vec2(1.0, 1.15) + 0.5;
    float gd = (sd.y < 0.12) ? 1.0 : glyphD(f, rr, r2);
    float glyph = smoothstep(0.12, 0.06, gd) * inBand;
    // keep the corners clear (nothing at the vertices)
    float corner = smoothstep(0.1, 0.24, cornerDist(vP));
    // the well's pull runs round the band as a wave of light, and the crit floods it
    float wave = pow(0.5 + 0.5 * sin(s * 6.0 - uTime * 2.2 + float(fi) * 1.7), 8.0);
    float freshly = 1.0 - smoothstep(0.0, 0.6, fract(uTime * 0.35 + sd.x * 17.0));   // a newly written glyph glows
    float k = (0.45 + 0.5 * wave + 0.8 * freshly + 1.6 * uPull) * (1.0 - 0.8 * uOut);
    vec3 c = uRune * glyph * k + uGold * rule * 0.35 * (1.0 - 0.6 * uOut);
    float a = clamp(glyph * k + rule * 0.3, 0.0, 1.0) * corner;
    gl_FragColor = vec4(c * corner, a);
  }`;

/** The nine-door circle (his runic teleportation circle): rings, a rune band, a nine-pointed star. White. */
let circleTex = null;
export function nineDoorTexture() {
  if (circleTex) return circleTex;
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d');
  let seed = 7; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  x.translate(N / 2, N / 2);
  x.strokeStyle = x.fillStyle = '#fff'; x.lineCap = 'round'; x.lineJoin = 'round';
  const R0 = N * 0.47, R1 = R0 * 0.76, R2 = R1 * 0.93;
  x.lineWidth = 6; x.beginPath(); x.arc(0, 0, R0, 0, Math.PI * 2); x.stroke();
  x.lineWidth = 2; x.beginPath(); x.arc(0, 0, R0 - 12, 0, Math.PI * 2); x.stroke();
  x.lineWidth = 4; x.beginPath(); x.arc(0, 0, R1, 0, Math.PI * 2); x.stroke();
  // the band: 27 glyphs, three to each door
  const mid = (R0 - 12 + R1) / 2, gs = (R0 - 12 - R1) * 0.33;
  for (let i = 0; i < 27; i++) {
    x.save(); x.rotate((i / 27) * Math.PI * 2); x.translate(0, -mid);
    x.lineWidth = 3.4; drawWardGlyph(x, gs, [r(), r(), r(), r(), r()]);
    x.restore();
  }
  // the nine doors: a {9/4} star inside the inner ring, a small square keyhole at each point
  x.lineWidth = 2.6; x.beginPath();
  for (let i = 0; i <= 9; i++) { const a = ((i * 4) / 9) * Math.PI * 2 - Math.PI / 2; x[i ? 'lineTo' : 'moveTo'](Math.cos(a) * R2, Math.sin(a) * R2); }
  x.stroke();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 - Math.PI / 2;
    x.save(); x.translate(Math.cos(a) * R2, Math.sin(a) * R2); x.rotate(a + Math.PI / 4);
    x.fillRect(-7, -7, 14, 14); x.restore();
  }
  x.lineWidth = 2; x.beginPath(); x.arc(0, 0, R2 * 0.32, 0, Math.PI * 2); x.stroke();
  circleTex = new THREE.CanvasTexture(c);
  circleTex.anisotropy = 4;
  return circleTex;
}

/** A small rune for the stones' faces (emissive): one constructed glyph, white on black. */
let stoneRuneTex = null;
function stoneRuneTexture() {
  if (stoneRuneTex) return stoneRuneTex;
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, 256, 128);
  x.strokeStyle = x.fillStyle = '#fff'; x.lineCap = 'round'; x.lineJoin = 'round'; x.lineWidth = 6;
  x.save(); x.translate(64, 64); drawWardGlyph(x, 30, [0.2, 0.9, 0.2, 0.3, 0.9]); x.restore();
  x.save(); x.translate(192, 64); drawWardGlyph(x, 30, [0.9, 0.2, 0.5, 0.9, 0.2]); x.restore();
  stoneRuneTex = new THREE.CanvasTexture(c);
  stoneRuneTex.colorSpace = THREE.SRGBColorSpace;
  return stoneRuneTex;
}

/** poly = { planes, verts, edges, inr, R } of this die (planes.length === 20 on the d20); o = the theme's sculpt options. */
export function gravitywell(poly, o, geometry) {
  const g = new THREE.Group();
  const R = poly.R, inr = poly.inr;
  const cols = o.colors || ['#e8fdff', '#4fdcff', '#1d3270', '#04060f'];
  const runeC = new THREE.Color(o.rune || '#6fe8ff'), goldC = new THREE.Color(o.gold || '#e2b85c');
  const life = { uPull: { value: 0 }, uOut: { value: 0 }, uSpin: { value: o.spin ?? 1 } };

  // 1) the well, deep inside the glass
  const vol = volume(poly, geometry, WELL, cols, o, o.steps ?? 7, { transmissionScale: 0.5 });
  Object.assign(vol.material.uniforms, life);
  g.add(vol);

  // 2) the disc's light, over the glass, tilted like the disc inside (additive, no depth test: inside a glass body)
  const ax = new THREE.Vector3(0.28, 1.0, 0.16).normalize();
  const R0 = 0.17 * inr, R1 = 0.8 * inr;
  const discMat = shaderMaterial({
    uniforms: { ...life, uTime: { value: 0 }, uCyan: { value: new THREE.Color(cols[1]) }, uHot: { value: new THREE.Color(cols[0]) }, uGold: { value: goldC.clone() }, uR0: { value: R0 }, uR1: { value: R1 } },
    vertexShader: 'varying vec2 vXY; varying vec3 vWN; varying vec3 vWV; void main(){ vXY = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vWN = normalize(mat3(modelMatrix) * normal); vWV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: DISC_FRAG(),
    transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
  });
  lightBlend(discMat);
  const disc = new THREE.Mesh(new THREE.RingGeometry(R0, R1, 96, 1), discMat);
  disc.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), ax);
  disc.renderOrder = 16; disc.frustumCulled = false; disc.name = 'disc';
  g.add(disc);

  // 3) the cipher band
  g.add(bloom(skin(poly, geometry, CIPHER, {
    ...life, uRune: { value: runeC.clone() }, uGold: { value: goldC.clone() }, uBand: { value: o.band ?? 0.085 },
  }, { scale: 1.004, blend: 'light', order: 12 })));

  // 4) a faint cyan glow round it
  const haloAmt = o.halo ?? 0.14;
  const hm = halo(poly, o.glow || '#3fbfff', { reach: 0.36, inner: 0.0, intensity: haloAmt });
  const haloU = hm.material.uniforms;   // (kept: Dice So Nice's glow pass swaps meshes' materials while it renders)
  g.add(hm);

  // 5) his prestidigitation stones, on the d20 only: smooth dark pebbles with a rune lit on them, on tilted orbits
  const lv = levelFrame(g);
  const stones = [];
  const nStones = poly.planes.length === 20 ? (o.stones ?? 3) : 0;
  const stoneMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(o.stone || '#1c2230'), roughness: 0.55, metalness: 0.05, emissive: runeC.clone(), emissiveMap: stoneRuneTexture(), emissiveIntensity: 0.9 });
  for (let i = 0; i < nStones; i++) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), stoneMat);
    m.scale.set(1.25, 0.72, 1).multiplyScalar(R * 0.11);
    m.name = 'stone';
    m.userData = { ...m.userData, orbit: R * (1.28 + 0.14 * i), tilt: [0.35, -0.5, 0.15][i % 3], node: i * 2.1, period: [6.5, 8.3, 10.7][i % 3], phase: i * 2.4, base: m.scale.clone() };
    stones.push(m); lv.add(m);
  }

  let pullAt = -1e9, pullK = 1, pullDur = 2.4, outAt = -1e9, dropAt = -1e9;
  const pullEnv = (t) => { const a = t - pullAt; if (a < 0 || a > pullDur + 1.6) return 0; return a < pullDur ? Math.pow(a / pullDur, 1.6) : Math.pow(1 - (a - pullDur) / 1.6, 2); };
  const outEnv = (t) => { const a = t - outAt; if (a < 0 || a > 2.6) return 0; return a < 0.25 ? a / 0.25 : a < 1.3 ? 1 : 1 - (a - 1.3) / 1.3; };
  /** Called by the crit: the well pulls harder and harder over `dur` seconds, then lets go. */
  g.userData.wellPulse = (k = 1, dur = 2.4) => { pullAt = clock(); pullK = k; pullDur = dur; };
  /** Called by a fumble: the well goes slack for a moment. */
  g.userData.wellOut = () => { outAt = clock(); };
  /** Called by a fumble: the stones drop out of orbit onto the table, lie there, and sheepishly float back up. */
  g.userData.stonesDrop = () => { dropAt = clock(); };

  const tmp = new THREE.Vector3(), down = new THREE.Vector3();
  disc.onBeforeRender = () => {
    lv.level();
    const t = clock(), p = pullEnv(t) * pullK, out = outEnv(t);
    life.uPull.value = p; life.uOut.value = out;
    discMat.uniforms.uTime.value = t;
    haloU.uI.value = haloAmt * (1 - 0.7 * out) + 0.45 * p;
    // where the table is, below the die's centre, in the level frame
    g.getWorldScale(tmp); const sc = tmp.x || 1;
    lv.getWorldPosition(down); const floorY = -Math.max(0.2, down.y / sc) + R * 0.11 * 0.72;
    const da = t - dropAt;
    for (const m of stones) {
      const u = m.userData;
      const ang = u.phase + (t / u.period) * Math.PI * 2 * (1 + 2.5 * p);
      const rad = u.orbit * (1 - 0.25 * p) * (1 + 0.04 * Math.sin(t * 1.3 + u.phase));
      tmp.set(Math.cos(ang) * rad, 0, Math.sin(ang) * rad);
      tmp.applyAxisAngle(new THREE.Vector3(Math.cos(u.node), 0, Math.sin(u.node)), u.tilt);
      if (da >= 0 && da < 4.2) {
        // drop (0–0.45 s), a little bounce, roll outward across the table and stop (seen from above, that's what
        // reads), lie there unlit, then float sheepishly back up into orbit (2.6–4.2 s)
        const ang0 = u.phase + (dropAt / u.period) * Math.PI * 2;   // they stop orbiting where they fell
        const y0 = Math.sin(ang0) * u.orbit * Math.sin(u.tilt);
        let y;
        if (da < 0.45) y = y0 + (floorY - y0) * (da / 0.45) ** 2;
        else if (da < 0.75) y = floorY + Math.abs(Math.sin((da - 0.45) / 0.3 * Math.PI)) * R * 0.12;
        else y = floorY;
        const roll = u.orbit * (1 + 0.55 * (1 - Math.pow(1 - Math.min(1, Math.max(0, (da - 0.4) / 1.2)), 3)));
        const back = da < 2.6 ? 0 : ((da - 2.6) / 1.6) ** 2;
        const lx = Math.cos(ang0) * roll, lz = Math.sin(ang0) * roll;
        tmp.x = lx * (1 - back) + tmp.x * back; tmp.z = lz * (1 - back) + tmp.z * back; tmp.y = y * (1 - back) + tmp.y * back;
        m.material.emissiveIntensity = da < 0.45 ? 0.9 * (1 - da / 0.45) : da < 2.6 ? 0 : 0.9 * back;
        m.position.copy(tmp);
        if (da < 2.6) { m.rotation.set(0, -ang0 * 1.5, (roll - u.orbit) / (R * 0.11)); continue; }
      } else m.material.emissiveIntensity = (0.9 + 1.5 * p) * (1 - 0.7 * out);
      m.position.copy(tmp);
      m.rotation.set(0, -ang * 1.5, 0.3 * Math.sin(t + u.phase));
    }
  };
  g.mixer = { update() {} };
  return g;
}
