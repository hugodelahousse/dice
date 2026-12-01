// Sculpted additions to a die: a gold frame along its edges, a glowing core, a firework bursting inside.
// Built at runtime from the die's own mesh, so the same code dresses Dice Forge's dice and Dice So Nice's
// (theme.sculpt; see docs/themes/SCHEMA.md). Sizes are relative to the die, so they fit any shape.
import * as THREE from '../vendor/three.module.js';
import { mergeGeometries } from '../vendor/utils/BufferGeometryUtils.js';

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
 * Fireworks bursting inside the die on a loop: each shell throws streaks outward that slow, thin and fade,
 * with a bright bead at every tip. Two instanced meshes, animated on the GPU-cheap side (matrices only).
 */
function firework(poly, o) {
  const shells = o.shells || 3, per = o.streaks || 34, period = o.period || 2.7, life = o.life || 1.5;
  const colors = (o.colors || ['#ffb347', '#cdb8ff', '#ff7a5c']).map((c) => new THREE.Color(c).multiplyScalar(o.intensity ?? 3));
  const Rmax = poly.inr * 0.86, th = poly.R * (o.thickness ?? 0.016);
  // a unit streak along +Y: dim at its tail, white-hot at its tip
  const geo = new THREE.CylinderGeometry(1, 1, 1, 5, 6, true).translate(0, 0.5, 0);
  const col = new Float32Array(geo.attributes.position.count * 3);
  for (let i = 0; i < geo.attributes.position.count; i++) { const t = geo.attributes.position.getY(i); col.set([0.15 + 0.85 * t * t, 0.15 + 0.85 * t * t, 0.15 + 0.85 * t * t], i * 3); }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const count = shells * per;
  const streaks = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true }), count);
  const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial(), count);
  const dirs = [];
  for (let s = 0; s < shells; s++) for (let i = 0; i < per; i++) {
    const y = 1 - (2 * (i + 0.5)) / per, rad = Math.sqrt(1 - y * y), a = i * 2.399963 + s;
    dirs.push(new THREE.Vector3(Math.cos(a) * rad, y, Math.sin(a) * rad));
    const c = colors[s % colors.length];
    streaks.setColorAt(s * per + i, c);
    beads.setColorAt(s * per + i, c.clone().multiplyScalar(1.3));
  }
  const group = new THREE.Group();
  group.add(streaks, beads);
  for (const m of [streaks, beads]) { m.frustumCulled = false; m.layers.enableAll(); }
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const spin = [0, 1, 2].map(() => new THREE.Quaternion());
  const t0 = performance.now() / 1000 + Math.random() * period;
  let lastCycle = [];
  const ease = (a) => 1 - Math.pow(1 - a, 2.6);
  // update right before the streaks draw, whatever renders them (Dice Forge or Dice So Nice)
  streaks.onBeforeRender = () => {
    const now = performance.now() / 1000 - t0;
    for (let s = 0; s < shells; s++) {
      const t = now - (s * period) / shells, cycle = Math.floor(t / period), a = (t - cycle * period) / life;
      if (lastCycle[s] !== cycle) { // every new shell bursts at a fresh angle
        lastCycle[s] = cycle;
        const h = Math.sin((cycle + 1) * 12.9898 + s * 78.233) * 43758.5453;
        spin[s].setFromEuler(new THREE.Euler((h % 6.28), ((h * 1.7) % 6.28), ((h * 2.3) % 6.28)));
      }
      for (let i = 0; i < per; i++) {
        const idx = s * per + i;
        if (a < 0 || a >= 1) { M.makeScale(0, 0, 0); streaks.setMatrixAt(idx, M); beads.setMatrixAt(idx, M); continue; }
        const d = dirs[idx].clone().applyQuaternion(spin[s]);
        const head = Rmax * ease(a), tail = Math.max(0, head - Rmax * (0.42 * (1 - a) + 0.06));
        const fade = a < 0.7 ? 1 : 1 - (a - 0.7) / 0.3;
        q.setFromUnitVectors(Y, d);
        P.copy(d).multiplyScalar(tail); S.set(th * fade, Math.max(1e-4, head - tail), th * fade);
        streaks.setMatrixAt(idx, M.compose(P, q, S));
        P.copy(d).multiplyScalar(head); S.setScalar(th * 2.2 * fade);
        beads.setMatrixAt(idx, M.compose(P, q, S));
      }
    }
    streaks.instanceMatrix.needsUpdate = true;
    beads.instanceMatrix.needsUpdate = true;
  };
  // Dice So Nice keeps rendering only while a die has an animation mixer: present a no-op one
  group.mixer = { update() {} };
  return group;
}

const BUILDERS = { rope, core, firework };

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
