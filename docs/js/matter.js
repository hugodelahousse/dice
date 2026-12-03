// Dice made OF an element, not dressed with one: acid you could dip a finger in, glacial ice, dead bone.
// Each builder takes the die's polyhedron and returns a group of pieces that live on and inside the die:
//   - an interior volume (opaque, so a transmissive body refracts it: the die reads as a block of that matter),
//   - a surface skin (drips, rime, rot) that knows where the die's edges and corners are,
//   - real geometry and particles (bubbles, ice crystals, ash) that move in the world's frame (gravity is real).
// Same rules as sculpt.js: sizes are relative to the die, and everything runs inside Dice So Nice too.
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';
import { shaderMaterial, NOISE, NOISE_ALU, clock, puffTexture, glowTexture } from './sculpt.js';
import { psyche } from './matter-psyche.js';
import { panels } from './matter-panels.js';
import { gale } from './matter-elandar.js';
import { codex } from './matter-yashid.js';
import { oath } from './matter-marxim.js';
import { nightveil } from './matter-legoless.js';
import { dunamancy } from './matter-dunamancy.js';
import { fireworkglass } from './matter-fireworkglass.js';
import { firebrand } from './matter-firebrand.js';
import { aja } from './matter-aja.js';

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

/**
 * Liquid skin: the rounded shell, wobbling, with drips that run down it (real relief, so they catch the light) and
 * blisters that swell and pop. Mostly clear where it faces you, so the numerals read through it; glossy at the rim.
 */
