// Sculpted additions to a die: a gold frame along its edges, a glowing core, a firework bursting inside.
// Built at runtime from the die's own mesh, so the same code dresses Dice Forge's dice and Dice So Nice's
// (theme.sculpt; see docs/themes/SCHEMA.md). Sizes are relative to the die, so they fit any shape.
import * as THREE from '../vendor/three.module.js';
import { mergeGeometries } from '../vendor/utils/BufferGeometryUtils.js';
import { lightBlend } from './particles.js';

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
function glowTexture() {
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

const BUILDERS = { rope, wire, core, firework };

/** Add a theme's sculpted pieces to a die mesh (returns the group added, or null). */
export function decorate(mesh, sculpt) {
  if (!sculpt?.length || !mesh?.geometry) return null;
  const poly = polyhedron(mesh.geometry);
  if (!poly.verts.length) return null;
  const group = new THREE.Group();
  group.name = 'forge-sculpt';
  for (const o of sculpt) BUILDERS[o.kind] && group.add(BUILDERS[o.kind](poly, o, mesh.geometry));
  mesh.add(group);
  return group;
}

/** Does this theme need a continuous render (animated pieces)? */
export const isAnimated = (sculpt) => !!sculpt?.some((o) => o.kind === 'firework');

/**
 * A see-through (transmission) body would also turn its numerals to glass. Mask them out: transmission only where
 * the face texture shows the body colour, numerals and emblems stay solid.
 */
export function numeralMask(map, background) {
  const img = map?.image;
  if (!img?.width) return null;
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height);
  const h = new THREE.Color(String(Array.isArray(background) ? background[0] : background).slice(0, 7)).getHex(); // sRGB, like the canvas
  const [r0, g0, b0] = [(h >> 16) & 255, (h >> 8) & 255, h & 255];
  for (let i = 0; i < d.data.length; i += 4) {
    const dist = Math.hypot(d.data[i] - r0, d.data[i + 1] - g0, d.data[i + 2] - b0);
    const v = dist < 40 ? 255 : dist > 70 ? 0 : 255 * (70 - dist) / 30;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
    d.data[i + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = map.flipY;
  return t;
}
