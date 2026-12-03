// =====================================================================================================
// LEGOLESS: a die made of the night sky (sculpt kind `nightveil`). Inside black-violet glass, a nebula hangs in deep
// space: midnight dust, violet and amethyst clouds along a warped galactic band, dark lanes. In front of it, stars at
// five depths (real parallax as the die turns), twinkling, the odd one gold. Over the skin floats her cape: a sheer
// violet chiffon veil, rippling in a wind that isn't there, thicker where you see it edge-on, embroidered with gold
// four-point stars that ride its folds and now and then flare. On the d20, a tiny crescent moon orbits the die with a
// trail of stardust, some laps passing behind it, and stardust sifts off the veil. A crit (fx-legoless `_moonpiercer`) floods it with starlight and makes
// the veil billow; a fumble (`_puckPoof`) puts its stars out for a moment.
//
// Reusable: { "kind": "nightveil",
//   "colors": [void, midnight, violet, amethyst] nebula, "stars": [white, blue, gold], "veil": chiffon colour,
//   "starGold": embroidered star colour, "moon": moon colour, "density": star amount (1), "veilAlpha": veil opacity (1),
//   "flutter": veil ripple size (1), "moonOrbit": orbit radius (die radii, 0 = no moon), "halo": glow around (0.22) }
// Note: matter.js imports this module and we import matter.js back (a cycle): only touch the imports inside
// functions, never at the top level (they are not initialised yet when this module is evaluated).
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { volume, skin, shell, cloud, levelFrame, halo, bloom, rnd } from './matter.js';
import { clock, glowTexture, NOISE_ALU } from './sculpt.js';
import { lightBlend } from './particles.js';

/** A soft four-point star (long thin spikes, a round heart), white: tinted per sprite. */
let starTex = null;
export function fourPointTexture() {
  if (starTex) return starTex;
  const N = 128, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'), img = x.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = ((i + 0.5) / N) * 2 - 1, v = ((j + 0.5) / N) * 2 - 1;
    const r = Math.hypot(u, v);
    const spikeX = Math.exp(-Math.abs(v) * 38) * Math.max(0, 1 - Math.abs(u)) ** 1.6;
    const spikeY = Math.exp(-Math.abs(u) * 38) * Math.max(0, 1 - Math.abs(v)) ** 1.6;
    const heart = Math.exp(-r * r * 90) + 0.35 * Math.exp(-r * r * 14);
    const a = Math.min(1, heart + 0.9 * (spikeX + spikeY));
    img.data.set([255, 255, 255, Math.round(255 * a)], (j * N + i) * 4);
  }
  x.putImageData(img, 0, 0);
  return (starTex = new THREE.CanvasTexture(c));
}

// shared by every layer: the crit's flood (uFlare 0..1+) and the fumble's guttering (uOut 0..1)
const LIFE = `uniform float uFlare; uniform float uOut;`;

// ---------- 1) the nebula: refracted through the glass, composited back to front ----------
const NEBULA = `${LIFE}
  vec3 sampleK(vec3 q, vec3 p){ return vec3(0.0); }
  vec4 sampleK4(vec3 q, vec3 p){
    // a galaxy held in the resin: it turns with the die, drifting very slowly in itself
    vec3 m = q * 1.25 + vec3(0.0, uTime * 0.025, uTime * 0.018);
    vec3 w = vec3(fbm(m + 1.7), fbm(m + 5.3), fbm(m + 9.1)) - 0.5;
    float neb = fbm(m * 1.5 + w * 1.8);
    // the galactic band: a warped disc tilted through the die
    float band = exp(-pow((dot(q, vec3(0.32, 0.9, 0.29)) + 0.55 * w.x) * 2.6, 2.0));
    float dust = smoothstep(0.5, 0.8, neb);
    float lanes = smoothstep(0.5, 0.72, fbm(m * 3.3 + w * 2.4 + 4.0));
    float deep = smoothstep(0.35, 0.7, fbm(m * 0.9 + 7.0));      // a midnight-blue cloud far off the band
    vec3 col = uC0 + uC1 * (0.12 + 1.3 * deep * deep) + uC2 * dust * (0.08 + band) * 1.7 + uC3 * pow(dust, 3.0) * band * 2.2;
    col *= 1.0 - 0.75 * lanes * band;
    float a = 0.12 + 0.6 * dust * (0.15 + band);
    col *= (1.0 + 1.8 * uFlare) * (1.0 - 0.65 * uOut);
    return vec4(col, a);
  }`;

