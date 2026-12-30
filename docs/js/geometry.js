// Dice geometry: builds polyhedra from vertex sets, computes faces, face values,
// UV frames for labels, a chamfered render mesh and physics data.
import * as THREE from '../vendor/three.module.js';

const EPS = 1e-6;
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

// ---------- vertex sets ----------
function verticesFor(shape) {
  const phi = (1 + Math.sqrt(5)) / 2;
  switch (shape) {
    case 'd4':
      return [[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]];
    case 'd6': {
      const out = [];
      for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) out.push([x, y, z]);
      return out;
    }
    case 'd8':
      return [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    case 'd10': {
      const out = [];
      const c = Math.cos(Math.PI / 5);
      const h = 1;
      const e = h * (1 - c) / (1 + c);
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI * 2) / 10;
        out.push([Math.cos(a), i % 2 === 0 ? e : -e, Math.sin(a)]);
      }
      out.push([0, h, 0], [0, -h, 0]);
      return out;
    }
    case 'd12': {
      const out = [];
      for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) out.push([x, y, z]);
      const ip = 1 / phi;
      for (const a of [-1, 1]) for (const b of [-1, 1]) {
        out.push([0, a * ip, b * phi]);
        out.push([a * ip, b * phi, 0]);
        out.push([a * phi, 0, b * ip]);
      }
      return out;
    }
    case 'd20': {
      const out = [];
      for (const a of [-1, 1]) for (const b of [-1, 1]) {
        out.push([0, a, b * phi]);
        out.push([a, b * phi, 0]);
        out.push([b * phi, 0, a]);
      }
      return out;
    }
  }
  throw new Error('Unknown shape ' + shape);
}

// Brute-force convex hull face finder (fine for <= 20 vertices).
function findFaces(verts) {
  const n = verts.length;
  const planes = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const a = verts[i], b = verts[j], c = verts[k];
    const nrm = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (nrm.lengthSq() < EPS) continue;
    nrm.normalize();
    let d = nrm.dot(a);
    let pos = 0, neg = 0;
    for (const p of verts) {
      const s = nrm.dot(p) - d;
      if (s > 1e-5) pos++;
      else if (s < -1e-5) neg++;
    }
    if (pos && neg) continue;
    if (pos) { nrm.negate(); d = -d; }
    if (planes.some((p) => p.n.distanceTo(nrm) < 1e-4)) continue;
    const idx = [];
    verts.forEach((p, m) => { if (Math.abs(nrm.dot(p) - d) < 1e-5) idx.push(m); });
    planes.push({ n: nrm, d, idx });
  }
  // order vertices CCW around outward normal
  return planes.map(({ n, idx }) => {
    const c = new THREE.Vector3();
    idx.forEach((m) => c.add(verts[m]));
    c.divideScalar(idx.length);
    const u = new THREE.Vector3().subVectors(verts[idx[0]], c).normalize();
    const w = new THREE.Vector3().crossVectors(n, u);
    const sorted = idx
      .map((m) => {
        const p = new THREE.Vector3().subVectors(verts[m], c);
        return { m, ang: Math.atan2(p.dot(w), p.dot(u)) };
      })
      .sort((x, y) => x.ang - y.ang)
      .map((o) => o.m);
    return { normal: n, verts: sorted, center: c };
  });
}

