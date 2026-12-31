// Dice made OF an element, not dressed with one: acid you could dip a finger in, glacial ice, dead bone.
// Each builder takes the die's polyhedron and returns a group of pieces that live on and inside the die:
//   - an interior volume (opaque, so a transmissive body refracts it: the die reads as a block of that matter),
//   - a surface skin (drips, rime, rot) that knows where the die's edges and corners are,
//   - real geometry and particles (bubbles, ice crystals, ash) that move in the world's frame (gravity is real).
// Same rules as sculpt.js: sizes are relative to the die, and everything runs inside Dice So Nice too.
// Each kind lives in its own module (matter-<kind>.js, so a page can leave out the ones it doesn't use); this file
// holds the shared machinery they build from and the MATTER registry.
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';
import { shaderMaterial, NOISE, NOISE_ALU, clock, puffTexture } from './sculpt.js';
import { acid } from './matter-acid.js';
import { frost } from './matter-frost.js';
import { necrotic } from './matter-necrotic.js';
import { fire } from './matter-fire.js';
import { arc } from './matter-arc.js';
import { stormcloud } from './matter-stormcloud.js';
import { force } from './matter-force.js';
import { psyche } from './matter-psyche.js';
import { panels } from './matter-panels.js';
import { gale } from './matter-elandar.js';
import { codex } from './matter-yashid.js';
import { oath } from './matter-marxim.js';
import { nightveil } from './matter-legoless.js';
import { dunamancy } from './matter-dunamancy.js';
import { fireworkglass } from './matter-fireworkglass.js';
import { firebrand } from './matter-firebrand.js';
import { deathward } from './matter-deathward.js';
import { gravitywell } from './matter-gravitywell.js';
import { hades } from './matter-hades.js';

// ---------- shared ----------

const MAXP = 20, MAXV = 20;

/** Uniforms that describe the die's shape (planes and corners), for edge- and corner-aware shaders. */
function shapeUniforms(poly) {
  const pl = Array.from({ length: MAXP }, (_, i) => (poly.planes[i] ? new THREE.Vector4(poly.planes[i].n.x, poly.planes[i].n.y, poly.planes[i].n.z, poly.planes[i].d) : new THREE.Vector4(0, 0, 0, 1e3)));
  const vt = Array.from({ length: MAXV }, (_, i) => (poly.verts[i] ? poly.verts[i].clone() : new THREE.Vector3(1e3, 1e3, 1e3)));
  return {
    uPl: { value: pl }, uNP: { value: Math.min(MAXP, poly.planes.length) },
    uVt: { value: vt }, uNV: { value: Math.min(MAXV, poly.verts.length) },
    uR: { value: poly.R }, uTime: { value: 0 }, uDown: { value: new THREE.Vector3(0, -1, 0) }, uCam: { value: new THREE.Vector3() },
    uWRot: { value: new THREE.Matrix3() },   // die-local -> world rotation: smoke and flame noise lives in the world, not on the die
  };
}

const SHAPE = `uniform vec4 uPl[${MAXP}]; uniform int uNP; uniform vec3 uVt[${MAXV}]; uniform int uNV; uniform float uR; uniform mat3 uWRot;
  // which face a surface point lies on
  int faceOf(vec3 p){ int fi = 0; float best = -1e9;
    for (int i = 0; i < ${MAXP}; i++) { if (i >= uNP) break; float s = dot(uPl[i].xyz, p) - uPl[i].w; if (s > best) { best = s; fi = i; } }
    return fi; }
  // distance (in die radii) from a surface point to the nearest edge of its face
  float edgeDist(vec3 p, int fi){ vec3 ni = uPl[fi].xyz; float m = 1e9;
    for (int j = 0; j < ${MAXP}; j++) { if (j >= uNP) break; if (j == fi) continue;
      vec3 nj = uPl[j].xyz; float c = dot(ni, nj); float d = (uPl[j].w - dot(nj, p)) / sqrt(max(1e-3, 1.0 - c * c)); m = min(m, d); }
    return max(m, 0.0) / uR; }
  float cornerDist(vec3 p){ float m = 1e9;
    for (int i = 0; i < ${MAXV}; i++) { if (i >= uNV) break; m = min(m, length(p - uVt[i])); }
    return m / uR; }`;

