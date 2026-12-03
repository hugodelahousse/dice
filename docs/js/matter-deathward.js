// =====================================================================================================
// DEATHWARD (Clara, the child queen reborn): a die made of a ward. Deep royal amethyst, and held inside it the death
// ward she carries on her brow: a small abjuration rune burning violet-white at the heart, beating slowly like a pulse,
// caged by three ward circles of platinum light (rune bands between fine rings) that turn on their own axes like a
// gimbal. Now and then the ward is tested: a ripple of fine concentric rings runs over the skin from a struck point
// and the rune answers with a beat. A platinum glint runs along every edge. On the d20 only, her platinum signet ring
// circles the die, rolling on its edge.
// A crit (fx-deathward `_claraDeathWard`) floods it (userData.wardFlare); a fumble dims it (userData.wardOut).
//
// Reusable: { "kind": "deathward",
//   "colors": [hot, light, mid, deep] amethyst + ward light, "line": ward ring colour, "rune": heart rune colour,
//   "platinum": ring / glint colour, "period": seconds between ripples (5.5), "rings": ward circles (3, 0 = none),
//   "ringSize": ward circles' size (share of the inradius, 0.86), "halo": glow round it (0.16), "signet": d20 ring (true) }
// matter.js imports this module and we import matter.js back (a cycle): only touch those imports inside functions,
// never at the top level (they are not initialised yet when this module is evaluated).
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { volume, skin, halo, bloom, levelFrame } from './matter.js';
import { clock } from './sculpt.js';
import { lightBlend } from './particles.js';

// ---------- constructed glyphs (stem, bars, ring, diagonals, dot), never scribbles ----------
/** Draw one rune of `h` (an array of 0..1 values) in a box of half-size s, centred, upright. */
export function drawWardGlyph(x, s, h) {
  x.beginPath();
  x.moveTo(0, -s); x.lineTo(0, s);                                         // the stem, always
  if (h[0] < 0.55) { x.moveTo(-s * 0.55, -s * 0.45); x.lineTo(s * 0.55, -s * 0.45); }   // upper bar
  if (h[1] < 0.4) { x.moveTo(-s * 0.45, s * 0.35); x.lineTo(s * 0.45, s * 0.35); }      // lower bar
  if (h[2] < 0.35) { x.moveTo(0, -s * 0.1); x.lineTo(s * 0.6, -s * 0.75); }            // branch up-right
  else if (h[2] < 0.6) { x.moveTo(0, s * 0.1); x.lineTo(-s * 0.6, s * 0.75); }         // branch down-left
  if (h[3] < 0.5) { x.moveTo(-s * 0.55, -s); x.lineTo(0, -s * 0.55); x.lineTo(s * 0.55, -s); }   // chevron cap
  x.stroke();
  if (h[4] < 0.3) { x.beginPath(); x.arc(0, s * 0.05, s * 0.3, 0, Math.PI * 2); x.stroke(); }   // ring on the stem
  else if (h[4] < 0.5) { x.beginPath(); x.arc(s * 0.5, s * 0.1, s * 0.11, 0, Math.PI * 2); x.fill(); }   // dot
}

const seeded = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

