// Crit "set pieces": short scripted scenes built from sprites, meshes, lights, camera shake and particles, chosen per
// theme in effects.crit / fumble { "preset": "<name>" }. This file holds the SetPieces runtime and the helpers they
// share; each set piece is a `_<name>(pos, c)` method in its own fx-<kind>.js module, so a page can leave out the ones
// its sets don't use.
import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { lightBlend } from './particles.js';
import { mergeGeometries } from '../vendor/utils/BufferGeometryUtils.js';
import { polyhedron } from './sculpt.js';
import { FxClassic } from './fx-classic.js';
import { FxAodhan } from './fx-aodhan.js';
import { FxGryphon } from './fx-gryphon.js';
import { FxFire } from './fx-fire.js';
import { FxArc } from './fx-arc.js';
import { FxStormcloud } from './fx-stormcloud.js';
import { FxForce } from './fx-force.js';
import { FxPanels } from './fx-panels.js';
import { FxAcid } from './fx-acid.js';
import { FxFrost } from './fx-frost.js';
import { FxNecrotic } from './fx-necrotic.js';
import { FxPsyche } from './fx-psyche.js';
import { fxElandar } from './fx-elandar.js';
import { fxYashid } from './fx-yashid.js';
import { fxMarxim } from './fx-marxim.js';
import { fxLegoless } from './fx-legoless.js';
import { fxDunamancy } from './fx-dunamancy.js';
import { fxFireworkglass } from './fx-fireworkglass.js';
import { fxFirebrand } from './fx-firebrand.js';
import { fxDeathward } from './fx-deathward.js';
import { fxGravitywell } from './fx-gravitywell.js';
import { fxHades } from './fx-hades.js';

