// Sculpted additions to a die: a gold frame along its edges, a glowing core, a firework bursting inside.
// Built at runtime from the die's own mesh, so the same code dresses Dice Forge's dice and Dice So Nice's
// (theme.sculpt; see docs/themes/SCHEMA.md). Sizes are relative to the die, so they fit any shape.
import * as THREE from '../vendor/three.module.js';
import { mergeGeometries } from '../vendor/utils/BufferGeometryUtils.js';
import { lightBlend } from './particles.js';
import { MATTER } from './matter.js';

/**
 * The die's polyhedron, recovered from its render mesh: the large flat faces become planes (bevels and chamfers are
 * ignored), their intersections the corners, and corner pairs sharing two faces the edges.
 */
export function polyhedron(geometry) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const p = g.attributes.position;
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), n = new THREE.Vector3();
  const clusters = [];
  for (let i = 0; i + 2 < p.count; i += 3) {
    A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1); C.fromBufferAttribute(p, i + 2);
    n.subVectors(B, A).cross(C.clone().sub(A));
    const area = n.length() / 2;
    if (area < 1e-9) continue;
    n.normalize();
    const c = clusters.find((x) => x.n.dot(n) > 0.9995);
    if (c) c.area += area; else clusters.push({ n: n.clone(), area });
  }
  const maxA = Math.max(...clusters.map((c) => c.area));
  const planes = clusters.filter((c) => c.area > maxA * 0.3).map(({ n }) => {
    let d = -Infinity;
    for (let i = 0; i < p.count; i++) d = Math.max(d, n.dot(A.fromBufferAttribute(p, i)));
    return { n, d };
  });
  const verts = [];
  const m = new THREE.Matrix3();
  for (let i = 0; i < planes.length; i++) for (let j = i + 1; j < planes.length; j++) for (let k = j + 1; k < planes.length; k++) {
    const [a, b, c] = [planes[i], planes[j], planes[k]];
    m.set(a.n.x, a.n.y, a.n.z, b.n.x, b.n.y, b.n.z, c.n.x, c.n.y, c.n.z);
    if (Math.abs(m.determinant()) < 1e-6) continue;
    const x = new THREE.Vector3(a.d, b.d, c.d).applyMatrix3(m.clone().invert());
    if (planes.some((q) => q.n.dot(x) > q.d + 1e-4)) continue;
    const on = new Set(planes.map((q, qi) => (Math.abs(q.n.dot(x) - q.d) < 1e-4 ? qi : -1)).filter((qi) => qi >= 0));
    const same = verts.find((v) => v.p.distanceTo(x) < 1e-4);
    if (same) on.forEach((q) => same.on.add(q)); else verts.push({ p: x, on });
  }
  const edges = [];
  for (let i = 0; i < verts.length; i++) for (let j = i + 1; j < verts.length; j++) {
    const shared = [...verts[i].on].filter((q) => verts[j].on.has(q));
    if (shared.length >= 2) edges.push([i, j, shared]);
  }
  const inr = Math.min(...planes.map((q) => q.d));
  const R = Math.max(...verts.map((v) => v.p.length()));
  return { planes, verts: verts.map((v) => v.p), edges, inr, R };
}


/**
 * ShaderMaterial that also works with a logarithmic depth buffer (Dice So Nice and Dice Forge both use one):
 * without these chunks our pieces depth-test wrongly against the dice and vanish behind their faces.
 */
export function shaderMaterial(params) {
  const v = params.vertexShader, f = params.fragmentShader;
  const end = v.lastIndexOf('}');
  params.vertexShader = '#include <common>\n#include <logdepthbuf_pars_vertex>\n' + v.slice(0, end) + '\n#include <logdepthbuf_vertex>\n}' + v.slice(end + 1);
  params.fragmentShader = '#include <logdepthbuf_pars_fragment>\n' + f.replace(/void main\(\)\s*\{/, 'void main(){\n#include <logdepthbuf_fragment>\n');
  if ((v + f).includes('uNoiseTex')) (params.uniforms ||= {}).uNoiseTex = { value: noiseTexture() };
  return new THREE.ShaderMaterial(params);
}

// ---------- the pieces ----------
const gold = (color) => new THREE.MeshPhysicalMaterial({ color, metalness: 1, roughness: 0.2 });

/** A twisted gold rope along every edge, a bead at every corner (a jeweller's setting). */
function rope(poly, o) {
  const k = poly.R / 1.25, r = 0.03 * k, off = 0.034 * k, parts = [];
  for (const [i, j, shared] of poly.edges) {
    const A = poly.verts[i], B = poly.verts[j], L = A.distanceTo(B), ax = B.clone().sub(A).normalize();
    // sit proud of the surface, along the bisector of the two faces that meet here
    const out = shared.reduce((s, q) => s.add(poly.planes[q].n), new THREE.Vector3()).normalize().multiplyScalar(r * 0.7);
    const u = out.clone().normalize(), w = new THREE.Vector3().crossVectors(ax, u);
    const turns = Math.max(2, Math.round((L / k) * 3.8));
    for (const phase of [0, Math.PI]) {
      const pts = [];
      for (let s = 0; s <= 1.0001; s += 1 / 48) {
        const a = phase + s * turns * Math.PI * 2;
        pts.push(A.clone().addScaledVector(ax, L * (0.04 + 0.92 * s)).add(out).addScaledVector(u, off * Math.cos(a)).addScaledVector(w, off * Math.sin(a)));
      }
      parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 72, r, 6));
    }
  }
  for (const v of poly.verts) parts.push(new THREE.SphereGeometry(0.075 * k, 16, 12).translate(v.x, v.y, v.z));
  const mesh = new THREE.Mesh(mergeGeometries(parts.map((g) => g.deleteAttribute('uv') && g)), gold(o.color || '#e9bd62'));
  mesh.castShadow = true;
  return mesh;
}

/** A fine satin-gold wire along every edge, a tiny bead at each corner (quieter than the rope). */
function wire(poly, o) {
  const k = poly.R / 1.25, r = (o.thickness ?? 0.022) * k, parts = [];
  for (const [i, j, shared] of poly.edges) {
    const out = shared.reduce((s, q) => s.add(poly.planes[q].n), new THREE.Vector3()).normalize().multiplyScalar(r * 0.5);
    const A = poly.verts[i].clone().add(out), B = poly.verts[j].clone().add(out);
    parts.push(new THREE.TubeGeometry(new THREE.LineCurve3(A, B), 1, r, 10));
  }
  for (const v of poly.verts) parts.push(new THREE.SphereGeometry(r * 1.9, 14, 10).translate(v.x, v.y, v.z));
  const mesh = new THREE.Mesh(mergeGeometries(parts.map((g) => g.deleteAttribute('uv') && g)),
    new THREE.MeshPhysicalMaterial({ color: o.color || '#c9a866', metalness: 1, roughness: o.roughness ?? 0.34 }));
  mesh.castShadow = true;
  return mesh;
}

/** A soft light inside a translucent stone (moonstone's glow). */
function core(poly, o, geometry) {
  // side 'back': only the far half draws, a backdrop that tints the stone without hiding what's inside it
  // side 'back' follows the die's own shape, so the tint reaches into every corner
  const geo = o.side === 'back' ? geometry.clone().scale(o.size ?? 0.97, o.size ?? 0.97, o.size ?? 0.97) : new THREE.SphereGeometry(poly.inr * (o.size ?? 0.55), 24, 16);
  const mesh = new THREE.Mesh(geo,
    new THREE.MeshBasicMaterial({ color: new THREE.Color(o.color || '#8fb6ff').multiplyScalar(o.intensity ?? 1.2), side: o.side === 'back' ? THREE.BackSide : THREE.FrontSide }));
  if (o.squash) mesh.scale.set(1, o.squash, 1);
  if (o.glow !== false) mesh.layers.enableAll(); // glows in Dice So Nice's bloom pass
  return mesh;
}

/**
 * A firework inside the die: a rising spark, then a slow chrysanthemum burst whose stars drift out, droop under
 * gravity (the real down, whichever way the die lies), trail sparks and burn out from gold to ember. The stars'
 * heads are glowing flares (additive points) that bloom. One burst soon after the die appears, then every `period`.
 */
