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

// ---------- elemental pieces ----------
const NOISE = `float fh(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float fn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(mix(fh(i), fh(i+vec3(1,0,0)), f.x), mix(fh(i+vec3(0,1,0)), fh(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(fh(i+vec3(0,0,1)), fh(i+vec3(1,0,1)), f.x), mix(fh(i+vec3(0,1,1)), fh(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p){ return 0.55 * fn(p) + 0.3 * fn(p * 2.1 + 3.7) + 0.15 * fn(p * 4.3 + 9.1); }`;
const clock = () => performance.now() / 1000;

/**
 * Living flames around the die: shells of its own shape burning outward, fire rising in world space (so it climbs
 * whichever way the die lies). Flames show at the silhouette and fade where a face looks at you: numbers stay clear.
 */
function flames(poly, o, geometry) {
  const group = new THREE.Group(), cols = (o.colors || ['#fff1b0', '#ffb13b', '#ff5a1a', '#8f1a08']).map((c) => new THREE.Color(c));
  const shells = o.shells || 4, reach = o.reach ?? 0.32, unit = poly.R / 1.25;
  for (let i = 0; i < shells; i++) {
    const k = i / Math.max(1, shells - 1), sc = 1.015 + reach * 0.25 * (0.3 + k);
    const mat = lightBlend(new THREE.ShaderMaterial({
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
          float rim = pow(1.0 - facing, 1.6);                       // fire at the silhouette, clear over the numbers
          float f = fbm(vW * vec3(3.0, 1.6, 3.0) + vec3(0.0, -uTime * 2.6, 0.0)); // tongues rising
          float heat = f * (0.55 + 0.9 * rim) - 0.25 * uShell;
          float a = smoothstep(0.42 + 0.1 * uShell, 0.75, heat) * (0.25 + 0.75 * rim);
          vec3 c = heat > 0.75 ? mix(uC1, uC0, (heat - 0.75) / 0.25) : heat > 0.6 ? mix(uC2, uC1, (heat - 0.6) / 0.15) : mix(uC3, uC2, clamp((heat - 0.45) / 0.15, 0.0, 1.0));
          gl_FragColor = vec4(c * uIntensity, a);
        }`,
      transparent: true, depthWrite: false, side: THREE.FrontSide,
    }));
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
  flash.layers.enableAll();
  group.add(flash);
  const live = [];
  const rnd = () => new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
  const bolt = () => {
    const a = rnd().multiplyScalar(R), b = rnd().multiplyScalar(R), pts = [];
    const n = 14;
    for (let i = 0; i <= n; i++) {
      const t = i / n, p = a.clone().lerp(b, t);
      if (i > 0 && i < n) p.add(rnd().multiplyScalar(R * 0.16 * Math.sin(Math.PI * t)));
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
    const mat = lightBlend(new THREE.ShaderMaterial({
      uniforms: { uColor: { value: color }, uAlpha: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying vec3 vN; varying vec3 vV; void main(){ float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 4.0); gl_FragColor = vec4(uColor * 1.6, rim * uAlpha); }',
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

const BUILDERS = { rope, wire, core, firework, flames, lightning, vortex, rays, waves };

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
export const isAnimated = (sculpt) => !!sculpt?.some((o) => ['firework', 'flames', 'lightning', 'vortex', 'rays', 'waves'].includes(o.kind));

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