const LIQUID_VERT = () => `uniform float uTime; uniform vec3 uDown; uniform float uR; uniform float uDrips; uniform float uWob;
  varying vec3 vP; varying vec3 vW; varying float vDrip; varying float vBead;
  ${NOISE}
  vec3 h3(vec3 p){ return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
  // drips run along meridians around the gravity axis: on a convex blob that is downhill
  vec2 drips(vec3 p){
    vec3 g = normalize(uDown);
    vec3 t1 = normalize(cross(g, abs(g.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))); vec3 t2 = cross(g, t1);
    float y = dot(p, g) / uR;                                   // -1 top .. +1 bottom
    float ring = length(vec2(dot(p, t1), dot(p, t2))) / uR;
    float phi = atan(dot(p, t2), dot(p, t1));
    float lanes = 14.0;
    float x = phi / 6.2832 * lanes;
    float lane = floor(x + 0.5); float fx = (x - lane) * 6.2832 / lanes * max(ring, 0.15); // across, in radii
    vec3 r = h3(vec3(lane, 3.0, 1.0));
    if (r.x > uDrips) return vec2(0.0);
    float period = 4.5 + 4.0 * r.y, ph = uTime / period + r.z * 9.0, cyc = floor(ph), u = fract(ph);
    vec3 r2 = h3(vec3(lane, cyc, 5.0));
    float top = -0.75 + 0.35 * r2.x, len = 0.45 + 0.9 * r2.y;
    float head = top + len * (1.0 - pow(1.0 - min(1.0, u * 1.25), 2.5));
    float off = fx - (r2.z - 0.5) * 0.12 + 0.015 * sin(y * 11.0 + lane);
    float w = 0.045 + 0.03 * r.y;
    float along = smoothstep(top - 0.05, top + 0.08, y) * (1.0 - smoothstep(head - 0.01, head + 0.01, y));
    float thin = w * (0.5 + 0.5 * smoothstep(top, head, y));
    float trail = (1.0 - smoothstep(0.0, thin, abs(off))) * along;
    float bead = 1.0 - smoothstep(0.0, w * 1.7, length(vec2(off, (y - head) * 1.6)));
    float fade = 1.0 - smoothstep(0.8, 1.0, u);
    return vec2(trail, bead) * fade;
  }
  void main(){
    vec3 p = position; vec3 n = normalize(normal);
    vec2 dr = drips(p);
    float wob = (fn(p / uR * 2.2 + vec3(0.0, uTime * 0.6, uTime * 0.3)) - 0.5) * uWob * uR;
    float h = wob + uR * (0.035 * sqrt(max(dr.x, 0.0)) + 0.07 * dr.y);
    p += n * h;
    // gravity sags the bottom a touch
    p += normalize(uDown) * uR * 0.025 * smoothstep(0.2, 1.0, dot(normalize(position), normalize(uDown)));
    vP = p; vDrip = dr.x; vBead = dr.y;
    vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const LIQUID_FRAG = () => `uniform float uTime; uniform vec3 uBody; uniform vec3 uHi; uniform vec3 uGlow; uniform vec3 uDeep; uniform float uR; uniform float uClear;
  varying vec3 vP; varying vec3 vW; varying float vDrip; varying float vBead;
  ${NOISE}
  vec3 h3(vec3 p){ return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
  void main(){
    vec3 N = normalize(cross(dFdx(vW), dFdy(vW)));
    vec3 V = normalize(cameraPosition - vW);
    if (dot(N, V) < 0.0) N = -N;
    float f = 1.0 - max(0.0, dot(N, V));
    float fres = pow(f, 2.5);
    vec3 Rf = reflect(-V, N);
    // fake studio reflections: two soft windows and a sky gradient, so the wet surface reads as wet
    float s1 = pow(max(0.0, dot(Rf, normalize(vec3(0.35, 0.9, 0.3)))), 90.0);
    float s2 = pow(max(0.0, dot(Rf, normalize(vec3(-0.6, 0.6, -0.2)))), 40.0) * 0.5;
    float sky = smoothstep(-0.2, 0.9, Rf.y) * 0.25;
    float liq = clamp(vDrip + vBead, 0.0, 1.0);
    // blisters swelling and popping
    vec3 q = vP / uR * 12.0; vec3 bi = floor(q); vec3 bf = fract(q) - 0.5; vec3 br = h3(bi);
    float bu = fract(uTime * (0.25 + 0.35 * br.x) + br.y);
    float ring = smoothstep(0.07, 0.0, abs(length(bf - (br - 0.5) * 0.3) - 0.08 - 0.3 * bu)) * step(0.8, br.z) * (1.0 - smoothstep(0.85, 1.0, bu));
    vec3 c = mix(uBody, uGlow * 1.25 + uHi * 0.1, liq) * (0.8 + 0.4 * fres);
    c += vec3(1.0, 1.0, 0.92) * (s1 * 2.2 + s2) + uHi * sky * 0.6 + uHi * ring * 0.8;
    float a = uClear + fres * 0.7 + liq * 0.75 + (s1 + s2) * 0.9 + ring * 0.6;
    gl_FragColor = vec4(c, clamp(a, 0.0, 0.97));
  }`;
function liquidShell(poly, o, cols) {
  const geo = blobGeometry(poly, o.round ?? 0.05);
  const mat = shaderMaterial({
    uniforms: { uTime: { value: 0 }, uDown: { value: new THREE.Vector3(0, -1, 0) }, uR: { value: poly.R }, uDrips: { value: o.drips ?? 0.55 }, uWob: { value: o.wobble ?? 0.02 },
      uBody: { value: new THREE.Color(cols[2]) }, uHi: { value: new THREE.Color(cols[0]) }, uGlow: { value: new THREE.Color(cols[1]) }, uDeep: { value: new THREE.Color(cols[3]) }, uClear: { value: o.clear ?? 0.04 }, uCam: { value: new THREE.Vector3() } },
    vertexShader: LIQUID_VERT(), fragmentShader: LIQUID_FRAG(),
    transparent: true, depthWrite: false,
  });
  mat.extensions = { derivatives: true };
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 12; m.frustumCulled = false;
  track(m, [mat]);
  return m;
}

// =====================================================================================================
// ACID: a die of caustic ooze. Thick luminous green liquid holding its shape by surface tension: bubbles rise
// through it, denser sludge churns slowly inside, drips run down its faces (downhill, whichever way it lies), the
// skin blisters and pops, and while it rests it leaks a hissing puddle onto the table.
// =====================================================================================================
const ACID_VOLUME = `vec3 sampleK(vec3 q, vec3 p){
    vec3 up = -normalize(uDown);
    vec3 w = q * 1.5;
    float t = uTime;
    // domain-warped sludge, drifting upward slowly
    vec3 warp = vec3(fbm(w * 1.2 + vec3(0.0, t * 0.05, 0.0)), fbm(w * 1.2 + vec3(5.2, 1.3, -t * 0.04)), fbm(w * 1.2 + vec3(-3.1, t * 0.03, 2.7)));
    float sl = fbm(w + warp * 1.4 - up * t * 0.09);
    float strands = pow(max(0.0, ridge(w * 1.7 + warp * 2.0 - up * t * 0.12)), 7.0);
    // suspended specks
    vec3 cp = q * 9.0 - up * t * 0.25; vec3 ci = floor(cp); vec3 cf = fract(cp) - 0.5 - (h3(ci) - 0.5) * 0.6;
    float speck = smoothstep(0.09, 0.0, length(cf)) * step(0.82, h3(ci + 3.0).x);
    float depth = 1.0 - smoothstep(0.0, 1.05, length(q));
    vec3 c = mix(uC3, uC2, smoothstep(0.25, 0.85, sl));
    c += uC1 * strands * 0.9 + uC0 * speck * 0.9;
    c += uC1 * pow(depth, 3.0) * 0.9;           // the ooze glows from its heart
    return c;
  }`;

function acid(poly, o, geometry) {
  const g = new THREE.Group();
  const cols = o.colors || ['#f6ffb0', '#b8ff2a', '#2c9a0a', '#031802'];
  const k = poly.R / 1.25;
  // 1) the ooze itself
  g.add(volume(poly, geometry, ACID_VOLUME, cols, o));

  // 2) bubbles rising through it (opaque, so the glass body refracts them)
  const nb = o.bubbles ?? 26;
  const bubMat = shaderMaterial({
    uniforms: { uRim: { value: new THREE.Color(cols[0]) }, uIn: { value: new THREE.Color(cols[2]) } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix * instanceMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix * instanceMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uRim; uniform vec3 uIn; varying vec3 vN; varying vec3 vV;
      void main(){ float f = abs(dot(normalize(vN), normalize(vV))); float rim = pow(1.0 - f, 2.2);
        float spec = pow(max(0.0, dot(normalize(vN), normalize(vec3(0.4, 0.8, 0.45)))), 40.0);
        gl_FragColor = vec4(uIn * 0.9 + uRim * rim * 1.3 + vec3(1.0) * spec * 1.2, 1.0); }`,
  });
  const bubbles = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), bubMat, nb);
  bubbles.frustumCulled = false;
  const B = [], up = new THREE.Vector3(), P = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
  const spawn = (b, anywhere) => {
    for (let tries = 0; tries < 40; tries++) {
      P.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(poly.R);
      if (!inside(poly, P, b.r + 0.06 * k)) continue;
      if (!anywhere && P.dot(up) > -poly.inr * 0.25) continue;
      b.p.copy(P); return;
    }
    b.p.set(0, 0, 0).addScaledVector(up, -poly.inr * 0.5);
  };
  for (let i = 0; i < nb; i++) {
    const b = { p: new THREE.Vector3(), r: (Math.random() < 0.2 ? rnd(0.06, 0.1) : rnd(0.02, 0.05)) * k, v: rnd(0.12, 0.35) * k, ph: rnd(0, 6.28) };
    B.push(b);
  }
  let last = null, started = false;
  const inv = new THREE.Matrix4();
  bubbles.onBeforeRender = () => {
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    inv.copy(bubbles.matrixWorld).invert();
    up.set(0, 1, 0).transformDirection(inv);
    if (!started) { B.forEach((b) => spawn(b, true)); started = true; }
    B.forEach((b, i) => {
      const sp = b.v * (0.6 + b.r / (0.05 * k)); // big bubbles rise faster
      b.p.addScaledVector(up, sp * dt);
      b.p.x += Math.sin(t * 2 + b.ph) * 0.02 * k * dt; b.p.z += Math.cos(t * 1.7 + b.ph) * 0.02 * k * dt;
      if (!inside(poly, b.p, b.r + 0.04 * k)) spawn(b, false);
      const wob = 1 + 0.08 * Math.sin(t * 9 + b.ph);
      bubbles.setMatrixAt(i, M.compose(b.p, Q, S.set(b.r * wob, b.r / wob, b.r * wob)));
    });
    bubbles.instanceMatrix.needsUpdate = true;
  };
  g.add(bubbles);

  // 3) its skin: a liquid shell holding the die's shape, wobbling, dripping, blistering
  g.add(liquidShell(poly, o, cols));

  // 4) the puddle it leaks while resting, in the world's frame
  const lv = levelFrame(g);
  const rest = restMeter(g, 0.35);
  const puddleMat = shaderMaterial({
    uniforms: { uTime: { value: 0 }, uFill: { value: 0 }, uC: { value: new THREE.Color(cols[1]) }, uDeep: { value: new THREE.Color(cols[3]) }, uHi: { value: new THREE.Color(cols[0]) } },
    vertexShader: 'varying vec2 vU; void main(){ vU = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform float uTime; uniform float uFill; uniform vec3 uC; uniform vec3 uDeep; uniform vec3 uHi; varying vec2 vU; ${NOISE} ${HASH}
      void main(){
        float r = length(vU); float ang = atan(vU.y, vU.x);
        float edge = uFill * (0.78 + 0.22 * fbm(vec3(cos(ang) * 1.8, sin(ang) * 1.8, uTime * 0.05)));
        float inside = 1.0 - smoothstep(edge - 0.04, edge, r);
        if (inside < 0.01) discard;
        float rim = smoothstep(edge - 0.18, edge - 0.02, r);
        // bubbles popping in the puddle
        vec2 bp = vU * 9.0; vec2 bi = floor(bp); vec2 bf = fract(bp) - 0.5;
        float rr = h1(bi); float u = fract(uTime * (0.4 + 0.5 * rr) + h1(bi + 7.0));
        float ring = smoothstep(0.05, 0.0, abs(length(bf) - 0.1 - 0.3 * u)) * step(0.6, rr) * (1.0 - u);
        float meniscus = smoothstep(edge - 0.06, edge - 0.015, r) * (1.0 - smoothstep(edge - 0.015, edge, r));
        float glint = pow(max(0.0, fn(vec3(vU * 5.0, uTime * 0.3))), 8.0);
        vec3 c = mix(uDeep * 1.4, uC * 0.45, rim * 0.5) + uHi * (ring * 0.45 + meniscus * 0.6 + glint * 0.5);
        gl_FragColor = vec4(c, inside * (0.45 + 0.15 * rim));
      }`,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
  });
  const puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2), puddleMat);
  puddle.renderOrder = 3; puddle.frustumCulled = false;
  lv.add(puddle);
  // the puddle spreads while the die rests, and dries back when it moves (driven by an invisible tick, since the
  // puddle itself is hidden while the die moves)
  const tick = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ visible: false }));
  tick.frustumCulled = false; g.add(tick);
  const down = new THREE.Vector3();
  tick.onBeforeRender = () => {
    lv.level();
    const t = clock(), still = rest();
    inv.copy(g.matrixWorld).invert();
    down.set(0, -1, 0).transformDirection(inv);
    const floor = floorDepth(poly, down);
    puddle.position.set(0, -floor + 0.004 * k, 0);
    puddle.scale.setScalar(poly.R * 1.2);
    puddleMat.uniforms.uFill.value = 0.35 + 0.4 * still;
    puddleMat.uniforms.uTime.value = t;
    puddle.visible = still > 0.02;
  };
  g.mixer = { update() {} };
  return g;
}

// =====================================================================================================
// FROST: a die carved out of glacial ice. Fracture planes and trapped air deep inside, rime feathering in from its
// edges, a fur of freezer-burn ice crystals standing up off its faces (thick at the edges, thin over the numerals), and cold mist pouring off it.
// =====================================================================================================
const FROST_VOLUME = `vec3 sampleK(vec3 q, vec3 p){
    // fracture planes: thin bright walls between cells, a few of them, fixed in the ice
    vec3 fp = q * 1.25 + 4.1; vec3 i = floor(fp), f = fract(fp); float d1 = 8.0, d2 = 8.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 gg = vec3(float(x), float(y), float(z)); vec3 r = gg + h3(i + gg) - f; float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
    float gap = sqrt(d2) - sqrt(d1);
    float wall = 1.0 - smoothstep(0.0, 0.045, gap);
    float veil = fbm(q * 3.0 + 1.7);
    wall *= smoothstep(0.3, 0.7, veil);                   // planes fade in and out, like real cleavage
    float sheen = (1.0 - smoothstep(0.0, 0.25, gap)) * 0.25 * veil; // milky haze along each fracture
    // trapped air: strings of tiny bubbles
    vec3 bp = q * 11.0; vec3 bi = floor(bp); vec3 bf = fract(bp) - 0.5 - (h3(bi) - 0.5) * 0.7;
    float bub = smoothstep(0.1, 0.03, length(bf)) * step(0.86, h3(bi + 2.0).y);
    // a slow glint wandering through the ice
    float glint = pow(max(0.0, fn(q * 2.2 + vec3(uTime * 0.15, -uTime * 0.1, uTime * 0.07))), 6.0);
    float depth = smoothstep(0.0, 1.0, length(q));
    vec3 c = mix(uC3, uC2, 0.15 + 0.6 * depth);           // deeper blue at the heart
    c += uC1 * (fbm(q * 1.6) - 0.4) * 0.3;
    c += uC0 * (wall * 1.6 + sheen + bub * 1.2 + glint * 0.5);
    return c;
  }`;

const FROST_SKIN = `uniform vec3 uRime; uniform float uReach; uniform float uBreath;
  void main(){
    int fi = faceOf(vP);
    float e = edgeDist(vP, fi), cd = cornerDist(vP);
    vec3 q = vP / uR;
    // feathery hoarfrost: ridged, branching noise, growing in from the edges and thickest at the corners
    float fern = pow(max(0.0, ridge(q * 9.0 + fbm(q * 4.0) * 1.5)), 3.0) * 0.6 + pow(max(0.0, ridge(q * 21.0 + 2.3)), 5.0) * 0.5;
    float grow = uReach * (0.85 + 0.15 * sin(uTime * 0.5 + fbm(q * 2.0) * 6.0) * uBreath);
    float field = max(1.0 - smoothstep(0.0, grow, e - 0.04 * fbm(q * 7.0)), 1.0 - smoothstep(0.0, grow * 2.4, cd - 0.05));
    float frost = clamp(field * (0.35 + fern * 1.4), 0.0, 1.0);
    // glitter: tiny facets catching the light, changing as the die turns
    vec3 sp = q * 40.0; vec3 si = floor(sp); vec3 sr = h3(si);
    float tw = pow(max(0.0, dot(normalize(sr - 0.5), normalize(vWV + vWN))), 30.0) * step(0.6, sr.x);
    float spark = smoothstep(0.35, 0.0, length(fract(sp) - 0.5)) * tw * (0.3 + field);
    float fres = pow(1.0 - abs(dot(normalize(vWN), normalize(vWV))), 3.0);
    vec3 c = uRime * (0.85 + 0.6 * spark);
    gl_FragColor = vec4(c, clamp(frost * 0.85 + spark * 0.9 + fres * 0.18, 0.0, 1.0));
  }`;

/** A frost needle lying on a face: a flat, faceted blade from y=0 to y=1, widest a third of the way along, with a
 * low ridge down its spine (z up off the face), so it catches the light like a real ice crystal. */
function needleGeometry() {
  const B = [0, 0, 0], T = [0, 1, 0], L = [-0.5, 0.32, 0], R = [0.5, 0.32, 0], S = [0, 0.32, 1], S2 = [0, 0.7, 0.55];
  const pos = [B, R, S, R, S2, S, R, T, S2, T, L, S2, L, S, S2, L, B, S].flat();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Seeded random from a die's shape, so the same die always grows the same frost. */
function seeded(n) {
  let s = (n * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

function frost(poly, o, geometry) {
  const g = new THREE.Group();
  const cols = o.colors || ['#f4fbff', '#8fd0ff', '#1d5d93', '#010812'];
  const k = poly.R / 1.25;
  g.add(volume(poly, geometry, FROST_VOLUME, cols, o));
  g.add(skin(poly, geometry, FROST_SKIN, {
    uRime: { value: new THREE.Color(o.rime || '#f4fbff') }, uReach: { value: o.reach ?? 0.09 }, uBreath: { value: o.breath ?? 1 },
  }, { scale: 1.004 }));

  // freezer burn: a thick fur of tiny ice crystals standing up off every face, heaviest along the edges and corners and
  // on the side the cold hit, in drifts (noise), thinning toward the middle of each face so the numeral stays
  const rand = seeded(poly.verts.length * 7 + poly.planes.length * 13 + 3);
  const wind = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
  const density = o.crystals ?? 1, R = poly.R, tol = 1e-3 * R, mats = [];
  const noise3 = (v) => { const a = Math.sin(v.x * 7.1 + v.y * 3.3) + Math.sin(v.y * 6.3 - v.z * 4.7) + Math.sin(v.z * 5.9 + v.x * 2.9); return 0.5 + a / 6; };
  const Z = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion(), spin = new THREE.Quaternion(), sc = new THREE.Vector3(), P = new THREE.Vector3();
  for (const pl of poly.planes) {
    const vs = poly.verts.filter((v) => Math.abs(pl.n.dot(v) - pl.d) < tol);
    if (vs.length < 3) continue;
    const n = pl.n, ctr = vs.reduce((acc, v) => acc.add(v), new THREE.Vector3()).divideScalar(vs.length);
    const ax = vs[0].clone().sub(ctr).normalize(), ay = n.clone().cross(ax);
    const V = vs.map((v) => { const d = v.clone().sub(ctr); return [d.dot(ax), d.dot(ay)]; }).sort((p, r) => Math.atan2(p[1], p[0]) - Math.atan2(r[1], r[0]));
    const E = V.map((p, i) => { const r2 = V[(i + 1) % V.length], dx = r2[0] - p[0], dy = r2[1] - p[1], l = Math.hypot(dx, dy); let nx = dy / l, ny = -dx / l; if (-(p[0] * nx + p[1] * ny) < 0) { nx = -nx; ny = -ny; } return { p, nx, ny }; });
    const edgeDist = (x, y) => Math.min(...E.map((e) => (x - e.p[0]) * e.nx + (y - e.p[1]) * e.ny));
    const inr = edgeDist(0, 0), span = Math.max(...V.map((p) => Math.hypot(p[0], p[1])));
    const lee = 0.35 + 0.65 * (0.5 + 0.5 * n.dot(wind));
    const target = Math.round((o.fur ?? 260) * density * (inr / (0.3 * R)) ** 2 * lee);
    for (let tries = 0, made = 0; made < target && tries < target * 6; tries++) {
      const x = (rand() * 2 - 1) * span, y = (rand() * 2 - 1) * span, e = edgeDist(x, y);
      if (e < 0.004 * R) continue;
      P.copy(ctr).addScaledVector(ax, x).addScaledVector(ay, y);
      const toEdge = 1 - Math.min(1, e / inr);                         // 1 at the edge, 0 in the middle
      const drift = noise3(P.clone().multiplyScalar(3 / R));
      const w = Math.pow(toEdge, 1.3) * (0.45 + 0.9 * drift) + 0.06;
      if (rand() > w) continue;
      made++;
      const h = R * (0.012 + 0.05 * Math.pow(rand(), 2.2)) * (0.5 + toEdge) * (0.7 + 0.6 * drift);
      // stands up off the face, leaning every which way (crystals grow toward the cold, not tidily)
      const dir = n.clone().multiplyScalar(0.9).add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(1.5)).normalize();
      if (dir.dot(n) < 0.25) dir.addScaledVector(n, 0.6).normalize();
      q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir).multiply(spin.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2));
      P.addScaledVector(n, -0.004 * R);                                 // rooted in the surface
      mats.push(new THREE.Matrix4().compose(P.clone(), q.clone(), sc.set(h * (0.35 + 0.4 * rand()), h, h * (0.12 + 0.1 * rand()))));
    }
  }
  const ice = new THREE.MeshPhysicalMaterial({
    color: o.crystalColor || '#f2f9ff', roughness: 0.35, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.2,
    specularIntensity: 1, flatShading: true, transparent: true, opacity: 0.9,   // no emissive: it would switch Dice So Nice's (costly) glow pipeline on
  });
  if (mats.length) {
    const crystals = new THREE.InstancedMesh(needleGeometry(), ice, mats.length);
    mats.forEach((m, i) => crystals.setMatrixAt(i, m));
    crystals.name = 'hoarfrost';
    g.add(crystals);
  }

  // cold mist pouring off the die and creeping across the table, plus a glitter of diamond dust
  const lv = levelFrame(g);
  const NM = 16, mist = cloud(NM, { tex: wispTexture(), order: 15 });
  const ND = 10, dust = cloud(ND, { tex: glowTexture(), additive: true, order: 16 });
  lv.add(mist, dust);
  const M = Array.from({ length: NM }, () => ({ age: rnd(0, 4), life: 1, a: 0, r0: 0, y0: 0, s: 0, rot: 0 }));
  const D = Array.from({ length: ND }, () => ({ age: rnd(0, 3), life: 1, p: new THREE.Vector3(), v: new THREE.Vector3() }));
  const mc = new THREE.Color(o.mist || '#dff3ff'), down = new THREE.Vector3(), inv = new THREE.Matrix4();
  let last = null;
  mist.onBeforeRender = (renderer, scene, camera) => {
    lv.level();
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    inv.copy(g.matrixWorld).invert();
    down.set(0, -1, 0).transformDirection(inv);
    const floor = floorDepth(poly, down);
    M.forEach((m, i) => {
      m.age += dt;
      if (m.age > m.life) { m.age = 0; m.life = rnd(3, 5); m.a = rnd(0, Math.PI * 2); m.r0 = poly.R * rnd(0.3, 0.8); m.y0 = rnd(-0.2, 0.5) * poly.R; m.s = rnd(0.6, 1.0) * poly.R; m.rot = rnd(0, 6); }
      const u = m.age / m.life;
      // spills down the sides, then spreads out low across the table
      const fall = Math.min(1, u * 2.2);
      const y = Math.max(-floor + 0.15 * poly.R, m.y0 - (m.y0 + floor) * fall * fall);
      const r = m.r0 + poly.R * 1.5 * Math.max(0, u - 0.25);
      const alpha = Math.sin(Math.PI * u) * (o.mistAlpha ?? 0.07);
      mist.fill(i, Math.cos(m.a) * r, y, Math.sin(m.a) * r, mc.r, mc.g, mc.b, alpha, m.s * (0.8 + 1.2 * u), m.rot + u);
    });
    mist.flush(renderer, camera);
    D.forEach((d, i) => {
      d.age += dt;
      if (d.age > d.life) { d.age = 0; d.life = rnd(1.5, 3); d.p.set(rnd(-1, 1), rnd(0, 1), rnd(-1, 1)).multiplyScalar(poly.R * 1.2); d.v.set(rnd(-0.1, 0.1), rnd(-0.15, -0.05), rnd(-0.1, 0.1)).multiplyScalar(k); }
      d.p.addScaledVector(d.v, dt);
      const u = d.age / d.life, tw = Math.max(0, Math.sin(t * 13 + i * 3.1));
      dust.fill(i, d.p.x, d.p.y, d.p.z, 0.85, 0.95, 1, Math.sin(Math.PI * u) * tw * 0.6, 0.05 * poly.R);
    });
    dust.flush(renderer, camera);
  };
  g.mixer = { update() {} };
  return g;
}

// =====================================================================================================
// NECROTIC: a die of dead bone. Rot creeps in from its edges as black veins that pulse with a sickly light, the
// bone bruises and crumbles to ash at the corners, and what life is left seeps out of it as pale wisps.
// =====================================================================================================
const NECRO_SKIN = `uniform vec3 uRot; uniform vec3 uBruise; uniform vec3 uGlow; uniform vec3 uGlowHot; uniform float uReach; uniform float uPeriod; uniform float uBeat;
  // a slow heartbeat: lub-dub, then rest
  float heart(float ph){ ph = fract(ph); return exp(-ph * 18.0) + 0.65 * exp(-max(0.0, ph - 0.16) * 16.0) * step(0.16, ph); }
  void main(){
    int fi = faceOf(vP);
    float e = edgeDist(vP, fi), cd = cornerDist(vP);
    vec3 q = vP / uR;
    float t = uTime;
    // the rot breathes: creeping in, then grudgingly back
    float breath = 0.5 - 0.5 * cos(6.2832 * t / uPeriod);
    float reach = uReach * (0.8 + 0.4 * breath);
    float jag = (fbm(q * 6.0 + 2.0) - 0.5) * 0.1;
    // charred, rotted rim along every edge, heavier at the corners
    float rim = 1.0 - smoothstep(reach * 0.25, reach, e + jag);
    rim = max(rim, 1.0 - smoothstep(reach * 0.6, reach * 2.6, cd + jag));
    // veins: a branching network spreading in from the rim
    vec3 w = q * 2.4 + vec3(fbm(q * 2.2), fbm(q * 2.2 + 4.0), fbm(q * 2.2 + 8.0)) * 1.6;
    float r1 = ridge(w), r2 = ridge(w * 2.1 + 5.0);
    float core = max(pow(max(0.0, r1), 34.0), pow(max(0.0, r2), 44.0) * 0.75);   // the vein itself
    float halo = max(pow(max(0.0, r1), 14.0), pow(max(0.0, r2), 20.0) * 0.6);      // dead bone around it
    float tendril = 1.0 - smoothstep(reach * 0.9, reach * 3.4 + 0.05 * breath, e + jag * 2.0);
    core *= tendril; halo *= tendril;
    // the pulse: each heartbeat surges out from the corners along the veins
    // a smooth 'flow' field: along any vein it rises steadily, so each heartbeat travels down the veins
    float flow = fbm(q * 1.3 + 7.0) * 3.0 + fbm(w * 0.6) * 1.2;
    float beat = heart(t / uBeat - flow);
    float mott = fbm(q * 9.0);
    vec3 c = mix(uBruise, uRot, smoothstep(0.35, 0.95, rim + mott * 0.25));
    float a = rim * (0.55 + 0.45 * mott);
    c = mix(c, uRot, halo * 0.7);
    a = max(a, halo * 0.6);
    // glowing vein: dim sickly green at rest, white-hot green on the beat (blooms)
    vec3 vein = mix(uGlow * 0.55, uGlowHot * 2.6, beat);
    c = mix(c, vein, core);
    a = max(a, core);
    // pitting at the corners: bone crumbling away
    vec3 pp = q * 22.0; vec3 pi = floor(pp); vec3 pf = fract(pp) - 0.5;
    float pit = smoothstep(0.3, 0.12, length(pf - (h3(pi) - 0.5) * 0.3)) * step(0.5, h3(pi + 9.0).x) * (1.0 - smoothstep(0.0, 0.2, cd));
    c = mix(c, uRot * 0.3, pit * (1.0 - core)); a = max(a, pit);
    gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
  }`;

function necrotic(poly, o, geometry) {
  const g = new THREE.Group();
  const k = poly.R / 1.25;
  g.add(skin(poly, geometry, NECRO_SKIN, {
    uRot: { value: new THREE.Color(o.rot || '#120e0a') }, uBruise: { value: new THREE.Color(o.bruise || '#5a4a30') },
    uGlow: { value: new THREE.Color(o.glow || '#5dff7a') }, uGlowHot: { value: new THREE.Color(o.glowHot || '#d8ffc0') },
    uReach: { value: o.reach ?? 0.16 }, uPeriod: { value: o.period ?? 7 }, uBeat: { value: o.beat ?? 1.7 },
  }, { scale: 1.004 }));
  g.children[0].layers.enableAll(); // the veins bloom in Dice So Nice

  const lv = levelFrame(g);
  // ash flaking off the corners and drifting down; pale wisps of life seeping out and rising
  const NA = 30, ash = cloud(NA, { tex: flakeTexture(), order: 15 });
  const NW = 16, wisps = cloud(NW, { tex: wispTexture(), additive: true, order: 16 });
  lv.add(ash, wisps);
  const A = Array.from({ length: NA }, () => ({ age: rnd(0, 3), life: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, rot: 0, spin: 0 }));
  const W = Array.from({ length: NW }, () => ({ age: rnd(0, 4), life: 1, p: new THREE.Vector3(), s: 0, rot: 0 }));
  const ac = new THREE.Color(o.ash || '#2a2520'), wc = new THREE.Color(o.wisp || '#9effb0');
  const down = new THREE.Vector3(), inv = new THREE.Matrix4(), wq = new THREE.Quaternion(), vtmp = new THREE.Vector3();
  let last = null;
  ash.onBeforeRender = (renderer, scene, camera) => {
    lv.level();
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    inv.copy(g.matrixWorld).invert();
    down.set(0, -1, 0).transformDirection(inv);
    const floor = floorDepth(poly, down);
    g.getWorldQuaternion(wq);
    // corners in the level frame (rotate the die's corners by its world rotation)
    const corner = () => vtmp.copy(poly.verts[Math.floor(Math.random() * poly.verts.length)]).applyQuaternion(wq);
    A.forEach((a, i) => {
      a.age += dt;
      if (a.age > a.life || a.p.y < -floor) {
        a.age = 0; a.life = rnd(1.6, 3);
        a.p.copy(corner()).multiplyScalar(rnd(0.85, 1)); a.v.set(rnd(-0.25, 0.25), rnd(-0.05, 0.15), rnd(-0.25, 0.25)).multiplyScalar(k);
        a.s = rnd(0.025, 0.06) * poly.R; a.rot = rnd(0, 6); a.spin = rnd(-3, 3);
      }
      a.v.y -= 0.35 * k * dt; a.v.multiplyScalar(1 - 1.2 * dt);
      a.p.addScaledVector(a.v, dt);
      const u = a.age / a.life;
      ash.fill(i, a.p.x + Math.sin(t * 3 + i) * 0.02 * k, Math.max(-floor + 0.01, a.p.y), a.p.z, ac.r, ac.g, ac.b, Math.min(1, u * 6) * (1 - u) * 0.95, a.s, a.rot + a.spin * a.age);
    });
    ash.flush(renderer, camera);
    W.forEach((w, i) => {
      w.age += dt;
      if (w.age > w.life) { w.age = 0; w.life = rnd(2.5, 4); w.p.copy(corner()).multiplyScalar(0.7); w.s = rnd(0.35, 0.6) * poly.R; w.rot = rnd(0, 6); }
      const u = w.age / w.life;
      const y = w.p.y + u * poly.R * 1.6;
      wisps.fill(i, w.p.x * (1 + u * 0.4) + Math.sin(t + i) * 0.1 * k, y, w.p.z * (1 + u * 0.4), wc.r, wc.g, wc.b, Math.sin(Math.PI * u) * (o.wispAlpha ?? 0.09), w.s * (0.6 + u), w.rot + u * 1.5);
    });
    wisps.flush(renderer, camera);
  };
  g.mixer = { update() {} };
  return g;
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

// =====================================================================================================
// FIRE: a die of living flame held in shape. Fire churns through its body (rising, whichever way it lies), its skin
// burns: tongues of flame lick up off it (thickest at its silhouette, so the numerals stay clear), embers spit off.
// =====================================================================================================
const FIRE_VOLUME = `vec3 sampleK(vec3 q, vec3 p){
    q = uWRot * q;                                         // world space: the fire inside doesn't turn with the die
    vec3 up = vec3(0.0, 1.0, 0.0);
    float t = uTime;
    vec3 w = q * 1.7;
    vec3 warp = vec3(fbm(w + vec3(0.0, -t * 0.7, 0.0)), fbm(w + vec3(4.2, -t * 0.6, 1.3)), fbm(w + vec3(-2.7, -t * 0.8, 3.1)));
    float n = fbm(w * 1.3 + warp * 1.6 - up * t * 1.1);
    float h = dot(q, up);                                 // hotter low in the die, licking upward
    float tongues = pow(max(0.0, ridge(w * 1.8 + warp * 2.2 - up * t * 1.6)), 4.0);
    float heat = clamp((n - 0.42) * 2.6 + tongues * 0.6 - h * 0.3 - length(q) * 0.15 + 0.35, 0.0, 1.25);
    vec3 c = heat > 0.75 ? mix(uC1, uC0, clamp((heat - 0.75) / 0.35, 0.0, 1.0))
           : heat > 0.45 ? mix(uC2, uC1, (heat - 0.45) / 0.3) : mix(uC3 * 0.35, uC2, heat / 0.45);
    return c * (0.35 + 1.1 * heat) + uC0 * pow(tongues, 3.0) * 0.5;
  }`;
/**
 * The flame itself: a volume of fire wrapped around the die's true shape (its face planes), raymarched from an
 * envelope around it. Like the stormcloud, the fire bulges out of the die in roiling billows (most at the corners),
 * ragged tongues flicker up off them, and where the billows burn out they turn to soot. Emission and soot go in one
 * premultiplied pass: flame adds light, soot takes it away. Thin over the faces that look up (numerals read from above).
 */
const FLAME_ENVELOPE = () => `uniform float uTime; uniform vec3 uDown; uniform vec3 uCam; uniform float uS; uniform float uReach; uniform float uAlpha; uniform float uSoot;
  uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3;
  varying vec3 vObj;
  ${NOISE}
  ${SHAPE}
  float sdf(vec3 p, out vec3 nf){ float m = -1e9; nf = vec3(0.0, 1.0, 0.0);
    for (int i = 0; i < ${MAXP}; i++) { if (i >= uNP) break; float s = dot(uPl[i].xyz, p) - uPl[i].w; if (s > m) { m = s; nf = uPl[i].xyz; } }
    return m; }
  vec3 heat(float t){ return t > 0.75 ? mix(uC1, uC0, (t - 0.75) / 0.35) : t > 0.4 ? mix(uC2, uC1, (t - 0.4) / 0.35) : mix(uC3, uC2, t / 0.4); }
  void main(){
    vec3 cam = uCam * uS;
    vec3 rd = normalize(vObj - cam);
    vec3 up = -normalize(uDown);
    const int N = 14;
    float outer = uR * uS * 1.04, st = outer * 1.6 / float(N);
    vec3 acc = vec3(0.0); float trans = 1.0;
    float jit = fh(vec3(gl_FragCoord.xy, fract(uTime * 7.0) * 100.0));   // dither the steps: no banding
    float tq = floor(uTime * 14.0);                                      // flames jump, they don't glide
    float reachMax = uReach * uR * 2.4 * 1.3 * 1.3;                      // the furthest any flame can get
    float t = st * jit;
    for (int i = 0; i < N; i++) {
      vec3 p = vObj + rd * t;
      if (length(p) > outer) break;
      vec3 nf; float d = sdf(p, nf);
      if (d < -0.04 * uR) break;                            // a little way into the die: its own fire takes over
      t += max(st, d - reachMax);                           // jump the empty air
      if (d > reachMax) continue;
      vec3 q = uWRot * (p / uR);                             // the flame lives in the world: it doesn't turn with the die
      float h = q.y;
      vec3 hz = vec3(q.x, 0.0, q.z);
      const vec3 wup = vec3(0.0, 1.0, 0.0);
      // roiling billows, rising and turning over (a fireball's churn)
      vec3 w = q * 2.2 - wup * uTime * 0.9;
      float b = fbm(w + vec3(fn(w * 0.7 + 2.0), fn(w * 0.7 + 6.0), 0.0) * 1.2);   // warped by a cheap single octave
      // tongues: squeezed sideways, stretched and racing up, swayed by the billows
      vec3 fc = hz * 4.0 + (b - 0.5) * 1.4 + wup * (h * 1.3 - uTime * 2.6);
      float n = fbm(fc);
      // nothing can burn here even at the tallest reach: skip the rest (most samples, and the corner search)
      float xlo = max(d, 0.0) / (uReach * uR * (1.35 + 0.6 * clamp(h + 0.4, 0.0, 1.2)) * 1.3);
      if (b * 1.5 - 0.3 - xlo * 0.55 <= 0.0 && n * 1.35 + 0.35 - xlo * 1.1 <= 0.0) continue;
      float lick = fn(fc * 2.3 + 11.0);
      float flick = fn(hz * 2.0 + vec3(3.0, tq * 0.37, tq * 0.23));
      float corner = clamp(1.0 - cornerDist(p) * 1.3, 0.0, 1.0);
      float topness = smoothstep(0.55, 0.95, dot(nf, up));
      float reach = uReach * uR * (0.45 + 0.9 * corner + 0.6 * clamp(h + 0.4, 0.0, 1.2)) * (0.7 + 0.6 * flick) * mix(1.0, 0.22, topness);
      float x = max(d, 0.0) / max(reach, 1e-3);
      float billow = smoothstep(0.0, 0.2, b * 1.5 - 0.3 - x + (lick - 0.5) * 0.5 * x);
      float tongue = smoothstep(0.0, 0.18, n * 1.35 + (lick - 0.5) * 0.7 * x - x * 1.1);
      float flame = max(billow, tongue) * (d < 0.0 ? 0.6 : 1.0);
      // soot: the billows go on past where they stop burning
      float soot = smoothstep(0.0, 0.25, b * 1.5 - 0.3 - x * 0.55) * (1.0 - flame) * smoothstep(0.6, 1.3, x) * uSoot;
      float temp = clamp(1.0 - x * 0.9 + (b - 0.5) * 0.8, 0.0, 1.0);
      float k = st / uR;
      vec3 e = heat(temp) * flame * k * 5.5 * (0.8 + 0.4 * flick)
             + (uC3 * 0.2 + uC2 * 0.08 * (1.0 - clamp(h, 0.0, 1.0))) * soot * k * 4.0;   // soot glows faintly from below
      acc += e * trans;
      trans *= 1.0 - clamp((flame * 0.12 + soot * 1.1) * k * 6.0, 0.0, 1.0);
      if (trans < 0.04) break;
    }
    gl_FragColor = vec4(clamp(acc * uAlpha, 0.0, 4.0), 1.0 - trans);
  }`;

function fire(poly, o, geometry) {
  const g = new THREE.Group();
  const cols = o.colors || ['#fff6d8', '#ffb02e', '#ff4a0e', '#5a0a02'];
  const k = poly.R / 1.25;
  g.add(bloom(volume(poly, geometry, FIRE_VOLUME, cols, o, 6)));
  // the flame around it
  const S = o.envelope ?? 1.32;
  const mat = shaderMaterial({
    uniforms: { ...shapeUniforms(poly), uS: { value: S }, uReach: { value: o.reach ?? 0.2 }, uAlpha: { value: o.flames ?? 0.75 }, uSoot: { value: o.soot ?? 0.7 },
      uC0: { value: new THREE.Color(cols[0]) }, uC1: { value: new THREE.Color(cols[1]) }, uC2: { value: new THREE.Color(cols[2]) }, uC3: { value: new THREE.Color(cols[3]) } },
    vertexShader: 'uniform float uS; varying vec3 vObj; void main(){ vObj = position * uS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: FLAME_ENVELOPE(),
    transparent: true, depthWrite: false,
    // premultiplied: the flame's light adds, the soot covers
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const env = bloom(new THREE.Mesh(new THREE.IcosahedronGeometry(poly.R, 3), mat));
  env.name = 'flame envelope';
  env.scale.setScalar(S); env.renderOrder = 14; env.frustumCulled = false;
  track(env, [mat]);
  g.add(env);
  // a few sparks spitting off
  const lv = levelFrame(g);
  const NE = 12, embers = cloud(NE, { tex: glowTexture(), additive: true, order: 16 });
  lv.add(bloom(embers));
  const E = Array.from({ length: NE }, () => ({ age: rnd(0, 2), life: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0 }));
  const hot = new THREE.Color(cols[1]);
  let last = null;
  embers.onBeforeRender = (renderer, scene, camera) => {
    lv.level();
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    E.forEach((e, i) => {
      e.age += dt;
      if (e.age > e.life) {
        e.age = 0; e.life = rnd(0.8, 1.6);
        const a = rnd(0, Math.PI * 2), r = poly.R * rnd(0.5, 1);
        e.p.set(Math.cos(a) * r, rnd(0.3, 0.9) * poly.R, Math.sin(a) * r);
        e.v.set(rnd(-0.3, 0.3), rnd(1, 2), rnd(-0.3, 0.3)).multiplyScalar(k); e.s = rnd(0.02, 0.035) * poly.R;
      }
      e.v.x += Math.sin(t * 7 + i) * 0.8 * k * dt;
      e.p.addScaledVector(e.v, dt);
      const u = e.age / e.life;
      embers.fill(i, e.p.x, e.p.y, e.p.z, hot.r, hot.g, hot.b, (1 - u) * (0.6 + 0.4 * Math.sin(t * 30 + i * 7)), e.s);
    });
    embers.flush(renderer, camera);
  };
  g.mixer = { update() {} };
  return g;
}

// =====================================================================================================
// LIGHTNING: a die of storm glass whose edges ARE lightning: every ridge is a live arc, re-forking many times a
// second; arcs crawl across its faces, and now and then a bolt leaps off a corner. Plasma filaments flicker inside.
// =====================================================================================================
const LIGHTNING_VOLUME = `vec3 sampleK(vec3 q, vec3 p){
    // electricity re-forks, it doesn't drift: every ~1/10 s the filaments jump to a new path (no slow ripples)
    float tq = floor(uTime * 10.0);
    vec3 j1 = (vec3(fh(vec3(tq, 1.0, 0.0)), fh(vec3(tq, 2.0, 0.0)), fh(vec3(tq, 3.0, 0.0))) - 0.5) * 9.0;
    vec3 j2 = (vec3(fh(vec3(tq, 4.0, 0.0)), fh(vec3(tq, 5.0, 0.0)), fh(vec3(tq, 6.0, 0.0))) - 0.5) * 9.0;
    float fil = pow(max(0.0, ridge(q * 2.4 + j1)), 30.0);
    float fil2 = pow(max(0.0, ridge(q * 4.2 + j2)), 40.0) * 0.6;
    float haze = fbm(q * 1.8 + uTime * 0.2);
    float flash = step(0.93, fh(vec3(floor(uTime * 8.0), 1.0, 2.0)));
    return uC3 * (0.5 + 0.6 * haze) + uC2 * haze * haze * 0.35 + uC0 * (fil + fil2) * (2.0 + 2.0 * flash) + uC1 * flash * 0.25;
  }`;
const LIGHTNING_SKIN = `uniform vec3 uCore; uniform vec3 uGlow; uniform float uRate;
  void main(){
    int fi = faceOf(vP);
    float e = edgeDist(vP, fi);
    vec3 q = vP / uR;
    float tq = floor(uTime * uRate) / uRate;                    // arcs jump, they don't glide
    // the edge arcs: a jagged line hugging every ridge, re-drawn every few frames
    float jit = (fn(q * 9.0 + tq * vec3(13.1, 7.7, 5.3)) - 0.5) * 0.05 + (fn(q * 23.0 + tq * 17.0) - 0.5) * 0.02;
    float d = abs(e - 0.012 - jit);
    float arc = exp(-d * 420.0) + exp(-d * 90.0) * 0.22;
    // occasional branches crawling across a face
    float br = pow(max(0.0, ridge(q * 3.0 + tq * vec3(3.1, -2.3, 1.7))), 48.0);
    float live = step(0.55, fh(vec3(floor(uTime * 4.0), float(fi), 3.0)));
    br *= live * (1.0 - smoothstep(0.08, 0.3, e) * 0.6);
    float flick = 0.7 + 0.3 * fh(vec3(tq, float(fi), 9.0));
    vec3 c = uCore * (arc * 0.9 + br * 1.2) + uGlow * (arc + br) * 0.6;
    gl_FragColor = vec4(c * flick, clamp((arc + br) * flick * 0.85, 0.0, 1.0));
  }`;

/** A jagged bolt from a to b (midpoint displacement), as points. */
function boltPoints(a, b, rough = 0.3, depth = 5) {
  let pts = [a.clone(), b.clone()];
  for (let d = 0; d < depth; d++) {
    const next = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i], L = p.distanceTo(q);
      const m = p.clone().lerp(q, 0.5).add(new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(L * rough));
      next.push(m, q);
    }
    pts = next;
  }
  return pts;
}

function arc(poly, o, geometry) {
  const g = new THREE.Group();
  const cols = o.colors || ['#f4f9ff', '#9cc8ff', '#2f58d0', '#03081c'];
  const k = poly.R / 1.25;
  g.add(volume(poly, geometry, LIGHTNING_VOLUME, cols, o, 9, { transmissionScale: 1, smoothNoise: true }));   // full res, smooth noise: the filaments are fine
  g.add(bloom(skin(poly, geometry, LIGHTNING_SKIN, {
    uCore: { value: new THREE.Color(cols[0]) }, uGlow: { value: new THREE.Color(o.glow || cols[1]) }, uRate: { value: o.rate ?? 14 },
  }, { scale: 1.004, blend: 'light' })));
  // bolts leaping off a corner, out into the air or down to the table
  const boltMat = lightBlend(new THREE.MeshBasicMaterial({ color: new THREE.Color(cols[0]).multiplyScalar(1.6), transparent: true, depthWrite: false }));
  const glowMat = softTubeMaterial(cols[1], 0.9);
  const haloMat = softTubeMaterial(cols[1], 0.3);
  const holder = new THREE.Group(); g.add(holder);
  let next = clock() + rnd(0.4, 1.2), until = 0;
  const inv = new THREE.Matrix4(), down = new THREE.Vector3();
  const tick = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ visible: false }));
  tick.frustumCulled = false; g.add(tick);
  tick.onBeforeRender = () => {
    const t = clock();
    if (t > until && holder.children.length) { holder.children.forEach((c) => c.geometry.dispose()); holder.clear(); }
    if (t < next) return;
    next = t + rnd(0.6, 1.8) / (o.bolts ?? 1); until = t + rnd(0.08, 0.16);
    inv.copy(g.matrixWorld).invert();
    down.set(0, -1, 0).transformDirection(inv);
    const v = poly.verts[Math.floor(Math.random() * poly.verts.length)];
    const out = v.clone().normalize();
    // leap outward and a little down toward the table
    const end = v.clone().addScaledVector(out, poly.R * rnd(0.5, 1.1)).addScaledVector(down, poly.R * rnd(0.1, 0.6));
    const pts = boltPoints(v.clone().multiplyScalar(1.01), end, 0.28, 4);
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0);
    holder.add(bloom(new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 2, 0.008 * k, 4), boltMat)));
    holder.add(bloom(new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 2, 0.03 * k, 6), glowMat)));
    holder.add(new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 2, 0.09 * k, 6), haloMat));
    if (Math.random() < 0.6) { // a fork
      const mid = pts[Math.floor(pts.length / 2)];
      const fp = boltPoints(mid, mid.clone().add(new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(poly.R * 0.4)), 0.3, 3);
      holder.add(bloom(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(fp, false, 'catmullrom', 0), fp.length * 2, 0.006 * k, 4), boltMat)));
    }
    holder.children.forEach((c) => (c.renderOrder = 17));
  };
  g.mixer = { update() {} };
  return g;
}

// =====================================================================================================
// THUNDER: a die of compressed stormcloud that booms. Cloud billows through it; on every boom (boom… boom) it flashes
// from inside, a pressure ripple races across its skin, it shudders, and dust is thrown up off the table around it.
// =====================================================================================================
const THUNDER_VOLUME = `uniform float uPeriod;
  // a boom's light: a main strike and its re-strikes (lightning flickers: on, off, on), then the second boom
  float env(float a){
    float st = 0.55 + 0.45 * step(0.35, fh(vec3(floor(uTime * 26.0), 2.0, 9.0)));
    return (exp(-a * 5.0) + 0.8 * exp(-abs(a - 0.11) * 28.0) + 0.75 * step(0.45, a) * exp(-(a - 0.45) * 5.0)) * st; }
  vec3 sampleK(vec3 q, vec3 p){
    float k = floor(uTime / uPeriod), a = uTime - k * uPeriod;
    vec3 up = -normalize(uDown);
    vec3 src = (vec3(fh(vec3(k, 1.0, 2.0)), fh(vec3(k, 3.0, 4.0)), fh(vec3(k, 5.0, 6.0))) - 0.5) * 0.9;
    vec3 w = q * 1.6 + vec3(uTime * 0.05, 0.0, -uTime * 0.04);
    vec3 warp = vec3(fbm(w + 1.3), fbm(w + 4.7), fbm(w + 8.1)) * 1.2;
    float cl = fbm(w + warp);
    // billows lit from above: compare the density a little higher up (self-shadowing)
    float above = fbm(w + warp + up * 0.25);
    float light = clamp(0.55 + (cl - above) * 4.0 + dot(q, up) * 0.35, 0.0, 1.3);
    float dense = smoothstep(0.32, 0.62, cl);
    float lit = env(a) * 3.2 / (1.0 + 5.0 * dot(q - src, q - src));
    // between the booms the storm never rests: quick strikes in random cells, a few times a second
    float sl = floor(uTime * 5.0), sa = uTime * 5.0 - sl;
    vec3 src2 = (vec3(fh(vec3(sl, 7.0, 1.0)), fh(vec3(sl, 8.0, 2.0)), fh(vec3(sl, 9.0, 3.0))) - 0.5) * 1.1;
    lit += step(0.45, fh(vec3(sl, 5.0, 5.0))) * exp(-sa * 9.0) * 1.8 / (1.0 + 9.0 * dot(q - src2, q - src2));
    float sheet = step(0.84, fh(vec3(floor(uTime * 12.0), 4.0, 1.0))) * 0.5;
    vec3 c = mix(uC3, uC2 * light, dense);
    c += uC0 * dense * (lit + sheet) + uC1 * (lit + sheet) * 0.3;
    return c;
  }`;
const THUNDER_VERT = () => `uniform float uTime; uniform float uR; uniform float uPeriod; uniform float uAmp;
  varying vec3 vW; varying vec3 vN; varying float vRing; varying vec3 vP;
  vec3 h3(vec3 p){ return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
  void main(){
    vec3 n = normalize(normal);
    float k = floor(uTime / uPeriod), a = uTime - k * uPeriod;
    float ring = 0.0;
    for (int b = 0; b < 2; b++) {
      float s = a - (b == 0 ? 0.0 : 0.45);
      if (s < 0.0) continue;
      vec3 hit = normalize(h3(vec3(k, float(b), 7.0)) - 0.5);
      float d = acos(clamp(dot(normalize(position), hit), -1.0, 1.0));   // distance over the die from the struck point
      float front = s * 3.5;
      float strength = (b == 0 ? 1.0 : 0.7) * exp(-s * 1.8);
      ring += strength * exp(-pow((d - front) * 5.0, 2.0));
    }
    float shudder = sin(uTime * 70.0) * exp(-a * 9.0) * 0.012;
    vec3 p = position + n * uR * (ring * uAmp + shudder);
    vRing = ring; vP = position / uR;
    vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * n);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const THUNDER_FRAG = () => `uniform vec3 uColor; uniform float uAlpha;
  varying vec3 vW; varying vec3 vN; varying float vRing; varying vec3 vP;
  void main(){
    vec3 V = normalize(cameraPosition - vW);
    float rim = pow(1.0 - abs(dot(normalize(vN), V)), 2.5);
    float a = clamp(vRing * 0.6 + rim * vRing * 0.8, 0.0, 1.0) * uAlpha;
    gl_FragColor = vec4(uColor * 0.9, a);
  }`;

function stormcloud(poly, o, geometry) {
  const g = new THREE.Group();
  const cols = o.colors || ['#ffffff', '#a9c4ff', '#9aa3ba', '#161a24'];
  const period = o.period ?? 2.2;
  const vol = volume(poly, geometry, THUNDER_VOLUME, cols, o, 9);
  vol.material.uniforms.uPeriod = { value: period };
  g.add(vol);
  g.add((shell(poly, o, THUNDER_VERT(), THUNDER_FRAG(), {
    uPeriod: { value: period }, uAmp: { value: o.ripple ?? 0.06 }, uColor: { value: new THREE.Color(o.color || cols[0]) }, uAlpha: { value: o.intensity ?? 0.8 },
  }, { round: 0.05, order: 13 })));
  // on every boom a pressure front leaves the die: its own shape, swelling out through the air and fading,
  // bright only at its rim (a ripple in the air rather than a thing)
  const fronts = [0, 1].map(() => {
    const m = bloom(new THREE.Mesh(geometry, lightBlend(shaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(o.color || cols[1]) }, uAlpha: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying vec3 vN; varying vec3 vV; void main(){ float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 9.0); gl_FragColor = vec4(uColor * 1.2, rim * uAlpha); }',
      transparent: true, depthWrite: false,
    }))));
    m.renderOrder = 15; m.frustumCulled = false; g.add(m);
    return m;
  });
  const volTick = vol.onBeforeRender; // driven from the cloud (always drawn): the fronts hide between booms
  vol.onBeforeRender = (...args) => {
    volTick(...args);
    const t = clock(), kb = Math.floor(t / period), a = t - kb * period;
    [0, 0.45].forEach((b, i) => {
      const sTime = a - b, m = fronts[i];
      const u = sTime >= 0 && sTime < 0.7 ? sTime / 0.7 : -1;
      m.visible = u >= 0;
      if (u < 0) return;
      m.scale.setScalar(1.04 + (o.reach ?? 0.9) * (1 - Math.pow(1 - u, 2)) * (i ? 0.75 : 1));
      m.material.uniforms.uAlpha.value = (i ? 0.22 : 0.35) * Math.pow(1 - u, 2) * (o.intensity ?? 1);
    });
  };
  g.mixer = { update() {} };
  return g;
}