// ---------- 2) the stars: five depths behind the skin, seen along the view ray (additive, full resolution) ----------
const STARS = `${LIFE}
  uniform vec3 uW; uniform vec3 uB; uniform vec3 uG; uniform float uDensity;
  void main(){
    vec3 q = vP / uR;
    vec3 dl = normalize(uCam - vP);
    int fi = faceOf(vP); float e = edgeDist(vP, fi);
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 5; i++) {
      float L = float(i);
      float D = 6.5 + L * 1.3;                                  // farther layers: more, smaller stars
      vec3 s = q - dl * (0.05 + 0.19 * L);
      vec3 ci = floor(s * D); vec3 r = h3(ci + L * 31.0);
      if (r.x > 0.62 * uDensity) continue;
      vec3 np = (ci + 0.22 + 0.56 * h3(ci + 7.0 + L)) / D;
      if (length(np) > 0.93) continue;
      vec3 rel = np - q; float d = length(rel - dl * dot(rel, dl));
      float big = pow(r.y, 5.0);
      float sz = (0.0045 + 0.011 * big) * (1.0 - L * 0.1);
      float tw = 0.5 + 0.5 * sin(uTime * (0.8 + 3.2 * r.z) + r.y * 60.0);
      tw = mix(tw, 1.0, 0.35);
      float k = exp(-pow(d / sz, 2.0)) * 1.8 + exp(-d / (sz * 3.5)) * 0.22;
      vec3 c = r.z > 0.86 ? uG : mix(uW, uB, r.z);
      acc += c * k * tw * (1.0 - L * 0.12);
    }
    // the numerals sit in a calmer patch of sky
    float calm = 1.0 - 0.45 * smoothstep(0.1, 0.26, e);
    acc *= calm * (1.0 + 1.6 * uFlare) * (1.0 - 0.85 * uOut);
    // a faint polished glint along the edges
    acc += uB * exp(-e * 55.0) * 0.08 * (1.0 + 2.0 * uFlare);
    gl_FragColor = vec4(acc, 1.0);
  }`;