const HASH = `vec3 h3(vec3 p){ return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
  float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`;

/** Keep the time, the camera and the world's down direction (seen from inside the die) up to date. */
function track(mesh, mats) {
  const inv = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion(), rm = new THREE.Matrix4();
  mesh.onBeforeRender = (r, sc, camera) => {
    inv.copy(mesh.matrixWorld).invert();
    mesh.getWorldQuaternion(q); rm.makeRotationFromQuaternion(q);
    const t = clock();
    for (const m of mats) {
      const u = m.uniforms;
      u.uTime.value = t;
      u.uWRot?.value.setFromMatrix4(rm);
      u.uDown.value.set(0, -1, 0).transformDirection(inv);
      u.uCam.value.copy(v.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inv));
    }
  };
}

/** Is a die-local point inside the polyhedron, `margin` (units) from every face? */
const inside = (poly, p, margin = 0) => poly.planes.every((q) => q.n.dot(p) < q.d - margin);

/** Has the die been still for a while? Effects that pool on the table only grow while it rests (0..1). */
function restMeter(obj, rate = 0.6) {
  const last = new THREE.Vector3(), now = new THREE.Vector3();
  let level = 0, prev = clock(), seen = false;
  return () => {
    const t = clock(), dt = Math.min(0.1, t - prev); prev = t;
    obj.getWorldPosition(now);
    const scale = obj.matrixWorld.getMaxScaleOnAxis() || 1;
    const moving = seen && now.distanceTo(last) / scale > dt * 0.4;
    last.copy(now); seen = true;
    level = moving ? Math.max(0, level - dt * 3) : Math.min(1, level + dt * rate);
    return level;
  };
}

/** A group whose children live in a level frame (y = world up) centred on the die. Call .level() each frame. */
function levelFrame(parent) {
  const lv = new THREE.Group(), wq = new THREE.Quaternion();
  lv.level = () => { parent.getWorldQuaternion(wq); lv.quaternion.copy(wq.invert()); };
  parent.add(lv);
  return lv;
}

/** Lowest point of the die along the world's down (die-local down vector), in units from the centre. */
const floorDepth = (poly, down) => Math.max(...poly.verts.map((v) => v.dot(down)));

/** An interior volume: drawn on the die's far inside faces, marching back toward the eye. Opaque, so a
 * transmissive body refracts it and the die reads as a solid block of whatever sampleK() describes. */