// ---------- emblem-style art (single colour, recoloured per theme) ----------
const ART = {
  // warhammer, head at the bottom (it strikes downward)
  hammer: (c) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
    <rect x="118" y="8" width="20" height="150" rx="8" fill="${c}"/>
    ${[30, 54, 78, 102, 126].map((y) => `<rect x="114" y="${y}" width="28" height="7" rx="3" fill="${c}" opacity=".75"/>`).join('')}
    <rect x="58" y="150" width="140" height="78" rx="10" fill="${c}"/>
    <rect x="70" y="162" width="116" height="54" rx="5" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="5"/>
    <polygon points="128,170 136,189 156,189 140,200 146,218 128,207 110,218 116,200 100,189 120,189" fill="#000" fill-opacity=".35"/>
    <rect x="114" y="226" width="28" height="22" rx="6" fill="${c}"/></svg>`,
  // clenched fist in profile, knuckles pointing right, bandaged forearm (Elandar's wraps)
  fist: (c) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
    <g fill="${c}">
      <rect x="18" y="104" width="84" height="56" rx="10"/>
      <path d="M92 86 C92 72 102 64 116 64 H196 C212 64 224 74 224 88 V176 C224 190 212 198 198 198 H118 C102 198 92 188 92 174 Z"/>
    </g>
    <g stroke="#000" stroke-opacity=".55" stroke-width="5" fill="none" stroke-linecap="round">
      <path d="M224 98 H178 M224 130 H180 M224 162 H182"/>
      <path d="M118 160 C134 150 158 150 182 156 C196 160 200 172 192 180 C176 186 140 184 116 176"/>
      <path d="M34 108 L46 156 M54 106 L66 158 M74 106 L86 158"/>
    </g>
    <g fill="${c}" opacity=".7"><rect x="0" y="116" width="12" height="6" rx="3"/><rect x="2" y="132" width="10" height="6" rx="3"/><rect x="4" y="148" width="8" height="6" rx="3"/></g></svg>`,
  crescent: (c) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
    <defs><mask id="m"><circle cx="128" cy="128" r="110" fill="#fff"/><circle cx="176" cy="104" r="96" fill="#000"/></mask></defs>
    <circle cx="128" cy="128" r="110" fill="${c}" mask="url(#m)"/></svg>`,
  coin: (c) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
    <circle cx="128" cy="128" r="118" fill="${c}"/><circle cx="128" cy="128" r="96" fill="none" stroke="#000" stroke-opacity=".3" stroke-width="8"/>
    <polygon points="128,64 143,108 190,108 152,136 166,182 128,154 90,182 104,136 66,108 113,108" fill="#000" fill-opacity=".28"/></svg>`,
  // holy sigil for the floor: rings, rays and three eyes (Ioun)
  sigil: (c) => {
    let rays = '';
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2, r0 = 84, r1 = i % 2 ? 100 : 112;
      rays += `<line x1="${128 + r0 * Math.cos(a)}" y1="${128 + r0 * Math.sin(a)}" x2="${128 + r1 * Math.cos(a)}" y2="${128 + r1 * Math.sin(a)}" stroke="${c}" stroke-width="${i % 2 ? 2 : 4}"/>`;
    }
    const eye = (x, y) => `<path d="M${x - 22} ${y} C${x - 10} ${y - 14} ${x + 10} ${y - 14} ${x + 22} ${y} C${x + 10} ${y + 14} ${x - 10} ${y + 14} ${x - 22} ${y} Z" fill="none" stroke="${c}" stroke-width="4"/><circle cx="${x}" cy="${y}" r="6" fill="${c}"/>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
      <circle cx="128" cy="128" r="122" fill="none" stroke="${c}" stroke-width="5"/>
      <circle cx="128" cy="128" r="80" fill="none" stroke="${c}" stroke-width="3"/>
      <circle cx="128" cy="128" r="72" fill="none" stroke="${c}" stroke-width="1.5" stroke-dasharray="3 7"/>${rays}
      ${eye(128, 96)}${eye(100, 144)}${eye(156, 144)}</svg>`;
  },
  glow: () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><defs><radialGradient id="g">
    <stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset=".35" stop-color="#fff" stop-opacity=".45"/>
    <stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><circle cx="128" cy="128" r="128" fill="url(#g)"/></svg>`,
};

const texCache = new Map();
function artTexture(kind, color = '#ffffff') {
  const key = kind + color;
  if (texCache.has(key)) return texCache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const img = new Image();
  img.onload = () => { canvas.getContext('2d').drawImage(img, 0, 0, 256, 256); tex.needsUpdate = true; };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(ART[kind](color));
  texCache.set(key, tex);
  return tex;
}

/** An image (e.g. an emblem SVG) recoloured to a single colour, as a texture. */
function tintedTexture(url, color) {
  const key = 'url:' + url + color;
  if (texCache.has(key)) return texCache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    const x = canvas.getContext('2d');
    x.drawImage(img, 0, 0, 512, 512);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = color;
    x.fillRect(0, 0, 512, 512);
    tex.needsUpdate = true;
  };
  img.src = url;
  texCache.set(key, tex);
  return tex;
}

/** Wax seal texture: irregular red wax blob, glossy shading, raised rim, emblem embossed. Cached per emblem. */
function waxSealTexture(emblemUrl) {
  const key = 'wax:' + emblemUrl;
  if (texCache.has(key)) return texCache.get(key);
  const N = 256, c = document.createElement('canvas');
  c.width = c.height = N;
  const x = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // irregular outline
  const blob = (r0, wob, seed) => {
    x.beginPath();
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const r = r0 * (1 + wob * (Math.sin(a * 5 + seed) * 0.5 + Math.sin(a * 9 + seed * 2.3) * 0.3 + Math.sin(a * 13 + seed) * 0.2));
      const px = N / 2 + Math.cos(a) * r, py = N / 2 + Math.sin(a) * r;
      i ? x.lineTo(px, py) : x.moveTo(px, py);
    }
    x.closePath();
  };
  blob(118, 0.06, 1.7);
  let gr = x.createRadialGradient(N * 0.4, N * 0.35, 10, N / 2, N / 2, 125);
  gr.addColorStop(0, '#d2412f'); gr.addColorStop(0.55, '#9b1b14'); gr.addColorStop(1, '#5c0c09');
  x.fillStyle = gr; x.fill();
  // raised rim
  x.lineWidth = 9; x.strokeStyle = 'rgba(255,140,120,0.28)';
  x.beginPath(); x.arc(N / 2, N / 2, 84, 0, Math.PI * 2); x.stroke();
  x.lineWidth = 4; x.strokeStyle = 'rgba(40,0,0,0.45)';
  x.beginPath(); x.arc(N / 2 + 2, N / 2 + 3, 92, 0, Math.PI * 2); x.stroke();
  // glossy highlight
  gr = x.createRadialGradient(N * 0.33, N * 0.28, 2, N * 0.33, N * 0.28, 70);
  gr.addColorStop(0, 'rgba(255,220,210,0.55)'); gr.addColorStop(1, 'rgba(255,220,210,0)');
  x.fillStyle = gr; blob(118, 0.06, 1.7); x.fill();
  tex.needsUpdate = true;
  if (emblemUrl) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      // emboss: a dark pressed-in copy offset down-right, then a light edge offset up-left
      const s = 130, o = N / 2 - s / 2;
      const tint = (col) => { const t = document.createElement('canvas'); t.width = t.height = s; const tx = t.getContext('2d'); tx.drawImage(img, 0, 0, s, s); tx.globalCompositeOperation = 'source-in'; tx.fillStyle = col; tx.fillRect(0, 0, s, s); return t; };
      x.drawImage(tint('rgba(255,170,150,0.55)'), o - 2, o - 2);
      x.drawImage(tint('rgba(45,0,0,0.85)'), o + 2, o + 2);
      x.drawImage(tint('#7d130e'), o, o);
      tex.needsUpdate = true;
    };
    img.src = emblemUrl;
  }
  texCache.set(key, tex);
  return tex;
}

// ---------- 3D warhammer (procedural) ----------
const _texOnce = new Map();
const once = (key, make) => (_texOnce.has(key) ? _texOnce.get(key) : (_texOnce.set(key, make()), _texOnce.get(key)));
function stripeTexture(base, band) {
  return once('stripe' + base + band, () => _stripeTexture(base, band));
}
function _stripeTexture(base, band) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, 128, 128);
  x.strokeStyle = band; x.lineWidth = 7;
  for (let i = -128; i < 256; i += 22) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 64, 128); x.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 10);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function sunTexture() {
  return once('sun', _sunTexture);
}
function _sunTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, 256, 256);
  x.fillStyle = '#fff'; x.strokeStyle = '#fff';
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2, r1 = i % 2 ? 92 : 118;
    x.beginPath();
    x.moveTo(128 + 44 * Math.cos(a - 0.09), 128 + 44 * Math.sin(a - 0.09));
    x.lineTo(128 + r1 * Math.cos(a), 128 + r1 * Math.sin(a));
    x.lineTo(128 + 44 * Math.cos(a + 0.09), 128 + 44 * Math.sin(a + 0.09));
    x.fill();
  }
  x.beginPath(); x.arc(128, 128, 36, 0, Math.PI * 2); x.fill();
  x.lineWidth = 6; x.beginPath(); x.arc(128, 128, 124, 0, Math.PI * 2); x.stroke();
  return new THREE.CanvasTexture(c);
}

// translucent spectral material: glowing rim, faint body (additive)
const GHOST_VERT = `varying vec3 vN; varying vec3 vV;
  void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const GHOST_FRAG = `uniform vec3 uColor; uniform float uOpacity;
  varying vec3 vN; varying vec3 vV;
  void main(){
    float rim = pow(max(0.0, 1.0 - abs(dot(normalize(vN), normalize(vV)))), 2.0);
    float a = (0.55 + 0.9 * rim) * uOpacity;
    // one glowing skin (the depth pre-pass hides inner layers), so it has to carry the brightness itself
    gl_FragColor = vec4(uColor * (1.25 + 1.8 * rim) * a, a);
  }`;
