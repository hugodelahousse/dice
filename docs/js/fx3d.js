// Crit "set pieces": short scripted scenes built from sprites, meshes, lights, camera shake and particles.
// Each one is chosen per theme in effects.crit with { "preset": "hammer" | "aura" | "flurry" | "eclipse" | "coins" }.
import * as THREE from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { lightBlend } from './particles.js';
import { mergeGeometries } from '../vendor/utils/BufferGeometryUtils.js';
import { polyhedron } from './sculpt.js';
import { fxElandar } from './fx-elandar.js';
import { fxYashid } from './fx-yashid.js';
import { fxMarxim } from './fx-marxim.js';
import { fxLegoless } from './fx-legoless.js';
import { fxDunamancy } from './fx-dunamancy.js';
import { fxFireworkglass } from './fx-fireworkglass.js';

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
    vec3 p = position + (normalize(normal) * (0.07 + 0.16 * wob) - aT * (0.12 + 0.5 * wob)) * uShell * uScale;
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
    loadFistGeometry().then((g) => { fistGeometry = g; });
    loadFerretGeometry();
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

  // ===================== set pieces =====================

  // Marxim: a gold warhammer swings overhead like a spiritual weapon and slams the die.
  _hammer(pos, c) {
    const color = c.hammerColor || '#d9a942';
    const glow = c.colors?.[0] || '#fff1c1';
    const spectral = c.spectral !== false;
    const built = buildWarhammer({ gold: color, leather: c.leatherColor || '#7a1616', spectral });
    const group = built.group, k = c.hammerScale || 0.5, L = built.length * k;
    group.scale.setScalar(k);
    this.scene.add(group);
    const setOpacity = (v) => setGroupOpacity(group, v);
    // after-images left behind during the strike
    const echo = () => {
      const e = group.clone();
      const pre = [];
      e.traverse((o) => { if (o.material?.userData?.prepass) pre.push(o); else if (o.material) o.material = o.material.clone(); });
      pre.forEach((o) => o.parent.remove(o)); // faint after-images don't need the depth pre-pass
      this.scene.add(e);
      this.task(0, 0.28, (p) => setGroupOpacity(e, 0.45 * (1 - p)), () => { this.scene.remove(e); e.traverse((o) => o.material?.dispose?.()); });
    };
    // final pose: haft horizontal, head resting on the die, grip floating to the camera's right
    const target = new THREE.Vector3(pos.x, pos.y + 1.15, pos.z);
    const h = new THREE.Vector3(1, 0, 0.35).normalize();
    const pivot = target.clone().addScaledVector(h, L);
    const dirFinal = h.clone().negate();
    const axis = new THREE.Vector3().crossVectors(dirFinal, new THREE.Vector3(0, 1, 0)).normalize();
    // basis: local Y -> haft direction, local X -> swing axis, local Z -> striking axis
    const basis = new THREE.Matrix4().makeBasis(axis, dirFinal, new THREE.Vector3().crossVectors(axis, dirFinal));
    const qFinal = new THREE.Quaternion().setFromRotationMatrix(basis);
    // which way round lifts the head?
    const test = new THREE.Vector3(0, L, 0).applyQuaternion(new THREE.Quaternion().setFromAxisAngle(axis, 1).multiply(qFinal));
    const sign = test.y > 0 ? 1 : -1;
    const pose = (theta) => {
      group.position.copy(pivot);
      group.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(axis, sign * theta).multiply(qFinal));
    };
    const raised = 2.2, windup = 0.28, swing = 0.22, impact = windup + swing;
    pose(raised * 0.7);
    setOpacity(0);
    // wind-up: rise from behind, gathering
    this.task(0, windup, (p) => { pose(raised * (0.7 + 0.3 * ease.out(p))); setOpacity(Math.min(1, p * 3)); });
    // strike: accelerate down, leave a trail of radiant sparks from the head
    const headPos = new THREE.Vector3();
    let lastEcho = -1;
    this.task(windup, swing, (p) => {
      pose(raised * (1 - ease.in(p)));
      if (spectral && p - lastEcho > 0.18) { lastEcho = p; echo(); }
      headPos.set(0, L, 0).applyQuaternion(group.quaternion).add(group.position);
      this.particles.play('sparks', headPos, { colors: [glow, '#ffffff'], rate: 900, size: 0.16, life: 0.25, speed: 0.6, gravity: 0 }, { dt: 1 / 60, speed: 20, radius: 0.5 });
    });
    this.at(impact, () => {
      this.shake(0.6, 0.5);
      this.flash(pos, glow, 70, 0.5);
      this.shockwave(pos, color, { to: 6, dur: 0.7, width: 0.05 });
      this.shockwave(pos, color, { to: 3.5, dur: 0.45, width: 0.09 });
      this.particles.play('smite', pos, { colors: c.colors || ['#fff1c1', '#ffd36b', '#ffffff'], count: 90, speed: 11, size: 0.18 });
      this.particles.play('burst', { x: pos.x, y: 0.2, z: pos.z }, { colors: [glow, '#ffffff'], count: 40, speed: 9, life: 0.6 }, { strength: 1.6 });
    });
    // rebound a little, hold, then fade away
    this.task(impact, 0.9, (p) => {
      pose(0.18 * Math.sin(Math.min(1, p * 2.2) * Math.PI) * (1 - p));
      setOpacity(p < 0.55 ? 1 : 1 - ease.in((p - 0.55) / 0.45));
    }, () => {
      this.scene.remove(group);
      group.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose?.(); });
    });
  }

  // Yashid: a towering aura of holy light.
  _aura(pos, c) {
    const color = new THREE.Color(c.auraColor || '#ffd98a');
    const mk = (geo, streaks) => {
      const m = new THREE.Mesh(geo, lightBlend(new THREE.ShaderMaterial({
        uniforms: { uColor: { value: color }, uAlpha: { value: 0 }, uTime: { value: 0 }, uStreaks: { value: streaks } },
        vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, transparent: true, depthWrite: false,
        blending: THREE.NormalBlending, side: THREE.DoubleSide,
      })));
      m.renderOrder = 5;
      this.scene.add(m);
      return m;
    };
    // pillar of light
    const pillarGeo = new THREE.CylinderGeometry(0.8, 1.0, 6, 64, 1, true);
    pillarGeo.translate(0, 3, 0);
    const pillar = mk(pillarGeo, 1);
    // Seen from above, an upright pillar beside the screen centre leans outward and looks off-centre. Aim the pillar
    // and dome along the viewer's line of sight through the die instead, so the aura always reads as centred on it.
    const cam = this.local(this.camera);
    const sight = cam.clone().sub(pos).normalize();
    const foot = sight.y > 0.2 ? new THREE.Vector3().copy(pos).addScaledVector(sight, -pos.y / sight.y) : new THREE.Vector3(pos.x, 0, pos.z); // where that line meets the table
    const aim = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), sight.y > 0.2 ? sight : new THREE.Vector3(0, 1, 0));
    pillar.position.copy(foot);
    pillar.quaternion.copy(aim);
    // dome
    const dome = mk(new THREE.SphereGeometry(1, 64, 24, 0, Math.PI * 2, 0, Math.PI / 2), 0);
    dome.position.copy(foot);
    dome.quaternion.copy(aim);
    // floor sigil
    const sigilMat = lightBlend(new THREE.MeshBasicMaterial({ map: artTexture('sigil', c.sigilColor || '#ffe7a6'), transparent: true,
      depthWrite: false, blending: THREE.NormalBlending, opacity: 0 }));
    const sigil = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sigilMat);
    sigil.rotation.x = -Math.PI / 2;
    sigil.position.set(foot.x, 0.05, foot.z);
    sigil.renderOrder = 4;
    this.scene.add(sigil);
    // big soft glow behind the die
    const halo = this.sprite('glow', c.auraColor || '#ffd98a', { additive: true, size: 1, order: 3 });
    halo.position.copy(pos).addScaledVector(sight, 1);

    const total = 2.8;
    this.flash(pos, color, 30, 1.6);
    this.shake(0.12, 0.4);
    this.task(0, total, (p, dt) => {
      const rise = ease.out(clamp01(p / 0.18));
      const fade = 1 - ease.in(clamp01((p - 0.62) / 0.38));
      pillar.scale.set(rise, rise, rise);
      pillar.material.uniforms.uAlpha.value = 0.9 * fade;
      pillar.material.uniforms.uTime.value += dt;
      const d = 0.3 + 1.6 * ease.out(clamp01(p / 0.35));
      dome.scale.set(d, d * 0.9, d);
      dome.material.uniforms.uAlpha.value = 0.75 * fade;
      const s = 3.2 * ease.out(clamp01(p / 0.3));
      sigil.scale.set(s, s, s);
      sigil.rotation.z += dt * 0.5;
      sigilMat.opacity = 0.95 * fade;
      const hs = 3 * ease.out(clamp01(p / 0.25));
      halo.scale.set(hs, hs, 1);
      halo.material.opacity = 0.35 * fade;
    }, () => [pillar, dome, sigil, halo].forEach((o) => this.remove(o)));
    this.particles.play('halo', pos, { colors: c.colors || ['#ffd98a', '#fff6dc', '#ffffff'], rings: 4, count: 60, speed: 2.2, life: 1.6, size: 0.13 });
    for (let k = 0; k < 4; k++) this.at(0.15 + k * 0.35, () => this.particles.play('motes', pos, { colors: ['#ffe7a6', '#ffffff'], count: 35, speed: 1.6, life: 1.8 }));
  }

  // Elandar: a flurry of spectral 3D fists from every direction, then a final blow.
  _flurry(pos, c) {
    const color = c.fistColor || '#f1e6cc';
    const hits = c.count || 14;
    const X = new THREE.Vector3(1, 0, 0);
    const spawnFist = (size) => {
      const f = buildFist(color);
      f.scale.setScalar(size);
      f.traverse((o) => (o.renderOrder = 7));
      this.scene.add(f);
      return f;
    };
    const dispose = (f) => { this.scene.remove(f); f.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); };
    // Every punch flies out of the die straight at the viewer: knuckles first, swelling as it comes, each one landing
    // somewhere else on the "glass". The last is one huge fist dead centre.
    const cam = this.local(this.camera);
    const sight = cam.clone().sub(pos).normalize();
    const sx = new THREE.Vector3().crossVectors(sight, Math.abs(sight.y) > 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0)).normalize();
    const sy = new THREE.Vector3().crossVectors(sight, sx);
    const dist = cam.distanceTo(pos);
    const colors = c.colors || ['#d9822b', '#e8c070', '#f1e6cc'];
    for (let i = 0; i < hits; i++) {
      const last = i === hits - 1;
      const delay = i * 0.085 + (last ? 0.25 : 0);
      const a = i * 2.4 + rand(-0.4, 0.4), r = last ? 0 : rand(0.9, 2.6); // golden-angle scatter around the die
      const start = pos.clone().addScaledVector(sight, 0.6);
      const end = pos.clone().addScaledVector(sight, dist * (last ? 0.8 : rand(0.4, 0.55))).addScaledVector(sx, Math.cos(a) * r * 0.45).addScaledVector(sy, Math.sin(a) * r * 0.45);
      const dir = end.clone().sub(start).normalize();
      const size = last ? 1.5 : rand(1.0, 1.25);
      const q = new THREE.Quaternion().setFromUnitVectors(X, dir).multiply(new THREE.Quaternion().setFromAxisAngle(X, rand(-0.7, 0.7)));
      let f = null;
      this.at(delay, () => this.particles.play('burst', pos, { colors, count: last ? 40 : 8, speed: last ? 8 : 4, life: 0.35 }, { strength: last ? 1.4 : 0.7 }));
      this.task(delay, last ? 0.32 : 0.2, (p) => {
        if (!f) { f = spawnFist(size); f.quaternion.copy(q); }
        f.position.lerpVectors(start, end, p * p);
        setGroupOpacity(f, Math.min(1, p * 5));
      }, () => {
        this.shake(last ? 0.5 : 0.12, last ? 0.5 : 0.1);
        if (last) {
          this.flash(pos, '#fff3d6', 90, 0.5);
          this.shockwave(pos, color, { to: 7, dur: 0.6, width: 0.06 });
          this.particles.play('swirl', pos, { colors: c.colors || ['#d9822b', '#b5541c', '#e8c070', '#f1e6cc'], count: 160 });
        }
        // it stops dead against the glass, then fades
        this.task(0, last ? 0.45 : 0.16, (p) => setGroupOpacity(f, 1 - p), () => dispose(f));
      });
    }
  }

  // Legoless: night falls (her patron is the Man Who Dresses in Night), and her starlit pact rapier Misty-Steps in from
  // three sides, each lunge leaving a line of starlight across the die. The three cuts make a six-pointed star, which
  // bursts and rains stars.
  _eclipse(pos, c) {
    const star = c.moonColor || '#e2ddff', violet = c.glowColor || '#9b8cff';
    const colors = c.colors || ['#e8e4ff', '#b9a6ff', '#ffffff'];
    const base = this.renderer.toneMappingExposure;
    const total = 3.0;
    this.task(0, total, (p) => {
      const dim = p < 0.12 ? p / 0.12 : p > 0.75 ? 1 - (p - 0.75) / 0.25 : 1;
      this.renderer.toneMappingExposure = base * (1 - 0.5 * dim);
    }, () => { this.renderer.toneMappingExposure = base; });
    const X = new THREE.Vector3(1, 0, 0);
    const rapier = buildRapier(star); // tip at +X, hilt at the origin
    setGroupOpacity(rapier, 0);
    this.scene.add(rapier);
    const centre = new THREE.Vector3(pos.x, pos.y + 1.35, pos.z); // just over the die
    const a0 = rand(0, Math.PI), cuts = [], REACH = 2.5, BLADE = 2.9;
    const lunge = 0.11, gap = 0.4, first = 0.3;
    for (let k = 0; k < 3; k++) {
      const a = a0 + (k * Math.PI) / 3 + (k === 1 ? Math.PI : 0); // alternate sides so she seems to blink around the die
      const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const t0 = first + k * gap;
      const from = centre.clone().addScaledVector(dir, -REACH - BLADE - 1.2), to = centre.clone().addScaledVector(dir, REACH - BLADE);
      // Misty Step: a puff of silver mist where she appears
      this.at(t0 - 0.05, () => this.particles.play('burst', from.clone().addScaledVector(dir, 0.4), { colors: [violet, star, '#ffffff'], count: 16, speed: 2.2, life: 0.45, size: 0.14 }, { strength: 0.8 }));
      // the cut itself: a hard line of starlight with a soft violet edge, drawn as the blade passes
      const mk = (w, col, order) => {
        const g = new THREE.PlaneGeometry(REACH * 2, w); g.rotateX(-Math.PI / 2);
        const m = new THREE.Mesh(g, lightBlend(new THREE.MeshBasicMaterial({ color: col, map: streakTexture(), transparent: true, depthWrite: false, depthTest: false, opacity: 0 })));
        m.quaternion.setFromUnitVectors(X, dir); m.position.copy(centre); m.renderOrder = order; m.scale.x = 0.001;
        this.scene.add(m);
        return m;
      };
      const glow = mk(1.1, violet, 8), line = mk(0.22, '#ffffff', 9); // soft streaks: bright core, tapering to points
      cuts.push({ glow, line });
      this.task(t0, lunge, (p) => {
        rapier.quaternion.setFromUnitVectors(X, dir);
        rapier.position.lerpVectors(from, to, ease.out(p));
        setGroupOpacity(rapier, Math.min(1, p * 5));
        const sx = Math.max(0.001, ease.out(p));
        for (const m of [glow, line]) { m.scale.x = sx; m.position.copy(centre).addScaledVector(dir, -REACH * (1 - sx)); }
        line.material.opacity = 1; glow.material.opacity = 0.7;
      }, () => {
        this.shake(0.14, 0.12);
        this.particles.play('burst', centre, { colors, count: 12, speed: 4.5, life: 0.35, size: 0.12 }, { strength: 0.8 });
        // she steps away again
        this.task(0, 0.2, (p) => { rapier.position.copy(to).addScaledVector(dir, 0.5 * p); setGroupOpacity(rapier, 1 - p); });
      });
    }
    // the star holds, flares, and bursts
    const burst = first + 3 * gap + 0.12;
    this.task(first, burst - first + 0.9, (p, dt) => {
      const t = p * (burst - first + 0.9) + first;
      const k = t < burst ? 1 : Math.max(0, 1 - (t - burst) / 0.9);
      const flare = t > burst - 0.12 && t < burst + 0.15 ? 1.6 : 1;
      for (const { glow, line } of cuts) {
        if (line.scale.x < 0.5) continue; // not cut yet
        line.material.opacity = Math.min(1, k * flare); glow.material.opacity = Math.min(1, 0.7 * k * flare);
        if (t > burst) { const grow = 1 + 0.7 * ease.out(clamp01((t - burst) / 0.5)); line.scale.x = glow.scale.x = grow; } // the rays shoot outward as it bursts
      }
    }, () => { for (const { glow, line } of cuts) { this.remove(glow); this.remove(line); } this._disposeGroup(rapier); });
    this.at(burst, () => {
      this.shake(0.4, 0.4);
      this.flash(pos, violet, 35, 0.7);
      this.particles.play('nova', pos, { colors, count: 160, speed: 3, size: 0.2 });
      // starfall
      for (let k = 0; k < 5; k++) {
        this.at(k * 0.2, () => {
          for (let i = 0; i < 14; i++) {
            this.particles.glow.spawn({
              x: pos.x + rand(-4.5, 4.5), y: rand(2, 3.5), z: pos.z + rand(-3, 3),
              vx: rand(-0.6, 0.6), vy: rand(-5, -3), vz: rand(-0.3, 0.3),
              color: new THREE.Color(Math.random() < 0.5 ? '#ffffff' : star), size: rand(0.18, 0.32),
              life: rand(1.2, 1.8), gravity: -1, drag: 0.2, twinkle: 0.8,
            });
          }
        });
      }
    });
  }

  // Fenwick: a ferret made of fire bursts from the die, flies a loop over the table with its body rippling,
  // then turns and flies straight at the viewer (a firework creature, seen from Dice So Nice's overhead camera).
  _fireFerret(pos, c) {
    const P = this.particles;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion).setY(0);
    if (up.lengthSq() < 1e-6) up.set(0, 0, -1);
    up.normalize();
    const right = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize().negate();
    const at = (r, u, y) => new THREE.Vector3(pos.x, y, pos.z).addScaledVector(right, r).addScaledVector(up, u);
    const S = c.size || 1; // creature scale (units; a d20 is ~2.2 across)
    const path = new THREE.CatmullRomCurve3([
      at(0, 0, 0.8), at(1.0, 0.9, 2.0), at(2.2, 0.4, 2.4), at(2.0, -1.1, 2.2), at(0.4, -1.6, 2.0), at(-1.6, -1.2, 2.2),
      at(-2.2, 0.3, 2.4), at(-1.2, 1.5, 2.2), at(0.4, 1.3, 2.2), at(0.9, 0.3, 2.3), at(0.3, -0.5, 2.4),
    ], false, 'centripetal');
    const dur = c.duration || 4.2;
    const cols = (c.colors || ['#ffd27a', '#ff9a2e', '#ff5a1a', '#b8200e']).map((x) => new THREE.Color(x));
    const colAt = (s) => { // head white-hot -> tail deep red
      const f = Math.min(0.999, s) * (cols.length - 1), i = Math.floor(f);
      return cols[i].clone().lerp(cols[i + 1], f - i);
    };
    // body radius along the spine (s = 0 nose … 1 tail tip)
    const radius = (s) => s < 0.08 ? 0.2 + 2.2 * s : s < 0.16 ? 0.37 - 1.6 * (s - 0.08) : s < 0.6 ? 0.23 + 0.12 * Math.sin(((s - 0.16) / 0.44) * Math.PI) : Math.max(0.04, 0.23 - 0.42 * (s - 0.6));
    const L = 4.8 * S, SEG = 64; // body length; spine segments
    const tan = new THREE.Vector3(), side = new THREE.Vector3(), p0 = new THREE.Vector3(), q = new THREE.Vector3();
    const spine = []; // per-frame spine points (world units) for legs/ears
    // the body: a sculpted weasel, bent along its flight path every frame, drawn as living flame
    const hexes = c.colors || ['#ffd27a', '#ff9a2e', '#ff5a1a', '#b8200e'];
    let body = null, rest = null, restN = null, posAttr = null, nrmAttr = null, tanAttr = null, x1 = 0, len = 1;
    const flames = []; // the core and its shells of flame
    if (ferretGeometry) {
      const geo = ferretGeometry.clone();
      rest = Float32Array.from(geo.attributes.position.array);
      restN = Float32Array.from(geo.attributes.normal.array);
      const bb = ferretGeometry.boundingBox;
      x1 = bb.max.x; len = bb.max.x - bb.min.x;
      const aS = new Float32Array(rest.length / 3);
      for (let v = 0; v < aS.length; v++) aS[v] = (x1 - rest[v * 3]) / len;
      geo.setAttribute('aS', new THREE.BufferAttribute(aS, 1));
      geo.setAttribute('aRest', new THREE.BufferAttribute(rest, 3));
      geo.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(rest.length), 3));
      posAttr = geo.attributes.position; nrmAttr = geo.attributes.normal; tanAttr = geo.attributes.aT;
      for (const at of [posAttr, nrmAttr, tanAttr]) at.setUsage(THREE.DynamicDrawUsage);
      for (const shell of [0, 0.3, 0.6, 1]) {
        const m = new THREE.Mesh(geo, flameMaterial(hexes, shell));
        m.material.uniforms.uScale.value = L / len;
        m.frustumCulled = false;
        this.scene.add(m);
        flames.push(m);
      }
      body = flames[0];
    }
    let fade = 0, rush = 0;
    const stepped = {};
    const cam = this.local(this.camera);
    const ferretFrame = (t, time, dt) => {
      // head follows the path; the body trails behind along the path, rippling sideways
      const head = Math.min(0.999, t);
      spine.length = 0;
      for (let k = 0; k <= SEG; k++) {
        const s = k / SEG;
        const raw = head - (s * L) / path.getLength(), tt = Math.max(0, raw);
        path.getPointAt(tt, p0);
        path.getTangentAt(tt, tan);
        side.set(-tan.z, 0, tan.x).normalize();
        const wave = Math.sin(s * 9 - time * 8) * 0.3 * S * Math.min(1, 0.1 + s * 1.6); // serpentine
        p0.addScaledVector(side, wave);
        spine.push({ p: p0.clone(), side: side.clone(), tan: tan.clone(), s, tt, roll: 0, out: raw >= 0 ? 1 : 0 }); // out: has left the die
      }
      // Depth: the flight is a corkscrew, not a flat loop. Each point slides along its line of sight toward the viewer
      // by a varying amount, so the body climbs and dips: near coils look bigger and pass over far ones.
      // Finale: it turns and flies straight at the viewer (head first, the body following) until it fills the screen.
      for (const sp of spine) {
        const climb = 0.3 * (0.5 - 0.5 * Math.cos(sp.tt * Math.PI * 3)) + 0.035 * Math.cos(sp.s * 9 - time * 8) * Math.min(1, sp.s * 3) * sp.out;
        const u = clamp01(rush * 1.4 - sp.s * 0.4);
        sp.p.lerp(cam, Math.max(0, climb + (0.9 - climb) * u * u * u));
      }
      for (let k = 0; k <= SEG; k++) {
        const a = spine[Math.max(0, k - 1)].p, b = spine[Math.min(SEG, k + 1)].p, sp = spine[k];
        const prev = sp.tan.clone();
        sp.tan.subVectors(a, b);
        if (sp.tan.lengthSq() < 1e-10) sp.tan.copy(prev); else sp.tan.normalize();
        if (Math.abs(sp.tan.y) < 0.98) sp.side.set(-sp.tan.z, 0, sp.tan.x).normalize();
      }
      // bank into the turns and twist lazily along its length, so we see its flanks, legs and antlers, not only its back
      for (let k = 0; k <= SEG; k++) {
        const a = spine[Math.max(0, k - 2)].tan, b = spine[Math.min(SEG, k + 2)].tan, sp = spine[k];
        const turn = a.z * b.x - a.x * b.z; // signed curvature seen from above
        sp.roll = Math.max(-1, Math.min(1, turn * 3.2)) + 0.45 * Math.sin(sp.s * 4.5 - time * 2.2) * Math.min(1, sp.s * 4);
      }
      if (body) {
        const sc = L / len, pa = posAttr.array, na = nrmAttr.array, ta = tanAttr.array;
        for (let v = 0, n3 = rest.length; v < n3; v += 3) {
          // legs stride (diagonal pairs together), as if walking on clouds: shift leg vertices along the body
          let rx = rest[v];
          const az = Math.abs(rest[v + 2]);
          if (rest[v + 1] < -0.14 && az > 0.14) {
            const front = rx > 0.9 && rx < 1.9, hind = rx > -1.3 && rx < -0.2;
            if (front || hind) rx += Math.sin(time * 9 + ((rest[v + 2] > 0) === front ? 0 : Math.PI)) * 0.3 * Math.min(1, (-rest[v + 1] - 0.14) / 0.3);
          }
          const f = Math.min(SEG - 0.001, Math.max(0, ((x1 - rx) / len) * SEG)), i0 = Math.floor(f), w = f - i0;
          const A = spine[i0], B = spine[i0 + 1];
          const px = A.p.x + (B.p.x - A.p.x) * w, py = A.p.y + (B.p.y - A.p.y) * w, pz = A.p.z + (B.p.z - A.p.z) * w;
          let tx = A.tan.x + (B.tan.x - A.tan.x) * w, ty = A.tan.y + (B.tan.y - A.tan.y) * w, tz = A.tan.z + (B.tan.z - A.tan.z) * w;
          const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
          let sx = -tz, sz = tx; const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl; // side (level)
          let sy = 0, ux = -sz * ty, uy = sz * tx - sx * tz, uz = sx * ty; // up = side × tangent
          const roll = A.roll + (B.roll - A.roll) * w, cr = Math.cos(roll), sr = Math.sin(roll); // bank / twist about the spine
          const s0x = sx, s0z = sz;
          sx = s0x * cr + ux * sr; sy = uy * sr; sz = s0z * cr + uz * sr;
          ux = ux * cr - s0x * sr; uy = uy * cr; uz = uz * cr - s0z * sr;
          const grow = A.out + (B.out - A.out) * w; // still inside the die: collapsed onto the spine
          const y = rest[v + 1] * sc * grow, z = rest[v + 2] * sc * grow;
          pa[v] = px + ux * y + sx * z; pa[v + 1] = py + uy * y + sy * z; pa[v + 2] = pz + uz * y + sz * z;
          const nx = restN[v], ny = restN[v + 1], nz = restN[v + 2];
          ta[v] = tx * grow; ta[v + 1] = ty * grow; ta[v + 2] = tz * grow;
          na[v] = tx * nx + ux * ny + sx * nz; na[v + 1] = ty * nx + uy * ny + sy * nz; na[v + 2] = tz * nx + uz * ny + sz * nz;
        }
        posAttr.needsUpdate = true; nrmAttr.needsUpdate = true; tanAttr.needsUpdate = true;
        for (const m of flames) { m.material.uniforms.uOpacity.value = fade; m.material.uniforms.uTime.value = time; }
      }
      const rate = (c.rate ?? (body ? 0 : 22)) * dt; // the sculpted body is flame already: sparks only as a fallback // particles per spine point per frame
      for (const { p, side: sd, tan: tg, s } of spine) {
        const r = radius(s) * S;
        let n = rate * (0.5 + r * 2.2); n = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
        const col = colAt(s);
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
          P.glow.spawn({
            x: p.x + sd.x * Math.cos(a) * d, y: p.y + Math.sin(a) * d * 0.8, z: p.z + sd.z * Math.cos(a) * d,
            vx: -tg.x * 0.9 + rand(-0.3, 0.3), vy: rand(0.2, 0.9), vz: -tg.z * 0.9 + rand(-0.3, 0.3),
            color: col, size: (0.07 + r * 0.22) * rand(0.7, 1.15), life: rand(0.12, 0.24) * (s > 0.7 ? 1.4 : 1), gravity: 1.2, drag: 2, twinkle: 0.3,
          });
        }
      }
      // cloud steps: each paw lands on a little glowing cloud that lingers behind it
      for (const [xm, front] of [[1.48, true], [-0.72, false]]) {
        for (const sgn of [-1, 1]) {
          const key = xm + ':' + sgn, ph = Math.sin(time * 9 + ((sgn > 0) === front ? 0 : Math.PI));
          if (ph > 0.9 && !stepped[key] && fade > 0.9) {
            stepped[key] = true;
            const b = spine[Math.round(((x1 - xm) / len) * SEG)] || spine[0];
            if (!b.out) continue;
            q.copy(b.p).addScaledVector(b.side, sgn * 0.36 * (L / len)).addScaledVector(b.tan, 0.25 * (L / len));
            for (let i = 0; i < 7; i++) {
              const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 0.22 * S;
              P.smoke.spawn({ x: q.x + Math.cos(a) * r, y: q.y - 0.55 * S, z: q.z + Math.sin(a) * r * 0.7, vx: -b.tan.x * 0.15, vy: 0, vz: -b.tan.z * 0.15,
                color: new THREE.Color(i % 2 ? '#ffe9c9' : '#ffc58f'), size: rand(0.3, 0.5) * S, life: rand(0.9, 1.4), gravity: 0, drag: 1, grow: 0.25 });
            }
          } else if (ph < 0) stepped[key] = false;
        }
      }
      // two white-hot eyes
      const h = spine[2];
      for (const sgn of [-1, 1]) {
        q.copy(spine[4].p).addScaledVector(spine[4].side, sgn * 0.08 * S);
        P.glow.spawn({ x: q.x, y: q.y + 0.14 * S, z: q.z, color: new THREE.Color('#ffffff'), size: 0.11, life: 0.05, gravity: 0, drag: 0 });
      }
      // embers shed from the tail
      if (Math.random() < 0.25) {
        const tl = spine[SEG].p;
        P.glow.spawn({ x: tl.x, y: tl.y, z: tl.z, vx: rand(-0.6, 0.6), vy: rand(-0.5, 0.4), vz: rand(-0.6, 0.6), color: cols[2], size: 0.12, life: rand(0.5, 0.9), gravity: -1.5, drag: 0.8, twinkle: 0.9 });
      }
    };
    // launch: a burst and whoosh out of the die
    this.flash(pos, '#ff9a2e', 25, 0.35);
    P.play('burst', pos, { colors: ['#ffcf5c', '#ff8a2a', '#fff3c4'], count: 30, speed: 6, life: 0.5 }, { strength: 1.2 });
    let time = 0;
    this.task(0, dur, (p, dt) => {
      time += dt;
      rush = clamp01((p - 0.64) / 0.36);
      fade = Math.min(1, p / 0.06) * (p > 0.93 ? 1 - (p - 0.93) / 0.07 : 1);
      ferretFrame(ease.inOut(p) * 0.85 + p * 0.15, time, dt);
    }, () => { for (const m of flames) { this.scene.remove(m); m.material.dispose(); } body?.geometry.dispose(); });
    // it passes through the screen in a wash of firelight
    this.at(dur * 0.93, () => {
      this.shake(0.45, 0.4);
      this.flash(pos, '#ff9a2e', 110, 0.55);
    });
  }

  // DM: The Ledger. A ghostly gold ledger page unrolls over the table, the party's debts write themselves in,
  // one name is struck through and sealed with the gryphon, then the page burns away in embers.
  _ledger(pos, c) {
    const gold = c.color || '#f3c95a';
    const names = c.names || ['Fenwick', 'Legoless', 'Yashid', 'Marxim', 'Elandar', 'Leo'];
    const victim = Math.floor(Math.random() * names.length);
    const W = 1.45, H = 1.85; // page size in units (a d20 is ~2.2 across)
    const cw = 512, ch = Math.round(512 * H / W);
    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    const g = canvas.getContext('2d');
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sums = names.map(() => `${(Math.floor(Math.random() * 90) + 10) * 10} pp`); // 100–990 platinum
    const draw = (write, strike) => {
      g.clearRect(0, 0, cw, ch);
      g.fillStyle = 'rgba(40, 26, 8, 0.78)';
      g.fillRect(0, 0, cw, ch);
      g.strokeStyle = gold; g.lineWidth = 6; g.strokeRect(14, 14, cw - 28, ch - 28);
      g.lineWidth = 2; g.strokeRect(26, 26, cw - 52, ch - 52);
      g.fillStyle = gold; g.textAlign = 'center';
      g.font = 'bold 46px Georgia, "Times New Roman", serif';
      g.fillText('LEDGER', cw / 2, 92);
      g.font = 'italic 26px Georgia, serif';
      g.fillText("Gryphon's Credit — accounts due", cw / 2, 130);
      g.beginPath(); g.moveTo(60, 150); g.lineTo(cw - 60, 150); g.stroke();
      const top = 210, step = (ch - top - 200) / names.length;
      g.font = 'italic 40px Georgia, serif';
      names.forEach((n, i) => {
        const y = top + i * step;
        const f = Math.max(0, Math.min(1, write * names.length - i)); // write line by line
        if (f <= 0) return;
        g.save();
        g.beginPath(); g.rect(0, y - 46, 60 + f * (cw - 120), 64); g.clip();
        g.textAlign = 'left'; g.fillStyle = gold; g.fillText(n, 70, y);
        g.textAlign = 'right'; g.fillText(sums[i], cw - 70, y);
        g.globalAlpha = 0.35; g.setLineDash([4, 10]); g.beginPath(); g.moveTo(70 + g.measureText(n).width + 20, y - 8); g.lineTo(cw - 190, y - 8); g.stroke();
        g.restore();
        if (i === victim && strike > 0) {
          g.save(); g.strokeStyle = '#ff3b2f'; g.lineWidth = 7; g.lineCap = 'round';
          g.beginPath(); g.moveTo(58, y - 12); g.lineTo(58 + strike * (cw - 116), y - 16); g.stroke(); g.restore();
        }
      });
      tex.needsUpdate = true;
    };
    draw(0, 0);
    // page: burns away with a glowing edge (noise threshold in the shader)
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, uBurn: { value: 0 }, uRoll: { value: 0 }, uEdge: { value: new THREE.Color('#ffb347') } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform sampler2D map; uniform float uBurn; uniform float uRoll; uniform vec3 uEdge; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){
          if (abs(vUv.y - 0.5) * 2.0 > uRoll) discard; // unrolling from the middle
          vec4 c = texture2D(map, vUv);
          float k = 0.55 * n(vUv * 6.0) + 0.3 * n(vUv * 14.0) + 0.15 * (1.0 - vUv.y);
          if (k < uBurn) discard;
          float edge = 1.0 - smoothstep(uBurn, uBurn + 0.07, k);
          gl_FragColor = vec4(mix(c.rgb, uEdge * 1.6, edge * step(0.001, uBurn)), max(c.a, edge * step(0.001, uBurn)));
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    const page = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
    // lie flat over the die, text upright for the overhead camera
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion).setY(0);
    if (up.lengthSq() < 1e-6) up.set(0, 0, -1);
    up.normalize();
    page.position.set(pos.x, pos.y + 1.8, pos.z);
    page.rotation.order = 'YXZ';
    page.rotation.set(-Math.PI / 2, Math.atan2(-up.x, -up.z), 0);
    page.renderOrder = 8;
    this.scene.add(page);
    // gold rollers at the page's top and bottom edges while it unrolls
    const rollers = [1, -1].map((sg) => {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, W * 1.04, 16), lightBlend(new THREE.MeshBasicMaterial({ color: gold, transparent: true, depthWrite: false })));
      r.rotation.z = Math.PI / 2;
      page.add(r);
      r.userData.sg = sg;
      return r;
    });
    // a real wax seal: irregular blob of glossy red wax, raised rim, the gryphon pressed in; drawn above the page
    const sealTex = waxSealTexture(c.emblem);
    const seal = new THREE.Object3D(); // not a Group: a Group would reset its children's draw-order bucket, putting the seal under the page
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.22, 40), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
    shadow.position.set(0.025, -0.03, 0.01);
    const wax = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), new THREE.MeshBasicMaterial({ map: sealTex, transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
    wax.position.z = 0.03;
    shadow.renderOrder = 9;
    wax.renderOrder = 10;
    seal.add(shadow, wax);
    seal.material = { set opacity(v) { wax.material.opacity = v; shadow.material.opacity = v * 0.35; } };
    page.add(seal);
    const top = 210, step = (ch - top - 200) / names.length;
    seal.position.set(W * 0.2, -H * 0.5 + 0.3, 0.02); // bottom of the page, like a signed writ
    const T = { unroll: 0.45, write: 1.1, strike: 0.35, burn: 1.1 };
    const t1 = T.unroll, t2 = t1 + T.write, t3 = t2 + T.strike, t4 = t3 + 1.0; // hold on the sealed page
    this.flash(pos, gold, 30, 0.4);
    this.task(0, T.unroll, (p) => {
      const r = ease.out(p);
      mat.uniforms.uRoll.value = r;
      for (const ro of rollers) ro.position.y = ro.userData.sg * r * H * 0.5;
    }, () => rollers.forEach((ro) => { page.remove(ro); ro.geometry.dispose(); ro.material.dispose(); }));
    this.task(t1, T.write, (p) => draw(p, 0));
    this.task(t2, T.strike, (p) => draw(1, ease.out(p)));
    // the seal slams down on the struck name
    this.task(t3, 0.25, (p) => {
      seal.material.opacity = Math.min(1, p * 3);
      const sc = 1.8 - 0.8 * ease.in(p);
      seal.scale.setScalar(sc);
    }, () => {
      this.shake(0.4, 0.4);
      const wp = this.local(seal);
      this.particles.play('burst', wp, { colors: ['#ff5a3a', gold, '#fff1c1'], count: 30, speed: 5, life: 0.5 }, { strength: 1.2 });
    });
    // burn away, shedding embers
    this.task(t4, T.burn, (p) => {
      mat.uniforms.uBurn.value = ease.inOut(p) * 1.05;
      seal.material.opacity = 1 - clamp01((p - 0.45) / 0.3); // the seal goes as the fire reaches the foot of the page
      for (let i = 0; i < 10; i++) {
        const x = rand(-W / 2, W / 2), z = rand(-H / 2, H / 2);
        const wp = this.local(page, new THREE.Vector3(x, z, 0));
        this.particles.glow.spawn({ x: wp.x, y: wp.y, z: wp.z, vx: rand(-0.3, 0.3), vy: rand(0.4, 1.2), vz: rand(-0.3, 0.3),
          color: new THREE.Color(Math.random() < 0.5 ? '#ffb347' : gold), size: rand(0.08, 0.16), life: rand(0.4, 0.9), gravity: 0.6, drag: 0.8, twinkle: 0.8 });
      }
    }, () => { this.scene.remove(page); page.geometry.dispose(); mat.dispose(); tex.dispose(); seal.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); });
  }


  // ---------- elemental crits ----------
  /** Strike `group` of bolt meshes: replace them with a fresh jagged bolt (core + glow) from a to b, with forks. */
  _bolt(group, a, b, { core = '#ffffff', glow = '#9cc4ff', r = 0.05, forks = 3, rough = 0.28 } = {}) {
    group.children.slice().forEach((m) => { group.remove(m); m.geometry.dispose(); });
    const main = jagged(a, b, 6, rough);
    const add = (pts, rr) => { group.add(polyTube(pts, rr * 2.4, group.userData.glow), polyTube(pts, rr, group.userData.core)); };
    group.userData.glow ||= glowMat(glow, 0.4);
    group.userData.core ||= glowMat(core, 1);
    add(main, r);
    for (let f = 0; f < forks; f++) {
      const i = Math.floor(rand(0.25, 0.8) * main.length), from = main[i];
      const dir = b.clone().sub(a).normalize().add(new THREE.Vector3(rand(-1, 1), rand(-0.6, 0.2), rand(-1, 1)).multiplyScalar(0.9)).normalize();
      add(jagged(from, from.clone().addScaledVector(dir, a.distanceTo(b) * rand(0.12, 0.3)), 4, 0.35), r * 0.55);
    }
  }
  _boltGroup() { const g = new THREE.Group(); g.renderOrder = 20; this.scene.add(g); return g; }
  _killBolt(g) { this.scene.remove(g); g.traverse((o) => o.geometry?.dispose()); g.userData.glow?.dispose(); g.userData.core?.dispose(); }

  // Fire: a fireball. A bead of flame streaks in and erupts into a roiling ball of fire, scorching the table.
  _fireball(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const up = screenUp(this.camera);
    const from = pos.clone().addScaledVector(up, 9).add(new THREE.Vector3(0, 6, 0));
    const bead = this.sprite('glow', '#ffd27a', { additive: true, size: 1.1, order: 20, depthTest: false });
    const travel = 0.42;
    this.task(0, travel, (p) => {
      const e = ease.in(p);
      bead.position.lerpVectors(from, pos, e);
      bead.scale.setScalar(0.7 + 0.6 * e);
      for (let i = 0; i < 6; i++) this.particles.glow.spawn({ x: bead.position.x + rand(-0.15, 0.15), y: bead.position.y + rand(-0.15, 0.15), z: bead.position.z + rand(-0.15, 0.15),
        vx: rand(-0.4, 0.4), vy: rand(0.2, 1), vz: rand(-0.4, 0.4), color: new THREE.Color(Math.random() < 0.5 ? '#ffb13b' : '#ff5a14'), size: rand(0.15, 0.3), life: rand(0.25, 0.5), gravity: 2, drag: 2 });
    }, () => this.remove(bead));
    this.at(travel, () => {
      this.shake(0.7 * k * (quiet ? 0.4 : 1), 0.5);
      this.flash(pos, '#ffb347', 90 * k, 0.5);
      // the fireball: a sphere of turbulent fire swelling and burning out into smoke
      const mat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 }, uAge: { value: 0 } },
        vertexShader: 'varying vec3 vP; varying vec3 vN; varying vec3 vV; void main(){ vP = position; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
        fragmentShader: `uniform float uTime; uniform float uAlpha; uniform float uAge; varying vec3 vP; varying vec3 vN; varying vec3 vV; ${FX_NOISE}
          void main(){
            float facing = abs(dot(normalize(vN), normalize(vV)));
            float n = fbm(vP * 2.2 + vec3(0.0, -uTime * 2.5, uTime * 0.7));
            float heat = clamp(n * 1.25 + 0.55 * facing - uAge * 0.9, 0.0, 1.4);
            vec3 c = heat > 1.0 ? mix(vec3(1.0, 0.75, 0.3), vec3(1.0, 0.96, 0.8), heat - 1.0) : heat > 0.55 ? mix(vec3(1.0, 0.33, 0.06), vec3(1.0, 0.75, 0.3), (heat - 0.55) / 0.45) : mix(vec3(0.25, 0.04, 0.0), vec3(1.0, 0.33, 0.06), heat / 0.55);
            float a = smoothstep(0.15, 0.6, n + facing * 0.4 - uAge * 0.5) * uAlpha;
            gl_FragColor = vec4(c * 1.8 * a, a);
          }`,
        transparent: true, depthWrite: false, depthTest: false,
      });
      lightBlend(mat);
      const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 5), mat);
      ball.position.copy(pos); ball.renderOrder = 19; this.scene.add(ball);
      this.task(0, quiet ? 0.9 : 1.4, (p, dt) => {
        mat.uniforms.uTime.value += dt; mat.uniforms.uAge.value = p;
        ball.scale.setScalar((0.3 + 1.9 * ease.out(Math.min(1, p * 1.6))) * k);
        mat.uniforms.uAlpha.value = p < 0.55 ? 1 : 1 - (p - 0.55) / 0.45;
      }, () => this.remove(ball));
      // scorch mark on the table
      const scorch = new THREE.Mesh(new THREE.CircleGeometry(2.4 * k, 48), new THREE.MeshBasicMaterial({ map: artTexture('glow', '#000000'), color: '#1a0802', transparent: true, opacity: 0, depthWrite: false }));
      scorch.rotation.x = -Math.PI / 2; scorch.position.set(pos.x, 0.03, pos.z); scorch.renderOrder = 2; this.scene.add(scorch);
      this.task(0, 2.6, (p) => { scorch.material.opacity = 0.55 * (p < 0.1 ? p / 0.1 : 1 - Math.max(0, p - 0.5) / 0.5); }, () => this.remove(scorch));
      this.particles.play('burst', pos, { colors: ['#fff1b0', '#ffb13b', '#ff5a14'], count: Math.round(90 * k), speed: 8 * k, life: 0.6, size: 0.18 }, { strength: 1.3 * k });
      // embers drifting up for a while after
      for (let e = 0; e < (quiet ? 2 : 6); e++) this.at(0.2 + e * 0.2, () => { for (let i = 0; i < 14 * k; i++) this.particles.glow.spawn({ x: pos.x + rand(-1.8, 1.8), y: pos.y + rand(-0.3, 0.6), z: pos.z + rand(-1.8, 1.8), vx: rand(-0.3, 0.3), vy: rand(0.8, 2), vz: rand(-0.3, 0.3), color: new THREE.Color(Math.random() < 0.5 ? '#ffb13b' : '#ff6a1a'), size: rand(0.08, 0.16), life: rand(0.8, 1.6), gravity: -0.4, drag: 0.6, twinkle: 0.8 }); });
    });
  }

  // Lightning: a forked bolt cracks down onto the die, flickers, then chain lightning crawls across the table.
  _lightningStrike(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const up = screenUp(this.camera), glow = c.glowColor || '#a98cff';
    const from = pos.clone().addScaledVector(up, quiet ? 6 : 8).add(new THREE.Vector3(rand(-1.5, 1.5), quiet ? 5 : 12, 0));
    if (!quiet) this._dim(0.45, 1.6, 0.7);
    const bolt = this._boltGroup();
    const strikes = quiet ? [0.1, 0.2] : [0.12, 0.2, 0.34, 0.5];
    strikes.forEach((t, i) => this.at(t, () => {
      this._bolt(bolt, from, pos.clone().add(new THREE.Vector3(0, 0.6, 0)), { glow, r: i === 0 ? 0.045 : 0.032, forks: 4 });
      bolt.visible = true;
      this.flash(pos, '#dfe8ff', (i === 0 ? 110 : 50) * k * (quiet ? 0.5 : 1), 0.25);
      this.shake((i === 0 ? 0.6 : 0.2) * k * (quiet ? 0.4 : 1), 0.25);
      this.at(0.05, () => (bolt.visible = i === strikes.length - 1 ? true : false));
    }));
    this.task(strikes.at(-1), 0.35, (p) => { bolt.userData.glow.opacity = 0.55 * (1 - p); bolt.userData.core.opacity = 1 - p; }, () => this._killBolt(bolt));
    this.at(0.12, () => this.particles.play('burst', pos, { colors: ['#ffffff', '#cfe0ff', glow], count: Math.round(70 * k), speed: 8 * k, life: 0.4, size: 0.13 }, { strength: 1.3 * k }));
    // chain lightning: arcs skittering out over the table, re-forming every few frames
    const nArcs = quiet ? 3 : 6, arcs = Array.from({ length: nArcs }, () => ({ g: this._boltGroup(), to: new THREE.Vector3() }));
    arcs.forEach((a, i) => { const ang = (i / nArcs) * Math.PI * 2 + rand(-0.3, 0.3), r = rand(2.6, 4.2) * k; a.to.set(pos.x + Math.cos(ang) * r, 0.08, pos.z + Math.sin(ang) * r); });
    let next = 0;
    this.task(0.3, quiet ? 0.6 : 0.9, (p) => {
      if (this.time < next) return;
      next = this.time + 0.06;
      arcs.forEach((a) => {
        const reach = Math.min(1, p * 2.2), end = new THREE.Vector3(pos.x, 0.08, pos.z).lerp(a.to, reach);
        this._bolt(a.g, new THREE.Vector3(pos.x, 0.08, pos.z), end, { glow, r: 0.012, forks: 1, rough: 0.35 });
        a.g.visible = Math.random() < 0.75;
        a.g.userData.core.opacity = a.g.userData.glow.opacity = 1 - Math.max(0, p - 0.6) / 0.4;
      });
    }, () => arcs.forEach((a) => this._killBolt(a.g)));
  }

  // Thunder: a double boom. The table shatters in glowing cracks racing out from the die, dust leaps, everything shakes.
  _thunderclap(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const color = c.crackColor || '#dcecff';
    const boom = (delay, strength) => this.at(delay, () => {
      this.shake(0.9 * strength * (quiet ? 0.4 : 1), 0.45);
      this.flash(pos, '#e6f0ff', 70 * strength * (quiet ? 0.5 : 1), 0.3);
      this.particles.play('dust', pos, { colors: ['#9aa3b2', '#6b7382'], count: Math.round(9 * strength), speed: 2.4 * strength, size: 0.45 }, { strength: strength });
      this.particles.play('burst', pos, { colors: ['#ffffff', color], count: Math.round(50 * strength), speed: 8 * strength, life: 0.4, size: 0.14 }, { strength });
      const n = strength > 0.8 ? 9 : 6, cracks = [];
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2 + rand(-0.25, 0.25), r0 = 1.1, r1 = rand(3, 5.2) * strength;
        const a = new THREE.Vector3(pos.x + Math.cos(ang) * r0, 0.04, pos.z + Math.sin(ang) * r0), b = new THREE.Vector3(pos.x + Math.cos(ang) * r1, 0.04, pos.z + Math.sin(ang) * r1);
        const pts = jagged(a, b, 5, 0.18, true);
        // a branch or two off each crack
        const br = Math.random() < 0.7 ? [pts[Math.floor(pts.length * rand(0.3, 0.6))]] : [];
        cracks.push({ pts, br: br.map((f) => jagged(f, f.clone().add(new THREE.Vector3(Math.cos(ang + rand(-1, 1)) * 1.6, 0, Math.sin(ang + rand(-1, 1)) * 1.6)), 4, 0.25, true)) });
      }
      const dark = new THREE.MeshBasicMaterial({ color: '#0b0d12', transparent: true, opacity: 0.85, depthWrite: false });
      const glow = glowMat(color, 1), group = new THREE.Group(); group.renderOrder = 3; this.scene.add(group);
      this.task(0, quiet ? 1.3 : 2.2, (p) => {
        group.children.slice().forEach((m) => { group.remove(m); m.geometry.dispose(); });
        const reveal = Math.min(1, p / 0.12);
        for (const cr of cracks) {
          const k = Math.max(2, Math.round(cr.pts.length * reveal));
          const part = cr.pts.slice(0, k);
          group.add(polyTube(part, 0.05, dark, 3), polyTube(part, 0.025, glow, 3));
          if (reveal >= 1) for (const b of cr.br) group.add(polyTube(b, 0.035, dark, 3), polyTube(b, 0.018, glow, 3));
        }
        glow.opacity = p < 0.1 ? 1 : Math.max(0, 1 - (p - 0.1) / 0.35);
        dark.opacity = 0.85 * (p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3);
      }, () => { this._disposeGroup(group); dark.dispose(); glow.dispose(); });
    });
    boom(0, k);
    if (!quiet) boom(0.38, 0.65 * k);
  }

  // Eldritch: the void answers. A rift tears open beneath the die and shadowy tendrils, rimmed in violet force, rise out
  // of it, curl over the die, grip it, then sink back as the rift closes.
  _eldritchBlast(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet, color = c.color || '#c84dff', T = quiet ? 0.7 : 1;
    if (!quiet) this._dim(0.5, 2.4, 0.7);
    const rift = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 }, uColor: { value: new THREE.Color(color) } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uTime; uniform float uAlpha; uniform vec3 uColor; varying vec2 vP; ${FX_NOISE}
        void main(){ float r = length(vP); float a = atan(vP.y, vP.x);
          float sw = fbm(vec3(cos(a + uTime * 1.5 + r * 4.0) * 2.0, sin(a + uTime * 1.5 + r * 4.0) * 2.0, uTime));
          float edge = smoothstep(0.8, 0.97, r + 0.18 * (sw - 0.5));
          vec3 col = mix(vec3(0.0, 0.0, 0.01), uColor * 0.9, edge) * (1.0 - smoothstep(0.94, 1.0, r));
          gl_FragColor = vec4(max(col, 0.0), (1.0 - smoothstep(0.9, 1.0, r)) * uAlpha); }`,
      transparent: true, depthWrite: false,
    }));
    rift.rotation.x = -Math.PI / 2; rift.position.set(pos.x, 0.05, pos.z); rift.renderOrder = -1; this.scene.add(rift);
    const dur = 1.8 * T, R = 1.9 * k;
    this.task(0, dur, (p, dt) => {
      rift.material.uniforms.uTime.value += dt;
      rift.scale.setScalar(R * (p < 0.15 ? ease.out(p / 0.15) : p > 0.8 ? 1 - ease.in((p - 0.8) / 0.2) : 1));
    }, () => this.remove(rift));
    // tendrils: tapered tubes along a curling path, rebuilt each frame as they reach, sway and withdraw
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uAlpha: { value: 1 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying vec3 vN; varying vec3 vV; void main(){ float rim = pow(max(0.0, 1.0 - abs(dot(normalize(vN), normalize(vV)))), 3.5); vec3 col = mix(vec3(0.02, 0.0, 0.035), uColor * 1.6, rim); gl_FragColor = vec4(col, uAlpha); }',
      transparent: true,
    });
    const n = quiet ? 4 : 6, SEG = 28, tendrils = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
      tendrils.push({ a, curl: rand(0.6, 1.2) * (Math.random() < 0.5 ? -1 : 1), ph: rand(0, 6), h: rand(1.2, 1.9) * k, mesh: null });
    }
    const centre = new THREE.Vector3(pos.x, 0, pos.z);
    this.task(0.12 * T, dur - 0.2 * T, (p) => {
      const reach = p < 0.3 ? ease.out(p / 0.3) : p > 0.7 ? 1 - ease.in((p - 0.7) / 0.3) : 1;
      for (const t of tendrils) {
        if (t.mesh) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); }
        if (reach < 0.02) { t.mesh = null; continue; }
        const pts = [];
        for (let j = 0; j <= 6; j++) {
          const u = (j / 6) * reach;
          // rise from the rift's edge, arc up and inward over the die, curling at the tip
          const ang = t.a + t.curl * u * 1.6 + 0.15 * Math.sin(this.time * 3 + t.ph + u * 4);
          const rad = R * 0.85 * (1 - 0.75 * Math.sin(u * Math.PI * 0.6));
          pts.push(new THREE.Vector3(centre.x + Math.cos(ang) * rad, 0.05 + t.h * Math.sin(u * Math.PI * 0.75) * (1 + 0.6 * u), centre.z + Math.sin(ang) * rad));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const geo = new THREE.TubeGeometry(curve, SEG, 0.16 * k, 8, false);
        // taper toward the tip
        const P = geo.attributes.position, ctr = new THREE.Vector3(), v = new THREE.Vector3();
        for (let s2 = 0; s2 <= SEG; s2++) {
          curve.getPointAt(s2 / SEG, ctr);
          const taper = Math.pow(1 - s2 / SEG, 0.8) * 0.9 + 0.1;
          for (let r = 0; r <= 8; r++) { const idx = s2 * 9 + r; v.fromBufferAttribute(P, idx).sub(ctr).multiplyScalar(taper).add(ctr); P.setXYZ(idx, v.x, v.y, v.z); }
        }
        geo.computeVertexNormals();
        t.mesh = new THREE.Mesh(geo, mat); t.mesh.renderOrder = 6; t.mesh.frustumCulled = false; this.scene.add(t.mesh);
      }
      mat.uniforms.uAlpha.value = Math.min(1, reach * 3);
    }, () => { for (const t of tendrils) if (t.mesh) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); } mat.dispose(); });
    // the grip
    this.at(0.5 * T, () => {
      this.shake(quiet ? 0.15 : 0.4, 0.35);
      this.flash(pos, color, 20 * k, 0.4);
      this.particles.play('swirl', pos, { colors: [color, '#7a2cff', '#f0c8ff'], count: Math.round(70 * k), radius: 1.1, size: 0.13 });
    });
  }

  // Holy: light breaks over the die. A blinding bloom from above, soft rays wheeling out across the table, a ring
  // of light rolling outward, motes of light drifting up.
  _divineLight(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet, T = quiet ? 0.6 : 1;
    const gold = c.color || '#ffe2a0';
    if (!quiet) this._dim(0.4, 2.6, 0.75);
    // light pours down: a bright bloom gathering over the die
    const bloom = this.sprite('glow', gold, { additive: true, size: 1, order: 18, depthTest: false });
    bloom.position.copy(pos).add(new THREE.Vector3(0, 1.2, 0));
    this.task(0, 2.4 * T, (p) => {
      const g = p < 0.2 ? ease.out(p / 0.2) : 1;
      bloom.scale.setScalar(1.0 + 1.6 * k * g + 0.15 * Math.sin(p * 12));
      bloom.material.opacity = (p < 0.2 ? g : p > 0.6 ? 1 - (p - 0.6) / 0.4 : 1) * 0.5;
    }, () => this.remove(bloom));
    // soft rays fanning out on the table, slowly turning (wide, feathered: light, not spikes)
    const rays = new THREE.Group(); rays.position.set(pos.x, 0.05, pos.z); rays.renderOrder = 3; this.scene.add(rays);
    const rayMat = lightBlend(new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(gold) }, uAlpha: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv; void main(){ float across = 1.0 - abs(vUv.x * 2.0 - 1.0); float a = smoothstep(0.0, 1.0, across) * pow(max(0.0, 1.0 - vUv.y), 1.8) * uAlpha; gl_FragColor = vec4(uColor * 1.4 * a, a); }',
      transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    const rg = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    for (let i = 0; i < 9; i++) { const m = new THREE.Mesh(rg, rayMat); m.rotation.set(-Math.PI / 2, 0, (i / 9) * Math.PI * 2 + rand(-0.15, 0.15)); m.scale.set(rand(1.4, 2.0), rand(3.2, 4.6), 1); m.position.y = 0; rays.add(m); }
    this.task(0.2, 2.2 * T, (p, dt) => { rays.rotation.y += dt * 0.35; rayMat.uniforms.uAlpha.value = 0.55 * k * (p < 0.15 ? p / 0.15 : p > 0.6 ? 1 - (p - 0.6) / 0.4 : 1); rays.scale.setScalar(k * 0.6 + k * 0.4 * ease.out(Math.min(1, p / 0.3))); },
      () => { this.scene.remove(rays); rg.dispose(); rayMat.dispose(); });
    this.at(0.25, () => {
      this.flash(pos, '#fff1c8', 40 * k, 0.6);
      if (!quiet) this.shake(0.2, 0.35);
      if (!quiet) this.shockwave(pos, gold, { from: 1, to: 1 + 3.5 * k, dur: 1.1 * T, width: 0.06 });
      this.particles.play('halo', pos, { colors: [gold, '#fff6dc', '#ffffff'], rings: 2, count: Math.round(50 * k), speed: 1.8, life: 1.6 * T, size: 0.12 });
      for (let e = 0; e < (quiet ? 2 : 4); e++) this.at(e * 0.3, () => this.particles.play('motes', pos, { colors: [gold, '#ffffff'], count: Math.round(30 * k), speed: 1.4, life: 2 }));
    });
  }

  // ---- helpers shared by the DM set pieces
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

  // DM idea 1 — The Gryphon wakes: a huge ghostly eye opens above the table, searches, then glares.
  _gryphonEye(pos, c) {
    const gold = c.color || '#f3c95a';
    const eye = new THREE.Group();
    // almond outline: two arcs (upper/lower lid) as tubes
    const lid = (up) => {
      const pts = [];
      for (let i = 0; i <= 40; i++) { const t = i / 40; pts.push(new THREE.Vector3((t - 0.5) * 7, (up ? 1 : -1) * Math.sin(Math.PI * t) * 1.9, 0)); }
      return this._ghost(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.13, 8), gold);
    };
    const upper = lid(true), lower = lid(false);
    const iris = this._ghost(new THREE.RingGeometry(0.75, 1.7, 64), gold, 0.75);
    const ringLines = new THREE.Mesh(new THREE.RingGeometry(1.7, 1.82, 64), lightBlend(new THREE.MeshBasicMaterial({ color: gold, transparent: true, depthWrite: false })));
    const pupil = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: '#120a02', transparent: true, opacity: 0.85, depthWrite: false }));
    const irisGroup = new THREE.Group();
    irisGroup.add(iris, ringLines, pupil);
    pupil.position.z = 0.02;
    pupil.scale.set(0.3, 1.4, 1);
    // rays in the iris
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const ray = this._ghost(new THREE.BoxGeometry(0.06, 0.7, 0.02), gold, 0.6);
      ray.position.set(Math.cos(a) * 1.22, Math.sin(a) * 1.22, 0.01);
      ray.rotation.z = a - Math.PI / 2;
      irisGroup.add(ray);
    }
    // the iris is clipped to the almond by scaling with the lids' opening
    eye.add(upper, lower, irisGroup);
    eye.position.set(pos.x, pos.y + 4.2, pos.z - 0.5);
    eye.quaternion.copy(this.camera.quaternion); // face the camera
    this.scene.add(eye);
    const glow = this.sprite('glow', gold, { additive: true, size: 1, order: 5, depthTest: false });
    glow.position.copy(eye.position);
    this._dim(0.55, 3.2, 0.75);
    this.shake(0.08, 0.5);
    this.task(0, 3.2, (p) => {
      const open = ease.out(Math.min(1, p / 0.18)) * (p > 0.85 ? 1 - (p - 0.85) / 0.15 : 1);
      upper.scale.y = lower.scale.y = Math.max(0.02, open);
      irisGroup.scale.set(1, Math.max(0.02, Math.min(1, open * 1.05)), 1);
      // search left, right, then lock on and narrow
      const look = p < 0.25 ? 0 : p < 0.55 ? Math.sin((p - 0.25) / 0.3 * Math.PI * 2) * 1.6 : 0;
      irisGroup.position.x = look;
      const narrow = p > 0.55 ? Math.max(0.1, 0.3 - (p - 0.55) * 0.8) : 0.3;
      pupil.scale.set(narrow, 1.4, 1);
      const gs = 14 * open;
      glow.scale.set(gs, gs * 0.6, 1);
      glow.material.opacity = 0.35 * open;
    }, () => { this._disposeGroup(eye); this.remove(glow); });
    this.at(1.9, () => { this.shake(0.25, 0.4); this.flash(pos, gold, 60, 0.5); });
    this.at(0.2, () => this.particles.play('motes', pos, { colors: [gold, '#fff1c1'], count: 50, speed: 0.6, life: 3 }));
  }

  // DM idea 2 — The Debt Comes Due: a gryphon-stamped gold coin flips up, slams down, chains lash out.
  _debt(pos, c) {
    const gold = c.color || '#f3c95a';
    const coin = new THREE.Group();
    const R = 1.0; // coin radius (units; a d20 is ~2.2 across)
    const body = this._ghost(new THREE.CylinderGeometry(R, R, 0.22, 64), gold);
    const rim = this._ghost(new THREE.TorusGeometry(R, 0.09, 12, 64), '#fff1c1');
    rim.rotation.x = Math.PI / 2;
    coin.add(body, rim);
    if (c.emblem) {
      for (const side of [1, -1]) {
        const face = new THREE.Mesh(new THREE.CircleGeometry(R * 0.83, 48), lightBlend(new THREE.MeshBasicMaterial({ map: tintedTexture(c.emblem, '#fff2c8'), transparent: true, depthWrite: false })));
        face.rotation.x = -side * Math.PI / 2;
        face.position.y = side * 0.12;
        coin.add(face);
      }
    }
    const top = new THREE.Vector3(pos.x, pos.y + 3, pos.z);
    const hit = new THREE.Vector3(pos.x, pos.y + 1.15, pos.z);
    coin.position.copy(hit);
    this.scene.add(coin);
    const up = 0.55, hang = 0.35, down = 0.18, impact = up + hang + down;
    this.task(0, up, (p) => {
      coin.position.lerpVectors(hit, top, ease.out(p));
      coin.rotation.x = p * Math.PI * 4;
    });
    this.task(up, hang, (p) => {
      coin.position.copy(top).add(new THREE.Vector3(0, Math.sin(p * Math.PI) * 0.2, 0));
      coin.rotation.x = Math.PI * 4 + p * Math.PI * 2 * (1 - p * 0.5);
    });
    this.task(up + hang, down, (p) => {
      coin.position.lerpVectors(top, hit, ease.in(p));
      coin.rotation.x = Math.PI * 5.5 + p * Math.PI * 0.5; // lands flat, face up
    });
    this.at(impact, () => {
      this.shake(0.55, 0.55);
      this.flash(pos, gold, 90, 0.6);
      this.shockwave(pos, gold, { to: 6, dur: 0.7, width: 0.05 });
      this.particles.play('burst', { x: pos.x, y: 0.3, z: pos.z }, { colors: [gold, '#fff1c1'], count: 40, speed: 8, life: 0.6 }, { strength: 1.5 });
      this.particles.play('dust', pos, { colors: ['#9c8f7a', '#6f6555'], count: 10 }, { strength: 1.2 });
      // chains lash out across the table, link by link, then yank taut
      const links = [];
      const linkGeo = new THREE.TorusGeometry(0.26, 0.08, 10, 24);
      for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI * 2 + 0.4 + rand(-0.15, 0.15);
        const dir = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
        const n = 10 + (k % 2) * 2;
        for (let i = 0; i < n; i++) {
          this.at(0.02 + i * 0.035, () => {
            const link = this._ghost(linkGeo, gold);
            link.scale.set(1, 0.6, 1);
            const base = new THREE.Vector3().copy(pos).setY(0.22).addScaledVector(dir, 1.3 + i * 0.4);
            link.position.copy(base);
            link.lookAt(base.clone().add(dir));
            if (i % 2) link.rotateZ(Math.PI / 2); // interlocking: every other link turned 90°
            link.userData = { base, dir, i };
            this.scene.add(link);
            links.push(link);
            // whip: overshoot outward then settle
            this.task(0, 0.16, (p) => link.position.copy(base).addScaledVector(dir, 0.35 * Math.sin(p * Math.PI)));
          });
        }
      }
      // the chains yank taut toward the coin (and rattle) before fading
      this.at(0.62, () => {
        this.shake(0.3, 0.3);
        this.particles.play('burst', { x: pos.x, y: 0.3, z: pos.z }, { colors: [gold], count: 18, speed: 5, life: 0.4 }, { strength: 1 });
        for (const l of links) {
          const { base, dir, i } = l.userData;
          this.task(0, 0.22, (p) => l.position.copy(base).addScaledVector(dir, -0.4 * ease.out(p) + Math.sin(p * Math.PI * 6) * 0.04 * (1 - p)));
          this.task(0.35 + i * 0.01, 0.45, (p) => (l.material.uniforms.uOpacity.value = 1 - p), () => { this.scene.remove(l); l.material.dispose(); });
        }
        this.at(1.0, () => linkGeo.dispose());
      });
    });
    this.task(impact + 0.9, 0.5, (p) => coin.traverse((o) => { if (o.material?.uniforms) o.material.uniforms.uOpacity.value = 1 - p; else if (o.material) o.material.opacity = 1 - p; }),
      () => this._disposeGroup(coin));
  }

  // DM idea 3 — The Bell Tolls: the light drains, a ghostly bell swings and tolls three times, gold ash falls.
  _bell(pos, c) {
    const gold = c.color || '#f3c95a';
    const prof = [];
    const pts = [[0.0, 2.6], [0.35, 2.55], [0.55, 2.3], [0.7, 1.8], [0.85, 1.1], [1.1, 0.5], [1.55, 0.1], [1.7, 0.0], [1.62, 0.05]];
    for (const [x, y] of pts) prof.push(new THREE.Vector2(x, y));
    const bell = new THREE.Group();
    const shell = this._ghost(new THREE.LatheGeometry(prof, 48), gold);
    shell.material.side = THREE.DoubleSide;
    const lip = this._ghost(new THREE.TorusGeometry(1.66, 0.07, 8, 48), gold);
    lip.rotation.x = Math.PI / 2;
    const crown = this._ghost(new THREE.TorusGeometry(0.28, 0.08, 8, 24), gold);
    crown.position.y = 2.8;
    const clapper = this._ghost(new THREE.SphereGeometry(0.25, 16, 12), gold);
    clapper.position.y = 0.25;
    bell.add(shell, lip, crown, clapper);
    const pivot = new THREE.Group();
    pivot.position.set(pos.x, pos.y + 6.5, pos.z - 0.3);
    bell.position.y = -2.9;
    pivot.add(bell);
    this.scene.add(pivot);
    this._dim(0.6, 3.6, 0.8);
    this.task(0, 3.6, (p) => {
      const appear = Math.min(1, p / 0.12), vanish = p > 0.85 ? 1 - (p - 0.85) / 0.15 : 1;
      pivot.scale.setScalar(0.9 + 0.1 * appear);
      pivot.rotation.z = Math.sin(p * Math.PI * 6) * 0.35 * (1 - p * 0.5);
      bell.traverse((o) => { if (o.material?.uniforms) o.material.uniforms.uOpacity.value = appear * vanish; });
    }, () => this._disposeGroup(pivot));
    for (let i = 0; i < 3; i++) {
      this.at(0.35 + i * 0.95, () => {
        this.shake(0.18 + i * 0.08, 0.4);
        this.flash({ x: pos.x, y: pos.y + 3, z: pos.z }, gold, 50 + i * 15, 0.5);
        this.shockwave(pos, gold, { to: 6 + i * 1.5, dur: 1, width: 0.04 });
      });
    }
    for (let k = 0; k < 8; k++) {
      this.at(0.2 + k * 0.35, () => {
        for (let i = 0; i < 16; i++) {
          this.particles.glow.spawn({
            x: pos.x + rand(-6, 6), y: rand(6, 9), z: pos.z + rand(-4, 3),
            vx: rand(-0.3, 0.3), vy: rand(-2, -1.2), vz: rand(-0.3, 0.3),
            color: new THREE.Color(Math.random() < 0.6 ? gold : '#8a7a5c'), size: rand(0.1, 0.22),
            life: rand(2, 3), gravity: -0.2, drag: 0.3, twinkle: 0.5,
          });
        }
      });
    }
  }

  // DM: a fountain of spinning gold coins.
  _coins(pos, c) {
    const color = c.coinColor || '#f3c95a';
    const n = c.count || 28;
    this.flash(pos, '#ffe39a', 70, 0.7);
    this.shake(0.15, 0.3);
    this.particles.play('burst', pos, { colors: ['#ffe39a', '#fff6d6'], count: 50, speed: 8, life: 0.7 }, { strength: 1.4 });
    for (let i = 0; i < n; i++) {
      const coin = this.sprite('coin', color, { size: rand(0.5, 0.8), order: 6 });
      const v = new THREE.Vector3(rand(-3.5, 3.5), rand(8, 13), rand(-3, 2));
      const p0 = new THREE.Vector3(pos.x, pos.y + 0.8, pos.z);
      const phase = rand(0, 6), spin = rand(10, 18), s0 = coin.scale.x;
      let bounced = false;
      coin.position.copy(p0);
      this.task(i * 0.02, 2.2, (p, dt) => {
        v.y -= 22 * dt;
        coin.position.addScaledVector(v, dt);
        if (coin.position.y < 0.3 && v.y < 0) {
          coin.position.y = 0.3;
          v.y *= bounced ? 0 : -0.35;
          v.x *= 0.5; v.z *= 0.5;
          bounced = true;
        }
        const flip = Math.abs(Math.cos(phase + p * spin)) * (bounced && v.y === 0 ? 0.2 : 1);
        coin.scale.set(s0 * Math.max(0.12, flip), s0, 1);
        coin.material.opacity = 1 - ease.in(clamp01((p - 0.75) / 0.25));
      }, () => this.remove(coin));
    }
  }
  // ===================== damage types (dice made of their element) =====================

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

  /** Glossy liquid material (fresnel + fake studio highlights), for globs and crowns of acid. */
  _liquidMaterial(body, hi) {
    return logDepthShader({
      uniforms: { uBody: { value: new THREE.Color(body) }, uHi: { value: new THREE.Color(hi) }, uAlpha: { value: 1 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; void main(){
        #ifdef USE_INSTANCING
          mat4 mm = modelMatrix * instanceMatrix;
        #else
          mat4 mm = modelMatrix;
        #endif
        vec4 w = mm * vec4(position,1.0); vN = normalize(mat3(mm) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform vec3 uBody; uniform vec3 uHi; uniform float uAlpha; varying vec3 vN; varying vec3 vV;
        void main(){ vec3 N = normalize(vN), V = normalize(vV); if (dot(N, V) < 0.0) N = -N;
          float f = pow(1.0 - max(0.0, dot(N, V)), 2.0); vec3 R = reflect(-V, N);
          float s = pow(max(0.0, dot(R, normalize(vec3(0.3, 0.9, 0.3)))), 60.0) * 2.0 + pow(max(0.0, dot(R, normalize(vec3(-0.6, 0.6, -0.3)))), 20.0) * 0.4;
          vec3 c = uBody * (0.7 + 0.5 * f) + uHi * f * 0.8 + vec3(1.0, 1.0, 0.9) * s;
          gl_FragColor = vec4(c, uAlpha * clamp(0.55 + f * 0.6 + s, 0.0, 1.0)); }`,
      transparent: true, depthWrite: false,
    });
  }

  // Acid: the die boils, swells and bursts. A crown of acid rears up, globs arc out and splatter across the table,
  // every splash hissing and fuming, and a corrosive pool eats into the wood around the die.
  _acidBurst(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [hi, mid, deep] = (c.colors?.length >= 3 ? c.colors : ['#f6ffb0', '#9bff1f', '#1f7a06']);
    if (!quiet) this._dim(0.35, 2.6, 0.7);
    // 1) it boils: a froth of bubbles streaming up off the die, hissing
    const swell = quiet ? 0.15 : 0.3;
    this.task(0, swell, () => {
      for (let i = 0; i < 3; i++) { const a = rand(0, Math.PI * 2), r = rand(0.3, 1.1); this.particles.glow.spawn({ x: pos.x + Math.cos(a) * r, y: pos.y + rand(-0.2, 0.6), z: pos.z + Math.sin(a) * r, vx: Math.cos(a) * 0.4, vy: rand(1, 2.5), vz: Math.sin(a) * 0.4, color: new THREE.Color(Math.random() < 0.5 ? hi : mid), size: rand(0.05, 0.12), life: rand(0.25, 0.45), gravity: 0, drag: 0.5 }); }
    });
    // 2) the burst
    this.at(swell, () => {
      this.shake((quiet ? 0.25 : 0.6) * k, 0.45);
      this.flash(pos, mid, 70 * k, 0.45);
      // a crown of acid rearing up around the die, then collapsing
      const crownMat = logDepthShader({
        uniforms: { uAge: { value: 0 }, uBody: { value: new THREE.Color(mid) }, uHi: { value: new THREE.Color(hi) }, uSeed: { value: Math.random() * 10 } },
        vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: `uniform float uAge; uniform vec3 uBody; uniform vec3 uHi; uniform float uSeed; varying vec2 vUv; varying vec3 vN; varying vec3 vV; ${FX_NOISE}
          void main(){
            float a = vUv.x * 6.2832;
            float spikes = 0.55 + 0.45 * pow(abs(sin(a * 6.0 + uSeed)), 3.0) * (0.6 + 0.4 * fn(vec3(vUv.x * 30.0, uSeed, 0.0)));
            float top = spikes * (1.0 - 0.6 * uAge);
            if (vUv.y > top) discard;
            float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
            float lip = smoothstep(top - 0.12, top, vUv.y);
            vec3 c = uBody * (0.6 + 0.6 * f) + uHi * (lip * 0.9 + f * 0.5);
            gl_FragColor = vec4(c, (0.3 + 0.5 * f + lip * 0.5) * (1.0 - smoothstep(0.6, 1.0, uAge)));
          }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      });
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.75, 1, 64, 1, true).translate(0, 0.5, 0), crownMat);
      crown.position.set(pos.x, 0.02, pos.z); crown.renderOrder = 17; crown.userData.fg = true; this.scene.add(crown);
      this.task(0, quiet ? 0.7 : 1.0, (p) => {
        const up = p < 0.35 ? ease.out(p / 0.35) : 1 - 0.7 * ease.in((p - 0.35) / 0.65);
        crown.scale.set((1.1 + 0.9 * ease.out(p)) * k, 2.4 * up * k, (1.1 + 0.9 * ease.out(p)) * k);
        crownMat.uniforms.uAge.value = p;
      }, () => this.remove(crown));
      // the corrosive pool spreading round the die, eating a dark ring into the table
      const pool = this._floorDisc(pos, 1.9 * k, `uniform vec3 uC; uniform vec3 uHi; uniform vec3 uDeep;
        void main(){
          float r = length(vU); float ang = atan(vU.y, vU.x);
          float grow = min(1.0, uAge * 3.5);
          float edge = grow * (0.62 + 0.3 * fbm(vec3(cos(ang) * 2.0, sin(ang) * 2.0, uSeed)));
          float burn = 1.0 - smoothstep(edge, edge + 0.22, r);                       // charred ring the acid has eaten
          float wet = (1.0 - smoothstep(edge - 0.03, edge, r)) * (1.0 - smoothstep(0.55, 1.0, uAge));
          vec2 bp = vU * 11.0; vec2 bi = floor(bp); float rr = h1(bi + uSeed);
          vec2 bf = fract(bp) - 0.5 - (vec2(h1(bi + 1.7), h1(bi + 8.3)) - 0.5) * 0.5;
          float u = fract(uTime * (0.8 + rr) + h1(bi + 3.0));
          float ring = smoothstep(0.04, 0.0, abs(length(bf) - 0.04 - 0.18 * u)) * step(0.8, rr) * (1.0 - u);
          float lip = smoothstep(edge - 0.08, edge - 0.02, r) * wet;
          float swirl = fbm(vec3(vU * 3.0, uTime * 0.5));
          float gloss = pow(max(0.0, fn(vec3(vU * 2.5 + 7.0, uTime * 0.2))), 10.0);
          vec3 c = mix(uDeep, uC * 0.55, smoothstep(0.3, 0.8, swirl)) + uHi * (ring * 0.6 + lip * 0.7 + gloss * 0.8);
          float charA = burn * 0.75 * (1.0 - smoothstep(0.7, 1.0, uAge));
          vec3 col = mix(vec3(0.03, 0.04, 0.01), c, wet);
          gl_FragColor = vec4(col, max(charA * 0.6, wet * 0.55));
        }`, { uC: { value: new THREE.Color(mid) }, uHi: { value: new THREE.Color(hi) }, uDeep: { value: new THREE.Color(deep) } });
      this.task(0, quiet ? 1.8 : 3.2, (p, dt) => { pool.material.uniforms.uAge.value = p; pool.material.uniforms.uTime.value += dt; }, () => this.remove(pool));
      // globs flung out, splattering where they land
      const n = Math.round((quiet ? 9 : 24) * k);
      const globMat = this._liquidMaterial(mid, hi);
      const globs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), globMat, n);
      globs.renderOrder = 18; globs.frustumCulled = false; this.scene.add(globs);
      const G = Array.from({ length: n }, () => {
        const a = rand(0, Math.PI * 2), sp = rand(2.5, 6.5) * k;
        return { p: pos.clone().add(new THREE.Vector3(Math.cos(a) * 0.6, rand(0.2, 0.8), Math.sin(a) * 0.6)), v: new THREE.Vector3(Math.cos(a) * sp, rand(3, 8) * k, Math.sin(a) * sp), r: rand(0.07, 0.2) * k, landed: false };
      });
      const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
      const splat = (g) => {
        const d = this._floorDisc(g.p, g.r * rand(3, 5), `uniform vec3 uC; uniform vec3 uHi;
          void main(){ float r = length(vU); float ang = atan(vU.y, vU.x);
            float edge = min(1.0, uAge * 6.0) * (0.55 + 0.45 * fbm(vec3(cos(ang) * 3.0, sin(ang) * 3.0, uSeed)));
            float in1 = 1.0 - smoothstep(edge - 0.06, edge, r);
            float burn = (1.0 - smoothstep(edge, edge + 0.25, r)) * 0.6;
            float fade = 1.0 - smoothstep(0.5, 1.0, uAge);
            vec3 c = uC * (0.25 + 0.35 * fbm(vec3(vU * 5.0, uTime))) + uHi * 0.7 * smoothstep(edge - 0.16, edge - 0.04, r) * in1;
            gl_FragColor = vec4(mix(vec3(0.02, 0.03, 0.0), c, in1 * fade), max(in1 * fade * 0.6, burn * 0.6 * (1.0 - smoothstep(0.75, 1.0, uAge)))); }`,
        { uC: { value: new THREE.Color(mid) }, uHi: { value: new THREE.Color(hi) } }, { order: 4, y: 0.025 });
        this.task(0, rand(1.8, 2.6), (p, dt) => {
          d.material.uniforms.uAge.value = p; d.material.uniforms.uTime.value += dt;
          if (Math.random() < 0.12 * (1 - p)) this.particles.smoke.spawn({ x: g.p.x + rand(-0.1, 0.1), y: 0.1, z: g.p.z + rand(-0.1, 0.1), vx: rand(-0.1, 0.1), vy: rand(0.6, 1.2), vz: rand(-0.1, 0.1), color: new THREE.Color('#6f8a4a'), size: rand(0.4, 0.8), life: rand(0.8, 1.4), gravity: -0.2, drag: 0.8, grow: 1.2 });
        }, () => this.remove(d));
        for (let i = 0; i < 6; i++) this.particles.glow.spawn({ x: g.p.x, y: 0.08, z: g.p.z, vx: rand(-1.5, 1.5), vy: rand(1, 2.5), vz: rand(-1.5, 1.5), color: new THREE.Color(hi), size: rand(0.05, 0.1), life: rand(0.25, 0.45), gravity: 14, drag: 0.5 });
      };
      this.task(0, 1.6, (p, dt) => {
        G.forEach((g, i) => {
          if (!g.landed) {
            g.v.y -= 18 * dt; g.p.addScaledVector(g.v, dt);
            if (g.p.y <= g.r * 0.5) { g.landed = true; g.p.y = 0.02; splat(g); }
          }
          const s = g.landed ? 0 : 1;
          const stretch = 1 + Math.min(1.5, g.v.length() * 0.08);
          Q.setFromUnitVectors(Y, dir.copy(g.v).normalize());
          globs.setMatrixAt(i, M.compose(g.p, Q, S.set(g.r * s / Math.sqrt(stretch), g.r * s * stretch, g.r * s / Math.sqrt(stretch))));
        });
        globs.instanceMatrix.needsUpdate = true;
      }, () => this._disposeGroup(globs));
      // a sheet of droplets and acid fumes boiling off
      this.particles.play('burst', pos, { colors: [hi, mid], count: Math.round(60 * k), speed: 6 * k, life: 0.5, size: 0.12 }, { strength: 1.1 * k });
      for (let e = 0; e < (quiet ? 1 : 4); e++) this.at(0.2 + e * 0.2, () => {
        for (let i = 0; i < 3; i++) { const a = rand(0, Math.PI * 2), r = rand(1.3, 2.4) * k; this.particles.smoke.spawn({ x: pos.x + Math.cos(a) * r, y: rand(0.1, 0.4), z: pos.z + Math.sin(a) * r, vx: rand(-0.2, 0.2), vy: rand(0.7, 1.4), vz: rand(-0.2, 0.2), color: new THREE.Color('#7d9a55'), size: rand(0.7, 1.2), life: rand(1, 1.6), gravity: -0.3, drag: 0.6, grow: 1.3 }); }
      });
    });
  }

  // Frost: the air freezes. A wave of hoarfrost races out across the table, a ring of ice spikes bursts up around the
  // die in its wake, diamond dust hangs in the air; then the spikes shatter into tinkling shards.
  _frostNova(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [white, pale, deep] = (c.colors?.length >= 3 ? c.colors : ['#ffffff', '#bfe9ff', '#3d8fcc']);
    if (!quiet) this._dim(0.4, 3.0, 0.75);
    this.flash(pos, pale, 60 * k, 0.5);
    this.shake((quiet ? 0.15 : 0.35) * k, 0.35);
    this.shockwave(pos, white, { from: 0.8, to: 5 * k, dur: 0.6, width: 0.02 });
    const R = 3.3 * k, life = quiet ? 1.6 : 3.0;
    // hoarfrost spreading over the table: feathery, branching, crisp at its front
    const frost = this._floorDisc(pos, R, `uniform vec3 uW; uniform vec3 uP; uniform float uLife;
      void main(){
        float r = length(vU); float ang = atan(vU.y, vU.x);
        float front = min(1.0, uAge * uLife / 0.5) * (0.82 + 0.18 * fbm(vec3(cos(ang) * 3.0, sin(ang) * 3.0, uSeed)));
        if (r > front) discard;
        // crystalline frost: hatching along three directions 60 degrees apart (ice is hexagonal), in patches
        float hatch = 0.0;
        for (int i = 0; i < 3; i++) {
          float an = float(i) * 1.0472 + uSeed;
          vec2 d = vec2(cos(an), sin(an));
          float w = fbm(vec3(vU * 3.0, float(i) + uSeed)) * 0.6;
          float line = abs(fract(dot(vU, d) * 34.0 + w * 6.0) - 0.5);
          float pz = smoothstep(0.58, 0.78, fbm(vec3(vU * 4.0 + float(i) * 3.1, uSeed)));
          hatch = max(hatch, smoothstep(0.07, 0.0, line) * pz);
        }
        // feathers: long needles radiating from the die, with barbs
        float needle = pow(max(0.0, ridge(vec3(ang * 9.0 / 6.2832 * 6.0, r * 0.6, uSeed))), 24.0) * smoothstep(0.1, 0.3, r) * (1.0 - smoothstep(0.5, 0.9, r));
        float barbs = pow(max(0.0, ridge(vec3(ang * 40.0 / 6.2832 * 6.0 + r * 9.0, r * 3.0, uSeed + 2.0))), 8.0) * needle * 2.0;
        float fern = clamp(hatch * 0.6 + needle * 0.8 + barbs, 0.0, 1.0);
        float edgeGlow = smoothstep(front - 0.08, front, r);
        float melt = 1.0 - smoothstep(0.65, 1.0, uAge);
        float a = clamp((fern * 0.8 + 0.04) * (1.0 - r * 0.7) + edgeGlow * 0.45, 0.0, 1.0) * melt;
        gl_FragColor = vec4(mix(uP, uW, fern + edgeGlow), a * 0.5);
      }`, { uW: { value: new THREE.Color(white) }, uP: { value: new THREE.Color(pale) }, uLife: { value: life } });
    this.task(0, life, (p) => { frost.material.uniforms.uAge.value = p; }, () => this.remove(frost));
    // ice spikes erupting in the frost's wake, leaning out from the die
    const prism = new THREE.CylinderGeometry(0.14, 0.2, 0.7, 6, 1).translate(0, 0.35, 0).toNonIndexed();
    const tip = new THREE.ConeGeometry(0.14, 0.45, 6, 1).translate(0, 0.92, 0).toNonIndexed();
    [prism, tip].forEach((g) => g.deleteAttribute('uv'));
    const geo = mergeGeometries([prism, tip]); geo.computeVertexNormals();
    // ice: faceted, translucent blue body, bright white along its facets' rims, a cold glint
    const mat = logDepthShader({
      uniforms: { uW: { value: new THREE.Color(white) }, uP: { value: new THREE.Color(pale) }, uD: { value: new THREE.Color(deep) } },
      vertexShader: `varying vec3 vW; varying vec3 vL; void main(){ mat4 mm = modelMatrix * instanceMatrix; vec4 w = mm * vec4(position, 1.0); vW = w.xyz; vL = position; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform vec3 uW; uniform vec3 uP; uniform vec3 uD; varying vec3 vW; varying vec3 vL;
        void main(){ vec3 N = normalize(cross(dFdx(vW), dFdy(vW))); vec3 V = normalize(cameraPosition - vW); if (dot(N, V) < 0.0) N = -N;
          float f = pow(1.0 - max(0.0, dot(N, V)), 1.5);
          float key = max(0.0, dot(N, normalize(vec3(0.4, 0.9, 0.3))));
          float spec = pow(max(0.0, dot(reflect(-V, N), normalize(vec3(0.3, 0.9, 0.35)))), 40.0);
          float tipGlow = smoothstep(0.5, 1.15, vL.y);
          vec3 c = mix(uD, uP, 0.35 + 0.5 * key) + uW * (f * 0.9 + spec * 1.6 + tipGlow * 0.35);
          gl_FragColor = vec4(c, clamp(0.55 + f * 0.5 + spec, 0.0, 0.95)); }`,
      transparent: true, depthWrite: true,
    });
    const n = Math.round((quiet ? 14 : 30) * k);
    const spikes = new THREE.InstancedMesh(geo, mat, n);
    spikes.frustumCulled = false; spikes.renderOrder = 8; spikes.userData.fg = true; this.scene.add(spikes);
    const S = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 + rand(-0.15, 0.15), r = rand(1.5, 3.2) * k;
      const lean = new THREE.Vector3(Math.cos(a), rand(2.2, 3.6), Math.sin(a)).normalize();
      return { p: new THREE.Vector3(pos.x + Math.cos(a) * r, 0, pos.z + Math.sin(a) * r), q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), lean),
        len: rand(0.6, 1.3) * k * (1.3 - (r / (3.2 * k)) * 0.5), w: rand(0.8, 1.3), at: (r / R) * 0.5 * life / 3, broke: false };
    });
    const M = new THREE.Matrix4(), V = new THREE.Vector3(), Z = new THREE.Vector3();
    const shatterAt = life * 0.62;
    this.task(0, life, (p) => {
      const t = p * life;
      S.forEach((s, i) => {
        let g = ease.out(clamp01((t - s.at) / 0.18));
        if (t > shatterAt + s.at * 0.3) {
          if (!s.broke) {
            s.broke = true;
            const tipP = s.p.clone().add(new THREE.Vector3(0, s.len * 0.6, 0));
            for (let j = 0; j < 7; j++) this.particles.glow.spawn({ x: tipP.x + rand(-0.15, 0.15), y: rand(0.1, s.len), z: tipP.z + rand(-0.15, 0.15), vx: rand(-1.5, 1.5), vy: rand(0.5, 2.5), vz: rand(-1.5, 1.5), color: new THREE.Color(Math.random() < 0.5 ? white : pale), size: rand(0.05, 0.11), life: rand(0.4, 0.8), gravity: 12, drag: 0.4, twinkle: 0.6 });
          }
          g = 0;
        }
        spikes.setMatrixAt(i, M.compose(s.p, s.q, V.set(s.w * s.len * 0.8 * g, s.len * g, s.w * s.len * 0.8 * g)));
      });
      spikes.instanceMatrix.needsUpdate = true;
    }, () => this._disposeGroup(spikes));
    this.at(shatterAt, () => { this.shake(0.2 * k, 0.25); });
    // diamond dust: glittering motes hanging in the cold air, drifting down
    for (let e = 0; e < (quiet ? 3 : 8); e++) this.at(e * 0.18, () => {
      for (let i = 0; i < 14 * k; i++) {
        const a = rand(0, Math.PI * 2), r = rand(0.3, 3.5) * k;
        this.particles.glow.spawn({ x: pos.x + Math.cos(a) * r, y: rand(0.3, 2.6), z: pos.z + Math.sin(a) * r, vx: rand(-0.15, 0.15), vy: rand(-0.4, -0.1), vz: rand(-0.15, 0.15), color: new THREE.Color(Math.random() < 0.6 ? white : pale), size: rand(0.04, 0.09), life: rand(1, 2), gravity: 0.2, drag: 0.8, twinkle: 1 });
      }
    });
    // cold breath rolling out low over the table
    for (let i = 0; i < (quiet ? 3 : 10); i++) {
      const a = rand(0, Math.PI * 2);
      this.particles.smoke.spawn({ x: pos.x + Math.cos(a) * 0.8, y: 0.25, z: pos.z + Math.sin(a) * 0.8, vx: Math.cos(a) * rand(1.5, 3) * k, vy: 0.05, vz: Math.sin(a) * rand(1.5, 3) * k, color: new THREE.Color('#9fb3c4'), size: rand(0.9, 1.5), life: rand(1, 1.6), gravity: 0, drag: 1.4, grow: 1.4 });
    }
  }

  // Necrotic: the die drinks the life around it. Darkness falls, rot races across the table in glowing green veins that
  // beat like a heart, wisps of life are torn from the air and spiral into the die, and each heartbeat booms outward.
  _wither(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [glow, hot, rot] = (c.colors?.length >= 3 ? c.colors : ['#4dff6a', '#d4ffb8', '#0b0906']);
    const life = quiet ? 1.8 : 3.2, beat = 0.85;
    if (!quiet) this._dim(0.6, life, 0.8);
    this.shake((quiet ? 0.12 : 0.3) * k, 0.4);
    const R = 5 * k;
    const blight = this._floorDisc(pos, R, `uniform vec3 uG; uniform vec3 uH; uniform vec3 uRot; uniform float uLife; uniform float uBeat;
      float heart(float ph){ ph = fract(ph); return exp(-ph * 14.0) + 0.7 * exp(-max(0.0, ph - 0.18) * 12.0) * step(0.18, ph); }
      void main(){
        float r = length(vU); float ang = atan(vU.y, vU.x);
        float t = uAge * uLife;
        float front = min(1.0, t / 0.9) * (0.75 + 0.25 * fbm(vec3(cos(ang) * 2.5, sin(ang) * 2.5, uSeed)));
        float inside = 1.0 - smoothstep(front - 0.08, front, r);
        vec3 p = vec3(vU * 3.2, uSeed);
        vec3 w = p + vec3(fbm(p * 1.3), fbm(p * 1.3 + 4.0), 0.0) * 1.5;
        float core = max(pow(max(0.0, ridge(w)), 30.0), pow(max(0.0, ridge(w * 2.2 + 3.0)), 40.0) * 0.7);
        float halo = pow(max(0.0, ridge(w)), 6.0);
        float b = heart(t / uBeat - r * 1.2);
        float fade = 1.0 - smoothstep(0.7, 1.0, uAge);
        float stain = inside * (0.55 + 0.35 * fbm(p * 2.0)) * (1.0 - r * 0.6);
        vec3 c = mix(uRot, uG * 0.5, halo * 0.3);
        c = mix(c, mix(uG * 0.7, uH * 2.4, b), core * inside);
        float a = max(stain, core * inside) * fade;
        gl_FragColor = vec4(c, a);
      }`, { uG: { value: new THREE.Color(glow) }, uH: { value: new THREE.Color(hot) }, uRot: { value: new THREE.Color(rot) }, uLife: { value: life }, uBeat: { value: beat } });
    this.task(0, life, (p) => { blight.material.uniforms.uAge.value = p; }, () => this.remove(blight));
    // heartbeats: a dark boom and a green ring rolling out on every beat
    for (let b = 0; b * beat < life * 0.75; b++) {
      this.at(b * beat, () => { this.shockwave(pos, glow, { from: 0.8, to: 5.5 * k, dur: 0.8, width: 0.015 }); this.flash(pos, glow, 25 * k, 0.3); });
      this.at(b * beat + 0.18, () => this.shockwave(pos, glow, { from: 0.8, to: 4 * k, dur: 0.7, width: 0.01 }));
    }
    // life torn out of the air, spiralling into the die
    const pull = (from) => {
      const to = pos.clone().add(new THREE.Vector3(0, 0.3, 0));
      const d = to.clone().sub(from), dist = d.length(), T = rand(0.5, 0.9);
      const tang = new THREE.Vector3(-d.z, 0, d.x).normalize().multiplyScalar(dist * 0.6 / T);
      this.particles.glow.spawn({ x: from.x, y: from.y, z: from.z, vx: d.x / T + tang.x, vy: d.y / T, vz: d.z / T + tang.z, color: new THREE.Color(Math.random() < 0.6 ? hot : glow), size: rand(0.08, 0.16), life: T, gravity: 0, drag: 0, twinkle: 0.4,
        spin: 1.2, cx: pos.x, cz: pos.z });
    };
    this.task(0.2, life * 0.7, () => {
      for (let i = 0; i < (quiet ? 2 : 5) * k; i++) { const a = rand(0, Math.PI * 2), r = rand(2.5, 5.5) * k; pull(new THREE.Vector3(pos.x + Math.cos(a) * r, rand(0.2, 2.2), pos.z + Math.sin(a) * r)); }
    });
    // ash and black smoke rising off the blighted table
    for (let e = 0; e < (quiet ? 3 : 8); e++) this.at(0.3 + e * 0.3, () => {
      for (let i = 0; i < 6; i++) {
        const a = rand(0, Math.PI * 2), r = rand(0.8, 3.5) * k;
        this.particles.smoke.spawn({ x: pos.x + Math.cos(a) * r, y: 0.15, z: pos.z + Math.sin(a) * r, vx: rand(-0.1, 0.1), vy: rand(0.4, 0.9), vz: rand(-0.1, 0.1), color: new THREE.Color('#1c1915'), size: rand(0.8, 1.4), life: rand(1.2, 2), gravity: -0.2, drag: 0.6, grow: 1.3 });
      }
    });
    // the final drink: a burst of light swallowed by the die
    this.at(life * 0.72, () => { this.flash(pos, hot, 80 * k, 0.5); this.particles.play('burst', pos, { colors: [hot, glow], count: Math.round(40 * k), speed: 3 * k, life: 0.5, size: 0.12 }, { strength: 1 }); });
  }
  // Fire: the die flares. A gout of flame roars up off it, a ring of fire races out across the table and burns down,
  // leaving a scorched, ember-flecked circle.
  _inferno(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [hot, mid, deep] = (c.colors?.length >= 3 ? c.colors : ['#fff3c4', '#ffb02e', '#ff4a0e']);
    if (!quiet) this._dim(0.35, 2.4, 0.7);
    this.shake((quiet ? 0.18 : 0.5) * k, 0.35);
    this.flash(pos, mid, 70 * k, 0.4);
    const life = quiet ? 1.6 : 2.6, R = 3.6 * k;
    const ring = this._floorDisc(pos, R, `uniform vec3 uH; uniform vec3 uM; uniform vec3 uD; uniform float uLife;
      void main(){
        float r = length(vU); float ang = atan(vU.y, vU.x);
        float t = uAge * uLife;
        float front = min(1.0, t / 0.55) * (0.85 + 0.15 * fbm(vec3(cos(ang) * 3.0, sin(ang) * 3.0, uSeed)));
        float burn = 1.0 - smoothstep(0.0, 0.5, uAge);                     // the flames die down
        float flame = fbm(vec3(ang * 4.0, r * 6.0 - uTime * 4.0, uSeed));
        float band = smoothstep(0.16, 0.0, abs(r - front + 0.05)) * (0.6 + 0.8 * flame);
        float inner = (1.0 - smoothstep(front - 0.1, front, r));
        vec2 ep = vU * 22.0; vec2 ei = floor(ep); vec2 ef = fract(ep) - 0.5 - (vec2(h1(ei + uSeed), h1(ei + 3.1)) - 0.5) * 0.6;
        float embers = smoothstep(0.16, 0.0, length(ef)) * step(0.82, h1(ei + 7.7)) * inner * (0.5 + 0.5 * sin(uTime * 9.0 + h1(ei) * 30.0));
        float char = inner * (0.55 + 0.3 * fbm(vec3(vU * 6.0, uSeed))) * (1.0 - smoothstep(0.7, 1.0, uAge));
        vec3 fire = mix(uD, mix(uM, uH, flame), clamp(band, 0.0, 1.0));
        vec3 c = mix(vec3(0.02, 0.01, 0.0), fire * 1.8, clamp(band * burn, 0.0, 1.0)) + uM * embers * 1.5 * (1.0 - uAge);
        gl_FragColor = vec4(c, clamp(max(char, band * burn) + embers, 0.0, 1.0));
      }`, { uH: { value: new THREE.Color(hot) }, uM: { value: new THREE.Color(mid) }, uD: { value: new THREE.Color(deep) }, uLife: { value: life } });
    this.task(0, life, (p, dt) => { ring.material.uniforms.uAge.value = p; ring.material.uniforms.uTime.value += dt; }, () => this.remove(ring));
    // the gout of flame: a column of fire roaring up off the die
    const gout = quiet ? 0.45 : 0.8;
    let owed = 0;
    this.task(0, gout, (p, dt) => {
      // a rate per second, not per frame (per frame, a faster machine drew more and so ran slower)
      owed += (quiet ? 260 : 600) * k * (1 - p * 0.6) * (dt || 1 / 60);
      const n = Math.floor(owed); owed -= n;
      for (let i = 0; i < n; i++) {
        const a = rand(0, Math.PI * 2), r = rand(0, 0.8) * k;
        const col = new THREE.Color(Math.random() < 0.35 ? hot : Math.random() < 0.6 ? mid : deep);
        this.particles.glow.spawn({ x: pos.x + Math.cos(a) * r, y: pos.y + rand(-0.2, 0.4), z: pos.z + Math.sin(a) * r, vx: Math.cos(a) * rand(0.3, 1.2), vy: rand(3, 7) * k, vz: Math.sin(a) * rand(0.3, 1.2), color: col, size: rand(0.18, 0.36) * k, life: rand(0.3, 0.55), gravity: -2, drag: 1.5, grow: -0.6 });
      }
    });
    // flames along the racing ring
    for (let e = 0; e < (quiet ? 4 : 8); e++) this.at(e * 0.08, () => {
      const r = R * Math.min(1, (e * 0.08 + 0.05) / 0.55) * 0.9;
      for (let i = 0; i < 10 * k; i++) {
        const a = rand(0, Math.PI * 2);
        this.particles.glow.spawn({ x: pos.x + Math.cos(a) * r, y: 0.15, z: pos.z + Math.sin(a) * r, vx: Math.cos(a) * 1.2, vy: rand(1, 2.5), vz: Math.sin(a) * 1.2, color: new THREE.Color(Math.random() < 0.5 ? mid : deep), size: rand(0.18, 0.32) * k, life: rand(0.3, 0.5), gravity: -1, drag: 1.2 });
      }
    });
    // smoke and drifting embers after
    for (let e = 0; e < (quiet ? 2 : 5); e++) this.at(0.3 + e * 0.2, () => {
      for (let i = 0; i < 4; i++) { const a = rand(0, Math.PI * 2), r = rand(1.4, 2.6) * k; this.particles.smoke.spawn({ x: pos.x + Math.cos(a) * r, y: rand(0.2, 0.6), z: pos.z + Math.sin(a) * r, vx: Math.cos(a) * 0.3, vy: rand(0.8, 1.4), vz: Math.sin(a) * 0.3, color: new THREE.Color('#3a2a22'), size: rand(0.8, 1.4), life: rand(1, 1.6), gravity: -0.3, drag: 0.6, grow: 1.3 }); }
      for (let i = 0; i < 8 * k; i++) this.particles.glow.spawn({ x: pos.x + rand(-2, 2), y: rand(0.2, 1.2), z: pos.z + rand(-2, 2), vx: rand(-0.3, 0.3), vy: rand(0.6, 1.6), vz: rand(-0.3, 0.3), color: new THREE.Color(mid), size: rand(0.05, 0.1), life: rand(0.8, 1.4), gravity: -0.4, drag: 0.6, twinkle: 0.8 });
    });
  }

  // Lightning: a bolt cracks down onto the die out of nowhere, strikes again, and the charge it leaves arcs off the die
  // into the table, scorching where each arc lands.
  _stormStrike(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [core, glow, deep] = (c.colors?.length >= 3 ? c.colors : ['#f4f9ff', '#9cc8ff', '#2f58d0']);
    if (!quiet) this._dim(0.45, 1.8, 0.7);
    const coreMat = lightBlend(new THREE.MeshBasicMaterial({ color: new THREE.Color(core).multiplyScalar(2), transparent: true, depthWrite: false }));
    const glowMat = lightBlend(new THREE.MeshBasicMaterial({ color: new THREE.Color(glow), transparent: true, opacity: 0.45, depthWrite: false }));
    const up = screenUp(this.camera);
    const bolt = (a, b, r, life, rough = 0.22) => {
      const g = new THREE.Group(); g.renderOrder = 20;
      const pts = jagged(a, b, 6, rough);
      g.add(polyTube(pts, r * 0.35, coreMat), polyTube(pts, r, glowMat));
      for (let f = 0; f < 2; f++) { // forks
        const i = Math.floor(rand(0.2, 0.7) * pts.length), s = pts[i];
        const end = s.clone().add(new THREE.Vector3(rand(-1, 1), rand(-1.2, -0.3), rand(-1, 1)).multiplyScalar(a.distanceTo(b) * 0.25));
        const fp = jagged(s, end, 4, 0.3);
        g.add(polyTube(fp, r * 0.2, coreMat), polyTube(fp, r * 0.5, glowMat));
      }
      this.scene.add(g);
      this.task(0, life, (p) => { g.visible = p < 0.3 || (p > 0.45 && p < 0.65) || Math.random() < 0.3 * (1 - p); }, () => { this.scene.remove(g); g.traverse((o) => o.geometry?.dispose()); });
    };
    const top = pos.clone().add(new THREE.Vector3(0, 9, 0)).addScaledVector(up, 3);
    const strikes = quiet ? 1 : 2;
    for (let s = 0; s < strikes; s++) this.at(s * 0.22, () => {
      bolt(top.clone().add(new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1))), pos.clone().add(new THREE.Vector3(0, 0.6, 0)), 0.09 * k, 0.28);
      this.flash(pos, glow, 90 * k, 0.3);
      this.shake((quiet ? 0.2 : 0.5) * k, 0.25);
      this.particles.play('burst', pos, { colors: [core, glow], count: Math.round(40 * k), speed: 7 * k, life: 0.35, size: 0.1 }, { strength: 1 });
    });
    // the charge arcing off into the table
    const arcs = Math.round((quiet ? 3 : 6) * k);
    for (let i = 0; i < arcs; i++) this.at(0.15 + i * 0.07, () => {
      const a = rand(0, Math.PI * 2), r = rand(1.6, 3.2) * k;
      const hit = new THREE.Vector3(pos.x + Math.cos(a) * r, 0.03, pos.z + Math.sin(a) * r);
      bolt(pos.clone().add(new THREE.Vector3(Math.cos(a) * 0.6, 0.3, Math.sin(a) * 0.6)), hit, 0.04 * k, 0.22, 0.3);
      for (let j = 0; j < 8; j++) this.particles.glow.spawn({ x: hit.x, y: 0.1, z: hit.z, vx: rand(-2, 2), vy: rand(1, 3), vz: rand(-2, 2), color: new THREE.Color(Math.random() < 0.5 ? core : glow), size: rand(0.04, 0.08), life: rand(0.2, 0.4), gravity: 12, drag: 0.5 });
      const scorch = this._floorDisc(hit, 0.5 * k, `void main(){ float r = length(vU); float a = (1.0 - smoothstep(0.2, 1.0, r)) * (0.6 + 0.4 * fn(vec3(vU * 8.0, uSeed)));
          float glowA = (1.0 - smoothstep(0.0, 0.4, r)) * (1.0 - smoothstep(0.0, 0.25, uAge));
          gl_FragColor = vec4(mix(vec3(0.02), vec3(0.6, 0.8, 1.0) * 2.0, glowA), max(a * 0.7, glowA) * (1.0 - smoothstep(0.6, 1.0, uAge))); }`, {}, { order: 4 });
      this.task(0, 1.4, (p) => { scorch.material.uniforms.uAge.value = p; }, () => this.remove(scorch));
    });
  }

  // Thunder: BOOM… BOOM. Two claps of pressure slam out from the die: rings of force ripple the air over the table
  // and the table itself shudders.
  _thunderBoom(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [white, pale, dark] = (c.colors?.length >= 3 ? c.colors : ['#eef4ff', '#9db8ff', '#4a5878']);
    const beats = quiet ? [0, 0.32] : [0, 0.42];
    if (!quiet) this._dim(0.3, 1.6, 0.6);
    beats.forEach((b, i) => this.at(b, () => {
      const s = i ? 0.7 : 1;
      this.shake((quiet ? 0.35 : 0.8) * k * s, 0.35);
      this.flash(pos, pale, 45 * k * s, 0.25);
      this.shockwave(pos, white, { from: 0.8, to: 6.5 * k * s, dur: 0.55, width: 0.04 });
      // the pressure front: a ring that warps the air (bright crest, dark trough)
      const wave = this._floorDisc(pos, 6.5 * k * s, `uniform vec3 uW; uniform vec3 uD;
        void main(){ float r = length(vU); float f = pow(uAge, 0.6);
          float crest = exp(-pow((r - f) * 18.0, 2.0)); float trough = exp(-pow((r - f + 0.07) * 14.0, 2.0));
          float fade = 1.0 - uAge;
          gl_FragColor = vec4(mix(uD * 0.3, uW, crest / max(crest + trough, 1e-3)), (crest * 0.5 + trough * 0.35) * fade); }`,
      { uW: { value: new THREE.Color(white) }, uD: { value: new THREE.Color(dark) } }, { order: 5, y: 0.05 });
      this.task(0, 0.7, (p) => { wave.material.uniforms.uAge.value = p; }, () => this.remove(wave));
      for (let j = 0; j < 20 * k * s; j++) {
        const a = rand(0, Math.PI * 2), sp = rand(4, 8) * k;
        this.particles.glow.spawn({ x: pos.x, y: pos.y, z: pos.z, vx: Math.cos(a) * sp, vy: rand(0, 1), vz: Math.sin(a) * sp, color: new THREE.Color(pale), size: rand(0.04, 0.08), life: rand(0.25, 0.4), gravity: 0, drag: 1.5 });
      }
    }));
  }

  // Force: a hexagonal shield of force snaps into being around the die, flares as the blow lands, and bursts:
  // its cells fly apart as shards of light while a ring of force rolls out across the table.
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

  /** Glowing rods along a polyhedron's edges (die-local), merged into one geometry. */
  _edgeCage(poly, radius) {
    const parts = [];
    const Y = new THREE.Vector3(0, 1, 0);
    for (const [i, j] of poly.edges) {
      const A = poly.verts[i], B = poly.verts[j], L = A.distanceTo(B);
      const g = new THREE.CylinderGeometry(radius, radius, L, 6, 1, true);
      g.deleteAttribute('uv');
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, B.clone().sub(A).normalize()));
      g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
      parts.push(g.toNonIndexed());
    }
    for (const v of poly.verts) { const s = new THREE.IcosahedronGeometry(radius * 2.2, 0); s.deleteAttribute('uv'); s.translate(v.x, v.y, v.z); parts.push(s.toNonIndexed()); }
    return mergeGeometries(parts);
  }

  /**
   * FORCE: the die's force gathers, then lets go. Cages of light in the die's own shape close in on it, then burst
   * outward in nested shells, tumbling apart, and shatter into faceted shards of hard light that rain onto the table.
   */
  _forceBurst(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [white, lav, deep] = (c.colors?.length >= 3 ? c.colors : ['#ffffff', '#c9b6ff', '#6a4bd8']);
    if (!quiet) this._dim(0.4, 1.8, 0.7);
    const frame = this._dieFrame(pos), poly = frame.poly, R = poly.R * frame.scale;
    const gather = quiet ? 0.28 : 0.4, life = quiet ? 1.1 : 1.6;

    // --- the cages: nested shells of the die's shape (edges of light, faces a faint fresnel film)
    const glowMat = (alpha) => {
      const m = logDepthShader({
        uniforms: { uC: { value: new THREE.Color(lav) }, uW: { value: new THREE.Color(white) }, uA: { value: 0 }, uHot: { value: 0 } },
        vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: `uniform vec3 uC; uniform vec3 uW; uniform float uA; uniform float uHot; varying vec3 vN; varying vec3 vV;
          void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), ${alpha ? '3.0' : '0.6'});
            gl_FragColor = vec4(mix(uC, uW, uHot) * (${alpha ? '0.6 + 0.8 * f' : '1.0 + 0.6 * f'}), uA * ${alpha ? 'f' : '1.0'}); }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      });
      return lightBlend(m);
    };
    const faceGeo = new THREE.BufferGeometry();
    {
      // convex faces of the polyhedron, fanned from each face's centre
      const pos3 = [];
      poly.planes.forEach((pl) => {
        const vs = poly.verts.filter((v) => Math.abs(pl.n.dot(v) - pl.d) < 1e-3);
        if (vs.length < 3) return;
        const ctr = vs.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(vs.length);
        const ax = vs[0].clone().sub(ctr).normalize(), ay = pl.n.clone().cross(ax);
        vs.sort((p, q) => Math.atan2(p.clone().sub(ctr).dot(ay), p.clone().sub(ctr).dot(ax)) - Math.atan2(q.clone().sub(ctr).dot(ay), q.clone().sub(ctr).dot(ax)));
        for (let i = 0; i < vs.length; i++) { const a = vs[i], b = vs[(i + 1) % vs.length]; pos3.push(ctr.x, ctr.y, ctr.z, a.x, a.y, a.z, b.x, b.y, b.z); }
      });
      faceGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos3, 3));
      faceGeo.computeVertexNormals();
    }
    const cageGeo = this._edgeCage(poly, poly.R * 0.008);
    const shells = [0, 1].map((i) => {
      const g = new THREE.Group();
      const edges = new THREE.Mesh(cageGeo, glowMat(false));
      const film = new THREE.Mesh(faceGeo, glowMat(true));
      edges.renderOrder = 19; film.renderOrder = 18;
      g.add(film, edges);
      g.position.copy(pos); g.quaternion.copy(frame.quaternion);
      // each shell tumbles off on its own axis once released
      g.userData.axis = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize();
      g.userData.spin = rand(0.5, 1.2) * (i % 2 ? -1 : 1);
      this.scene.add(g);
      return g;
    });
    const q0 = frame.quaternion.clone(), tq = new THREE.Quaternion();
    this.task(0, life, (p) => {
      const t = p * life;
      shells.forEach((g, i) => {
        const [edges, film] = [g.children[1], g.children[0]];
        let s, a, hot;
        if (t < gather) {
          // closing in: from wide and faint to hugging the die, brightening
          const u = ease.in(t / gather);
          s = frame.scale * (1 + (0.5 + 0.35 * i) * (1 - u));
          a = u * (0.35 + 0.35 * u); hot = u * u * 0.6;
          g.quaternion.copy(q0).multiply(tq.setFromAxisAngle(g.userData.axis, (1 - u) * 0.8 * g.userData.spin));
        } else {
          // released: nested shells thrown out at different speeds, tumbling apart and thinning to nothing
          const u = (t - gather) / (life - gather);
          const out = ease.out(Math.min(1, u * (1.4 - 0.25 * i)));
          s = frame.scale * (1.02 + (1.1 + 0.7 * i) * out * k);
          a = 0.7 * Math.pow(1 - u, 2.2 + 0.6 * i); hot = Math.max(0, 0.6 - u * 3);
          g.quaternion.copy(q0).multiply(tq.setFromAxisAngle(g.userData.axis, u * u * 1.2 * g.userData.spin));
        }
        g.scale.setScalar(s);
        edges.material.uniforms.uA.value = a * (i === 0 ? 1 : 0.7);
        edges.material.uniforms.uHot.value = hot;
        film.material.uniforms.uA.value = a * 0.25 * (i === 0 ? 1 : 0.4);
        film.material.uniforms.uHot.value = hot;
      });
    }, () => { shells.forEach((g) => { g.children.forEach((m) => m.material.dispose()); this.scene.remove(g); }); cageGeo.dispose(); faceGeo.dispose(); });

    // --- the release
    this.at(gather, () => {
      this.shake((quiet ? 0.18 : 0.45) * k, 0.25);

      // the outer shell shatters: faceted shards of hard light flung out, tumbling, falling to the table
      const n = Math.round((quiet ? 26 : 54) * k);
      const shardGeo = new THREE.TetrahedronGeometry(1, 0); shardGeo.scale(1, 0.22, 0.55);
      const shardMat = logDepthShader({
        uniforms: { uC: { value: new THREE.Color(lav) }, uW: { value: new THREE.Color(white) }, uD: { value: new THREE.Color(deep) }, uA: { value: 1 } },
        vertexShader: `varying vec3 vW; void main(){
          #ifdef USE_INSTANCING
            vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
          #else
            vec4 w = modelMatrix * vec4(position, 1.0);
          #endif
          vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: `uniform vec3 uC; uniform vec3 uW; uniform vec3 uD; uniform float uA; varying vec3 vW;
          void main(){
            vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
            vec3 v = normalize(cameraPosition - vW);
            float facing = abs(dot(n, v));
            float glint = pow(abs(dot(n, normalize(vec3(0.4, 1.0, 0.3)))), 24.0);   // each facet catches the light
            vec3 col = mix(uC, uD, facing * 0.6) + uW * (glint * 1.5 + pow(1.0 - facing, 3.0) * 0.8);
            gl_FragColor = vec4(col, uA * (0.45 + 0.55 * (1.0 - facing)));
          }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      });
      lightBlend(shardMat);
      const shards = new THREE.InstancedMesh(shardGeo, shardMat, n);
      shards.renderOrder = 19; shards.frustumCulled = false;
      this.scene.add(shards);
      const S = Array.from({ length: n }, () => {
        // born on the die's skin, thrown outward and up
        const d = new THREE.Vector3(rand(-1, 1), rand(-0.1, 1), rand(-1, 1)).normalize();
        return {
          p: pos.clone().addScaledVector(d, R * 1.05), v: d.multiplyScalar(rand(2.5, 5.5) * k).add(new THREE.Vector3(0, rand(0.5, 2), 0)),
          q: new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6))),
          w: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), ws: rand(6, 16),
          s: rand(0.07, 0.16) * R,
        };
      });
      const floor = pos.y - R * 0.8, m4 = new THREE.Matrix4(), dq = new THREE.Quaternion(), one = new THREE.Vector3();
      let prev = 0;
      const sdur = quiet ? 0.75 : 1.1;
      this.task(0, sdur, (p) => {
        const t = p * sdur, dt = Math.max(0, t - prev); prev = t;
        S.forEach((sh, i) => {
          sh.v.y -= 9 * dt; sh.v.multiplyScalar(1 - 1.6 * dt);
          sh.p.addScaledVector(sh.v, dt);
          if (sh.p.y < floor) { sh.p.y = floor; sh.v.y *= -0.3; sh.v.x *= 0.6; sh.v.z *= 0.6; sh.ws *= 0.6; }
          sh.q.multiply(dq.setFromAxisAngle(sh.w, sh.ws * dt));
          const sc = sh.s * (p < 0.08 ? p / 0.08 : 1);
          shards.setMatrixAt(i, m4.compose(sh.p, sh.q, one.set(sc, sc, sc)));
        });
        shards.instanceMatrix.needsUpdate = true;
        shardMat.uniforms.uA.value = Math.pow(1 - p, 1.3);
      }, () => { this.remove(shards); });
    });
  }

  /**
   * PSYCHIC: the mind lashes out. The die's whole mind fires at once (its sculpt surges), and neural dendrites reach
   * out of it into the air, branching as they grow, a thought racing out along each to its tip; a second, paler thought
   * follows, then they let go, their tips scattering into motes. Nothing touches the table.
   */
  _psychicPulse(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [pearl, rose, deep] = (c.colors?.length >= 3 ? c.colors : ['#fff2fa', '#ff7cc4', '#b02a86']);
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale;
    const life = quiet ? 1.15 : 1.8, grow = quiet ? 0.38 : 0.55;
    if (!quiet) this._dim(0.4, life + 0.2, 0.7);
    // the die's own mind surges (matter-psyche reads this clock time)
    const now = performance.now() / 1000;
    this.die?.traverse?.((o) => { if (o.userData?.psycheSurge) o.userData.psycheSurge.value = now; });
    if (!quiet) this.flash(pos, rose, 40 * k, 0.35);
    this.shake((quiet ? 0.06 : 0.18) * k, 0.3);

    const mat = () => lightBlend(logDepthShader({
      uniforms: { uGrow: { value: 0 }, uPulse: { value: -1 }, uFade: { value: 1 }, uC: { value: new THREE.Color(rose) }, uW: { value: new THREE.Color(pearl) }, uD: { value: new THREE.Color(deep) } },
      vertexShader: 'varying float vL; varying vec3 vN; varying vec3 vV; void main(){ vL = uv.x; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform float uGrow; uniform float uPulse; uniform float uFade; uniform vec3 uC; uniform vec3 uW; uniform vec3 uD; varying float vL; varying vec3 vN; varying vec3 vV;
        void main(){
          float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);           // a soft line: bright on its axis
          float grown = 1.0 - smoothstep(uGrow - 0.03, uGrow, vL);
          float head = exp(-pow((vL - uGrow) * 16.0, 2.0)) * step(uGrow, 1.02);
          float pulse = exp(-pow((vL - uPulse) * 12.0, 2.0));
          float taper = 1.0 - 0.75 * vL;
          float a = (grown * (0.55 + 0.9 * pulse) * taper + head * 1.3) * f * uFade;
          vec3 col = mix(mix(uD, uC, 0.6 + 0.4 * taper), uW, clamp(head + pulse * 0.8, 0.0, 1.0));
          gl_FragColor = vec4(col * 1.7, clamp(a, 0.0, 1.0));
        }`,
      transparent: true, depthWrite: false,
    }));
    // a dendrite: a curving path that wanders as it grows (no zig-zag: nerves, not lightning)
    const path = (from, dir, len, n) => {
      const pts = [from.clone()], d = dir.clone().normalize(), p = from.clone(), turn = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        turn.set(rand(-1, 1), rand(-0.6, 1), rand(-1, 1)).multiplyScalar(0.45);
        d.add(turn).normalize();
        if (d.y < 0.05) d.y = 0.05;                              // never down into the table
        p.addScaledVector(d, len / n); pts.push(p.clone());
      }
      return pts;
    };
    const group = new THREE.Group(); group.renderOrder = 19; this.scene.add(group);
    const branches = [];
    const add = (pts, radius, delay, span) => {
      const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 5, radius, 5, false), mat());
      m.frustumCulled = false; m.renderOrder = 19; group.add(m);
      branches.push({ m, delay, span, tip: pts[pts.length - 1] });
    };
    const n = Math.round((quiet ? 11 : 16) * k + 1);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
      const dir = new THREE.Vector3(Math.cos(a), rand(0.3, 1.1), Math.sin(a)).normalize();
      const from = pos.clone().addScaledVector(dir, R * 0.85);
      const len = R * rand(1.3, 2.3) * (quiet ? 1 : 1.35) * k;
      const pts = path(from, dir, len, 8);
      const d0 = rand(0, 0.08);
      add(pts, R * 0.032, d0, grow);
      // one or two side branches, sprouting as the main one's head passes
      for (let b = 0; b < 2; b++) {
        const j = 2 + Math.floor(rand(0, 4)), at = pts[j];
        const bd = pts[j + 1].clone().sub(at).normalize().add(new THREE.Vector3(rand(-1, 1), rand(0, 0.6), rand(-1, 1)).multiplyScalar(0.9));
        add(path(at, bd, len * rand(0.3, 0.5), 5), R * 0.022, d0 + grow * (j / 8) * 0.8, grow * 0.6);
      }
    }
    const tipsDone = new Set();
    this.task(0, life, (p) => {
      const t = p * life;
      branches.forEach((b, i) => {
        const u = THREE.MathUtils.clamp((t - b.delay) / b.span, 0, 1);
        const U = b.m.material.uniforms;
        U.uGrow.value = ease.out(u) * 1.04;
        // a second, paler thought follows the first out
        const pu = (t - b.delay - b.span * 0.7) / (b.span * 0.9);
        U.uPulse.value = pu > 0 && pu < 1.2 ? pu : -1;
        U.uFade.value = 1 - THREE.MathUtils.smoothstep(t, life * 0.55, life);
        if (u >= 1 && !tipsDone.has(i)) {
          tipsDone.add(i);
          for (let j = 0; j < 3; j++) this.particles.glow.spawn({ x: b.tip.x, y: b.tip.y, z: b.tip.z, vx: rand(-0.5, 0.5), vy: rand(0.1, 0.7), vz: rand(-0.5, 0.5), color: new THREE.Color(Math.random() < 0.5 ? pearl : rose), size: rand(0.05, 0.1) * R, life: rand(0.5, 0.9), gravity: -0.2, drag: 1.2, twinkle: 0.6 });
        }
      });
    }, () => { group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); this.scene.remove(group); });
  }

  /**
   * RADIANT: the die's own light flares. On a panel die (sculpt kind `panels`) the core flares: the seams blaze and
   * widen, light floods through the panels, the frames part a touch and settle, sparks
   * spill out of the seams. No screen flash (a sprite that big greys the whole table): motes drifting up: no rings, nothing on the table (it plays on every max damage die, so it stays graceful).
   */
  _radiantFlare(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [white, gold] = (c.colors?.length >= 2 ? c.colors : ['#fffbe8', '#ffd77e']);
    if (!quiet) this._dim(0.3, 2.2, 0.7);
    // the die's own light (panels builder): flare it
    this.die?.traverse?.((o) => { if (typeof o.userData?.flare === 'function') o.userData.flare(k * (quiet ? 1.3 : 1.6)); });
    // a burst of light from the die (soft even when quiet); a full crit adds a stronger one and a nudge
    if (!quiet) this.shake(0.15, 0.3);
    // motes of light drifting up from it
    for (let e = 0; e < (quiet ? 2 : 4); e++) this.at(0.1 + e * 0.25, () => this.particles.play('motes', pos, { colors: [gold, white], count: Math.round((quiet ? 14 : 30) * k), speed: 1.1, life: 1.8, size: 0.06 }));
  }
}
export { buildFist, buildWarhammer };

/** Shared helpers for the per-set effect files (fx-*.js). */
export const fxKit = { THREE, rand, ease, clamp01, logDepthShader, glowMat, polyTube, jagged, screenUp, buildWarhammer, buildRapier, buildFist, mergeGeometries, lightBlend, ghostMaterial, setGroupOpacity, addDepthPrepass, artTexture, tintedTexture, waxSealTexture, sunTexture, streakTexture, FX_NOISE };
// per-set crit / fumble set pieces
Object.assign(SetPieces.prototype, fxElandar, fxYashid, fxMarxim, fxLegoless, fxDunamancy, fxFireworkglass);