// ---------- face value assignment ----------
// Sort faces into a stable order and pair opposites so they sum to n+1.
function assignValues(shape, faces, verts) {
  const n = faces.length;
  if (shape === 'd10') {
    // top kites (apex up) get odd values going around, bottom kites the complement
    const top = faces.filter((f) => f.normal.y > 0).sort((a, b) => angleXZ(a.center) - angleXZ(b.center));
    top.forEach((f, i) => {
      f.value = 2 * i + 1; // 1,3,5,7,9
      const opp = closestOpposite(f, faces);
      opp.value = 11 - f.value; // 10,8,6,4,2
    });
    return;
  }
  if (shape === 'd8' || shape === 'd12' || shape === 'd20') return assignSpread(faces);
  // general: walk faces sorted by "height" so low numbers cluster near the bottom
  const remaining = [...faces].sort((a, b) => a.normal.y - b.normal.y || angleXZ(a.center) - angleXZ(b.center));
  let lo = 1, hi = n;
  const seen = new Set();
  for (const f of remaining) {
    if (seen.has(f)) continue;
    const opp = closestOpposite(f, faces);
    f.value = lo++;
    seen.add(f);
    if (opp && opp !== f && !seen.has(opp)) {
      opp.value = hi--;
      seen.add(opp);
    }
  }
}
// Opposite faces sum to n+1 and neighbouring faces get spread-out values (like real dice):
// deterministic random search maximising the smallest neighbour difference, then the total.
function assignSpread(faces) {
  const n = faces.length;
  const pairs = [];
  const seen = new Set();
  for (const f of faces) {
    if (seen.has(f)) continue;
    const o = closestOpposite(f, faces);
    seen.add(f); seen.add(o);
    pairs.push([faces.indexOf(f), faces.indexOf(o)]);
  }
  const adj = [];
  faces.forEach((f, i) => faces.forEach((g, j) => {
    if (j > i && f.verts.filter((v) => g.verts.includes(v)).length >= 2) adj.push([i, j]);
  }));
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let best = null, bestScore = -Infinity;
  const vals = new Array(n);
  for (let iter = 0; iter < 4000; iter++) {
    const order = pairs.map((p, k) => [rnd(), k]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    order.forEach((k, rank) => {
      const [a, b] = pairs[k];
      const lo = rank + 1, hi = n - rank;
      if (rnd() < 0.5) { vals[a] = lo; vals[b] = hi; } else { vals[a] = hi; vals[b] = lo; }
    });
    let minD = Infinity, sum = 0;
    for (const [i, j] of adj) { const d = Math.abs(vals[i] - vals[j]); minD = Math.min(minD, d); sum += d; }
    // also keep high numbers from clustering around a vertex
    const score = minD * 1000 + sum;
    if (score > bestScore) { bestScore = score; best = [...vals]; }
  }
  faces.forEach((f, i) => (f.value = best[i]));
}

function angleXZ(c) { return Math.atan2(c.z, c.x); }
function closestOpposite(f, faces) {
  let best = null, bd = Infinity;
  for (const g of faces) {
    if (g === f) continue;
    const d = g.normal.distanceTo(f.normal.clone().negate());
    if (d < bd) { bd = d; best = g; }
  }
  return bd < 0.2 ? best : null;
}

// ---------- per shape config ----------
// radius: circumscribed radius in world units; labelScale: label height relative to face texture
// labelOffset: label center shift along the face "up" axis (fraction of face radius, negative = down)
export const SHAPES = {
  // imageFit: radius (fraction of the face texture) that custom label images are fitted into,
  // ~90% of the face's inscribed circle so artwork never crosses an edge
  d4: { radius: 1.45, labelScale: 0.25, imageFit: 0.12, chamfer: 0.05 },
  d6: { radius: 1.25, labelScale: 0.44, imageFit: 0.3, chamfer: 0.09 },
  d8: { radius: 1.15, labelScale: 0.36, imageFit: 0.21, labelOffset: -0.08, chamfer: 0.07 },
  // d10 kites: the numeral sits in the middle of the kite, in its wide part (where Dice So Nice's own d10 has it), not
  // up toward the apex where two-digit d% labels ran into the sloping sides
  d10: { radius: 1.1, labelScale: 0.31, imageFit: 0.17, labelOffset: 0, chamfer: 0.06 },
  d12: { radius: 1.2, labelScale: 0.4, imageFit: 0.34, chamfer: 0.07 },
  d20: { radius: 1.25, labelScale: 0.34, imageFit: 0.21, labelOffset: -0.08, chamfer: 0.06 },
};

const cache = new Map();
const renderVariants = new Map();

/** Keep the coloured band of an explicit edge on a bevel. Dice So Nice
 * also fills a missing edge with the body colour when importing a pack. */
export function bevelFor(theme) {
  const mesh = theme.foundry?.mesh;
  if (mesh === 'rounded') return mesh;
  const body = Array.isArray(theme.background) ? theme.background[0] : theme.background;
  if (theme.edge && theme.edge !== 'none' && (!theme.dsn || theme.edge !== body)) return 'band';
  return mesh === 'chamfered' ? mesh : 'soft';
}

export function getRenderGeometry(shape, bevel = 'soft') {
  getDieGeometry(shape);
  const v = renderVariants.get(shape);
  if (!v.geos[bevel]) {
    const k = { soft: .3, chamfered: .55, rounded: 1.12 }[bevel] ?? 1;
    v.geos[bevel] = buildChamfered(v.verts, v.faces, v.cfg.chamfer * v.cfg.radius * k, bevel === 'rounded');
  }
  return v.geos[bevel];
}

/** Face cells in the per-die texture atlas. */
export function atlasLayout(n) {
  const cols = Math.ceil(Math.sqrt(n));
  return { cols, rows: Math.ceil(n / cols) };
}
// Faces sample only the middle of their atlas cell, so mipmaps don't bleed in neighbours.
const CELL_INSET = 0.94;

/**
 * Returns {faces, vertices, renderGeometry, physics:{vertices, faces}, shape}.
 * faces[i] = {value, normal (local), uvFrame}
 * renderGeometry groups: 0 = faces (atlas texture), 1 = edges.
 */
export function getDieGeometry(shape) {
  if (cache.has(shape)) return cache.get(shape);
  const cfg = SHAPES[shape];
  const raw = verticesFor(shape).map(v3);
  const maxR = Math.max(...raw.map((v) => v.length()));
  const verts = raw.map((v) => v.multiplyScalar(cfg.radius / maxR));
  const faces = findFaces(verts);

  if (shape === 'd4') {
    // d4: values live on vertices; reading = vertex pointing up
    faces.forEach((f, i) => (f.value = i + 1));
  } else {
    assignValues(shape, faces, verts);
  }

  // UV frame for each face
  const vertexValues = shape === 'd4' ? verts.map((_, i) => i + 1) : null;
  for (const f of faces) {
    const c = f.center;
    let upDir;
    if (shape === 'd10') {
      // toward the apex (vertex index 10 or 11)
      const apex = f.verts.find((m) => m >= 10);
      upDir = new THREE.Vector3().subVectors(verts[apex], c);
    } else if (shape === 'd6') {
      const a = verts[f.verts[0]], b = verts[f.verts[1]];
      upDir = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5).sub(c);
    } else {
      upDir = new THREE.Vector3().subVectors(verts[f.verts[0]], c);
    }
    upDir.sub(f.normal.clone().multiplyScalar(upDir.dot(f.normal))).normalize();
    const right = new THREE.Vector3().crossVectors(upDir, f.normal).normalize();
    const R = Math.max(...f.verts.map((m) => verts[m].distanceTo(c)));
    f.frame = { up: upDir, right, R };
    // label offset from area-ish centroid for kites
    f.labelCenter = { x: 0.5, y: 0.5 - (cfg.labelOffset || 0) * 0.5 };
    // the face's outline in its label cell (0–1, y down, as faces.js draws): labels are fitted inside it
    f.poly = f.verts.map((m) => {
      const d = new THREE.Vector3().subVectors(verts[m], c);
      return [0.5 + (d.dot(right) / (2 * R)) * CELL_INSET, 0.5 - (d.dot(upDir) / (2 * R)) * CELL_INSET];
    });
    if (shape === 'd4') {
      // three corner labels: position in uv + rotation
      f.cornerLabels = f.verts.map((m) => {
        const p = new THREE.Vector3().subVectors(verts[m], c);
        const x = p.dot(right) / (2 * R), y = p.dot(upDir) / (2 * R);
        return {
          value: vertexValues[m],
          x: 0.5 + x * 0.58,
          y: 0.5 - y * 0.58,
          rot: Math.atan2(x, y), // rotate so text top points to the corner
        };
      });
    }
  }

  const renderGeometry = buildChamfered(verts, faces, cfg.chamfer * cfg.radius);
  // keep what's needed to build other bevel sizes on demand
  renderVariants.set(shape, { verts, faces, cfg, geos: { band: renderGeometry } });
  const result = {
    shape,
    faces: faces.map((f) => ({
      value: f.value,
      normal: f.normal.clone(),
      up: f.frame.up.clone(),
      labelCenter: f.labelCenter,
      poly: f.poly,
      cornerLabels: f.cornerLabels,
    })),
    vertexValues,
    vertices: verts,
    renderGeometry,
    physics: { vertices: verts.map((v) => [v.x, v.y, v.z]), faces: faces.map((f) => [...f.verts]) },
    radius: cfg.radius,
    labelScale: cfg.labelScale,
  };
  cache.set(shape, result);
  return result;
}