function ghostMaterial(color) {
  return lightBlend(new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 1 } },
    vertexShader: GHOST_VERT, fragmentShader: GHOST_FRAG,
    transparent: true, depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide,
  }));
}
function setGroupOpacity(group, v) {
  group.traverse((o) => {
    const m = o.material;
    if (!m) return;
    // the depth pre-pass would cut dark holes while the ghost is faded: only keep it when nearly opaque
    if (m.userData.prepass) { o.visible = v > 0.9; return; }
    if (m.uniforms?.uOpacity) m.uniforms.uOpacity.value = v;
    else { m.transparent = true; m.opacity = v * (m.userData.baseOpacity ?? 1); }
  });
}

/**
 * Ghost meshes are additive and see-through, so overlapping parts glow through each other.
 * A depth-only pre-pass of the same shapes makes only the outer skin visible.
 */
// pushed slightly back so the glowing skin always passes the depth test against it
const PREPASS = new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 });
PREPASS.userData.prepass = true;
function addDepthPrepass(group) {
  // Only the outer skin should glow. Rather than a depth-only pre-pass (which Dice So Nice's pipeline turned into a
  // black cut-out), ghosts draw front faces only and write depth, so hidden inner parts mostly fail the depth test.
  group.traverse((o) => {
    if (o.isMesh && o.material?.uniforms?.uOpacity) {
      o.material.side = THREE.FrontSide;
      o.material.depthWrite = true;
      o.renderOrder = 7;
    }
  });
  return group;
}

/** Warhammer, grip at the origin, haft along +Y, head's striking axis along Z. Returns { group, length }. */
function buildWarhammer({ gold = '#d9a942', leather = '#7a1616', spectral = false } = {}) {
  const g = new THREE.Group();
  const ghost = spectral ? ghostMaterial(gold) : null;
  const goldMat = ghost || new THREE.MeshPhysicalMaterial({ color: gold, metalness: 1, roughness: 0.28, clearcoat: 0.3, clearcoatRoughness: 0.2 });
  const darkGold = ghost || new THREE.MeshPhysicalMaterial({ color: new THREE.Color(gold).multiplyScalar(0.7), metalness: 1, roughness: 0.4 });
  const wrapMat = ghost || new THREE.MeshStandardMaterial({ map: stripeTexture(leather, '#3a0808'), roughness: 0.75, metalness: 0 });
  const L = 4.4; // haft length to the head centre
  const add = (geo, mat, y = 0, rotX = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.y = y;
    m.rotation.x = rotX;
    m.castShadow = !spectral;
    g.add(m);
    return m;
  };
  // haft: leather grip, gold bands, pommel
  add(new THREE.CylinderGeometry(0.13, 0.15, L - 0.3, 24), wrapMat, (L - 0.3) / 2);
  for (const y of [0.05, 1.3, 2.6, L - 0.62]) add(new THREE.CylinderGeometry(0.19, 0.19, 0.14, 24), goldMat, y);
  add(new THREE.SphereGeometry(0.24, 24, 16), goldMat, -0.12);
  add(new THREE.ConeGeometry(0.16, 0.3, 24), goldMat, -0.38, Math.PI);
  // socket collar
  add(new THREE.CylinderGeometry(0.24, 0.3, 0.45, 32), darkGold, L - 0.42);
  // head: bevelled block along Z with flared striking faces
  const shape = new THREE.Shape();
  const w = 0.62, h = 0.62, r = 0.12;
  shape.moveTo(-w + r, -h); shape.lineTo(w - r, -h); shape.quadraticCurveTo(w, -h, w, -h + r);
  shape.lineTo(w, h - r); shape.quadraticCurveTo(w, h, w - r, h); shape.lineTo(-w + r, h);
  shape.quadraticCurveTo(-w, h, -w, h - r); shape.lineTo(-w, -h + r); shape.quadraticCurveTo(-w, -h, -w + r, -h);
  const head = new THREE.ExtrudeGeometry(shape, { depth: 2.1, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 3 });
  head.translate(0, 0, -1.05);
  add(head, goldMat, L);
  for (const z of [-1.18, 1.18]) {
    const face = add(new THREE.CylinderGeometry(0.78, 0.7, 0.22, 8), darkGold, L, Math.PI / 2);
    face.position.z = z;
    face.rotation.y = Math.PI / 8;
  }
  // engraved sunburst on both broad sides (bump-mapped gold plates)
  const sun = sunTexture();
  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), spectral
      ? lightBlend(new THREE.MeshBasicMaterial({ color: gold, map: sun, transparent: true, depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide }))
      : new THREE.MeshPhysicalMaterial({ color: gold, metalness: 1, roughness: 0.22, bumpMap: sun, bumpScale: 3, emissive: new THREE.Color('#5a3a00'), emissiveMap: sun, emissiveIntensity: 0.5 }));
    plate.position.set(side * 0.69, L, 0);
    plate.rotation.y = side * Math.PI / 2;
    g.add(plate);
  }
  // top spike
  add(new THREE.ConeGeometry(0.2, 0.7, 6), goldMat, L + 0.95);
  if (spectral) addDepthPrepass(g);
  return { group: g, length: L };
}

