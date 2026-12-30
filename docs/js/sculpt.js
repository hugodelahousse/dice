// Sculpted additions to a die: a gold frame along its edges, a glowing core, a firework bursting inside.
// Built at runtime from the die's own mesh, so the same code dresses Dice Forge's dice and Dice So Nice's
// (theme.sculpt; see docs/themes/SCHEMA.md). Sizes are relative to the die, so they fit any shape.
// The elemental pieces (flames, lightning, …) live in sculpt-elements.js, the "made of" kinds in matter-<kind>.js.
import * as THREE from '../vendor/three.module.js';
import { mergeGeometries } from '../vendor/utils/BufferGeometryUtils.js';
import { lightBlend } from './particles.js';
import { MATTER } from './matter.js';
import { flames, lightning, vortex, rays, waves, body, corona, thunder, eye, storm, radiance, plasma, sonic, quake, crackle } from './sculpt-elements.js';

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

// Trace the whole wing network just inside the shell. Cross veins share
// samples with the long spars, including where a cell wraps over a bevel.
function wingVeins(poly, o) {
  const parts = [], count = 10, steps = 48;
  const axis = new THREE.Vector3(.38, .87, .31).normalize();
  const radius = poly.inr * (o.thickness ?? .009);
  function project(point) {
    let distance = Infinity;
    for (const { n, d } of poly.planes) {
      const dot = n.dot(point);
      if (dot > 0) distance = Math.min(distance, (d - radius * 2) / dot);
    }
    return point.multiplyScalar(distance);
  }
  function strand(points, width) {
    const path = new THREE.CatmullRomCurve3(points);
    // Preserve the knots at junctions instead of resampling by arc length.
    path.getPointAt = path.getPoint;
    path.getTangentAt = path.getTangent;
    parts.push(new THREE.TubeGeometry(path, points.length - 1, width, 5));
  }
  const spars = Array.from({ length: count }, (_, i) => {
    const points = Array.from({ length: steps + 1 }, (_, j) => {
      const t = Math.PI * j / steps;
      const angle = i * 2 * Math.PI / count + .32 * Math.sin(t * 2) + .12 * Math.sin(i * 4 + t * 3);
      return project(new THREE.Vector3().setFromSphericalCoords(1, t, angle).applyAxisAngle(axis, 1.1));
    });
    strand(points, radius);
    return points;
  });
  for (let i = 0; i < count; i++) {
    for (let j = 9; j < steps - 6; j += 10) {
      const k = j + (i * 3 + j) % 5 - 2;
      const a = spars[i][k], b = spars[(i + 1) % count][k + (i % 2 ? 3 : -3)];
      strand(Array.from({ length: 11 }, (_, s) => project(a.clone().lerp(b, s / 10))), radius * .62);
    }
  }
  return new THREE.Mesh(mergeGeometries(parts), new THREE.MeshBasicMaterial({ color: o.color }));
}