function uvFor(face, p, index, layout) {
  const d = new THREE.Vector3().subVectors(p, face.center);
  const { up, right, R } = face.frame;
  const u = 0.5 + (d.dot(right) / (2 * R)) * CELL_INSET;
  const v = 0.5 + (d.dot(up) / (2 * R)) * CELL_INSET;
  const col = index % layout.cols, row = Math.floor(index / layout.cols);
  return [(col + u) / layout.cols, 1 - (row + 1 - v) / layout.rows];
}

// Chamfered mesh: faces inset in-plane, edges and corners bridged with smooth normals.
function buildChamfered(verts, faces, inset, rounded = false) {
  const pos = [], nrm = [], uv = [];
  const layout = atlasLayout(faces.length);
  const insetPts = faces.map((f) =>
    f.verts.map((m) => {
      const p = verts[m];
      const toC = new THREE.Vector3().subVectors(f.center, p);
      // move toward center so that edge distance shrinks by ~inset
      const len = toC.length();
      return p.clone().add(toC.multiplyScalar(Math.min(0.45, inset / len * 1.6)));
    })
  );
  // face triangles
  faces.forEach((f, fi) => {
    const pts = insetPts[fi];
    for (let i = 1; i < pts.length - 1; i++) {
      for (const p of [pts[0], pts[i], pts[i + 1]]) { // CCW around outward normal
        pos.push(p.x, p.y, p.z);
        nrm.push(f.normal.x, f.normal.y, f.normal.z);
        uv.push(...uvFor(f, p, fi, layout));
      }
    }
  });
  // edges + corners -> material index faces.length
  const edgeStart = pos.length / 3;
  const edgeUV = [0.5, 0.5];
  const triangle = (a, na, b, nb, c, nc) => {
    const fn = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    const avg = new THREE.Vector3().add(na).add(nb).add(nc);
    if (fn.dot(avg) < 0) { [b, c] = [c, b]; [nb, nc] = [nc, nb]; }
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    nrm.push(na.x, na.y, na.z, nb.x, nb.y, nb.z, nc.x, nc.y, nc.z);
    uv.push(...edgeUV, ...edgeUV, ...edgeUV);
  };
  // Subdivide just the bevel. Offset its midpoints onto the arc between
  // adjacent face normals, leaving the face planes and physics hull intact.
  const arc = (a, na, b, nb) => {
    const normal = na.clone().add(nb).normalize();
    const p = a.clone().lerp(b, .5);
    p.addScaledVector(normal, inset * (1 - normal.dot(na)));
    return [p, normal];
  };
  const tri = rounded ? (a, na, b, nb, c, nc) => {
    const ab = arc(a, na, b, nb), bc = arc(b, nb, c, nc), ca = arc(c, nc, a, na);
    triangle(a, na, ...ab, ...ca);
    triangle(b, nb, ...bc, ...ab);
    triangle(c, nc, ...ca, ...bc);
    triangle(...ab, ...bc, ...ca);
  } : triangle;
  // edges: for each face edge (a->b), find neighbour face containing b->a
  const done = new Set();
  faces.forEach((f, fi) => {
    const L = f.verts.length;
    for (let i = 0; i < L; i++) {
      const a = f.verts[i], b = f.verts[(i + 1) % L];
      const key = a < b ? a + '_' + b : b + '_' + a;
      if (done.has(key)) continue;
      done.add(key);
      const gi = faces.findIndex((g, k) => k !== fi && g.verts.includes(a) && g.verts.includes(b));
      if (gi < 0) continue;
      const g = faces[gi];
      const fa = insetPts[fi][i], fb = insetPts[fi][(i + 1) % L];
      const ga = insetPts[gi][g.verts.indexOf(a)], gb = insetPts[gi][g.verts.indexOf(b)];
      // quad fa, ga, gb, fb  (orientation: f is CCW so edge a->b; neighbour on the other side)
      tri(fa, f.normal, ga, g.normal, gb, g.normal);
      tri(fa, f.normal, gb, g.normal, fb, f.normal);
    }
  });
  // corners
  verts.forEach((v, m) => {
    const around = [];
    faces.forEach((f, fi) => {
      const k = f.verts.indexOf(m);
      if (k >= 0) around.push({ p: insetPts[fi][k], n: f.normal });
    });
    if (around.length < 3) return;
    const vn = v.clone().normalize();
    const c = new THREE.Vector3();
    around.forEach((o) => c.add(o.p));
    c.divideScalar(around.length);
    const u = new THREE.Vector3().subVectors(around[0].p, c).normalize();
    const w = new THREE.Vector3().crossVectors(vn, u);
    around.sort((x, y) => {
      const px = new THREE.Vector3().subVectors(x.p, c), py = new THREE.Vector3().subVectors(y.p, c);
      return Math.atan2(px.dot(w), px.dot(u)) - Math.atan2(py.dot(w), py.dot(u));
    });
    for (let i = 1; i < around.length - 1; i++) tri(around[0].p, around[0].n, around[i].p, around[i].n, around[i + 1].p, around[i + 1].n);
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  // two groups: all faces (atlas material 0) and the rounded edges (material 1)
  geo.addGroup(0, edgeStart, 0);
  geo.addGroup(edgeStart, pos.length / 3 - edgeStart, 1);
  geo.computeBoundingSphere();
  return geo;
}

/** Read the value showing on top for a die with the given world quaternion. */
export function readTopValue(dieGeo, quaternion) {
  const up = new THREE.Vector3(0, 1, 0);
  if (dieGeo.shape === 'd4') {
    let best = -Infinity, val = 1;
    dieGeo.vertices.forEach((v, i) => {
      const y = v.clone().applyQuaternion(quaternion).y;
      if (y > best) { best = y; val = dieGeo.vertexValues[i]; }
    });
    return val;
  }
  let best = -Infinity, val = 1;
  for (const f of dieGeo.faces) {
    const d = f.normal.clone().applyQuaternion(quaternion).dot(up);
    if (d > best) { best = d; val = f.value; }
  }
  return val;
}

/**
 * A rotation that maps the solid onto itself and puts `value` where `landed` is (die-local). Turned by it, a die lies in
 * exactly the same place and shows `value` instead.
 */
export function symmetryOnto(dieGeo, value, landed) {
  const { vertices } = dieGeo;
  const axisOf = (v) => (dieGeo.shape === 'd4' ? vertices[dieGeo.vertexValues.indexOf(v)] : dieGeo.faces.find((f) => f.value === v).normal).clone().normalize();
  const to = axisOf(landed);
  const q = new THREE.Quaternion().setFromUnitVectors(axisOf(value), to);
  // the axes coincide: now spin round them until the corners do too. One corner off the axis has to land on some corner
  const flat = (v) => v.clone().addScaledVector(to, -v.dot(to));
  const from = vertices.map((v) => flat(v.clone().applyQuaternion(q))).find((v) => v.length() > 0.1);
  for (const corner of vertices.map(flat)) {
    const spin = new THREE.Quaternion().setFromAxisAngle(to, Math.atan2(from.clone().cross(corner).dot(to), from.dot(corner))).multiply(q);
    if (vertices.every((v) => { const p = v.clone().applyQuaternion(spin); return vertices.some((w) => w.distanceTo(p) < 1e-3); })) return spin;
  }
  throw new Error(`no symmetry of the ${dieGeo.shape} takes ${value} to ${landed}`);
}

/** Quaternion that puts the face with `value` facing the given direction (default +Z, toward camera). */
export function quaternionShowing(dieGeo, value, dir = new THREE.Vector3(0, 0, 1), screenUp = null) {
  if (dieGeo.shape === 'd4') {
    const i = dieGeo.vertexValues.indexOf(value);
    const v = dieGeo.vertices[i].clone().normalize();
    return new THREE.Quaternion().setFromUnitVectors(v, dir);
  }
  const f = dieGeo.faces.find((x) => x.value === value) || dieGeo.faces[0];
  const q = new THREE.Quaternion().setFromUnitVectors(f.normal, dir);
  if (!screenUp) return q;
  // spin around the view axis so the face's label stands upright
  const up = f.up.clone().applyQuaternion(q);
  const want = screenUp.clone().sub(dir.clone().multiplyScalar(screenUp.dot(dir))).normalize();
  const ang = Math.atan2(new THREE.Vector3().crossVectors(up, want).dot(dir), up.dot(want));
  return new THREE.Quaternion().setFromAxisAngle(dir, ang).multiply(q);
}