// a streak of light: bright along its centre line, fading across its width and tapering to a point at each end
function streakTexture() {
  return once('streak', () => {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const x = c.getContext('2d'), img = x.createImageData(256, 64);
    for (let j = 0; j < 64; j++) for (let i = 0; i < 256; i++) {
      const u = (i + 0.5) / 256 * 2 - 1, v = (j + 0.5) / 64 * 2 - 1;
      const taper = Math.pow(Math.max(0, 1 - u * u), 0.6); // narrows toward the ends
      const a = taper > 0 ? Math.exp(-Math.pow(v / (0.42 * taper + 0.02), 2) * 2.2) * Math.min(1, taper * 3) : 0;
      img.data.set([255, 255, 255, Math.round(255 * a)], (j * 256 + i) * 4);
    }
    x.putImageData(img, 0, 0);
    return new THREE.CanvasTexture(c);
  });
}

// ---------- starlit rapier (procedural, spectral): hilt at the origin, blade along +X ----------
function buildRapier(color) {
  const g = new THREE.Group(), mat = ghostMaterial(color);
  const add = (geo, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  const along = (geo) => { geo.rotateZ(-Math.PI / 2); return geo; }; // cylinder axis (+Y) -> +X
  const blade = along(new THREE.CylinderGeometry(0.008, 0.06, 2.9, 4)); // diamond section, tapering to the point
  blade.scale(1, 0.45, 1);
  add(blade, 1.45);
  add(along(new THREE.SphereGeometry(0.24, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2)), 0.02).scale.set(0.8, 1, 1); // cup guard
  add(new THREE.CylinderGeometry(0.025, 0.025, 0.8, 8).rotateX(Math.PI / 2), -0.02); // quillons
  add(along(new THREE.CylinderGeometry(0.05, 0.045, 0.5, 10)), -0.3); // grip
  add(new THREE.SphereGeometry(0.085, 12, 8), -0.6); // pommel
  const bow = new THREE.TorusGeometry(0.3, 0.02, 6, 20, Math.PI); // knuckle bow, from the guard round to the pommel
  bow.rotateX(Math.PI / 2);
  add(bow, -0.3, 0, 0);
  return addDepthPrepass(g);
}

// ---------- sculpted fist model (docs/models/fist.glb, generated by tools/make_fist.py) ----------
// Knuckles face +X, back of the hand +Y, about 0.95 units tall.
let fistGeometryPromise = null;
export function loadFistGeometry(url = new URL('../models/fist.glb', import.meta.url).href) {
  if (!fistGeometryPromise) fistGeometryPromise = new GLTFLoader().loadAsync(url).then((gltf) => {
    let geo = null;
    gltf.scene.traverse((o) => { if (o.isMesh && !geo) { geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld); } });
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    fistGeometry = geo;
    return geo;
  }).catch((e) => { console.warn('fist model unavailable, using the procedural fist', e); return null; });
  return fistGeometryPromise;
}
let fistGeometry = null;