// =====================================================================================================
// FORCE: a die of solid force. Near-clear, a hexagonal force lattice shimmering on its skin, rippling where it is
// struck; inside, a core of the same shape, drawn in light, slowly turns.
// =====================================================================================================
const FORCE_SKIN = `uniform vec3 uLine; uniform vec3 uHot; uniform float uScale; uniform float uPeriod;
  float hexd(vec2 p){ p = abs(p); return max(dot(p, vec2(0.8660254, 0.5)), p.y); }
  vec2 hexCell(vec2 p, out vec2 id){
    vec2 r = vec2(1.0, 1.7320508), h = r * 0.5;
    vec2 a = mod(p, r) - h, b = mod(p - h, r) - h;
    vec2 g = dot(a, a) < dot(b, b) ? a : b;
    id = p - g; return g; }
  void main(){
    int fi = faceOf(vP); vec3 n = uPl[fi].xyz;
    float e = edgeDist(vP, fi);
    vec3 u = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))); vec3 v = cross(n, u);
    vec2 uv = vec2(dot(vP, u), dot(vP, v)) / uR * uScale;
    vec2 id; vec2 gq = hexCell(uv, id);
    float hd = hexd(gq);
    float line = smoothstep(0.44, 0.5, hd);                         // the lattice
    // impacts: a ripple spreading over the die from a struck point, every period
    float k = floor(uTime / uPeriod), a = uTime - k * uPeriod;
    vec3 hit = normalize(h3(vec3(k, 4.0, 2.0)) - 0.5);
    float d = acos(clamp(dot(normalize(vP), hit), -1.0, 1.0));
    float wave = exp(-pow((d - a * 2.6) * 5.0, 2.0)) * exp(-a * 1.2);
    float shimmer = 0.25 + 0.2 * sin(uTime * 2.0 + h3(vec3(id, float(fi))).x * 6.28);
    float edge = exp(-e * 70.0);                                    // crisp bright ridges
    float rim = exp(-e * 28.0);                                     // the impact runs along the ridges, not over the faces
    float a1 = line * shimmer + edge * (0.45 + wave * 2.2) + line * rim * wave * 1.2;
    vec3 c = uLine * a1 + uHot * (edge * (0.25 + wave * 1.6) + line * rim * wave * 0.8);
    gl_FragColor = vec4(c, clamp(a1, 0.0, 1.0));
  }`;