// ---------- 3) the veil: sheer chiffon just off the skin, rippling, embroidered with gold stars ----------
const VEIL_VERT = () => `uniform float uTime; uniform float uR; uniform float uAmp; uniform mat3 uWRot; ${LIFE}
  varying vec3 vP; varying vec3 vW; varying vec3 vN; varying float vFold;
  ${NOISE_ALU}
  void main(){
    vec3 n = normalize(normal);
    vec3 wp = uWRot * position / uR;                        // the wind blows in the world, whichever way the die lies
    float ph = dot(wp, vec3(0.78, 0.28, 0.56)) * 3.4 - uTime * (1.3 + 1.5 * uFlare);
    float fold = sin(ph + 2.6 * fn(wp * 1.6 + vec3(0.0, uTime * 0.25, 0.0)));
    float gust = 0.55 + 0.45 * fn(wp * 2.2 - vec3(uTime * 0.35));
    vFold = fold;
    float lift = uAmp * (0.55 + 0.45 * fold * gust) * (1.0 + 2.2 * uFlare) * (1.0 - 0.5 * uOut);
    vP = position;
    vec4 w = modelMatrix * vec4(position + n * uR * lift, 1.0);
    vW = w.xyz; vN = normalize(mat3(modelMatrix) * n);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const VEIL_FRAG = () => `uniform float uTime; uniform vec3 uVeil; uniform vec3 uSheen; uniform vec3 uGold; uniform float uAlpha; uniform mat3 uWRot; ${LIFE}
  ${SHAPE_HEAD()}
  varying vec3 vP; varying vec3 vW; varying vec3 vN; varying float vFold;
  void main(){
    vec3 V = normalize(cameraPosition - vW), N = normalize(vN);
    float ndv = abs(dot(N, V));
    vec3 q = vP / uR;
    int fi = faceOf(vP); float e = edgeDist(vP, fi);
    // where the fabric gathers: swathes that drift round the die, folds running across them
    vec3 wp = uWRot * q;
    float sp_ = 1.0 + 1.2 * uFlare;
    // two sheer layers, each gathered into soft folds that travel with the wind
    float s1 = smoothstep(0.3, 0.62, fbm(q * 1.2 + vec3(uTime * 0.05, 0.0, -uTime * 0.04)));
    float s2 = smoothstep(0.38, 0.7, fbm(q * 1.1 + vec3(-uTime * 0.04, uTime * 0.03, 4.0)));
    float f1 = sin(dot(wp, vec3(0.78, 0.28, 0.56)) * 8.5 + 2.6 * fn(wp * 1.7 + vec3(0.0, uTime * 0.2, 0.0)) - uTime * 1.1 * sp_);
    float f2 = sin(dot(wp, vec3(-0.35, 0.5, 0.79)) * 6.5 + 2.2 * fn(wp * 1.4 + 5.0) - uTime * 0.8 * sp_);
    float c1 = 0.5 + 0.5 * f1, c2 = 0.5 + 0.5 * f2;
    float swathe = max(s1, s2);
    float crease = max(s1 * c1, s2 * c2);
    float edgeOn = pow(1.0 - ndv, 2.2);                        // sheer cloth: thickest where you see it edge-on
    float calm = 1.0 - 0.6 * smoothstep(0.08, 0.24, e);        // thin over the numerals
    float a = (0.04 + s1 * (0.1 + 0.3 * c1 * c1) + s2 * (0.08 + 0.26 * c2 * c2)) * calm + edgeOn * (0.12 + 0.3 * swathe);
    float sheen = s1 * pow(c1, 10.0) + s2 * pow(c2, 10.0) * 0.8;  // light running along the crests of the folds
    vec3 c = uVeil * (0.6 + 0.8 * crease) + uSheen * (edgeOn * 0.5 + sheen * 1.1);
    a += sheen * 0.35 * calm;
    // embroidered stars: gold four-point stars on the cloth (they ride its folds)
    float gs = 0.0;
    vec3 sp = q * 3.0;
    vec3 ci = floor(sp); vec3 r = h3(ci + 3.0);
    if (r.x < 0.5) {
      vec3 sc = (ci + 0.25 + 0.5 * h3(ci + 11.0)) / 3.0;
      vec3 sn = normalize(sc);
      sc = sn * length(q);
      vec3 u = normalize(cross(sn, abs(sn.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), v = cross(sn, u);
      vec3 rel = q - sc;
      float ang = r.y * 6.28;
      vec2 xy = vec2(dot(rel, u), dot(rel, v));
      xy = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * xy;
      float flare = pow(max(0.0, sin(uTime * (0.5 + 0.9 * r.z) + r.y * 40.0)), 24.0);
      float sz = (0.045 + 0.03 * r.z) * (1.0 + 1.3 * flare + 0.8 * uFlare);
      vec2 ax = abs(xy) / sz;
      float star = 1.0 - (sqrt(ax.x) + sqrt(ax.y));            // an astroid: four sharp points
      gs = smoothstep(0.0, 0.22, star) + exp(-dot(xy, xy) / (sz * sz) * 6.0) * (0.3 + 1.6 * flare);
      gs *= (0.6 + 0.4 * swathe) * (0.45 + 0.55 * calm);
    }
    gs *= (1.0 - 0.8 * uOut);
    c = mix(c, uGold * (1.2 + 0.8 * uFlare), clamp(gs, 0.0, 1.0)) + uGold * max(gs - 1.0, 0.0);
    a = max(a * uAlpha * (1.0 - 0.4 * uOut) * (1.0 + 0.6 * uFlare), clamp(gs, 0.0, 1.0) * 0.95);
    gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
  }`;
// faceOf / edgeDist without the rest of matter.js's SHAPE header (the shell's fragment shader is its own)
const SHAPE_HEAD = () => `uniform vec4 uPl[20]; uniform int uNP; uniform float uR;
  vec3 h3(vec3 p){ return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
  ${NOISE_ALU}
  int faceOf(vec3 p){ int fi = 0; float best = -1e9;
    for (int i = 0; i < 20; i++) { if (i >= uNP) break; float s = dot(uPl[i].xyz, p) - uPl[i].w; if (s > best) { best = s; fi = i; } }
    return fi; }
  float edgeDist(vec3 p, int fi){ vec3 ni = uPl[fi].xyz; float m = 1e9;
    for (int j = 0; j < 20; j++) { if (j >= uNP) break; if (j == fi) continue;
      vec3 nj = uPl[j].xyz; float c = dot(ni, nj); float d = (uPl[j].w - dot(nj, p)) / sqrt(max(1e-3, 1.0 - c * c)); m = min(m, d); }
    return max(m, 0.0) / uR; }`;

/** A crescent moon: a thin, bevelled solid, ~1 unit across. */
function crescentGeometry() {
  const s = new THREE.Shape();
  const a0 = Math.atan2(0.8495, 0.5275), b0 = Math.atan2(0.8495, 0.0275);
  const n = 28;
  for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * (Math.PI * 2 - 2 * a0); (i ? s.lineTo : s.moveTo).call(s, Math.cos(a), Math.sin(a)); }
  for (let i = 0; i <= n; i++) { const a = Math.PI * 2 - b0 - (i / n) * (Math.PI * 2 - 2 * b0); s.lineTo(0.5 + 0.85 * Math.cos(a), 0.85 * Math.sin(a)); }
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 2, curveSegments: 6 });
  geo.translate(0.15, 0, -0.06); geo.scale(0.5, 0.5, 0.5);
  geo.deleteAttribute('uv');
  return geo;
}

export function nightveil(poly, o, geometry) {
  const g = new THREE.Group();
  const R = poly.R;
  const cols = o.colors || ['#05040a', '#1c1f4d', '#8a5cd6', '#c06bd8'];
  const [cW, cB, cG] = o.stars || ['#f4f7ff', '#b9ccff', '#f1d68a'];
  const life = { uFlare: { value: 0 }, uOut: { value: 0 } };

  // 1) the nebula, deep inside (refracted by the glass)
  const vol = volume(poly, geometry, NEBULA, cols, o, o.steps ?? 7, { transmissionScale: o.transmissionScale ?? 0.5 });
  Object.assign(vol.material.uniforms, life);
  const fs = vol.material.fragmentShader, step = 'acc += sampleK(p / uR, p); n += 1.0;';
  if (!fs.includes(step)) throw new Error('nightveil: volume() loop changed');
  vol.material.fragmentShader = fs.replace(step, '{ vec4 s4 = sampleK4(p / uR, p); acc = mix(acc, s4.rgb, s4.a); } n = 1.0;');
  g.add(vol);

  // 2) the stars, crisp, in front of it
  g.add(bloom(skin(poly, geometry, STARS, {
    ...life, uW: { value: new THREE.Color(cW) }, uB: { value: new THREE.Color(cB) }, uG: { value: new THREE.Color(cG) }, uDensity: { value: o.density ?? 1 },
  }, { scale: 1.003, blend: 'light', order: 11 })));

  // 3) the veil
  const veil = shell(poly, o, VEIL_VERT(), VEIL_FRAG(), {
    ...life, uAmp: { value: 0.012 * (o.flutter ?? 1) }, uVeil: { value: new THREE.Color(o.veil || '#5b3f8c') }, uSheen: { value: new THREE.Color(o.sheen || '#c9b8ff') },
    uGold: { value: new THREE.Color(o.starGold || cG) }, uAlpha: { value: o.veilAlpha ?? 1 },
  }, { round: 0.025, scale: 1.0, additive: false, order: 13 });
  veil.material.side = THREE.DoubleSide;
  g.add(veil);

  // 4) a soft violet glow round it
  const haloAmt = o.halo ?? 0.22;
  const hm = halo(poly, o.glow || '#8a5cd6', { reach: 0.4, inner: 0.0, intensity: haloAmt });
  const haloU = hm.material.uniforms;   // (kept: Dice So Nice's glow pass swaps meshes' materials while it renders)
  g.add(hm);

  // 5) the moon, on the d20 only (orbits round every die were distracting, a moon inside the others was clutter): a
  // small crescent circling the die, a glow on it, stardust in its wake
  const lv = levelFrame(g);
  const orbit = (o.outside ?? poly.planes.length === 20) ? (o.moonOrbit ?? 1.2) * R : 0;
  const moonCol = new THREE.Color(o.moon || '#d9e6f5');
  let moon = null;
  if (orbit > 0) {
    moon = new THREE.Mesh(crescentGeometry(), new THREE.MeshStandardMaterial({ color: moonCol, emissive: moonCol, emissiveIntensity: 0.45, roughness: 0.55, metalness: 0.1 }));
    moon.scale.setScalar(R * 0.34);
    moon.name = 'moon';
    bloom(moon);
    lv.add(moon);
    // moonglow: a soft light round it (a sprite, so it faces the eye whichever way the moon turns)
    const glow = new THREE.Sprite(lightBlend(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(o.moonGlow || '#9fb4ff'), transparent: true, depthWrite: false, opacity: 0.4 })));
    glow.scale.setScalar(4.2); glow.renderOrder = 15; glow.name = 'moonglow';
    moon.add(glow);
    moon.userData.glow = glow;
  }

  // 6) light on the move: twinkles at the corners, stardust sifting off the veil, the moon's glow and wake
  const NC = poly.verts.length, ND = Math.round(22 * (o.dust ?? 1)), NT = orbit > 0 ? 14 : 0;
  const pts = cloud(NC + ND + NT, { tex: fourPointTexture(), additive: true, order: 16 });
  lv.add(pts);
  const cWc = new THREE.Color(cW), cGc = new THREE.Color(cG), cVc = new THREE.Color(o.glow || '#b48cff');
  const D = Array.from({ length: ND }, () => ({ age: rnd(0, 3), life: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, gold: false }));
  const T = Array.from({ length: NT }, () => ({ age: 9, life: 1, p: new THREE.Vector3(), s: 0 }));
  const twinkle = Array.from({ length: NC }, () => ({ at: clock() + rnd(0, 6), dur: rnd(0.5, 0.9) }));
  const wq = new THREE.Quaternion(), tmp = new THREE.Vector3(), mpos = new THREE.Vector3();
  const phase = rnd(0, 6.28), period = o.moonPeriod ?? 7.5, spin = rnd(0, 6.28);
  // the orbit is laid out against the view: a ring tipped toward the eye, its far side passing behind the die. Its tip
  // swings slowly, so some laps the moon slips behind and some it circles wide round the outside.
  const eye = new THREE.Vector3(), oU = new THREE.Vector3(), oV = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
  let last = null, flareAt = -1e9, flareK = 1, outAt = -1e9, nextTrail = 0;
  const flareEnv = (t) => { const a = t - flareAt; if (a < 0 || a > 3.2) return 0; return a < 0.2 ? a / 0.2 : a < 0.7 ? 1 : Math.pow(1 - (a - 0.7) / 2.5, 2); };
  const outEnv = (t) => { const a = t - outAt; if (a < 0 || a > 2.6) return 0; return a < 0.25 ? a / 0.25 : a < 1.2 ? 1 : 1 - (a - 1.2) / 1.4; };
  /** Called by the crit (fx-legoless `_moonpiercer`): the sky floods with starlight, the veil billows. */
  g.userData.nightFlare = (k = 1) => { flareAt = clock(); flareK = k; };
  /** Called by the fumble (fx-legoless `_puckPoof`): the stars gutter out for a moment. */
  g.userData.nightOut = () => { outAt = clock(); };

  pts.onBeforeRender = (renderer, scene, camera) => {
    lv.level();
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    const f = flareEnv(t) * flareK, out = outEnv(t);
    life.uFlare.value = f; life.uOut.value = out;
    haloU.uI.value = haloAmt * (1 - 0.7 * out) + 0.55 * f;
    g.getWorldQuaternion(wq);
    let n = 0;
    // corners: now and then one catches the light, a four-point glint
    for (let i = 0; i < NC; i++) {
      const tw = twinkle[i];
      if (t > tw.at + tw.dur) { tw.at = t + rnd(1.5, 7) * (f > 0.2 ? 0.15 : 1); tw.dur = rnd(0.45, 0.9); }
      const u = (t - tw.at) / tw.dur;
      const a = u > 0 && u < 1 ? Math.sin(Math.PI * u) : 0;
      tmp.copy(poly.verts[i]).multiplyScalar(1.02).applyQuaternion(wq);
      pts.fill(n++, tmp.x, tmp.y, tmp.z, cWc.r, cWc.g, cWc.b, a * (1 - out), R * (0.22 + 0.25 * a) * (1 + f), u * 0.6);
    }
    // stardust sifting off the veil, drifting down and out
    for (const m of D) {
      m.age += dt * (1 + 2 * f);
      if (m.age > m.life) {
        m.age = 0; m.life = rnd(1.6, 3.2);
        tmp.set(rnd(-1, 1), rnd(-0.4, 1), rnd(-1, 1)).normalize();
        m.p.copy(tmp).multiplyScalar(R * rnd(0.95, 1.1));
        m.v.copy(tmp).multiplyScalar(R * rnd(0.05, 0.16)).add(tmp.set(rnd(-0.05, 0.05), -rnd(0.02, 0.12), rnd(-0.05, 0.05)).multiplyScalar(R));
        m.s = R * rnd(0.05, 0.11); m.gold = Math.random() < 0.45;
      }
      m.p.addScaledVector(m.v, dt);
      const u = m.age / m.life, a = Math.min(1, u * 4) * Math.pow(1 - u, 1.5) * (0.5 + 0.5 * Math.sin(t * 9 + m.s * 300)) * (1 - out);
      const c = m.gold ? cGc : cVc;
      pts.fill(n++, m.p.x, m.p.y, m.p.z, c.r, c.g, c.b, a, m.s * (1 + f), m.s * 40);
    }
    // the moon
    if (moon) {
      const ang = phase + (t / period) * Math.PI * 2;
      // eye = toward the camera, in the level frame; oU / oV span the screen plane, turned slowly by `spin`
      eye.copy(lv.worldToLocal(camera.getWorldPosition(eye))).normalize();
      oU.crossVectors(Z, eye).normalize(); oV.crossVectors(eye, oU);
      const sw = spin + t * 0.04;
      tmp.copy(oU).multiplyScalar(Math.cos(sw)).addScaledVector(oV, Math.sin(sw)); oV.copy(oU).multiplyScalar(-Math.sin(sw)).addScaledVector(oV, Math.cos(sw)); oU.copy(tmp);
      const tip = 0.95 + 0.4 * Math.sin(t * (Math.PI * 2) / (period * 2.6) + phase); // 0.55 (wide lap) … 1.35 rad (behind the die)
      const c = Math.cos(ang) * orbit, s = Math.sin(ang) * orbit;
      mpos.copy(oU).multiplyScalar(c).addScaledVector(oV, s * Math.cos(tip)).addScaledVector(eye, -s * Math.sin(tip));
      moon.position.copy(mpos);
      moon.rotation.set(-1.15 + Math.sin(t * 0.7) * 0.2, 0, -ang * 0.5 + Math.sin(t * 0.5) * 0.4);
      moon.material.emissiveIntensity = 0.45 * (1 - 0.6 * out) + 1.2 * f;
      moon.userData.glow.material.opacity = 0.4 * (1 - 0.7 * out) + 0.4 * f;
      // its wake: fading stardust
      if (t > nextTrail) {
        nextTrail = t + 0.12;
        const tr = T.reduce((a, b) => (b.age / b.life > a.age / a.life ? b : a));
        tr.age = 0; tr.life = rnd(0.9, 1.5); tr.p.copy(mpos).add(tmp.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(R * 0.05)); tr.s = R * rnd(0.05, 0.1);
      }
      for (const tr of T) {
        tr.age += dt;
        const u = Math.min(1, tr.age / tr.life), a = (1 - u) * (1 - u) * 0.8 * (1 - out);
        pts.fill(n++, tr.p.x, tr.p.y - u * R * 0.05, tr.p.z, cWc.r, cWc.g, cWc.b, a, tr.s * (1 - 0.5 * u), u * 3);
      }
    }
    while (n < NC + ND + NT) pts.fill(n++, 0, 0, 0, 0, 0, 0, 0, 0);
    pts.flush(renderer, camera);
  };
  g.mixer = { update() {} };
  return g;
}