function volume(poly, geometry, sample, cols, o, steps = 10, { transmissionScale = 0.5, smoothNoise = false } = {}) {
  const size = o.inner ?? 0.97;
  const u = { ...shapeUniforms(poly), uIntensity: { value: o.intensity ?? 1 }, uOn: { value: 1 } };
  cols.forEach((c, i) => (u['uC' + i] = { value: new THREE.Color(c) }));
  const mat = shaderMaterial({
    uniforms: u,
    vertexShader: 'varying vec3 vObj; void main(){ vObj = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; uniform vec3 uCam; uniform vec3 uDown; uniform float uIntensity;
      uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3; varying vec3 vObj;
      ${smoothNoise ? NOISE_ALU : NOISE} ${HASH} ${SHAPE}
      float ridge(vec3 p){ return 1.0 - abs(fn(p) * 2.0 - 1.0); }
      ${sample}
      uniform float uOn;
      void main(){
        if (uOn < 0.5) discard;
        vec3 p0 = vObj * ${size.toFixed(4)};
        vec3 dir = normalize(uCam - p0);
        vec3 acc = vec3(0.0); float n = 0.0;
        for (int i = 0; i < ${steps}; i++) {
          vec3 p = p0 + dir * uR * 1.9 * (float(i) + 0.5) / ${steps}.0;
          if (length(p) > uR * 1.02) break;
          acc += sampleK(p / uR, p); n += 1.0;
        }
        acc /= max(n, 1.0);
        gl_FragColor = vec4(clamp(acc * uIntensity, 0.0, 6.0), 1.0);
      }`,
    side: THREE.BackSide,
  });
  const m = new THREE.Mesh(geometry, mat);
  m.name = 'volume';
  m.scale.setScalar(size);
  m.frustumCulled = false;
  track(m, [mat]);
  // Inside a glass (transmissive) die, the volume is only ever seen refracted: through three's transmission buffer.
  // Its copy in the main pass is fully covered by the glass, so skip it there (it's a raymarch: half the cost), and
  // render the transmission buffer at half resolution unless asked otherwise (soft insides only: it blurs fine
  // detail; three's default is full resolution with 4x MSAA, twice a frame when Dice So Nice's glow is on).
  let glassy = null;
  const tick = m.onBeforeRender;
  m.onBeforeRender = (renderer, scene, camera, geo, material, group) => {
    tick(renderer, scene, camera, geo, material, group);
    if (glassy === null) {
      let p = m.parent; glassy = false;
      while (p && !glassy) { glassy = [p.material].flat().some((x) => x?.transmission > 0); p = p.parent; }
    }
    if (!glassy) return;
    const rt = renderer.getRenderTarget();
    u.uOn.value = rt?.texture?.generateMipmaps ? 1 : 0;   // three's transmission target is the mipmapped one
    renderer.transmissionResolutionScale = transmissionScale;   // 1 for fine detail (lightning's filaments)
  };
  return m;
}

/** A skin just over the die's faces (transparent), with the die's shape at hand. */
function skin(poly, geometry, frag, extra = {}, { scale = 1.004, blend = 'normal', order = 11, both = false } = {}) {
  const u = { ...shapeUniforms(poly), ...extra };
  const mat = shaderMaterial({
    uniforms: u,
    vertexShader: `varying vec3 vP; varying vec3 vWN; varying vec3 vWV;
      void main(){ vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vWN = normalize(mat3(modelMatrix) * normal); vWV = normalize(cameraPosition - w.xyz);
        gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uTime; uniform vec3 uDown; uniform vec3 uCam; varying vec3 vP; varying vec3 vWN; varying vec3 vWV;
      ${NOISE} ${HASH} ${SHAPE}
      float ridge(vec3 p){ return 1.0 - abs(fn(p) * 2.0 - 1.0); }
      ${frag}`,
    transparent: true, depthWrite: false, side: both ? THREE.DoubleSide : THREE.FrontSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  if (blend === 'light') lightBlend(mat);
  const m = new THREE.Mesh(geometry, mat);
  m.name = 'skin';
  m.scale.setScalar(scale);
  m.renderOrder = order; m.frustumCulled = false;
  track(m, [mat]);
  return m;
}

/** Soft sprites (smoke, mist, vapour) as one Points cloud in a level frame. update(i, p) fills each one. */
function cloud(n, { tex = puffTexture(), additive = false, order = 14, size = 1 } = {}) {
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 4), sz = new Float32Array(n), rot = new Float32Array(n);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aSize', new THREE.BufferAttribute(sz, 1).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('aRot', new THREE.BufferAttribute(rot, 1).setUsage(THREE.DynamicDrawUsage));
  const mat = shaderMaterial({
    uniforms: { uMap: { value: tex }, uScale: { value: 1 } },
    vertexShader: `attribute vec4 aCol; attribute float aSize; attribute float aRot; uniform float uScale; varying vec4 vCol; varying float vRot;
      void main(){ vCol = aCol; vRot = aRot; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uScale / max(0.001, -mv.z); }`,
    fragmentShader: `uniform sampler2D uMap; varying vec4 vCol; varying float vRot;
      void main(){ vec2 c = gl_PointCoord - 0.5; float s = sin(vRot), k = cos(vRot); c = mat2(k, -s, s, k) * c;
        vec4 t = texture2D(uMap, c + 0.5); float a = t.a * vCol.a; if (a < 0.003) discard;
        gl_FragColor = vec4(vCol.rgb${additive ? '' : ' * t.rgb'}, a); }`,
    transparent: true, depthWrite: false,
  });
  if (additive) lightBlend(mat);
  const pts = new THREE.Points(g, mat);
  pts.name = 'particles';
  pts.frustumCulled = false; pts.renderOrder = order;
  pts.fill = (i, x, y, z, r, gg, b, a, s, ro = 0) => { pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z; col[i * 4] = r; col[i * 4 + 1] = gg; col[i * 4 + 2] = b; col[i * 4 + 3] = a; sz[i] = s; rot[i] = ro; };
  pts.flush = (renderer, camera) => {
    for (const k of ['position', 'aCol', 'aSize', 'aRot']) g.attributes[k].needsUpdate = true;
    // gl_PointSize is in pixels: size (units) * focal length (px) / depth, whatever the zoom and resolution
    const h = renderer?.getDrawingBufferSize ? renderer.getDrawingBufferSize(new THREE.Vector2()).y : 800;
    mat.uniforms.uScale.value = size * pts.matrixWorld.getMaxScaleOnAxis() * h * 0.5 * (camera?.projectionMatrix?.elements[5] || 2.4);
  };
  return pts;
}

/** A soft, wispy texture for vapour (stretched noise rather than round puffs). */
let wispTex = null;
function wispTexture() {
  if (wispTex) return wispTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2, r = 18 + 22 * Math.random();
    const cx = 64 + Math.cos(a) * r * 0.5 + (Math.random() - 0.5) * 20, cy = 64 + Math.sin(a) * r * 0.35 + (Math.random() - 0.5) * 20, rr = 8 + Math.random() * 20;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, rr);
    g.addColorStop(0, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  }
  const g = x.createRadialGradient(64, 64, 20, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)');
  x.globalCompositeOperation = 'destination-out'; x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return (wispTex = new THREE.CanvasTexture(c));
}

/** A ragged flake of ash. */
let flakeTex = null;
function flakeTexture() {
  if (flakeTex) return flakeTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.beginPath();
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2, r = 14 + Math.random() * 14; x[i ? 'lineTo' : 'moveTo'](32 + Math.cos(a) * r, 32 + Math.sin(a) * r * 0.7); }
  x.closePath(); x.fill();
  return (flakeTex = new THREE.CanvasTexture(c));
}

const rnd = (a, b) => a + Math.random() * (b - a);



/**
 * The die's shape with soft, rounded edges, finely and evenly tessellated (so a vertex shader can make it wobble and
 * drip). Every direction from the centre is pushed out to where a smooth max of the face planes crosses zero, offset
 * so the shell clears the die's own corners.
 */
const blobCache = new Map();
function blobGeometry(poly, round = 0.05, detail = 26) {
  const key = poly.planes.map((q) => q.n.x.toFixed(3) + q.n.y.toFixed(3) + q.d.toFixed(3)).join() + round + detail;
  if (blobCache.has(key)) return blobCache.get(key);
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const p = geo.attributes.position, d = new THREE.Vector3();
  const s = 1 / (round * poly.R);
  const maxDeg = Math.max(...poly.verts.map((v) => poly.planes.filter((q) => Math.abs(q.n.dot(v) - q.d) < 1e-3).length));
  const lift = Math.log(Math.max(3, maxDeg)) / s * 0.85 + 0.012 * poly.R;
  const N = poly.planes.map((q) => q.n), D = poly.planes.map((q) => q.d + lift);
  const np = N.length, nx = new Float64Array(np), ny = new Float64Array(np), nz = new Float64Array(np), dd = new Float64Array(np), c = new Float64Array(np);
  N.forEach((n, j) => { nx[j] = n.x; ny[j] = n.y; nz[j] = n.z; dd[j] = D[j]; });
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).normalize();
    for (let j = 0; j < np; j++) c[j] = nx[j] * d.x + ny[j] * d.y + nz[j] * d.z;
    // smooth max of the planes along this ray; only planes facing this way matter
    const f = (t) => { let m = -Infinity; for (let j = 0; j < np; j++) m = Math.max(m, s * (t * c[j] - dd[j])); let sum = 0; for (let j = 0; j < np; j++) sum += Math.exp(s * (t * c[j] - dd[j]) - m); return m + Math.log(sum); };
    let lo = 0, hi = poly.R * 1.6;
    for (let it = 0; it < 18; it++) { const mid = (lo + hi) / 2; if (f(mid) > 0) hi = mid; else lo = mid; }
    p.setXYZ(i, d.x * lo, d.y * lo, d.z * lo);
  }
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  blobCache.set(key, geo);
  return geo;
}

/** Make a mesh glow in Dice So Nice's bloom pass. */
const bloom = (m) => { m.layers.enableAll(); return m; };

/**
 * A glow around the die, without Dice So Nice's glow pass (which costs a 60 fps frame's whole budget on a retina
 * screen with glass dice): a sphere whose brightness depends on how close each view ray passes to the die's centre,
 * so it falls off smoothly outside the silhouette, with a faint haze over the die itself. One cheap fragment per pixel.
 * flicker(t) -> 0..1 can modulate it (lightning).
 */
function halo(poly, color, { reach = 0.45, inner = 0.25, intensity = 0.6, radius = 1, flicker = null, order = 16 } = {}) {
  const mat = shaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uC: { value: new THREE.Vector3() }, uRw: { value: 1 }, uI: { value: intensity }, uReach: { value: reach }, uInner: { value: inner } },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uColor; uniform vec3 uC; uniform float uRw; uniform float uI; uniform float uReach; uniform float uInner; varying vec3 vW;
      void main(){
        vec3 rd = normalize(vW - cameraPosition), oc = uC - cameraPosition;
        float dc = length(oc - rd * dot(oc, rd)) / uRw;                  // how close the ray passes to the centre (radii)
        float x = max(dc - 0.8, 0.0) / uReach;
        float out_ = exp(-x * 2.2) * (1.0 - smoothstep(1.2, 2.0, x));        // fades to exactly nothing before the sphere's edge
        float g = out_ * mix(uInner, 1.0, smoothstep(0.45, 0.85, dc));
        gl_FragColor = vec4(uColor * g * uI, g * uI);
      }`,
    transparent: true, depthWrite: false,
  });
  lightBlend(mat);
  const R = poly.R * radius;
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(R * (1 + reach * 2.1), 3), mat);
  m.name = 'halo'; m.renderOrder = order; m.frustumCulled = false;
  const c = new THREE.Vector3(), sc = new THREE.Vector3();
  m.onBeforeRender = () => {
    m.getWorldPosition(c); m.getWorldScale(sc);
    mat.uniforms.uC.value.copy(c); mat.uniforms.uRw.value = R * sc.x;
    if (flicker) mat.uniforms.uI.value = intensity * flicker(clock());
  };
  return m;
}