let glowTex = null;
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,0.85)'); g.addColorStop(0.45, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return (glowTex = new THREE.CanvasTexture(c));
}
function firework(poly, o) {
  // shells launch every `period` seconds and each takes `life` to bloom and burn out, so several overlap
  const period = o.period || 4, first = o.first ?? 0.4, stars = o.stars || 56, rise = 1.1, life = o.life || 10;
  const shells = Math.ceil((rise + life) / period);
  const per = stars + 1, N = shells * per; // per shell: its stars, then the rising spark
  const palette = (o.colors || ['#ffc46b', '#cdb8ff', '#ff8a6a']).map((c) => new THREE.Color(c));
  const ember = new THREE.Color('#ff5a1a'), white = new THREE.Color('#fff6e0');
  const Rmax = poly.inr * 0.8, th = poly.R * (o.thickness ?? 0.011);
  // trails: a thin streak behind every star (instanced), dim at its tail
  const geo = new THREE.CylinderGeometry(1, 1, 1, 5, 4, true).translate(0, 0.5, 0);
  const col = new Float32Array(geo.attributes.position.count * 3);
  for (let i = 0; i < geo.attributes.position.count; i++) { const t = geo.attributes.position.getY(i), v = 0.05 + 0.95 * t * t * t; col.set([v, v, v], i * 3); }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const trails = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true }), N);
  // flares: glowing heads, drawn over everything as pure light
  const pos = new Float32Array(N * 3), fcol = new Float32Array(N * 3);
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  pg.setAttribute('color', new THREE.BufferAttribute(fcol, 3).setUsage(THREE.DynamicDrawUsage));
  const flares = new THREE.Points(pg, lightBlend(new THREE.PointsMaterial({ map: glowTexture(), vertexColors: true, size: 1, sizeAttenuation: true, transparent: true, depthTest: false, depthWrite: false })));
  flares.renderOrder = 20;
  const group = new THREE.Group();
  group.add(trails, flares);
  for (const m of [trails, flares]) { m.frustumCulled = false; m.layers.enableAll(); }
  const dirs = [], speeds = [];
  for (let i = 0; i < stars; i++) {
    const y = 1 - (2 * (i + 0.5)) / stars, rad = Math.sqrt(1 - y * y), a = i * 2.399963;
    dirs.push(new THREE.Vector3(Math.cos(a) * rad, y, Math.sin(a) * rad)); speeds.push(0.8 + 0.35 * ((i * 7919) % 97) / 97);
  }
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const down = new THREE.Vector3(), inv = new THREE.Matrix4(), head = new THREE.Vector3(), tail = new THREE.Vector3(), c = new THREE.Color();
  const spin = new THREE.Quaternion(), d = new THREE.Vector3(), e = new THREE.Euler();
  let created = null; // the first time the die is actually drawn
  // where a star is t seconds after the burst: quick at first, drifting slower and slower, drooping under gravity
  const at = (out, dir, sp, t) => {
    const r = Rmax * sp * (1 - Math.exp(-0.42 * t)) / (1 - Math.exp(-0.42 * life * 0.8));
    return out.copy(dir).multiplyScalar(r).addScaledVector(down, Rmax * 0.28 * t * t / (life * life));
  };
  const hide = (i) => { M.makeScale(0, 0, 0); trails.setMatrixAt(i, M); pos.set([0, 0, 0], i * 3); fcol.set([0, 0, 0], i * 3); };
  trails.onBeforeRender = (renderer, scene, camera) => {
    created ??= performance.now() / 1000;
    const now = performance.now() / 1000 - created - first;
    // gravity points at the world's floor, seen from inside the die
    inv.copy(group.matrixWorld).invert();
    down.set(0, -1, 0).transformDirection(inv);
    const ws = group.matrixWorld.getMaxScaleOnAxis();
    // PointsMaterial sizes ignore the lens: scale by it so a flare keeps the same size on the die at any zoom
    flares.material.size = poly.R * (o.flare ?? 0.09) * ws * (camera?.projectionMatrix?.elements[5] || 2.4);
    for (let slot = 0; slot < shells; slot++) {
      const base = slot * per;
      // the latest shell using this slot
      const k = slot + shells * Math.floor((now / period - slot) / shells), t = now - k * period;
      if (k < 0 || t < 0 || t > rise + life) { for (let i = 0; i < per; i++) hide(base + i); continue; }
      const color = palette[k % palette.length];
      spin.setFromEuler(e.set(k * 1.7, k * 2.9, k * 0.6));
      const lean = new THREE.Vector3(Math.sin(k * 2.3), 0, Math.cos(k * 2.3)).multiplyScalar(0.25); // shells rise a little off-centre
      if (t < rise) {
        // the shell rising from the bottom of the die, trailing sparks
        for (let i = 0; i < stars; i++) hide(base + i);
        const u = t / rise;
        head.copy(down).multiplyScalar(-Rmax * (u * (2 - u) - 1) * 0.85).addScaledVector(lean, Rmax * u);
        tail.copy(down).multiplyScalar(Rmax * 0.85);
        const len = head.distanceTo(tail) * 0.55;
        d.subVectors(head, tail).normalize();
        q.setFromUnitVectors(Y, d); S.set(th * 1.3, Math.max(1e-4, len), th * 1.3);
        trails.setMatrixAt(base + stars, M.compose(P.copy(head).addScaledVector(d, -len), q, S));
        trails.setColorAt(base + stars, c.copy(white).multiplyScalar(1.2));
        pos.set([head.x, head.y, head.z], (base + stars) * 3); fcol.set([0.8, 0.68, 0.45], (base + stars) * 3);
        continue;
      }
      hide(base + stars);
      const a = t - rise, f = a / life;
      const centre = lean.clone().multiplyScalar(Rmax);
      // colour: white-hot at the burst, the shell's colour, then embers; a twinkle as it burns out
      const fade = f < 0.6 ? 1 : Math.max(0, 1 - (f - 0.6) / 0.4);
      for (let i = 0; i < stars; i++) {
        d.copy(dirs[i]).applyQuaternion(spin);
        at(head, d, speeds[i], a).add(centre); at(tail, d, speeds[i], Math.max(0, a - 0.9)).add(centre);
        const len = head.distanceTo(tail);
        if (len > 1e-5) q.setFromUnitVectors(Y, P.subVectors(head, tail).normalize());
        S.set(th * fade, Math.max(1e-4, len), th * fade);
        trails.setMatrixAt(base + i, M.compose(tail, q, S));
        c.copy(white).lerp(color, Math.min(1, a / 1.2)).lerp(ember, Math.max(0, (f - 0.55) / 0.45));
        const tw = f > 0.65 ? 0.55 + 0.45 * Math.sin(now * 37 + i * 13.1) : 1;
        trails.setColorAt(base + i, c.clone().multiplyScalar(1.2 * fade));
        pos.set([head.x, head.y, head.z], (base + i) * 3);
        fcol.set([c.r * 0.7 * fade * tw, c.g * 0.7 * fade * tw, c.b * 0.7 * fade * tw], (base + i) * 3);
      }
    }
    trails.instanceMatrix.needsUpdate = true;
    if (trails.instanceColor) trails.instanceColor.needsUpdate = true;
    pg.attributes.position.needsUpdate = true; pg.attributes.color.needsUpdate = true;
  };
  for (let i = 0; i < N; i++) { trails.setColorAt(i, white); hide(i); }
  // Dice So Nice keeps rendering only while a die has an animation mixer: present a no-op one
  group.mixer = { update() {} };
  group.userData.restart = () => { created = null; }; // fire again now (previews, tests)
  return group;
}

// ---------- elemental pieces ----------
// Smooth value noise, precomputed into a tiling 3D texture: one texture fetch per octave instead of eight sin()
// hashes. Volumes and envelopes sample noise dozens of times per pixel, so this is most of their cost.
// (Period: 16 noise units. Any shader built with shaderMaterial() that uses NOISE gets the texture bound.)
const NOISE_P = 16, NOISE_RES = 64;
let noiseTex = null;
export function noiseTexture() {
  if (noiseTex) return noiseTex;
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const lat = new Float32Array(NOISE_P ** 3).map(rnd);
  const L = (x, y, z) => lat[((z & 15) * NOISE_P + (y & 15)) * NOISE_P + (x & 15)];
  const sm = (t) => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
  const data = new Uint16Array(NOISE_RES ** 3), step = NOISE_P / NOISE_RES;
  for (let k = 0, o = 0; k < NOISE_RES; k++) for (let j = 0; j < NOISE_RES; j++) for (let i = 0; i < NOISE_RES; i++, o++) {
    const x = (i + 0.5) * step, y = (j + 0.5) * step, z = (k + 0.5) * step;
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = sm(x - xi), fy = sm(y - yi), fz = sm(z - zi);
    const v = mix(
      mix(mix(L(xi, yi, zi), L(xi + 1, yi, zi), fx), mix(L(xi, yi + 1, zi), L(xi + 1, yi + 1, zi), fx), fy),
      mix(mix(L(xi, yi, zi + 1), L(xi + 1, yi, zi + 1), fx), mix(L(xi, yi + 1, zi + 1), L(xi + 1, yi + 1, zi + 1), fx), fy), fz);
    data[o] = THREE.DataUtils.toHalfFloat(v);
  }
  noiseTex = new THREE.Data3DTexture(data, NOISE_RES, NOISE_RES, NOISE_RES);
  noiseTex.format = THREE.RedFormat; noiseTex.type = THREE.HalfFloatType;
  noiseTex.minFilter = noiseTex.magFilter = THREE.LinearFilter;
  noiseTex.wrapS = noiseTex.wrapT = noiseTex.wrapR = THREE.RepeatWrapping;
  noiseTex.unpackAlignment = 1; noiseTex.generateMipmaps = false;
  noiseTex.needsUpdate = true;
  return noiseTex;
}
/** The same noise computed in the shader: smooth at any zoom. For thin features (pow(ridge, 30) filaments) the baked
 * texture's trilinear creases show as banded ripples; use this there, and NOISE everywhere else (much cheaper). */
export const NOISE_ALU = `float fh(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float fn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(fh(i), fh(i+vec3(1,0,0)), f.x), mix(fh(i+vec3(0,1,0)), fh(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(fh(i+vec3(0,0,1)), fh(i+vec3(1,0,1)), f.x), mix(fh(i+vec3(0,1,1)), fh(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p){ return 0.55 * fn(p) + 0.3 * fn(p * 2.1 + 3.7) + 0.15 * fn(p * 4.3 + 9.1); }`;
export const NOISE = `uniform highp sampler3D uNoiseTex;
  float fh(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float fn(vec3 p){ return texture(uNoiseTex, p * ${(1 / NOISE_P).toFixed(4)}).r; }
  float fbm(vec3 p){ return 0.55 * fn(p) + 0.3 * fn(p * 2.1 + 3.7) + 0.15 * fn(p * 4.3 + 9.1); }`;
export const clock = () => performance.now() / 1000;

/**
 * Living flames around the die: shells of its own shape burning outward, fire rising in world space (so it climbs
 * whichever way the die lies). Flames show at the silhouette and fade where a face looks at you: numbers stay clear.
 */