/** A ward circle: a rune band between fine rings, ticks, and a few gaps where the circle is "keyed". White. */
const ringCache = new Map();
export function wardRingTexture(seed = 1, { glyphs = 18, band = 0.16 } = {}) {
  const key = seed + ':' + glyphs + ':' + band;
  if (ringCache.has(key)) return ringCache.get(key);
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'), r = seeded(seed);
  x.translate(N / 2, N / 2);
  x.strokeStyle = x.fillStyle = '#fff'; x.lineCap = 'round'; x.lineJoin = 'round';
  const R0 = N * 0.47, R1 = R0 * (1 - band * 2);
  // the rings: an outer line, a hairline just inside it, an inner line
  x.lineWidth = 5; x.beginPath(); x.arc(0, 0, R0, 0, Math.PI * 2); x.stroke();
  x.lineWidth = 1.6; x.beginPath(); x.arc(0, 0, R0 - 10, 0, Math.PI * 2); x.stroke();
  x.lineWidth = 3.5; x.beginPath(); x.arc(0, 0, R1, 0, Math.PI * 2); x.stroke();
  // the rune band, glyphs upright along the circle, with a keyed gap (a short tick-ladder) every so often
  const mid = (R0 - 10 + R1) / 2, gs = (R0 - 10 - R1) * 0.32;
  for (let i = 0; i < glyphs; i++) {
    const a = (i / glyphs) * Math.PI * 2;
    x.save(); x.rotate(a); x.translate(0, -mid);
    if (i % 6 === 3) {
      x.lineWidth = 2.2;
      for (let k = -2; k <= 2; k++) { x.beginPath(); x.moveTo(k * gs * 0.28, -gs * 0.7); x.lineTo(k * gs * 0.28, gs * 0.7); x.stroke(); }
    } else {
      x.lineWidth = 3.2;
      drawWardGlyph(x, gs, [r(), r(), r(), r(), r()]);
    }
    x.restore();
  }
  // fine ticks inside the inner ring
  x.lineWidth = 1.5;
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2, l = i % 6 ? 6 : 14;
    x.beginPath(); x.moveTo(Math.cos(a) * (R1 - 4), Math.sin(a) * (R1 - 4)); x.lineTo(Math.cos(a) * (R1 - 4 - l), Math.sin(a) * (R1 - 4 - l)); x.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  ringCache.set(key, tex);
  return tex;
}