// ---------- sculpted weasel model (docs/models/ferret.glb, generated by tools/make_ferret.py) ----------
// Nose toward +X, back +Y, stretched in a leap; the effect bends it along its flight path by X.
let ferretGeometryPromise = null, ferretGeometry = null;
export function loadFerretGeometry(url = new URL('../models/ferret.glb', import.meta.url).href) {
  if (!ferretGeometryPromise) ferretGeometryPromise = new GLTFLoader().loadAsync(url).then((gltf) => {
    let geo = null;
    gltf.scene.traverse((o) => { if (o.isMesh && !geo) { geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld); } });
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    ferretGeometry = geo;
    return geo;
  }).catch((e) => { console.warn('ferret model unavailable', e); return null; });
  return ferretGeometryPromise;
}
// A body of actual flame. The core is drawn as flowing fire (noise scrolling toward the tail through a black-body
// colour ramp); around it, "shells" of the same shape are pushed outward and swept backward, eroded by the same
// noise into tongues of flame that lick off the silhouette (uShell: 0 = core, up to 1 = outermost tongues).
const FLAME_NOISE = `float fh(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float fn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(fh(i), fh(i+vec3(1,0,0)), f.x), mix(fh(i+vec3(0,1,0)), fh(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(fh(i+vec3(0,0,1)), fh(i+vec3(1,0,1)), f.x), mix(fh(i+vec3(0,1,1)), fh(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p){ return 0.55 * fn(p) + 0.3 * fn(p * 2.1 + 3.7) + 0.15 * fn(p * 4.3 + 9.1); }`;
const FLAME_VERT = `attribute float aS; attribute vec3 aRest; attribute vec3 aT;
  uniform float uTime; uniform float uShell; uniform float uScale;
  varying vec3 vN; varying vec3 vV; varying float vS; varying vec3 vRest;
  ${FLAME_NOISE}
  void main(){
    vS = aS; vRest = aRest;
    float wob = fn(aRest * 3.0 + vec3(uTime * 5.0, uTime * 1.3, 0.0));
    // (normal and aT come in scaled by how grown the body is there: a part collapsed onto its spine stays collapsed)
    vec3 p = position + (normal * (0.07 + 0.16 * wob) - aT * (0.12 + 0.5 * wob)) * uShell * uScale;
    vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(p, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const FLAME_FRAG = `uniform float uTime; uniform float uOpacity; uniform float uShell; uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3;
  varying vec3 vN; varying vec3 vV; varying float vS; varying vec3 vRest;
  ${FLAME_NOISE}
  vec3 ramp(float h){ h = clamp(h, 0.0, 1.0);
    return h < 0.3 ? mix(uC3 * 0.35, uC3, h / 0.3) : h < 0.55 ? mix(uC3, uC2, (h - 0.3) / 0.25) : h < 0.8 ? mix(uC2, uC1, (h - 0.55) / 0.25) : mix(uC1, uC0 + vec3(0.35), (h - 0.8) / 0.2); }
  void main(){
    float facing = abs(dot(normalize(vN), normalize(vV)));
    float f = fbm(vRest * vec3(2.6, 5.0, 5.0) + vec3(uTime * 4.0, uTime * 0.7, 0.0)); // fire streams toward the tail
    float tail = clamp(vS, 0.0, 1.0);
    if (uShell < 0.01) {
      float heat = 0.22 + 0.6 * f + 0.55 * pow(max(0.0, facing), 1.3) - 0.2 * tail; // hot where it faces you, deep red where the form turns away
      gl_FragColor = vec4(ramp(heat) * uOpacity, uOpacity);
    } else {
      float a = smoothstep(0.3 + 0.3 * uShell, 0.55 + 0.3 * uShell, f + 0.12 * facing);
      float heat = 0.72 - 0.5 * uShell + 0.45 * (f - 0.5) - 0.15 * tail;
      a *= uOpacity * (0.75 - 0.4 * uShell);
      gl_FragColor = vec4(ramp(heat) * a, a);
    }
  }`;
function flameMaterial(colors, shell = 0) {
  return lightBlend(new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uShell: { value: shell }, uScale: { value: 1 }, uC0: { value: new THREE.Color(colors[0]) }, uC1: { value: new THREE.Color(colors[1]) }, uC2: { value: new THREE.Color(colors[2]) }, uC3: { value: new THREE.Color(colors[3]) } },
    vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG, transparent: true, depthWrite: shell === 0, side: THREE.FrontSide,
  }));
}

// ---------- 3D fist (procedural fallback): knuckles toward +X, bandaged forearm toward -X ----------
function buildFist(color) {
  const g = new THREE.Group();
  const mat = ghostMaterial(color);
  if (fistGeometry) {
    g.add(new THREE.Mesh(fistGeometry, mat));
    return addDepthPrepass(g);
  }
  const add = (geo, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    g.add(m);
    return m;
  };
  // back of the hand / palm: bevelled block
  const shape = new THREE.Shape();
  const w = 0.34, h = 0.33, r = 0.13;
  shape.moveTo(-w + r, -h); shape.lineTo(w - r, -h); shape.quadraticCurveTo(w, -h, w, -h + r);
  shape.lineTo(w, h - r); shape.quadraticCurveTo(w, h, w - r, h); shape.lineTo(-w + r, h);
  shape.quadraticCurveTo(-w, h, -w, h - r); shape.lineTo(-w, -h + r); shape.quadraticCurveTo(-w, -h, -w + r, -h);
  const palm = new THREE.ExtrudeGeometry(shape, { depth: 0.8, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 3 });
  palm.translate(0, 0, -0.4);
  add(palm, -0.05, 0, 0);
  // four curled fingers: a row of knuckles, folded fingers in front, tips tucked under
  for (let i = 0; i < 4; i++) {
    const z = -0.33 + i * 0.22;
    const big = i === 1 || i === 2;
    add(new THREE.SphereGeometry(big ? 0.17 : 0.155, 16, 12), 0.33, 0.17, z);                       // knuckle
    add(new THREE.CapsuleGeometry(big ? 0.145 : 0.13, 0.2, 6, 14), 0.47, -0.04, z);                 // folded finger
    add(new THREE.SphereGeometry(0.12, 12, 10), 0.36, -0.3, z);                                     // fingertip
  }
  // thumb lying across the folded fingers
  add(new THREE.CapsuleGeometry(0.13, 0.36, 6, 14), 0.5, -0.27, 0.12, Math.PI / 2, 0.3, 0);
  add(new THREE.SphereGeometry(0.17, 14, 12), 0.22, -0.26, 0.42);
  // wrist and bandaged forearm
  add(new THREE.CylinderGeometry(0.27, 0.31, 0.95, 24), -0.82, -0.02, 0, 0, 0, Math.PI / 2);
  for (let k = 0; k < 3; k++) add(new THREE.TorusGeometry(0.3, 0.022, 8, 28), -0.55 - k * 0.24, -0.02, 0, 0, Math.PI / 2, 0.3);
  addDepthPrepass(g);
  return g;
}

const ease = {
  in: (t) => t * t * t,
  out: (t) => 1 - Math.pow(1 - t, 3),
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
};
const clamp01 = (t) => Math.max(0, Math.min(1, t));
const rand = (a, b) => a + Math.random() * (b - a);

// vertical light column / dome glow
const BEAM_VERT = `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main(){ vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const BEAM_FRAG = `uniform vec3 uColor; uniform float uAlpha; uniform float uTime; uniform float uStreaks;
  varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main(){
    float rim = pow(max(0.0, 1.0 - abs(dot(vN, vV))), 1.6);
    float fade = pow(max(0.0, 1.0 - vUv.y), 1.4);
    float streak = mix(1.0, 0.55 + 0.45 * sin(vUv.x * 60.0 + uTime * 3.0) * sin(vUv.y * 9.0 - uTime * 7.0), uStreaks);
    float a = (0.25 + rim) * fade * streak * uAlpha;
    gl_FragColor = vec4(uColor * a, a);
  }`;

/** Textures our effects use, created up front (so their images are decoded and can be uploaded during warm-up). */
export function warmTextures() {
  const list = ['glow', 'sigil', 'crescent', 'coin'].map((k) => artTexture(k, k === 'sigil' ? '#ffe7a6' : '#ffffff'));
  list.push(sunTexture(), streakTexture());
  return list;
}

/** A throwaway group holding one object per material type our effects use, for shader pre-compilation. */
export function warmUpGroup() {
  const g = new THREE.Group();
  const geo = new THREE.BoxGeometry(0.01, 0.01, 0.01);
  g.add(new THREE.Mesh(geo, ghostMaterial('#ffffff')));
  { const fg = geo.clone(), n = fg.attributes.position.count;
    fg.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(n), 1));
    fg.setAttribute('aRest', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    fg.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.add(new THREE.Mesh(fg, flameMaterial(['#fff', '#fff', '#fff', '#fff'])), new THREE.Mesh(fg, flameMaterial(['#fff', '#fff', '#fff', '#fff'], 0.5))); }
  g.add(new THREE.Mesh(geo, lightBlend(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false }))));
  const beam = new THREE.ShaderMaterial({ uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0 }, uTime: { value: 0 }, uStreaks: { value: 0 } },
    vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  g.add(new THREE.Mesh(geo, lightBlend(beam)));
  const sm = new THREE.SpriteMaterial({ transparent: true, depthWrite: false });
  g.add(new THREE.Sprite(lightBlend(sm)));
  g.add(new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false })));
  g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ colorWrite: false })));
  g.traverse((o) => (o.frustumCulled = false));
  return g;
}