function flames(poly, o, geometry) {
  const group = new THREE.Group(), cols = (o.colors || ['#fff1b0', '#ffb13b', '#ff5a1a', '#8f1a08']).map((c) => new THREE.Color(c));
  const shells = o.shells || 4, reach = o.reach ?? 0.32, unit = poly.R / 1.25;
  for (let i = 0; i < shells; i++) {
    const k = i / Math.max(1, shells - 1), sc = 1.015 + reach * 0.25 * (0.3 + k);
    const mat = (o.dark ? (m) => m : lightBlend)(shaderMaterial({
      uniforms: { uTime: { value: 0 }, uShell: { value: k }, uUnit: { value: unit }, uReach: { value: reach }, uC0: { value: cols[0] }, uC1: { value: cols[1] }, uC2: { value: cols[2] }, uC3: { value: cols[3] }, uIntensity: { value: o.intensity ?? 1.6 } },
      vertexShader: `uniform float uTime; uniform float uShell; uniform float uUnit; uniform float uReach; varying vec3 vW; varying vec3 vN; varying vec3 vV; ${NOISE}
        void main(){
          vec4 w = modelMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix) * normal);
          float s = length(modelMatrix[0].xyz); // die size in world units
          // flicker outward, and lick upward in world space (more on the outer shells)
          float n = fn(w.xyz / (s * uUnit) * 2.5 + vec3(0.0, -uTime * 2.2, uShell * 3.0));
          w.xyz += vN * s * uUnit * uReach * 0.25 * n * (0.4 + uShell);
          w.y += s * uUnit * uReach * (0.15 + 0.6 * uShell) * max(0.0, vN.y + 0.35) * n;
          vW = w.xyz / (s * uUnit); vV = normalize(cameraPosition - w.xyz);
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float uTime; uniform float uShell; uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3; uniform float uIntensity;
        varying vec3 vW; varying vec3 vN; varying vec3 vV; ${NOISE}
        void main(){
          float facing = abs(dot(normalize(vN), normalize(vV)));
          float rim = pow(max(0.0, 1.0 - facing), 1.6);                       // fire at the silhouette, clear over the numbers
          float f = fbm(vW * vec3(3.0, 1.6, 3.0) + vec3(0.0, -uTime * 2.6, 0.0)); // tongues rising
          float heat = f * (0.55 + 0.9 * rim) - 0.25 * uShell;
          float a = smoothstep(0.42 + 0.1 * uShell, 0.75, heat) * (0.25 + 0.75 * rim);
          vec3 c = heat > 0.75 ? mix(uC1, uC0, clamp((heat - 0.75) / 0.25, 0.0, 1.0)) : heat > 0.6 ? mix(uC2, uC1, (heat - 0.6) / 0.15) : mix(uC3, uC2, clamp((heat - 0.45) / 0.15, 0.0, 1.0));
          gl_FragColor = vec4(max(c * uIntensity, 0.0), clamp(a, 0.0, 1.0));
        }`,
      transparent: true, depthWrite: false, side: THREE.FrontSide,
    }));
    // dark flames (shadow, smoke) blend normally: additive light can't darken
    const m = new THREE.Mesh(geometry.clone().scale(sc, sc, sc), mat);
    m.renderOrder = 12 + i; m.frustumCulled = false; m.layers.enableAll();
    if (i === 0) m.onBeforeRender = () => { const t = clock(); group.children.forEach((c) => (c.material.uniforms.uTime.value = t)); };
    group.add(m);
  }
  group.mixer = { update() {} };
  return group;
}

/** Lightning arcing inside the die between random points of its inner sphere, flickering on and off. */
function lightning(poly, o) {
  const group = new THREE.Group(), color = new THREE.Color(o.color || '#b8e0ff').multiplyScalar(o.intensity ?? 4);
  const R = poly.inr * 0.82, th = poly.R * (o.thickness ?? 0.014), bolts = o.bolts || 3;
  const mat = new THREE.MeshBasicMaterial({ color });
  const flash = new THREE.Mesh(new THREE.SphereGeometry(poly.inr * 0.35, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(o.flash || '#5f8fff') }));
  if (o.surface || o.noFlash) flash.material.visible = false;
  flash.layers.enableAll();
  group.add(flash);
  const live = [];
  const rnd = () => new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
  const near = poly.verts.map((v, i) => poly.verts.map((w, j) => [j, v.distanceTo(w)]).filter(([j]) => j !== i).sort((x, y) => x[1] - y[1]).slice(0, 3).map(([j]) => j));
  const bolt = () => {
    let a = rnd().multiplyScalar(R), b = rnd().multiplyScalar(R);
    if (o.surface) { // crawl over the die: corner to a neighbouring corner, or leap off into the air
      const i = Math.floor(Math.random() * poly.verts.length);
      a = poly.verts[i].clone().multiplyScalar(1.03);
      b = Math.random() < 0.3 ? a.clone().multiplyScalar(1.35).add(rnd().multiplyScalar(poly.R * 0.2)) : poly.verts[near[i][Math.floor(Math.random() * 3)]].clone().multiplyScalar(1.03);
    }
    const span = a.distanceTo(b), pts = [];
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const t = i / n, p = a.clone().lerp(b, t);
      if (i > 0 && i < n) p.add(rnd().multiplyScalar(span * 0.12 * Math.sin(Math.PI * t)));
      pts.push(p);
    }
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1), 40, th, 4), mat);
    m.layers.enableAll(); m.frustumCulled = false;
    return m;
  };
  let next = 0;
  flash.onBeforeRender = () => {
    const t = clock();
    if (t >= next) {
      for (const m of live) { group.remove(m); m.geometry.dispose(); }
      live.length = 0;
      const burst = Math.random() < 0.35; // now and then the whole die lights up
      for (let i = 0; i < (burst ? bolts + 2 : 1 + Math.floor(Math.random() * bolts)); i++) { const m = bolt(); live.push(m); group.add(m); }
      next = t + (burst ? 0.18 : 0.06 + Math.random() * 0.35);
      flash.userData.peak = t; flash.userData.burst = burst;
    }
    const age = t - (flash.userData.peak || 0), k = Math.max(0, 1 - age / 0.25) * (flash.userData.burst ? 1 : 0.4);
    flash.material.color.set(o.flash || '#5f8fff').multiplyScalar(0.15 + 1.6 * k);
    for (const m of live) m.visible = age < 0.12 || Math.random() < 0.5; // flicker
  };
  flash.frustumCulled = false;
  group.mixer = { update() {} };
  return group;
}

/** An eldritch vortex: motes spiralling into a dark heart, slowly turning; a faint glow rims the void. */
function vortex(poly, o) {
  const group = new THREE.Group(), n = o.motes || 120, R = poly.inr * 0.85;
  const cols = (o.colors || ['#7dff9b', '#b27dff']).map((c) => new THREE.Color(c));
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), seed = [];
  for (let i = 0; i < n; i++) { seed.push([Math.random(), Math.random(), Math.random()]); const c = cols[i % cols.length]; col.set([c.r * 0.7, c.g * 0.7, c.b * 0.7], i * 3); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const motes = new THREE.Points(g, lightBlend(new THREE.PointsMaterial({ map: glowTexture(), vertexColors: true, size: 1, transparent: true, depthTest: false, depthWrite: false })));
  motes.renderOrder = 20; motes.frustumCulled = false; motes.layers.enableAll();
  const heart = new THREE.Mesh(new THREE.SphereGeometry(poly.inr * 0.2, 24, 16), new THREE.MeshBasicMaterial({ color: '#050208' }));
  const halo = new THREE.Mesh(new THREE.TorusGeometry(poly.inr * 0.23, poly.inr * 0.025, 8, 48), new THREE.MeshBasicMaterial({ color: cols[0].clone().multiplyScalar(2) }));
  halo.layers.enableAll();
  group.add(heart, halo, motes);
  motes.onBeforeRender = (r, sc, camera) => {
    const t = clock(), ws = group.matrixWorld.getMaxScaleOnAxis();
    motes.material.size = poly.R * (o.size ?? 0.035) * ws * (camera?.projectionMatrix?.elements[5] || 2.4);
    for (let i = 0; i < n; i++) {
      const [a, b, c] = seed[i], life = (t * (0.08 + 0.05 * c) + a) % 1; // each mote falls inward, then starts again
      const r = R * (1 - life) * (0.3 + 0.7 * b) + poly.inr * 0.22, ang = a * 40 + t * (0.6 + 1.4 * (1 - life)) * 1.5;
      const y = (b - 0.5) * R * 0.5 * (1 - life);
      pos.set([Math.cos(ang) * r, y, Math.sin(ang) * r], i * 3);
    }
    g.attributes.position.needsUpdate = true;
    halo.lookAt(camera.position); // the void's rim always faces you
    halo.quaternion.premultiply(group.getWorldQuaternion(new THREE.Quaternion()).invert());
  };
  group.mixer = { update() {} };
  return group;
}

/** Holy light: thin rays radiating from a bright heart, slowly turning and breathing. */
function rays(poly, o) {
  const group = new THREE.Group(), n = o.rays || 24, color = new THREE.Color(o.color || '#ffe6a8');
  const geo = new THREE.ConeGeometry(poly.R * (o.width ?? 0.05), poly.inr * 0.85, 6, 1, true).translate(0, poly.inr * 0.425, 0);
  const col = new Float32Array(geo.attributes.position.count * 3);
  for (let i = 0; i < geo.attributes.position.count; i++) { const t = 1 - geo.attributes.position.getY(i) / (poly.inr * 0.85); col.set([t, t, t], i * 3); }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const beams = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, color: color.clone().multiplyScalar(o.intensity ?? 3) }), n);
  const dirs = [];
  for (let i = 0; i < n; i++) { const y = 1 - (2 * (i + 0.5)) / n, rad = Math.sqrt(1 - y * y), a = i * 2.399963; dirs.push(new THREE.Vector3(Math.cos(a) * rad, y, Math.sin(a) * rad)); }
  const heart = new THREE.Mesh(new THREE.SphereGeometry(poly.inr * 0.18, 20, 14), new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(2.5) }));
  for (const m of [beams, heart]) { m.layers.enableAll(); m.frustumCulled = false; }
  group.add(beams, heart);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), spin = new THREE.Quaternion(), Z = new THREE.Vector3();
  heart.onBeforeRender = () => {
    const t = clock();
    spin.setFromAxisAngle(Y, t * 0.15);
    for (let i = 0; i < n; i++) {
      const breathe = 0.75 + 0.25 * Math.sin(t * 1.3 + i * 1.7);
      q.setFromUnitVectors(Y, dirs[i].clone().applyQuaternion(spin));
      beams.setMatrixAt(i, M.compose(Z, q, S.set(breathe, 0.7 + 0.3 * breathe, breathe)));
    }
    beams.instanceMatrix.needsUpdate = true;
  };
  group.mixer = { update() {} };
  return group;
}