/** The heart rune: the abjuration sign she bears (a warded stem in a lozenge), white with a soft glow round it. */
let runeTex = null;
export function heartRuneTexture() {
  if (runeTex) return runeTex;
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(0.35, 'rgba(255,255,255,0.16)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, N, N);
  x.translate(N / 2, N / 2);
  x.strokeStyle = x.fillStyle = '#fff'; x.lineCap = 'round'; x.lineJoin = 'round';
  // lozenge
  x.lineWidth = 7; x.beginPath(); x.moveTo(0, -78); x.lineTo(50, 0); x.lineTo(0, 78); x.lineTo(-50, 0); x.closePath(); x.stroke();
  // warded stem: a stem with a shield-bar and two chevrons closing on it
  x.lineWidth = 8; x.beginPath(); x.moveTo(0, -52); x.lineTo(0, 52); x.stroke();
  x.lineWidth = 6; x.beginPath(); x.moveTo(-24, -14); x.lineTo(24, -14); x.stroke();
  x.beginPath(); x.moveTo(-22, 16); x.lineTo(0, 34); x.lineTo(22, 16); x.stroke();
  x.beginPath(); x.arc(0, -14, 9, 0, Math.PI * 2); x.fill();
  runeTex = new THREE.CanvasTexture(c);
  return runeTex;
}

// shared by every layer: the crit's flood (uFlare 0..1+) and the fumble's dimming (uOut 0..1)
const LIFE = `uniform float uFlare; uniform float uOut;`;

// ---------- 1) the amethyst: deep violet, a slow swirl, warmer toward the heart (refracted by the glass) ----------
const AMETHYST = `${LIFE}
  vec3 sampleK(vec3 q, vec3 p){
    float r = length(q);
    vec3 m = q * 1.5 + vec3(0.0, uTime * 0.03, uTime * 0.02);
    float h = fbm(m + 0.8 * vec3(fbm(m + 3.1), fbm(m + 7.3), 0.0));
    float heart = exp(-r * r * 7.0);
    vec3 c = uC3 * (0.75 + 0.6 * h) + uC2 * pow(h, 3.0) * 0.55 + uC1 * heart * (0.22 + 0.6 * uFlare);
    return c * (1.0 + 1.2 * uFlare) * (1.0 - 0.55 * uOut);
  }`;

// ---------- 2) the skin: a platinum glint on the edges, and the ward tested: concentric rings running over it ----------
const WARD_SKIN = `${LIFE} uniform vec3 uLine; uniform vec3 uHot; uniform float uPeriod;
  void main(){
    int fi = faceOf(vP); float e = edgeDist(vP, fi);
    float k = floor(uTime / uPeriod), a = uTime - k * uPeriod;
    vec3 hit = normalize(h3(vec3(k, 7.0, 3.0)) - 0.5);
    float d = acos(clamp(dot(normalize(vP), hit), -1.0, 1.0));
    float front = a * 1.25;
    float wave = exp(-pow((d - front) * 6.0, 2.0)) * exp(-a * 0.8);
    float wake = smoothstep(front, front - 0.6, d) * smoothstep(front - 1.4, front - 0.6, d) * exp(-a * 1.1);
    float rings = pow(0.5 + 0.5 * cos(d * 70.0 - uTime * 3.0), 6.0);
    float faceK = 1.0 - 0.7 * smoothstep(0.08, 0.22, e);           // quieter over the numerals
    float edge = exp(-e * 85.0), rim = exp(-e * 26.0);
    float A = edge * (0.4 + 0.9 * uFlare) + (wave * 0.55 + wake * rings * 0.6) * faceK + rim * wave * 0.7 + uFlare * rings * 0.25 * faceK;
    vec3 c = uHot * edge * (0.55 + 1.2 * uFlare) + uLine * ((wave * 0.6 + wake * rings * 0.8) * faceK + rim * wave + uFlare * rings * 0.35 * faceK);
    float dim = 1.0 - 0.8 * uOut;
    gl_FragColor = vec4(c * dim, clamp(A * dim, 0.0, 1.0));
  }`;

/** poly = { planes, verts, edges, inr, R } of this die (planes.length === 20 on the d20); o = the theme's sculpt options. */
export function deathward(poly, o, geometry) {
  const g = new THREE.Group();
  const R = poly.R, inr = poly.inr;
  const cols = o.colors || ['#f6eeff', '#b48cff', '#5a2a9c', '#12051d'];
  const lineC = new THREE.Color(o.line || '#d9c6ff'), runeC = new THREE.Color(o.rune || '#efe4ff'), plat = new THREE.Color(o.platinum || '#e4e7ec');
  const life = { uFlare: { value: 0 }, uOut: { value: 0 } };

  // 1) the amethyst, deep inside
  const vol = volume(poly, geometry, AMETHYST, cols, o, o.steps ?? 6, { transmissionScale: 0.5 });
  Object.assign(vol.material.uniforms, life);
  g.add(vol);

  // 2) the ward inside: three circles of light turning like a gimbal round a beating rune. Drawn after the glass,
  // without depth test (a transparent piece inside a transmissive body otherwise vanishes), soft and additive.
  const ward = new THREE.Group(); ward.name = 'ward';
  g.add(ward);
  const nRings = o.rings ?? 3, ringR = inr * (o.ringSize ?? 0.86);
  const rings = [];
  for (let i = 0; i < nRings; i++) {
    const mat = lightBlend(new THREE.MeshBasicMaterial({ map: wardRingTexture(11 + i * 7, { glyphs: [18, 14, 11][i % 3], band: [0.13, 0.16, 0.2][i % 3] }), color: lineC, transparent: true, opacity: 0.5, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    const s = ringR * (1 - i * 0.2);
    m.scale.setScalar(s);
    m.renderOrder = 16; m.frustumCulled = false; m.name = 'wardRing';
    m.userData.axis = new THREE.Vector3(Math.sin(i * 2.1 + 0.4), Math.cos(i * 1.3), Math.sin(i * 0.7 + 1.1)).normalize();
    m.userData.speed = [0.11, -0.17, 0.23][i % 3];
    m.userData.spin = [0.35, -0.5, 0.8][i % 3];
    m.userData.base = 0.5 - i * 0.06;
    rings.push(m); ward.add(m);
  }
  const rune = new THREE.Sprite(lightBlend(new THREE.SpriteMaterial({ map: heartRuneTexture(), color: runeC, transparent: true, depthWrite: false, depthTest: false, opacity: 0.85 })));
  rune.scale.setScalar(inr * 0.42); rune.renderOrder = 17; rune.name = 'heartRune';
  ward.add(bloom(rune));

  // 3) the skin
  g.add(bloom(skin(poly, geometry, WARD_SKIN, {
    ...life, uLine: { value: lineC.clone() }, uHot: { value: plat.clone() }, uPeriod: { value: o.period ?? 5.5 },
  }, { scale: 1.004, blend: 'light', order: 12 })));

  // 4) a faint violet glow round it
  const haloAmt = o.halo ?? 0.16;
  const hm = halo(poly, o.glow || '#9b6bff', { reach: 0.38, inner: 0.0, intensity: haloAmt });
  const haloU = hm.material.uniforms;   // (kept: Dice So Nice's glow pass swaps meshes' materials while it renders)
  g.add(hm);

  // 5) her platinum signet ring, on the d20 only, rolling round the die on its edge
  const lv = levelFrame(g);
  let signet = null;
  if ((o.signet ?? true) && poly.planes.length === 20) {
    signet = new THREE.Group(); signet.name = 'signet';
    const metal = new THREE.MeshStandardMaterial({ color: plat, metalness: 1, roughness: 0.22 });
    const band = new THREE.Mesh(new THREE.TorusGeometry(1, 0.13, 14, 56), metal);
    band.scale.set(1, 1, 1.7);   // a flat band, wider than it is thick
    signet.add(band);
    // the bezel: a small violet stone set in platinum
    const bez = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.2, 20), metal);
    bez.position.set(0, 1.12, 0); signet.add(bez);
    const stone = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 12), new THREE.MeshStandardMaterial({ color: new THREE.Color(cols[1]), emissive: new THREE.Color(cols[1]), emissiveIntensity: 0.5, roughness: 0.15, metalness: 0.1 }));
    stone.scale.set(1, 0.65, 1); stone.position.set(0, 1.24, 0); signet.add(bloom(stone));
    signet.scale.setScalar(R * 0.26);
    lv.add(signet);
  }

  const flareEnv = (t) => { const a = t - flareAt; if (a < 0 || a > 2.6) return 0; return a < 0.18 ? a / 0.18 : a < 0.65 ? 1 : Math.pow(1 - (a - 0.65) / 1.95, 2); };
  const outEnv = (t) => { const a = t - outAt; if (a < 0 || a > 2.8) return 0; return a < 0.3 ? a / 0.3 : a < 1.4 ? 1 : 1 - (a - 1.4) / 1.4; };
  let flareAt = -1e9, flareK = 1, outAt = -1e9;
  /** Called by the crit: the ward floods with light. */
  g.userData.wardFlare = (k = 1) => { flareAt = clock(); flareK = k; };
  /** Called by the fumble: the ward dims, as if it lost heart. */
  g.userData.wardOut = () => { outAt = clock(); };

  const q = new THREE.Quaternion(), axis = new THREE.Vector3(), Y = new THREE.Vector3(0, 0, 1), period = o.ringPeriod ?? 9;
  rune.onBeforeRender = () => {
    lv.level();
    const t = clock(), f = flareEnv(t) * flareK, out = outEnv(t);
    life.uFlare.value = f; life.uOut.value = out;
    haloU.uI.value = haloAmt * (1 - 0.7 * out) + 0.5 * f;
    // a slow heartbeat (lub-dub), quickened by the crit
    const bt = (t * (0.75 + 0.6 * f)) % 1;
    const beat = Math.exp(-Math.pow((bt - 0.1) / 0.05, 2)) + 0.6 * Math.exp(-Math.pow((bt - 0.3) / 0.06, 2));
    rune.material.opacity = (0.32 + 0.3 * beat + 0.6 * f) * (1 - 0.8 * out);
    rune.scale.setScalar(inr * (0.4 + 0.05 * beat + 0.25 * f) * (1 - 0.2 * out));
    for (const m of rings) {
      const u = m.userData;
      axis.copy(u.axis).applyAxisAngle(Y, t * u.speed);
      m.quaternion.setFromUnitVectors(Y, axis);
      m.quaternion.multiply(q.setFromAxisAngle(Y, t * u.spin * (1 + 1.8 * f)));
      m.material.opacity = (u.base + 0.12 * beat + 0.45 * f) * (1 - 0.75 * out);
      m.scale.setScalar(ringR * (1 - rings.indexOf(m) * 0.2) * (1 + 0.06 * f));
    }
    if (signet) {
      const a = (t / period) * Math.PI * 2, orbit = R * 1.32;
      signet.position.set(Math.cos(a) * orbit, R * 0.12 * Math.sin(a * 2), Math.sin(a) * orbit);
      // rolling on its edge round the die: face along the path, turning as it goes
      signet.rotation.set(0.35 * Math.sin(t * 0.6), -a, 0);
      signet.children[0].rotation.set(0, 0, 0);
      signet.rotateZ(-t * 2.2);
    }
  };
  g.mixer = { update() {} };
  return g;
}