const FORCE_CORE = `uniform vec3 uLine; uniform vec3 uFill;
  void main(){
    int fi = faceOf(vP);
    float e = edgeDist(vP, fi);
    float edge = exp(-e * 22.0);
    float pulse = 0.75 + 0.25 * sin(uTime * 2.2);
    gl_FragColor = vec4(uFill * (0.25 + 0.15 * pulse) + uLine * edge * 2.2 * pulse, 1.0);
  }`;

function force(poly, o, geometry) {
  const g = new THREE.Group();
  const cols = o.colors || ['#ffffff', '#c9b6ff', '#6a4bd8', '#0a0618'];
  // the dark, clear backdrop inside (so the glass reads as clear, not white)
  g.add(volume(poly, geometry, `vec3 sampleK(vec3 q, vec3 p){ float h = fbm(q * 1.5 + uTime * 0.05); return uC3 * (0.8 + 0.6 * h) + uC2 * pow(h, 4.0) * 0.4; }`, cols, o, 6));
  // the core: the die's own shape, drawn in light, turning slowly (opaque, so the force glass refracts it)
  const coreMat = shaderMaterial({
    uniforms: { ...shapeUniforms(poly), uLine: { value: new THREE.Color(cols[1]) }, uFill: { value: new THREE.Color(cols[2]) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; uniform vec3 uDown; uniform vec3 uCam; varying vec3 vP; ${NOISE} ${HASH} ${SHAPE} ${FORCE_CORE}`,
  });
  const core = bloom(new THREE.Mesh(geometry, coreMat));
  core.scale.setScalar(o.core ?? 0.42);
  track(core, [coreMat]);
  const spin = core.onBeforeRender;
  core.onBeforeRender = (...a) => { spin(...a); const t = clock(); core.rotation.set(t * 0.21, t * 0.33, t * 0.13); };
  g.add(core);
  // the lattice skin
  g.add(bloom(skin(poly, geometry, FORCE_SKIN, {
    uLine: { value: new THREE.Color(cols[1]) }, uHot: { value: new THREE.Color(cols[0]) }, uScale: { value: o.cells ?? 7 }, uPeriod: { value: o.period ?? 6 },
  }, { scale: 1.004, blend: 'light' })));
  g.mixer = { update() {} };
  return g;
}

export const MATTER = { acid, frost, necrotic, fire, arc, stormcloud, force, psyche, panels, gale, codex, oath, nightveil, dunamancy, fireworkglass, firebrand, aja };
// the building blocks, for builders that live in their own modules
export { shapeUniforms, SHAPE, HASH, track, restMeter, levelFrame, inside, floorDepth, volume, skin, cloud, wispTexture, flakeTexture, blobGeometry, shell, bloom, halo, rnd };