/**
 * Thunder (sound): shockwaves booming out of the die — shells of its own shape that swell past its faces and fade,
 * lit only at their rims so the numerals stay readable. A double beat, like a heartbeat of thunder.
 */
function waves(poly, o, geometry) {
  const group = new THREE.Group(), color = new THREE.Color(o.color || '#bfe3ff'), n = o.rings || 4, period = o.period || 2.4;
  const mats = [];
  for (let i = 0; i < n; i++) {
    const mat = lightBlend(shaderMaterial({
      uniforms: { uColor: { value: color }, uAlpha: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying vec3 vN; varying vec3 vV; void main(){ float rim = pow(max(0.0, 1.0 - abs(dot(normalize(vN), normalize(vV)))), 4.0); gl_FragColor = vec4(uColor * 1.6, rim * uAlpha); }',
      transparent: true, depthWrite: false, side: THREE.FrontSide,
    }));
    // spheres: a sound wave is round whatever the die's shape, and its rim fades smoothly
    const m = new THREE.Mesh(new THREE.SphereGeometry(poly.R * 0.95, 48, 32), mat);
    m.renderOrder = 14; m.frustumCulled = false; m.layers.enableAll();
    group.add(m); mats.push(m);
  }
  mats[0].onBeforeRender = () => {
    const t = clock();
    mats.forEach((m, i) => {
      const beat = i % 2 ? 0.28 : 0; // two booms close together, then quiet
      const a = ((t - beat - Math.floor(i / 2) * period * 0.5) % period + period) % period / period;
      const s = 0.9 + (o.reach ?? 0.8) * Math.pow(a, 0.6);
      m.scale.setScalar(s);
      m.material.uniforms.uAlpha.value = (1 - a) * (1 - a) * (o.intensity ?? 0.7);
    });
  };
  group.mixer = { update() {} };
  return group;
}

/**
 * A die MADE of its element: its whole volume is fire, lightning, light or void. An opaque inner body seen through
 * the die's clear skin (transmission), ray-marched so it reads as a volume, not a painted surface. The numerals
 * stay solid on the skin. Elements: fire (rises in world space), lightning (crackling arcs), light (radiant), void.
 */
const BODY_SAMPLES = {
  fire: `vec3 sampleK(vec3 q){
      float n = fbm(q * 2.4 - uUp * uTime * 1.5 + vec3(0.0, 0.0, uTime * 0.15));
      float heat = n * 1.35 - 0.28 * (dot(q, uUp) + 1.0) * 0.5 + 0.25 * (1.0 - length(q));
      vec3 c = heat > 0.85 ? mix(uC1, uC0, clamp((heat - 0.85) / 0.25, 0.0, 1.0)) : heat > 0.6 ? mix(uC2, uC1, (heat - 0.6) / 0.25) : mix(uC3 * 0.5, uC2, clamp((heat - 0.3) / 0.3, 0.0, 1.0));
      return c * (0.55 + 0.75 * heat); }`,
  lightning: `vec3 sampleK(vec3 q){
      float tq = floor(uTime * 9.0) / 9.0;                       // arcs jump rather than glide
      float r1 = pow(max(0.0, ridge(q * 1.8 + vec3(tq * 1.7, tq * 0.9, -tq))), 60.0);
      float r2 = pow(max(0.0, ridge(q * 3.4 + vec3(-tq, tq * 2.1, tq * 1.3) + 5.0)), 80.0) * 0.6;
      float plasma = fbm(q * 2.0 + uTime * 0.6);
      float flash = step(0.9, fh(vec3(floor(uTime * 6.0)))) * 0.5;
      return uC3 * (0.3 + 0.4 * plasma) + uC2 * plasma * plasma * 0.35 + uC0 * (r1 + r2) * 5.0 + uC1 * flash * 0.6; }`,
  light: `vec3 sampleK(vec3 q){
      float l = length(q);
      vec3 d = normalize(q + 1e-4);
      float rays = pow(max(0.0, fn(d * 7.0 + vec3(uTime * 0.18, -uTime * 0.11, 0.0))), 5.0);
      float shimmer = fbm(q * 1.8 + uTime * 0.12);
      vec3 c = mix(uC3, uC1, 0.45 + 0.35 * shimmer) * 0.5 + uC0 * pow(max(0.0, 1.0 - l), 2.0) * 0.8 + uC0 * rays * smoothstep(0.05, 0.8, l) * 2.2;
      return c; }`,
  storm: `vec3 sampleK(vec3 q){
      // churning thundercloud, lit from inside on every boom (same clock as the thunder piece: period 3.2, beats 0 and 0.42)
      float P = 3.2; float k = floor(uTime / P); float a = uTime - k * P;
      float env = exp(-a * 5.0) + 0.65 * step(0.42, a) * exp(-(a - 0.42) * 5.0);
      vec3 src = (vec3(fh(vec3(k, 1.0, 2.0)), fh(vec3(k, 3.0, 4.0)), fh(vec3(k, 5.0, 6.0))) - 0.5) * 1.0;
      float cl = fbm(q * 1.9 + vec3(uTime * 0.12, -uTime * 0.05, uTime * 0.08));
      cl = smoothstep(0.25, 0.85, cl);
      float lit = env * 2.2 / (1.0 + 6.0 * dot(q - src, q - src));
      return uC3 * (0.25 + 0.5 * cl) + uC2 * cl * 0.35 + uC0 * cl * lit + uC1 * lit * 0.25; }`,
  sound: `vec3 sampleK(vec3 q){
      // pressure waves ringing out from the heart of a resonating crystal; they surge on each boom (period 2.4 s, beats 0 and 0.35 s)
      float P = 4.0; float a = uTime - floor(uTime / P) * P;
      float env = exp(-a * 4.0) + 0.7 * step(0.35, a) * exp(-(a - 0.35) * 4.0);
      float r = length(q);
      float bands = pow(max(0.0, 0.5 + 0.5 * sin(r * 16.0 - uTime * 5.0 - env * 6.0)), 5.0);
      float fade = smoothstep(1.05, 0.15, r);
      float haze = fbm(q * 1.7 + uTime * 0.1);
      return uC3 * 0.35 + uC2 * haze * 0.3 + uC0 * bands * fade * (0.28 + 1.4 * env) + uC1 * env * fade * 0.25; }`,
  fracture: `
    vec3 h3(vec3 p){ return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
    vec3 sampleK(vec3 q){
      // a crystal that cracks from the inside: a blast deep inside, fracture planes racing out from it, then slowly
      // healing, until it cracks again somewhere else (one cycle every 4 s)
      float P = 4.0; float k = floor(uTime / P); float a = uTime - k * P;
      vec3 hit = (h3(vec3(k, 2.0, 7.0)) - 0.5) * 0.9;
      float grow = 1.8 * smoothstep(0.0, 0.35, a), heal = 1.0 - smoothstep(0.9, 2.6, a);
      vec3 p = q * 1.5 + k * 3.7; vec3 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
      for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
        vec3 g = vec3(float(x), float(y), float(z)); vec3 r = g + h3(i + g) - f; float d = dot(r, r);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
      float wall = 1.0 - smoothstep(0.0, 0.025, sqrt(d2) - sqrt(d1));
      float dist = length(q - hit);
      float front = smoothstep(grow, grow - 0.25, dist);
      float flick = 0.75 + 0.25 * fn(vec3(q * 9.0 + uTime * 6.0));
      float blast = exp(-a * 7.0) * 1.6 / (1.0 + 40.0 * dist * dist);
      float body = fbm(q * 1.8 + uTime * 0.05);
      return uC3 * (0.45 + 0.45 * body) + uC2 * body * body * 0.3 + uC0 * wall * front * heal * flick * 2.6 + uC1 * blast; }`,
  void: `vec3 sampleK(vec3 q){
      float tq = floor(uTime * 7.0) / 7.0;
      float veins = pow(max(0.0, ridge(q * 2.2 + vec3(tq * 0.8, -tq * 0.5, tq * 0.3))), 18.0);
      float neb = fbm(q * 1.6 + vec3(uTime * 0.07, 0.0, -uTime * 0.05));
      return uC3 * 0.08 + uC2 * neb * neb * 0.35 + uC1 * veins * 2.2; }`,
};
function body(poly, o, geometry) {
  const kind = BODY_SAMPLES[o.element] ? o.element : 'fire';
  const defaults = { fire: ['#fff4c8', '#ffb53b', '#ff5a14', '#6a1006'], lightning: ['#f2f8ff', '#a8c8ff', '#3b5fd6', '#0a1640'], light: ['#fffaf0', '#ffe6a8', '#f6d690', '#c9a35a'], storm: ['#eaf4ff', '#9fc4ff', '#5a6a8a', '#1a2233'], sound: ['#e9f3ff', '#8fb8ff', '#3c4f86', '#0b1024'], fracture: ['#f4f8ff', '#ffffff', '#8a96aa', '#3a4250'], void: ['#e6b8ff', '#c24dff', '#5a2a9c', '#0a0410'] }[kind];
  const cols = (o.colors || defaults).map((c) => new THREE.Color(c));
  const size = o.size ?? 0.975, R = poly.R * size;
  const mat = shaderMaterial({
    uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uR: { value: R }, uIntensity: { value: o.intensity ?? 1 },
      uC0: { value: cols[0] }, uC1: { value: cols[1] }, uC2: { value: cols[2] }, uC3: { value: cols[3] } },
    vertexShader: 'varying vec3 vObj; void main(){ vObj = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; uniform vec3 uCam; uniform vec3 uUp; uniform float uR; uniform float uIntensity;
      uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3; varying vec3 vObj;
      ${NOISE}
      float ridge(vec3 p){ return 1.0 - abs(fn(p) * 2.0 - 1.0); }
      ${BODY_SAMPLES[kind]}
      void main(){
        // drawn on the far inside faces; march back toward the eye through the volume
        vec3 dir = normalize(uCam - vObj);
        vec3 acc = vec3(0.0);
        for (int i = 0; i < 8; i++) {
          vec3 p = vObj + dir * uR * 1.7 * (float(i) + 0.5) / 8.0;
          if (length(p) > uR * 1.02) break;
          acc += sampleK(p / uR) / 8.0;
        }
        gl_FragColor = vec4(clamp(acc * uIntensity * 1.8, 0.0, 8.0), 1.0); // never negative or NaN-prone
      }`,
    side: THREE.BackSide,
  });
  const m = new THREE.Mesh(geometry.clone().scale(size, size, size), mat);
  const inv = new THREE.Matrix4(), cam = new THREE.Vector3();
  m.onBeforeRender = (r, sc, camera) => {
    inv.copy(m.matrixWorld).invert();
    mat.uniforms.uCam.value.copy(cam.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inv));
    mat.uniforms.uUp.value.set(0, 1, 0).transformDirection(inv);
    mat.uniforms.uTime.value = clock();
  };
  m.frustumCulled = false;
  const g = new THREE.Group(); g.add(m); g.mixer = { update() {} };
  return g;
}

/** A soft corona of light around the die (holy): rim-lit shells, breathing. */
function corona(poly, o, geometry) {
  const g = new THREE.Group(), color = new THREE.Color(o.color || '#ffe6a8');
  const shells = [1.02, 1.06, 1.11].map((sc, i) => {
    const mat = lightBlend(shaderMaterial({
      uniforms: { uColor: { value: color }, uAlpha: { value: 0.5 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying vec3 vN; varying vec3 vV; void main(){ float rim = pow(max(0.0, 1.0 - abs(dot(normalize(vN), normalize(vV)))), 2.2); gl_FragColor = vec4(uColor * 1.5, rim * uAlpha); }',
      transparent: true, depthWrite: false,
    }));
    const m = new THREE.Mesh(geometry.clone().scale(sc, sc, sc), mat);
    m.renderOrder = 13 + i; m.frustumCulled = false; m.layers.enableAll(); g.add(m);
    return m;
  });
  shells[0].onBeforeRender = () => { const t = clock(); shells.forEach((m, i) => (m.material.uniforms.uAlpha.value = (o.intensity ?? 0.4) * (0.55 + 0.45 * Math.sin(t * 1.2 - i * 0.9)) / (1 + i * 0.6))); };
  g.mixer = { update() {} };
  return g;
}

/**
 * Thunder, after the spells that deal it: Thunderwave ("a wave of thunderous force sweeps out", a 15-foot cube) and
 * Shatter ("a sudden loud ringing noise… erupts"). On every boom (a double beat: boom… boom) the die's skin cracks with
 * white light that heals as the ringing fades, a pressure shell bursts off it, and a square wave of force rolls out
 * across the table. Pair it with the "storm" body, which flashes on the same clock.
 */
function thunder(poly, o, geometry) {
  const g = new THREE.Group(), color = new THREE.Color(o.color || '#dcecff'), period = o.period || 3.2, beats = o.beats || [0, 0.42];
  const cracks = shaderMaterial({
    uniforms: { uColor: { value: color }, uGlow: { value: 0 }, uSeed: { value: 0 }, uR: { value: poly.R } },
    vertexShader: 'varying vec3 vQ; uniform float uR; void main(){ vQ = position / uR; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 uColor; uniform float uGlow; uniform float uSeed; varying vec3 vQ;
      vec3 h3(vec3 p){ return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
      void main(){
        vec3 p = vQ * 3.2 + uSeed; vec3 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
          vec3 gg = vec3(float(x), float(y), float(z)); vec3 r = gg + h3(i + gg) - f; float d = dot(r, r);
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
        float edge = sqrt(d2) - sqrt(d1);
        float crack = 1.0 - smoothstep(0.0, 0.07, edge);
        gl_FragColor = vec4(uColor * 1.8, crack * uGlow);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2,
  });
  const skin = new THREE.Mesh(geometry.clone().scale(1.003, 1.003, 1.003), lightBlend(cracks));
  skin.renderOrder = 11; skin.layers.enableAll();
  const rimMat = () => lightBlend(shaderMaterial({
    uniforms: { uColor: { value: color }, uAlpha: { value: 0 } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying vec3 vN; varying vec3 vV; void main(){ float rim = pow(max(0.0, 1.0 - abs(dot(normalize(vN), normalize(vV)))), 4.0); gl_FragColor = vec4(uColor * 1.6, rim * uAlpha); }',
    transparent: true, depthWrite: false, side: THREE.FrontSide,
  }));
  const pulse = new THREE.Mesh(geometry.clone(), rimMat());
  pulse.renderOrder = 12; pulse.layers.enableAll();
  // Thunderwave: a square wave of force, flat on the table, a crisp front with a turbulent wake
  const waveMat = () => lightBlend(shaderMaterial({
    uniforms: { uColor: { value: color }, uAlpha: { value: 0 }, uTime: { value: 0 } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 uColor; uniform float uAlpha; uniform float uTime; varying vec2 vP; ${NOISE}
      void main(){
        float d = max(abs(vP.x), abs(vP.y));                               // square
        float wob = 0.035 * (fn(vec3(vP * 6.0, uTime * 3.0)) - 0.5);
        float front = smoothstep(0.93, 0.985, d + wob) * (1.0 - smoothstep(0.985, 1.0, d + wob));
        float wake = smoothstep(0.55, 0.97, d + wob) * (1.0 - step(1.0, d + wob)) * fn(vec3(vP * 9.0, uTime * 4.0));
        gl_FragColor = vec4(uColor * 1.5, (front + 0.12 * wake * smoothstep(0.75, 0.97, d)) * uAlpha);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  const waves = beats.map(() => { const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), waveMat()); m.renderOrder = 10; m.layers.enableAll(); m.frustumCulled = false; return m; });
  g.add(skin);
  if (!o.cracksOnly) g.add(pulse, ...waves);
  const flat = new THREE.Quaternion(), wq = new THREE.Quaternion(), spin = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
  skin.onBeforeRender = () => {
    const t = clock(), k = Math.floor(t / period), a = t - k * period;
    cracks.uniforms.uSeed.value = (k % 7) * 1.37;
    let glow = 0;
    beats.forEach((b, i) => {
      const s = a - b, strength = i ? 0.7 : 1;
      if (s >= 0) glow += strength * Math.exp(-s * 3.2);
      const w = waves[i];
      if (s >= 0 && s < 1.1) {
        const u = s / 1.1, half = poly.R * (0.95 + 1.9 * strength * Math.pow(u, 0.5));
        g.getWorldQuaternion(wq);
        flat.setFromAxisAngle(Y, k * 0.7 + i * 0.4).multiply(spin.setFromAxisAngle(X, -Math.PI / 2));
        w.quaternion.copy(wq.invert()).multiply(flat);
        w.scale.setScalar(half);
        w.material.uniforms.uAlpha.value = strength * Math.pow(1 - u, 1.5) * (o.intensity ?? 1.1);
        w.material.uniforms.uTime.value = t;
      } else w.material.uniforms.uAlpha.value = 0;
      if (i === 0) { const u = Math.min(1, Math.max(0, s / 0.35)); pulse.scale.setScalar(1.01 + 0.35 * u); pulse.material.uniforms.uAlpha.value = s >= 0 ? (1 - u) * 0.7 : 0; }
    });
    cracks.uniforms.uGlow.value = Math.min(1.2, glow * 1.3) * (o.intensity ?? 1);
  };
  g.mixer = { update() {} };
  return g;
}

/** An eye inside the die (a patron watching): it follows the viewer, darts now and then, its slit pupil breathing. */
function eye(poly, o) {
  const g = new THREE.Group(), r = poly.inr * (o.size ?? 0.55);
  const mat = shaderMaterial({
    uniforms: { uTime: { value: 0 }, uIris: { value: new THREE.Color(o.iris || '#d14dff') }, uIris2: { value: new THREE.Color(o.iris2 || '#7dff9b') }, uDilate: { value: 0.5 }, uOpen: { value: 0 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform float uTime; uniform vec3 uIris; uniform vec3 uIris2; uniform float uDilate; uniform float uOpen; varying vec3 vP; ${NOISE}
      float ridge(vec3 p){ return 1.0 - abs(fn(p) * 2.0 - 1.0); }
      void main(){
        vec2 v = vP.xy; float d = length(v); float front = step(0.0, vP.z);
        float ang = atan(v.y, v.x);
        // sclera: near-black, threaded with glowing veins
        vec3 c = vec3(0.02, 0.0, 0.04) + uIris * pow(max(0.0, ridge(vP * 4.0 + uTime * 0.05)), 14.0) * 0.8;
        if (front > 0.5 && d < 0.62) {
          float stri = 0.5 + 0.5 * sin(ang * 46.0 + fn(vec3(v * 8.0, uTime * 0.3)) * 5.0);
          vec3 iris = mix(uIris2, uIris, smoothstep(0.1, 0.62, d)) * (0.55 + 0.75 * stri);
          iris += uIris * 2.0 * smoothstep(0.5, 0.62, d) * (1.0 - smoothstep(0.6, 0.62, d));
          float w = (0.05 + 0.12 * uDilate) * (1.0 - (v.y / 0.58) * (v.y / 0.58));
          float pupil = 1.0 - smoothstep(w, w + 0.02, abs(v.x));
          c = mix(iris, vec3(0.0), pupil * step(abs(v.y), 0.58));
        }
        // eyelids: the void closes over it, the opening is an almond
        float lid = uOpen * 0.8 * (1.0 - v.x * v.x);
        if (front < 0.5 || abs(v.y) > lid) c = vec3(0.025, 0.0, 0.045);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 32), mat);
  g.add(ball);
  const target = new THREE.Vector3(), cam = new THREE.Vector3(), q0 = new THREE.Quaternion();
  let nextDart = 0, dart = new THREE.Vector3(), born = null;
  const driver = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  driver.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)); driver.frustumCulled = false; g.add(driver);
  driver.onBeforeRender = (rr, sc, camera) => {
    const t = clock();
    mat.uniforms.uTime.value = t;
    mat.uniforms.uDilate.value = 0.5 + 0.5 * Math.sin(t * 0.8);
    // closed most of the time; every `every` seconds it opens, looks around, and closes again
    born ??= t;
    const every = o.every || 9, u = (t - born + every - (o.first ?? 1.5)) % every, show = o.open || 2.8;
    const open = u < 0.35 ? u / 0.35 : u < show ? 1 : u < show + 0.35 ? 1 - (u - show) / 0.35 : 0;
    mat.uniforms.uOpen.value = open * open * (3 - 2 * open);
    ball.visible = open > 0.005;
    cam.setFromMatrixPosition(camera.matrixWorld);
    if (t > nextDart) { nextDart = t + 1.2 + Math.random() * 2.5; const dist = cam.distanceTo(ball.getWorldPosition(target)); dart.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(Math.random() < 0.6 ? 0 : dist * 0.5); }
    q0.copy(ball.quaternion);
    ball.lookAt(target.copy(cam).add(dart));
    ball.quaternion.slerp(q0, 0); // look straight away, then ease
    const want = ball.quaternion.clone(); ball.quaternion.copy(q0).slerp(want, 0.18);
  };
  ball.frustumCulled = false;
  g.mixer = { update() {} };
  return g;
}

// soft cloud puff (canvas), shared
let puffTex = null;
export function puffTexture() {
  if (puffTex) return puffTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  for (let i = 0; i < 14; i++) {
    const cx = 64 + (Math.random() - 0.5) * 56, cy = 60 + (Math.random() - 0.5) * 34, r = 18 + Math.random() * 24;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.6, 'rgba(255,255,255,0.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  }
  return (puffTex = new THREE.CanvasTexture(c));
}
/** Children of the returned group live in a level, world-aligned frame around the die (y = up), whatever its tilt. */
function levelFrame(g) {
  const lv = new THREE.Group(), wq = new THREE.Quaternion();
  lv.userData.level = () => { g.getWorldQuaternion(wq); lv.quaternion.copy(wq.invert()); };
  g.add(lv);
  return lv;
}

/**
 * Thunder: a thunderhead. Storm clouds billow in a ring around the die (the top face stays clear) and flash from
 * inside; on every clap (boom… boom) they are blown outward by a shock ring, then gather again. Pair with the
 * "storm" body, which flashes on the same clock (period 3.2 s, beats at 0 and 0.42 s).
 */
function storm(poly, o) {
  const g = new THREE.Group(), lv = levelFrame(g), R = poly.R, period = 3.2, beats = [0, 0.42];
  const base = new THREE.Color(o.color || '#4a5670'), lit = new THREE.Color(o.flash || '#f2f7ff');
  const n = o.puffs || 34, puffs = [];
  for (let i = 0; i < n; i++) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTexture(), color: base.clone(), transparent: true, depthWrite: false, opacity: 0.9 }));
    m.userData = { a: (i / n) * Math.PI * 2 + Math.random() * 0.3, r: R * (1.0 + Math.random() * 0.75), y: R * (Math.random() * 0.6 - 0.5), s: R * (0.9 + Math.random() * 0.6), spin: (Math.random() < 0.5 ? -1 : 1) * (0.08 + Math.random() * 0.1), ph: Math.random() * 6, glow: Math.random(), shade: 0.55 + Math.random() * 0.55 };
    m.renderOrder = 9; lv.add(m); puffs.push(m);
  }
  const flash = new THREE.Sprite(lightBlend(new THREE.SpriteMaterial({ map: glowTexture(), color: lit.clone(), transparent: true, depthWrite: false, depthTest: false, opacity: 0 })));
  flash.renderOrder = 8; lv.add(flash);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 96), lightBlend(new THREE.MeshBasicMaterial({ color: lit.clone(), transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide })));
  ring.rotation.x = -Math.PI / 2; ring.renderOrder = 10; ring.layers.enableAll(); lv.add(ring);
  const driver = puffs[0], c = new THREE.Color();
  driver.onBeforeRender = () => {
    lv.userData.level();
    const t = clock(), k = Math.floor(t / period), a = t - k * period;
    let blow = 0, fl = 0;
    beats.forEach((b, i) => { const s = a - b, st = i ? 0.65 : 1; if (s >= 0) { blow += st * (1 - Math.exp(-s * 9)) * Math.exp(-s * 1.4); fl += st * Math.exp(-s * 6); } });
    for (const m of puffs) {
      const d = m.userData, ang = d.a + t * d.spin, r = d.r * (1 + 0.55 * blow);
      m.position.set(Math.cos(ang) * r, d.y + Math.sin(t * 0.6 + d.ph) * R * 0.05, Math.sin(ang) * r);
      m.scale.setScalar(d.s * (1 + 0.08 * Math.sin(t * 0.9 + d.ph)) * (1 + 0.25 * blow));
      // a flicker of lightning inside a few clouds between claps, the whole storm lit on a clap
      const inner = d.glow > 0.7 ? Math.max(0, Math.sin(t * 7 + d.ph * 7)) ** 24 : 0;
      m.material.color.copy(c.copy(base).multiplyScalar(d.shade).lerp(lit, Math.min(1, fl * (0.55 + 0.45 * d.glow) + inner)));
      m.material.opacity = 0.95 * (1 - 0.4 * blow);
    }
    flash.scale.setScalar(R * (2.6 + 2.6 * fl)); flash.material.opacity = Math.min(1, fl * 1.2);
    const s0 = a, u = Math.min(1, s0 / 0.9);
    ring.scale.setScalar(R * (1.1 + 1.8 * Math.pow(u, 0.5))); ring.material.opacity = s0 < 0.9 ? (1 - u) * (1 - u) * 0.9 : 0;
  };
  g.mixer = { update() {} };
  return g;
}

/** Holy radiance: beams of light fanning out across the table from the die, slowly turning, and a warm glow. */
function radiance(poly, o) {
  const g = new THREE.Group(), lv = levelFrame(g), R = poly.R, color = new THREE.Color(o.color || '#ffe7a8');
  const n = o.beams || 16;
  const beamMat = lightBlend(shaderMaterial({
    uniforms: { uColor: { value: color }, uAlpha: { value: o.intensity ?? 0.9 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv; void main(){ float across = 1.0 - abs(vUv.x * 2.0 - 1.0); float a = smoothstep(0.0, 1.0, across) * pow(max(0.0, 1.0 - vUv.y), 2.2) * smoothstep(0.0, 0.2, vUv.y); gl_FragColor = vec4(uColor * 1.5, a * uAlpha); }',
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  }));
  const geo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const beams = [];
  const fan = new THREE.Group(); lv.add(fan);
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(geo, beamMat);
    m.userData = { a: (i / n) * Math.PI * 2 + Math.random() * 0.3, w: R * (o.width ?? 0.8) * (0.8 + Math.random() * 0.5), l: R * (1.0 + Math.random() * 0.7), ph: Math.random() * 6 };
    m.renderOrder = 8; m.frustumCulled = false; m.layers.enableAll(); fan.add(m); beams.push(m);
  }
  // the die hides the glow's centre (depth tested), so the light spills around it without washing out its faces
  const glow = new THREE.Sprite(lightBlend(new THREE.SpriteMaterial({ map: glowTexture(), color: color.clone().multiplyScalar(1.2), transparent: true, depthWrite: false, depthTest: !o.overDie, opacity: 0.55 })));
  glow.renderOrder = 7; lv.add(glow);
  const e = new THREE.Euler();
  beams[0].onBeforeRender = () => {
    lv.userData.level();
    const t = clock();
    fan.rotation.y = t * 0.12;
    for (const m of beams) {
      const d = m.userData, len = d.l * (0.8 + 0.2 * Math.sin(t * 1.1 + d.ph));
      // lying flat, pointing outward from the die's centre
      m.quaternion.setFromEuler(e.set(-Math.PI / 2, 0, d.a - Math.PI / 2, 'YXZ'));
      m.quaternion.setFromEuler(e.set(0, d.a, 0)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)));
      m.scale.set(d.w, len + R * 0.6, 1);
    }
    glow.scale.setScalar(R * (3.6 + 0.3 * Math.sin(t * 1.3))); glow.material.opacity = 0.45 + 0.1 * Math.sin(t * 1.3);
  };
  g.mixer = { update() {} };
  return g;
}

// 1D value noise for the plasma filaments
const n1 = (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f), h = (k) => { const v = Math.sin(k * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }; return h(i) * (1 - u) + h(i + 1) * u; };

/**
 * Lightning: a plasma globe. A white-hot core at the heart of the die, filaments of lightning reaching from it to the
 * inside of the faces, wandering, forking and flickering, glowing where they touch. Opaque (so they show through the
 * die's glass) and on the glow layer (so they bloom).
 */
function plasma(poly, o) {
  const g = new THREE.Group(), N = o.filaments || 9, SEG = 22, FORK = 9, R = poly.R;
  const strands = []; // [main, forkA, forkB] per filament, each a list of points
  for (let i = 0; i < N; i++) strands.push(SEG + 1, FORK + 1, FORK + 1);
  const total = strands.reduce((a, b) => a + b, 0);
  const pos = new Float32Array(total * 2 * 3), side = new Float32Array(total * 2), idx = [];
  let v = 0;
  for (const k of strands) { for (let j = 0; j < k; j++) { side[(v + j) * 2] = -1; side[(v + j) * 2 + 1] = 1; if (j < k - 1) { const a = (v + j) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } } v += k; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
  geo.setIndex(idx);
  const color = new THREE.Color(o.color || '#cfe2ff'), hot = new THREE.Color('#ffffff');
  const mat = shaderMaterial({
    uniforms: { uColor: { value: color }, uHot: { value: hot } },
    vertexShader: 'attribute float aSide; varying float vSide; void main(){ vSide = aSide; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uColor; uniform vec3 uHot; varying float vSide; void main(){ float a = abs(vSide); if (a > 0.92) discard; gl_FragColor = vec4(mix(uHot, uColor * 1.4, smoothstep(0.0, 0.85, a)), 1.0); }',
    side: THREE.DoubleSide,
  });
  const filaments = new THREE.Mesh(geo, mat);
  filaments.frustumCulled = false; filaments.layers.enableAll();
  const coreR = poly.inr * 0.12;
  const core = new THREE.Mesh(new THREE.SphereGeometry(coreR, 20, 14), new THREE.MeshBasicMaterial({ color: hot.clone().multiplyScalar(1.5) }));
  const halo = new THREE.Mesh(new THREE.SphereGeometry(coreR * 1.7, 20, 14), new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(0.9) }));
  const touch = Array.from({ length: N * 3 }, () => { const m = new THREE.Mesh(new THREE.SphereGeometry(R * 0.035, 10, 8), new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(1.6) })); m.layers.enableAll(); g.add(m); return m; });
  for (const m of [core, halo]) m.layers.enableAll();
  g.add(filaments, core, halo);
  const bases = Array.from({ length: N }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), a = i * 2.399963; return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r); });
  // distance from the centre to the die's inside wall along d
  const wall = (d) => { let best = Infinity; for (const p of poly.planes) { const nd = p.n.dot(d); if (nd > 1e-4) best = Math.min(best, p.d / nd); } return best * 0.97; };
  const cam = new THREE.Vector3(), inv = new THREE.Matrix4(), d = new THREE.Vector3(), u = new THREE.Vector3(), w = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Vector3(), tan = new THREE.Vector3(), sd = new THREE.Vector3(), view = new THREE.Vector3();
  const width = R * (o.width ?? 0.03);
  let vtx = 0;
  const strand = (pts, wid) => {
    for (let j = 0; j < pts.length; j++) {
      const a = pts[Math.max(0, j - 1)], b = pts[Math.min(pts.length - 1, j + 1)];
      tan.subVectors(b, a).normalize(); view.subVectors(cam, pts[j]).normalize(); sd.crossVectors(tan, view).normalize();
      const ww = wid * (1 - 0.6 * (j / (pts.length - 1)));
      pos.set([pts[j].x - sd.x * ww, pts[j].y - sd.y * ww, pts[j].z - sd.z * ww, pts[j].x + sd.x * ww, pts[j].y + sd.y * ww, pts[j].z + sd.z * ww], (vtx + j) * 6);
    }
    vtx += pts.length;
  };
  const path = (from, to, n, amp, seed, t) => {
    const out = [], L = from.distanceTo(to);
    d.subVectors(to, from).normalize();
    u.set(0, 1, 0).cross(d); if (u.lengthSq() < 1e-4) u.set(1, 0, 0).cross(d); u.normalize(); w.crossVectors(d, u);
    const crack = Math.floor(t * (o.crackle || 30));
    for (let j = 0; j <= n; j++) {
      const s = j / n, env = Math.pow(Math.sin(Math.PI * s), 0.8) * amp * L;
      const ju = (n1(s * 3 + t * 0.9 + seed) - 0.5) + 0.45 * (n1(s * 11 + crack * 3.1 + seed * 7) - 0.5);
      const jw = (n1(s * 3 + t * 0.7 + seed + 40) - 0.5) + 0.45 * (n1(s * 11 + crack * 2.3 + seed * 5 + 9) - 0.5);
      out.push(from.clone().lerp(to, s).addScaledVector(u, ju * env).addScaledVector(w, jw * env));
    }
    return out;
  };
  filaments.onBeforeRender = (r, sc, camera) => {
    const t = clock();
    inv.copy(filaments.matrixWorld).invert();
    cam.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inv);
    vtx = 0;
    for (let i = 0; i < N; i++) {
      // each filament's end wanders slowly over the inside of the faces
      const dir = bases[i].clone().add(new THREE.Vector3(n1(t * 0.35 + i * 7) - 0.5, n1(t * 0.3 + i * 13) - 0.5, n1(t * 0.32 + i * 3) - 0.5).multiplyScalar(1.6)).normalize();
      const end = dir.clone().multiplyScalar(wall(dir)), start = dir.clone().multiplyScalar(coreR);
      const main = path(start, end, SEG, 0.3, i * 17.3, t * 1.6);
      const live = n1(t * 6 + i * 5) > 0.25; // filaments snap out and back
      const surge = n1(t * 3.1) > 0.82 ? 1.8 : 1; // now and then the whole globe surges
      const wid = live ? width * surge * (0.55 + 0.9 * n1(t * 40 + i * 3)) : 0;
      strand(main, wid);
      const fp = main[Math.round(SEG * 0.62)];
      for (const sg of [-1, 1]) {
        const fd = dir.clone().addScaledVector(u.set(dir.z, 0, -dir.x).normalize(), sg * 0.45).normalize();
        const fe = fd.clone().multiplyScalar(wall(fd));
        strand(path(fp, fe, FORK, 0.3, i * 31 + sg * 5, t), wid * 0.55);
        const m = touch[i * 3 + (sg > 0 ? 1 : 2)]; m.position.copy(fe); m.visible = live; m.scale.setScalar(0.6);
      }
      touch[i * 3].position.copy(end); touch[i * 3].visible = live;
    }
    geo.attributes.position.needsUpdate = true;
    const pulse = 0.85 + 0.15 * n1(t * 12);
    halo.scale.setScalar(pulse);
  };
  g.mixer = { update() {} };
  return g;
}

/**
 * Thunder, the sound of it: with every boom (boom… boom) the universal sound mark — ))) — bursts from the die's sides:
 * arcs rolling outward and fading, plus one crisp pressure ring. Pair with the "sound" body (pressure waves inside).
 */
function sonic(poly, o) {
  const g = new THREE.Group(), lv = levelFrame(g), R = poly.R, period = 2.4, beats = [0, 0.35];
  const color = new THREE.Color(o.color || '#e6f1ff').multiplyScalar(1.6);
  const sides = o.sides || 4, per = 3, arcs = [];
  const arcGeo = new THREE.RingGeometry(0.965, 1, 48, 1, -Math.PI * 0.18, Math.PI * 0.36);
  for (let b = 0; b < beats.length; b++) for (let sdx = 0; sdx < sides; sdx++) for (let k = 0; k < per; k++) {
    const m = new THREE.Mesh(arcGeo, lightBlend(new THREE.MeshBasicMaterial({ color: color.clone(), transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide })));
    m.rotation.set(-Math.PI / 2, 0, (sdx / sides) * Math.PI * 2 + Math.PI / 4);
    m.userData = { b, k }; m.renderOrder = 10; m.layers.enableAll(); m.frustumCulled = false; lv.add(m); arcs.push(m);
  }
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.95, 1, 96), lightBlend(new THREE.MeshBasicMaterial({ color: color.clone(), transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide })));
  ring.rotation.x = -Math.PI / 2; ring.renderOrder = 10; ring.layers.enableAll(); lv.add(ring);
  arcs[0].onBeforeRender = () => {
    lv.userData.level();
    const t = clock(), a = t - Math.floor(t / period) * period;
    for (const m of arcs) {
      const { b, k } = m.userData, s = a - beats[b] - k * 0.09, strength = b ? 0.7 : 1, life = 0.85;
      if (s < 0 || s > life) { m.material.opacity = 0; continue; }
      const u = s / life;
      m.scale.setScalar(R * (1.0 + 0.28 * k + 0.75 * u) * (b ? 0.92 : 1));
      m.material.opacity = strength * (1 - u) * (u < 0.1 ? u / 0.1 : 1) * (o.intensity ?? 1);
    }
    const u = Math.min(1, a / 0.7);
    ring.scale.setScalar(R * (1 + 1.1 * Math.pow(u, 0.6))); ring.material.opacity = a < 0.7 ? (1 - u) * 0.4 : 0;
  };
  g.mixer = { update() {} };
  return g;
}

/**
 * Thunder you can feel: on every boom (boom… boom) the table jumps. Grit and pebble shards hop off it around the
 * die, bounce and settle; a ring of dust billows outward. Lives in a level frame, so it hugs the real table.
 */
function quake(poly, o) {
  const g = new THREE.Group(), lv = levelFrame(g), R = poly.R, period = o.period || 2.4, beats = [0, 0.35];
  const table = -poly.inr * 0.98, K = o.shards || 20, D = o.dust || 10;
  // shards: small rough stones, instanced, lit like the dice
  const rock = new THREE.DodecahedronGeometry(1, 0);
  const shards = new THREE.InstancedMesh(rock, new THREE.MeshStandardMaterial({ color: o.stone || '#7d8594', roughness: 0.85, flatShading: true }), K * 2);
  shards.castShadow = true; shards.frustumCulled = false; lv.add(shards);
  const st = Array.from({ length: K * 2 }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: 0, age: 9 }));
  const dust = Array.from({ length: D * 2 }, () => {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTexture(), color: new THREE.Color(o.dustColor || '#a39a8a'), transparent: true, depthWrite: false, opacity: 0 }));
    m.userData = { a: 0, age: 9, r0: 0, s0: 0 }; m.renderOrder = 6; lv.add(m); return m;
  });
  const M = new THREE.Matrix4(), S = new THREE.Vector3(), dq = new THREE.Quaternion();
  let last = null, lastBeat = -1;
  const burst = (b) => {
    const strength = b % 2 ? 0.65 : 1;
    for (let i = 0; i < K; i++) {
      const s = st[(b % 2) * K + i], a = Math.random() * Math.PI * 2, out = (2.2 + Math.random() * 2.6) * R * strength;
      s.p.set(Math.cos(a) * R * (0.75 + Math.random() * 0.3), table + R * 0.02, Math.sin(a) * R * (0.75 + Math.random() * 0.3));
      s.v.set(Math.cos(a) * out, (2.2 + Math.random() * 3) * R * strength, Math.sin(a) * out);
      s.q.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
      s.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(14);
      s.s = R * (0.025 + Math.random() * 0.045); s.age = 0;
    }
    for (let i = 0; i < D; i++) {
      const m = dust[(b % 2) * D + i], d = m.userData;
      d.a = (i / D) * Math.PI * 2 + Math.random() * 0.3; d.age = 0; d.r0 = R * (0.8 + Math.random() * 0.2); d.s0 = R * (0.45 + Math.random() * 0.3); d.k = strength;
    }
  };
  shards.onBeforeRender = () => {
    lv.userData.level();
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    const k = Math.floor(t / period), a = t - k * period;
    beats.forEach((b, i) => { const id = k * 2 + i; if (a >= b && id > lastBeat) { lastBeat = id; burst(i); } });
    st.forEach((s, i) => {
      s.age += dt;
      if (s.age > 1.6) { shards.setMatrixAt(i, M.makeScale(0, 0, 0)); return; }
      s.v.y -= 22 * R * dt; s.p.addScaledVector(s.v, dt);
      if (s.p.y < table + s.s) { s.p.y = table + s.s; s.v.y = Math.abs(s.v.y) * 0.32; s.v.x *= 0.55; s.v.z *= 0.55; s.w.multiplyScalar(0.6); }
      s.q.multiply(dq.setFromEuler(new THREE.Euler(s.w.x * dt, s.w.y * dt, s.w.z * dt)));
      const fade = s.age < 1.1 ? 1 : 1 - (s.age - 1.1) / 0.5;
      shards.setMatrixAt(i, M.compose(s.p, s.q, S.setScalar(s.s * fade)));
    });
    shards.instanceMatrix.needsUpdate = true;
    for (const m of dust) {
      const d = m.userData; d.age += dt;
      if (d.age > 1.3) { m.material.opacity = 0; continue; }
      const u = d.age / 1.3, e = 1 - Math.pow(1 - u, 3);
      const r = d.r0 + R * 1.5 * d.k * e;
      m.position.set(Math.cos(d.a) * r, table + R * (0.08 + 0.15 * e), Math.sin(d.a) * r);
      m.scale.setScalar(d.s0 * (1 + 1.6 * e));
      m.material.opacity = 0.38 * d.k * (u < 0.08 ? u / 0.08 : 1 - u);
    }
  };
  g.mixer = { update() {} };
  return g;
}

/**
 * Little explosions crackling in and around the die: sharp white-blue pops, each throwing jagged cracks of light
 * outward for a blink. Busiest right after a boom (same clock as the sound body: `period`, beats at 0 and 0.35 s).
 */
function crackle(poly, o) {
  const g = new THREE.Group(), R = poly.R, period = o.period || 4, M = o.pops || 16, RAYS = 8;
  const hot = new THREE.Color(o.color || '#dff0ff').multiplyScalar(1.8);
  const cores = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: hot }), M);
  const rays = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 1, 1, 4, 1).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: hot }), M * RAYS);
  for (const m of [cores, rays]) { m.frustumCulled = false; m.layers.enableAll(); g.add(m); }
  const pops = Array.from({ length: M }, () => ({ age: 9, life: 0.2, p: new THREE.Vector3(), size: 0, dirs: [] }));
  const Mx = new THREE.Matrix4(), q = new THREE.Quaternion(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3();
  let last = null, lastBoom = -1, next = 0;
  const pop = (strong) => {
    const p = pops.find((x) => x.age > x.life) || pops[0];
    const inside = o.inside || Math.random() < 0.55, dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    p.p.copy(dir).multiplyScalar(inside ? poly.inr * (0.1 + 0.6 * Math.random()) : R * (1.15 + 0.7 * Math.random()));
    p.age = 0; p.life = 0.3 + Math.random() * 0.2; p.size = R * (strong ? 0.2 : 0.09 + 0.07 * Math.random()) * (o.inside ? 0.55 : 1);
    p.dirs = Array.from({ length: RAYS }, () => ({ d: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), l: 0.5 + Math.random() }));
  };
  cores.onBeforeRender = () => {
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    const k = Math.floor(t / period), a = t - k * period;
    if (k !== lastBoom && a < 0.1) { lastBoom = k; for (let i = 0; i < 6; i++) pop(true); }
    // the ringing after a boom fades into an occasional crackle
    const rate = 2.5 + 16 * Math.exp(-a * 1.6);
    if (t > next) { pop(false); next = t + (-Math.log(Math.random() + 1e-6)) / rate; }
    pops.forEach((p, i) => {
      p.age += dt;
      const u = p.age / p.life;
      if (u >= 1) { cores.setMatrixAt(i, Mx.makeScale(0, 0, 0)); for (let j = 0; j < RAYS; j++) rays.setMatrixAt(i * RAYS + j, Mx.makeScale(0, 0, 0)); return; }
      const flash = u < 0.25 ? u / 0.25 : 1 - (u - 0.25) / 0.75;
      cores.setMatrixAt(i, Mx.compose(p.p, q.identity(), S.setScalar(p.size * (0.6 + 0.6 * flash))));
      p.dirs.forEach((r, j) => {
        q.setFromUnitVectors(Y, r.d);
        const len = p.size * 4 * r.l * Math.min(1, u * 4), w = p.size * 0.2 * flash;
        rays.setMatrixAt(i * RAYS + j, Mx.compose(P.copy(p.p), q, S.set(w, len, w)));
      });
    });
    cores.instanceMatrix.needsUpdate = true; rays.instanceMatrix.needsUpdate = true;
  };
  g.mixer = { update() {} };
  return g;
}

const BUILDERS = { rope, wire, core, firework, flames, lightning, vortex, rays, waves, body, corona, thunder, eye, storm, radiance, plasma, sonic, quake, crackle, ...MATTER };

/** Add a theme's sculpted pieces to a die mesh (returns the group added, or null). */
export function decorate(mesh, sculpt) {
  if (!sculpt?.length || !mesh?.geometry) return null;
  const poly = polyhedron(mesh.geometry);
  if (!poly.verts.length) return null;
  const group = new THREE.Group();
  group.name = 'forge-sculpt';
  for (const o of sculpt) {
    if (!BUILDERS[o.kind]) continue;
    const piece = BUILDERS[o.kind](poly, o, mesh.geometry);
    piece.traverse((c) => { c.userData.piece ||= o.kind + (c.name ? ':' + c.name : ''); }); // for profiling (forge perf --trace)
    group.add(piece);
  }
  mesh.add(group);
  return group;
}

/** Does this theme need a continuous render (animated pieces)? */
export const isAnimated = (sculpt) => !!sculpt?.some((o) => ['firework', 'flames', 'lightning', 'vortex', 'rays', 'waves', 'body', 'corona', 'thunder', 'eye', 'storm', 'radiance', 'plasma', 'sonic', 'quake', 'crackle', ...Object.keys(MATTER)].includes(o.kind));

/**
 * A see-through (transmission) body would also turn its numerals to glass. Mask them out: transmission only where
 * the face texture shows the body colour, numerals and emblems stay solid.
 */
/**
 * Gilded numerals (theme "gild"): a metalness + roughness map (three reads metalness from blue, roughness from green)
 * that makes everything on the face that isn't the body colour (numerals, emblems, underlines) polished metal, and
 * leaves the body as it was. Use with material.metalness = 1 and material.roughness = 1 (the map holds the values).
 */
export function metalMask(map, background, foreground, bodyRoughness = 0.5, metalRoughness = 0.22) {
  const mask = numeralMask(map, background, foreground);
  if (!mask) return null;
  const c = mask.image, x = c.getContext('2d', { willReadFrequently: true });
  const d = x.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) {
    const w = 1 - d.data[i] / 255;                                    // 1 on the numeral, 0 on the body
    d.data[i] = 0;
    d.data[i + 1] = Math.round(255 * (bodyRoughness + (metalRoughness - bodyRoughness) * w));
    d.data[i + 2] = Math.round(255 * w);
  }
  x.putImageData(d, 0, 0);
  mask.needsUpdate = true;
  return mask;
}

export function numeralMask(map, background, foreground) {
  const img = map?.image;
  if (!img?.width) return null;
  // dark numerals need no mask: glass tints what it transmits by the texel colour, so black stays black, with the
  // texture's own smooth anti-aliasing (a mask would cut a hard edge and leave a rim of body colour round them)
  const fg = new THREE.Color(String(Array.isArray(foreground) ? foreground[0] : foreground || '#000000').slice(0, 7));
  if (0.2126 * fg.r + 0.7152 * fg.g + 0.0722 * fg.b < 0.04) return null;
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height);
  const rgb = (col) => { const h = new THREE.Color(String(Array.isArray(col) ? col[0] : col || '#000000').slice(0, 7)).getHex(); return [(h >> 16) & 255, (h >> 8) & 255, h & 255]; }; // sRGB, like the canvas
  const [r0, g0, b0] = rgb(background), [r1, g1, b1] = rgb(foreground);
  for (let i = 0; i < d.data.length; i += 4) {
    const db = Math.hypot(d.data[i] - r0, d.data[i + 1] - g0, d.data[i + 2] - b0);
    const df = Math.hypot(d.data[i] - r1, d.data[i + 1] - g1, d.data[i + 2] - b1);
    // body (see-through) only where the texel is the body colour and clearly not the numeral colour
    const v = db < 45 && db < df * 0.6 ? 255 : db < 70 && db < df ? 255 * (70 - db) / 25 : 0;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
    d.data[i + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = map.flipY;
  return t;
}
