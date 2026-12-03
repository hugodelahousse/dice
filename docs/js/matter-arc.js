// The "arc" sculpt kind (damage-lightning), registered in matter.js's MATTER. Shared machinery comes from matter.js.
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';
import { clock } from './sculpt.js';
import { volume, skin, bloom, softTubeMaterial, rnd } from './matter.js';

export { arc };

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