// ---------- elemental crit helpers ----------
const FX_NOISE = `float fh(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float fn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(fh(i), fh(i+vec3(1,0,0)), f.x), mix(fh(i+vec3(0,1,0)), fh(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(fh(i+vec3(0,0,1)), fh(i+vec3(1,0,1)), f.x), mix(fh(i+vec3(0,1,1)), fh(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p){ return 0.55 * fn(p) + 0.3 * fn(p * 2.1 + 3.7) + 0.15 * fn(p * 4.3 + 9.1); }`;
/** ShaderMaterial that depth-tests correctly against the dice (both Dice Forge and Dice So Nice use a log depth buffer). */
function logDepthShader(params) {
  const v = params.vertexShader, f = params.fragmentShader, end = v.lastIndexOf('}');
  params.vertexShader = '#include <common>\n#include <logdepthbuf_pars_vertex>\n' + v.slice(0, end) + '\n#include <logdepthbuf_vertex>\n}' + v.slice(end + 1);
  params.fragmentShader = '#include <logdepthbuf_pars_fragment>\n' + f.replace(/void main\(\)\s*\{/, 'void main(){\n#include <logdepthbuf_fragment>\n');
  return new THREE.ShaderMaterial(params);
}

/** A jagged path from a to b (midpoint displacement, perpendicular to the path), for bolts, beams and cracks. */
function jagged(a, b, depth = 5, rough = 0.28, flat = false) {
  let pts = [a.clone(), b.clone()];
  let amp = a.distanceTo(b) * rough;
  for (let d = 0; d < depth; d++) {
    const next = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], m = p.clone().lerp(q, 0.5);
      const off = new THREE.Vector3(Math.random() - 0.5, flat ? 0 : Math.random() - 0.5, Math.random() - 0.5);
      const dir = q.clone().sub(p).normalize();
      off.addScaledVector(dir, -off.dot(dir)).multiplyScalar(amp * 2);
      next.push(m.add(off), q);
    }
    pts = next; amp *= 0.5;
  }
  return pts;
}
/** A tube through straight segments (keeps the jaggedness). */
function polyTube(pts, r, mat, radial = 5) {
  const path = new THREE.CurvePath();
  for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(pts[i - 1], pts[i]));
  const m = new THREE.Mesh(new THREE.TubeGeometry(path, Math.max(8, (pts.length - 1) * 2), r, radial, false), mat);
  m.frustumCulled = false;
  return m;
}
const glowMat = (color, opacity = 1) => lightBlend(new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, depthTest: false }));
/** Direction "up the screen", level with the table (Dice So Nice's camera looks straight down). */
function screenUp(camera) {
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).setY(0);
  if (up.lengthSq() < 1e-6) up.set(0, 0, -1);
  return up.normalize();
}