/** A soft light inside a translucent stone (moonstone's glow). */
function core(poly, o, geometry) {
  // side 'back': only the far half draws, a backdrop that tints the stone without hiding what's inside it
  // side 'back' follows the die's own shape, so the tint reaches into every corner
  const radius = poly.inr * (o.size ?? 0.55);
  const geo = o.side === 'back' ? geometry.clone().scale(o.size ?? 0.97, o.size ?? 0.97, o.size ?? 0.97)
    : o.faceted ? new THREE.IcosahedronGeometry(radius, 1) : new THREE.SphereGeometry(radius, 24, 16);
  if (o.faceted && o.side !== 'back') {
    // Each triangle catches its own shade of honey, with brighter tips.
    const colors = [];
    for (let i = 0; i < geo.attributes.position.count; i += 3) {
      const shade = .5 + .5 * Math.sin(i * 13.71);
      for (const tip of [1, .66, .43]) colors.push(.78 + .36 * tip, .32 + shade * .65 + tip * .42, .35 + shade * tip * 6);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  }
  const mesh = new THREE.Mesh(geo,
    new THREE.MeshBasicMaterial({ color: new THREE.Color(o.color || '#8fb6ff').multiplyScalar(o.intensity ?? 1.2), vertexColors: !!geo.attributes.color && !!o.faceted, side: o.side === 'back' ? THREE.BackSide : THREE.FrontSide }));
  if (o.squash) mesh.scale.set(1, o.squash, 1);
  if (o.pulse) {
    const base = mesh.material.color.clone();
    const sunlight = new THREE.Color('#fff174');
    let start = -Infinity, brighten = false;
    mesh.userData.ignite = (glow = false) => { start = clock(); brighten = glow; };
    mesh.onBeforeRender = () => {
      const age = clock() - start;
      const heat = brighten
        ? THREE.MathUtils.smoothstep(age, 0, .37) * (1 - THREE.MathUtils.smoothstep(age, .63, 1.38))
        : age < 1.25 ? Math.sin(Math.PI * Math.sqrt(age / 1.25)) : 0;
      mesh.material.color.copy(base).lerp(sunlight, brighten ? heat : 0).multiplyScalar(1 + heat * 1.6);
      mesh.scale.setScalar(1 + heat * .13);
    };
  }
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
  group.userData.restart = () => { created = null; }; // fire again now (previews, tests)
  return group;
}

// ---------- noise and textures shared by the elemental pieces and matter ----------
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

export const BUILDERS = { rope, wire, wingVeins, core, firework, flames, lightning, vortex, rays, waves, body, corona, thunder, eye, storm, radiance, plasma, sonic, quake, crackle, ...MATTER };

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
  pickOnlyTheDie(mesh, group);
  return group;
}

/**
 * Only the die body takes clicks. Dice So Nice (with interactivity on) and the previewer pick dice with a raycast
 * through the die and all its children, and three's defaults reach far: a Points cloud is hit within 1 world unit of
 * any point, which at Dice So Nice's scale (dice ~0.04 units) is the whole table, so Starlit's stars grabbed the die
 * from anywhere. Every decoration opts out of raycasting, including pieces a builder adds later (on add).
 */
const noRaycast = () => {};
function pickOnlyTheDie(mesh, group) {
  const off = (o) => o.traverse((c) => {
    c.raycast = noRaycast;
    if (!c.userData.pickOff) { c.userData.pickOff = true; c.addEventListener('childadded', (e) => off(e.child)); }
  });
  off(group);
}