/** Bright line glow for tubes (bolts): bright along the axis, fading to nothing at the tube's sides. */
function softTubeMaterial(color, opacity) {
  return lightBlend(shaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uA: { value: opacity } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform vec3 uColor; uniform float uA; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.5); gl_FragColor = vec4(uColor * f * uA, f * uA); }',
    transparent: true, depthWrite: false,
  }));
}

/** A world-up shell around the die (the rounded blob), with its own shaders; uniforms include the shape + time. */
function shell(poly, o, vert, frag, extra = {}, { round = 0.06, scale = 1, additive = true, order = 13 } = {}) {
  const geo = blobGeometry(poly, round);
  const mat = shaderMaterial({
    uniforms: { ...shapeUniforms(poly), ...extra },
    vertexShader: vert, fragmentShader: frag,
    transparent: true, depthWrite: false,
  });
  mat.extensions = { derivatives: true };
  if (additive) lightBlend(mat);
  const m = new THREE.Mesh(geo, mat);
  m.name = 'shell';
  m.scale.setScalar(scale); m.renderOrder = order; m.frustumCulled = false;
  track(m, [mat]);
  return m;
}


export const MATTER = { acid, frost, necrotic, fire, arc, stormcloud, force, psyche, panels, gale, codex, oath, nightveil, dunamancy, fireworkglass, firebrand, deathward, gravitywell, hades };
// the building blocks, for builders that live in their own modules
export { MAXP, shapeUniforms, SHAPE, HASH, track, restMeter, levelFrame, inside, floorDepth, volume, skin, cloud, wispTexture, flakeTexture, blobGeometry, shell, softTubeMaterial, bloom, halo, rnd };