export class SetPieces {
  constructor(scene, camera, particles, renderer, worldScale = 1) {
    this.worldScale = worldScale; // meters per unit of the group we draw into (lights work in world space)
    this.scene = scene;
    this.camera = camera;
    this.particles = particles;
    this.renderer = renderer;
    this.tasks = [];
    this.time = 0;
    this.shakeAmp = 0;
    this.shakeLeft = 0;
    this._offset = new THREE.Vector3();
  }

  /**
   * Position of an object (or of a point in its local space) in EFFECT space: the space of `pos`, of everything
   * added to this.scene, and of the particles. The effect group is scaled and moved inside the host's scene, so
   * three.js "world" positions (getWorldPosition, localToWorld) are NOT effect positions — always go through this.
   */
  local(object, point = new THREE.Vector3()) {
    object.updateWorldMatrix(true, false);
    this.scene.updateWorldMatrix(true, false);
    return this.scene.worldToLocal(point.applyMatrix4(object.matrixWorld));
  }

  has(name) {
    return typeof this['_' + name] === 'function';
  }

  get active() {
    return this.tasks.length > 0 || this.shakeLeft > 0;
  }

  play(name, pos, cfg = {}) {
    if (!this.has(name)) return false;
    this['_' + name](new THREE.Vector3(pos.x, pos.y, pos.z), cfg);
    return true;
  }

  /** run fn(progress 0..1, dt) from `delay` for `dur` seconds, then end() */
  task(delay, dur, fn, end) {
    this.tasks.push({ start: this.time + delay, dur, fn, end, started: false });
  }

  at(delay, fn) {
    this.task(delay, 0, () => {}, fn);
  }

  shake(amp, dur) {
    this.shakeAmp = Math.max(this.shakeAmp * (this.shakeLeft > 0 ? 1 : 0), amp);
    this.shakeLeft = Math.max(this.shakeLeft, dur);
    this.shakeDur = Math.max(this.shakeDur || 0, dur);
  }

  /** brief point light that lights up the dice and table */
  /**
   * Brief burst of light. A glowing sprite rather than a real light: adding/removing a light changes the scene's light
   * count, which makes three.js recompile every lit material (all the dice) and freezes the animation.
   */
  flash(pos, color, intensity = 60, dur = 0.5) {
    const strength = Math.min(1, intensity / 90);
    const s = this.sprite('glow', typeof color === 'string' ? color : '#' + new THREE.Color(color).getHexString(), { additive: true, size: 1, order: 9, depthTest: false });
    s.position.set(pos.x, pos.y + 1.2, pos.z);
    const size = 4.5 + 2.5 * strength;
    this.task(0, dur, (p) => {
      const a = p < 0.12 ? p / 0.12 : Math.pow(1 - (p - 0.12) / 0.88, 2);
      s.scale.set(size * (0.8 + 0.3 * p), size * (0.8 + 0.3 * p), 1);
      s.material.opacity = a * (0.35 + 0.25 * strength);
    }, () => this.remove(s));
  }

  sprite(kind, color, { additive = false, size = 2, order = 6, depthTest = true } = {}) {
    const mat = new THREE.SpriteMaterial({ map: artTexture(kind, color), transparent: true, depthWrite: false, depthTest,
      blending: THREE.NormalBlending });
    if (additive) lightBlend(mat);
    const s = new THREE.Sprite(mat);
    s.scale.set(size, size, 1);
    s.renderOrder = order;
    this.scene.add(s);
    return s;
  }

  remove(obj) {
    this.scene.remove(obj);
    obj.material?.dispose?.();
    obj.geometry?.dispose?.();
  }