// A seamless tangent-space normal map. Each overlapping blow leaves a shallow
// elliptical depression. Its slope tapers to zero at the lip.
let hammerMap;
function hammerNormals() {
  const size = 256, height = new Float32Array(size * size);
  let seed = 713;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const mask = size - 1;
  const index = (x, y) => (x & mask) + size * (y & mask);
  for (let i = 0; i < 165; i++) {
    const x = Math.floor(random() * size), y = Math.floor(random() * size);
    const r = 9 + random() * 11, aspect = 1 + random() * 0.55;
    const angle = random() * Math.PI, c = Math.cos(angle), s = Math.sin(angle);
    const depth = r * (0.12 + random() * 0.23);
    for (let j = -Math.floor(r); j <= r; j++) for (let k = -Math.floor(r); k <= r; k++) {
      const u = (j * c + k * s) / r, v = (k * c - j * s) * aspect / r;
      const bowl = Math.max(0, 1 - u * u - v * v);
      const p = index(x + j, y + k);
      height[p] = Math.min(height[p], -depth * bowl * bowl);
    }
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (height[index(x - 1, y)] - height[index(x + 1, y)]) / 2;
    const ny = (height[index(x, y - 1)] - height[index(x, y + 1)]) / 2;
    const scale = 127.5 / Math.hypot(nx, ny, 1);
    const p = index(x, y) * 4;
    data[p] = Math.round(127.5 + nx * scale);
    data[p + 1] = Math.round(127.5 + ny * scale);
    data[p + 2] = Math.round(127.5 + scale);
    data[p + 3] = 255;
  }
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function applyHammered(material, strength, type) {
  if (!strength || !material.map || !('normalMap' in material) || material.isMeshPhongMaterial) return;
  hammerMap ??= hammerNormals();
  const faces = type === 'd100' ? 10 : Number(type.slice(1));
  const cols = Math.ceil(Math.sqrt(faces));
  const repeat = [cols * 0.83, Math.ceil(faces / cols) * 0.83];
  // DSN 7 packs label coverage into its normal atlas's alpha. Keep that
  // texture, its UV transform and the engraving strength intact.
  if (material.normalMap) {
    material.userData.forgeHammer = { strength, repeat };
  } else {
    const map = hammerMap.clone();
    map.repeat.fromArray(repeat);
    material.normalMap = map;
    material.normalScale.setScalar(strength);
    material.addEventListener('dispose', () => map.dispose());
  }
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + (material.userData.forgeHammer ? '-hammer-overlay' : '-hammered');
}

// Three normally ignores bumpMap when normalMap is present. Apply the
// numeral engraving to the hammered normal as a second operation.
export function engraveHammered(shader, material) {
  const hammer = material.userData.forgeHammer;
  if (hammer) {
    shader.uniforms.forgeHammerMap = { value: hammerMap };
    shader.uniforms.forgeHammerParams = { value: new THREE.Vector3(...hammer.repeat, hammer.strength) };
    shader.fragmentShader = `uniform sampler2D forgeHammerMap;
      uniform vec3 forgeHammerParams;
    ` + shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      #ifdef USE_NORMALMAP_TANGENTSPACE
        vec2 dents = texture2D(forgeHammerMap, vMapUv * forgeHammerParams.xy).rg * 2.0 - 1.0;
        normal = normalize(normal + tbn * vec3(dents * forgeHammerParams.z, 0.0));
      #endif`);
    return;
  }
  if (!material.normalMap || !material.bumpMap) return;
  shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    normal = perturbNormalArb(-vViewPosition, normal, dHdxy_fwd(), faceDirection);`);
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

/**
 * See-through body, solid numerals, for Dice So Nice: an alphaMap (three reads its green) that brings the body's
 * texels to `opacity` and keeps the numerals (and their outline) opaque, like Dice Forge's own atlas. Dice So Nice
 * paints the numerals into the same texture as the body, so `material.opacity` alone would fade them with it (the
 * fire dice's numerals vanished at 0.06). Divides by the map's own alpha, so it is right whether the map is opaque
 * (Dice So Nice's) or already carries the body's alpha. `solid`: the colours that stay opaque (foreground, outline).
 */
export function opacityMask(map, background, solid, opacity) {
  const img = map?.image;
  if (!img?.width) return null;
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height);
  const rgb = (col) => { const h = new THREE.Color(String(Array.isArray(col) ? col[0] : col || '#000000').slice(0, 7)).getHex(); return [(h >> 16) & 255, (h >> 8) & 255, h & 255]; }; // sRGB, like the canvas
  const bg = rgb(background), fgs = [solid].flat().filter(Boolean).map(rgb);
  for (let i = 0; i < d.data.length; i += 4) {
    const dist = ([r, g, b]) => Math.hypot(d.data[i] - r, d.data[i + 1] - g, d.data[i + 2] - b);
    const db = dist(bg), ds = Math.min(...fgs.map(dist));
    // numeral only where the texel is clearly the numeral colour, not the body's (textures stay see-through)
    const w = ds < 45 && ds < db * 0.6 ? 1 : ds < 70 && ds < db ? (70 - ds) / 25 : 0;
    const want = opacity + (1 - opacity) * w, a = d.data[i + 3] / 255;
    const v = Math.round(255 * (a > 0.01 ? Math.min(1, want / a) : 1));
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
    d.data[i + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = map.flipY;
  return t;
}

export function needsNumeralMask(foreground) {
  // dark numerals need no mask: glass tints what it transmits by the texel colour, so black stays black, with the
  // texture's own smooth anti-aliasing (a mask would cut a hard edge and leave a rim of body colour round them)
  const fg = new THREE.Color(String(Array.isArray(foreground) ? foreground[0] : foreground || '#000000').slice(0, 7));
  return 0.2126 * fg.r + 0.7152 * fg.g + 0.0722 * fg.b >= 0.04;
}

export function numeralMask(map, background, foreground) {
  const img = map?.image;
  if (!img?.width || !needsNumeralMask(foreground)) return null;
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