  /** expanding ring on the floor */
  shockwave(pos, color, { from = 0.6, to = 7, dur = 0.6, width = 0.18 } = {}) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(1 - width, 1, 96),
      lightBlend(new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.NormalBlending, depthWrite: false, side: THREE.DoubleSide })));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, 0.06, pos.z);
    ring.renderOrder = 4;
    this.scene.add(ring);
    this.task(0, dur, (p) => {
      const s = from + (to - from) * ease.out(p);
      ring.scale.set(s, s, s);
      ring.material.opacity = 0.8 * (1 - p);
    }, () => this.remove(ring));
  }

  update(dt) {
    this.time += dt;
    const keep = [];
    for (const t of this.tasks) {
      if (this.time < t.start) { keep.push(t); continue; }
      const p = t.dur > 0 ? clamp01((this.time - t.start) / t.dur) : 1;
      if (t.dur > 0) t.fn(p, dt);
      if (p >= 1) t.end?.();
      else keep.push(t);
    }
    this.tasks = keep;
    if (this.shakeLeft > 0) {
      this.shakeLeft = Math.max(0, this.shakeLeft - dt);
      const k = this.shakeAmp * (this.shakeLeft / (this.shakeDur || 1));
      this._offset.set(rand(-1, 1) * k, rand(-1, 1) * k * 0.6, rand(-1, 1) * k);
      if (this.shakeLeft === 0) { this.shakeAmp = 0; this.shakeDur = 0; }
    } else this._offset.set(0, 0, 0);
  }

  /** camera offset for screen shake (applied around render) */
  shakeOffset() {
    return this._offset;
  }

  // ===================== helpers for the set pieces =====================
  // The set pieces themselves are methods mixed in from fx-<kind>.js (see the end of this file).

  _ghost(geo, color, opacity = 1) {
    const m = new THREE.Mesh(geo, ghostMaterial(color));
    m.material.uniforms.uOpacity.value = opacity;
    m.material.side = THREE.FrontSide;
    m.material.depthWrite = true;
    m.renderOrder = 7;
    return m;
  }

  _dim(amount, dur, hold = 0.6) {
    const r = this.renderer, base = r.toneMappingExposure;
    this.task(0, dur, (p) => {
      const d = p < 0.15 ? p / 0.15 : p > hold ? 1 - (p - hold) / (1 - hold) : 1;
      r.toneMappingExposure = base * (1 - amount * d);
    }, () => (r.toneMappingExposure = base));
  }

  _disposeGroup(g) {
    this.scene.remove(g);
    g.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
  }

  /** A flat disc on the table (y up) drawn by `frag` (uniforms uTime, uAge, uSeed, plus extra); returns the mesh. */
  _floorDisc(pos, radius, frag, extra = {}, { additive = false, order = 3, y = 0.02 } = {}) {
    const mat = logDepthShader({
      uniforms: { uTime: { value: 0 }, uAge: { value: 0 }, uSeed: { value: Math.random() * 50 }, ...extra },
      vertexShader: 'varying vec2 vU; void main(){ vU = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uTime; uniform float uAge; uniform float uSeed; varying vec2 vU; ${FX_NOISE}
        float ridge(vec3 p){ return 1.0 - abs(fn(p) * 2.0 - 1.0); }
        float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        ${frag}`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    if (additive) lightBlend(mat);
    const m = new THREE.Mesh(new THREE.CircleGeometry(1, 72), mat);
    m.rotation.x = -Math.PI / 2; m.position.set(pos.x, y, pos.z); m.scale.setScalar(radius); m.renderOrder = order;
    m.userData.fg = true; // on the table, under the die: keep the depth test (the runtime otherwise draws glows over the dice)
    this.scene.add(m);
    return m;
  }

  /**
   * The die's own shape in effect space: its polyhedron, plus the rotation and scale that put it where the die is.
   * Falls back to an icosahedron when the effect isn't tied to a die mesh.
   */
  _dieFrame(pos) {
    const mesh = this.die?.isMesh ? this.die : this.die?.getObjectByProperty?.('isMesh', true);
    const out = { quaternion: new THREE.Quaternion(), scale: 1, poly: null };
    if (mesh?.geometry) {
      mesh.updateWorldMatrix(true, false); this.scene.updateWorldMatrix(true, false);
      const mq = new THREE.Quaternion(), ms = new THREE.Vector3(), sq = new THREE.Quaternion(), ss = new THREE.Vector3(), t = new THREE.Vector3();
      mesh.matrixWorld.decompose(t, mq, ms); this.scene.matrixWorld.decompose(t, sq, ss);
      out.quaternion.copy(sq.invert().multiply(mq));
      out.scale = ms.x / ss.x;
      try { out.poly = polyhedron(mesh.geometry); } catch {}
    }
    if (!out.poly?.verts?.length) { out.poly = polyhedron(new THREE.IcosahedronGeometry(1.25, 0)); out.scale = 1; }
    return out;
  }

}
export { buildFist, buildWarhammer };
// for the set-piece modules (fx-<kind>.js): live bindings, so the import cycle with them is safe (used only in methods)
export { rand, ease, clamp01, logDepthShader, glowMat, polyTube, jagged, screenUp, buildRapier, setGroupOpacity, artTexture, tintedTexture, waxSealTexture, streakTexture, BEAM_VERT, BEAM_FRAG, FX_NOISE };

/** Shared helpers for the per-set effect files (fx-*.js). */
export const fxKit = { THREE, rand, ease, clamp01, logDepthShader, glowMat, polyTube, jagged, screenUp, buildWarhammer, buildRapier, buildFist, mergeGeometries, lightBlend, ghostMaterial, setGroupOpacity, addDepthPrepass, artTexture, tintedTexture, waxSealTexture, sunTexture, streakTexture, FX_NOISE,
  flameMaterial, ferretGeometry: () => ferretGeometry };
// the set pieces: classes (methods copied off their prototypes) and per-set objects
for (const C of [FxClassic, FxAodhan, FxGryphon, FxFire, FxArc, FxStormcloud, FxForce, FxPanels, FxAcid, FxFrost, FxNecrotic, FxPsyche]) {
  for (const k of Object.getOwnPropertyNames(C.prototype)) if (k !== 'constructor') SetPieces.prototype[k] = C.prototype[k];
}
Object.assign(SetPieces.prototype, fxElandar, fxYashid, fxMarxim, fxLegoless, fxDunamancy, fxFireworkglass, fxFirebrand, fxDeathward, fxGravitywell, fxHades);
