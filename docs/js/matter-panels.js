// PANELS: a die split into its faces. Every face is a tile (the die's own face, so its numeral stays solid and
// unlit) set in a raised metal frame inset from the edges; neighbouring frames stand apart, so every edge is a
// trench between two walls. A brilliant core sits inside, and its light pours out through those gaps: glowing seams,
// hottest where the corners meet, lighting the frames' outer walls, with sparks twinkling in the seams and motes
// drifting up out of them (in the world, whichever way the die lies). The light breathes, now and then a brighter
// wave rises through the seams, and a crit (fx3d `_radiantFlare`) makes the core flare: the frames lift apart a
// touch, the seams blaze and widen, then everything settles.
//
// Reusable: { "kind": "panels",
//   "frame": metal colour, "roughness": frame roughness, "light": [hot, glow, deep] seam/core light,
//   "gap": half-width of the seam (die radii), "width": frame bar width (radii), "height": how proud the frames stand,
//   "sparks": motes/sparks amount (0 = none), "breath": breathing period (s), "pulse": mean seconds between brighter
//   waves (0 = none), "intensity": seam brightness, "halo": soft glow around the die (0 = none) }
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';
import { clock, glowTexture } from './sculpt.js';
import { skin, cloud, levelFrame, halo, bloom, rnd } from './matter.js';

/** Is the host rendering its glow (bloom) pass right now? (Dice So Nice's flag; Dice Forge mirrors it.) Lets the light
 * be bright on the die and still give a measured glow: the bloom pass blurs whatever it gets over a wide area. */
const inBloom = () => ((globalThis.game?.dice3d?.uniforms?.globalBloom || globalThis.diceScene?.globalBloom)?.value ?? 0) > 0.5;

// ---------- the frames: one merged mesh, a profiled bar around every face ----------

/** The die's faces as ordered polygons: { n, d, verts (CCW around n), ctr }. */
function facePolygons(poly) {
  const tol = 1e-3 * poly.R;
  return poly.planes.map((pl) => {
    const vs = poly.verts.filter((v) => Math.abs(pl.n.dot(v) - pl.d) < tol).map((v) => v.clone());
    const ctr = vs.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(Math.max(1, vs.length));
    const ax = (vs[0] || new THREE.Vector3(1, 0, 0)).clone().sub(ctr).normalize(), ay = pl.n.clone().cross(ax);
    const ang = (v) => Math.atan2(v.clone().sub(ctr).dot(ay), v.clone().sub(ctr).dot(ax));
    vs.sort((p, q) => ang(p) - ang(q));
    return { n: pl.n.clone(), d: pl.d, verts: vs, ctr };
  }).filter((f) => f.verts.length >= 3);
}

/** A face polygon's corners pulled in so every edge moves `dist` toward the centre (mitred, capped at sharp corners). */
function inset(face, dist) {
  const V = face.verts, n = V.length;
  return V.map((v, i) => {
    const a = V[(i + n - 1) % n].clone().sub(v).normalize(), b = V[(i + 1) % n].clone().sub(v).normalize();
    const bis = a.clone().add(b).normalize();
    const s = Math.max(0.25, bis.clone().cross(a).length());          // sin(half the corner angle)
    return v.clone().addScaledVector(bis, dist / s);
  });
}

/**
 * Frame geometry. Profile (inset from the edge, height over the face): outer wall up from inside the die, a chamfer,
 * the flat top, a small inner chamfer, the inner wall down to the panel. aGlow: how much seam light a point catches
 * (the outer wall, most at its foot); aFN: its face's normal (the frames lift apart along it).
 */
function frameGeometry(poly, { gap, width, height }) {
  const R = poly.R, g = gap * R, w = width * R, h = height * R, emb = 0.02 * R, c = Math.min(h * 0.45, w * 0.3);
  // [inset, height, glow]
  const prof = [[g, -emb, 1], [g, 0, 1], [g, h - c, 0.35], [g + c, h, 0.12], [g + w - c * 0.6, h, 0], [g + w, h - c * 0.6, 0], [g + w, -emb, 0]];
  const pos = [], glow = [], fn = [];
  for (const f of facePolygons(poly)) {
    const rings = prof.map(([d, y]) => inset(f, d).map((p) => p.addScaledVector(f.n, y)));
    const m = f.verts.length;
    for (let s = 0; s + 1 < prof.length; s++) {
      const A = rings[s], B = rings[s + 1], ga = prof[s][2], gb = prof[s + 1][2];
      for (let i = 0; i < m; i++) {
        const j = (i + 1) % m;
        // quad A_i A_j B_j B_i, wound so its normal faces out of the frame
        const tri = [[A[i], ga], [A[j], ga], [B[j], gb], [A[i], ga], [B[j], gb], [B[i], gb]];
        const nrm = A[j].clone().sub(A[i]).cross(B[i].clone().sub(A[i]));
        const mid = A[i].clone().add(B[j]).multiplyScalar(0.5);
        // outward = away from the face centre (outer side), up (top), toward the centre (inner side)
        const want = mid.clone().sub(f.ctr).projectOnPlane(f.n).normalize().multiplyScalar(s < 2 ? 1 : s >= 4 ? -1 : 0.3).addScaledVector(f.n, s >= 2 && s < 5 ? 1 : 0.05);
        if (nrm.dot(want) < 0) { tri[1] = [B[j], gb]; tri[2] = [A[j], ga]; tri[4] = [B[i], gb]; tri[5] = [B[j], gb]; }
        for (const [p, gl] of tri) { pos.push(p.x, p.y, p.z); glow.push(gl); fn.push(f.n.x, f.n.y, f.n.z); }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 1));
  geo.setAttribute('aFN', new THREE.Float32BufferAttribute(fn, 3));
  geo.computeVertexNormals();   // non-indexed: flat facets, crisp bevels
  return geo;
}

/** Satin metal (lit by the scene's environment like the dice), plus the seam's light on its outer walls. */
function frameMaterial(o, U) {
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(o.frame || '#d8ae58'), metalness: 1, roughness: o.roughness ?? 0.32, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSeam = U.uSeamCol; sh.uniforms.uLevel = U.uLevel; sh.uniforms.uLift = U.uLift; sh.uniforms.uR = { value: U.R };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGlow; attribute vec3 aFN; varying float vGlow; uniform float uLift; uniform float uR;')
      .replace('#include <begin_vertex>', 'vec3 transformed = position + aFN * uLift * uR; vGlow = aGlow;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow; uniform vec3 uSeam; uniform float uLevel;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += uSeam * (vGlow * vGlow * 0.9 + vGlow * 0.1) * uLevel;');
  };
  mat.customProgramCacheKey = () => 'forge-panels-frame';
  return mat;
}

// ---------- the seams: light pouring out between the panels ----------
// Two layers share one seam shader: the warm fill across the whole slot (main pass only), and the white-hot core
// with its sparks (also drawn in Dice So Nice's bloom pass, which blurs whatever it gets over a wide area: a whole
// slot of light there washes the table and the panels out, a thin core gives a clean glow).
const SEAM = (core) => `uniform vec3 uHot; uniform vec3 uGlow; uniform vec3 uDeep; uniform float uGap; uniform float uLevel; uniform float uI; uniform float uInset;
  uniform float uPulse; uniform float uPulseA; uniform float uPass;
  void main(){
    int fi = faceOf(vP);
    float e = edgeDist(vP, fi);                       // radii to the nearest edge
    if (e > uGap * 1.05) discard;
    float x = e / (uGap * (1.0 - uInset));            // 0 at the ridge .. 1 where the light stops (uInset leaves the slot dark by the frames)
    float cd = cornerDist(vP);
    float corner = exp(-cd * 9.0);                    // strongest where the corners meet
    // the light breathes, and now and then a brighter wave rises through the seams (world up, however the die lies)
    float hgt = (uWRot * vP).y / uR;
    float wave = uPulseA * exp(-pow((hgt - mix(-1.4, 1.4, uPulse)) * 2.6, 2.0));
    // it shimmers along the seam (noise in the world's frame, drifting up: heat over the light)
    vec3 wp = uWRot * vP / uR;
    float shim = 0.75 + 0.5 * fn(wp * 7.0 - vec3(0.0, uTime * 0.6, 0.0));
    float L = (uLevel + wave) * uI;
    // (the die's own ridge is chamfered, so the slot's floor starts partway out: the core spans its middle)
    ${core ? `
    float c0 = 1.0 - smoothstep(0.42, 0.78, x);
    vec3 q = vP / uR * 52.0; vec3 ci = floor(q); vec3 cf = fract(q) - 0.5; vec3 r = h3(ci);
    float tw = pow(max(0.0, sin(uTime * (1.5 + 3.0 * r.y) + r.z * 40.0)), 4.0);
    float spark = smoothstep(0.18, 0.0, length(cf - (r - 0.5) * 0.5)) * step(0.5, r.x) * tw * (1.0 - smoothstep(0.6, 1.0, x));
    float k = c0 * (0.3 + corner * 0.7) * L * shim;
    vec3 o = (mix(uGlow, uHot, 0.6) * min(k, 1.0) + uHot * spark * 0.8) * uPass;`
    : `
    float fill = 1.0 - smoothstep(0.66, 1.03, x);
    float hot = 1.0 - smoothstep(0.4, 0.8, x);
    float k = fill * (0.6 + corner * 0.8) * L * shim;
    vec3 c = mix(uDeep, uGlow, smoothstep(1.0, 0.6, x));
    c = mix(c, uHot, hot * clamp(L * (0.7 + corner), 0.0, 1.0));
    vec3 o = c * min(k * (1.0 + hot * 0.8), 1.6);`}
    gl_FragColor = vec4(o, 1.0);
  }`;

// the dark slot between the frames: the gap is a void with light at its bottom, not the die's surface
// the dark slot between the frames (the gap is a void with light at its bottom, not the die's surface), and a soft
// shadow just inside each frame, so the panels read as tiles set into it
const SLOT = `uniform float uGap; uniform float uRim; uniform float uShade; uniform vec3 uDeep;
  void main(){
    int fi = faceOf(vP);
    float e = edgeDist(vP, fi);
    float inner = uGap + uRim;
    if (e > inner + 0.08) discard;
    float x = e / uGap;
    float slot = (1.0 - smoothstep(0.75, 1.15, x)) * 0.92;
    float shade = (1.0 - smoothstep(inner, inner + 0.08, e)) * step(uGap, e) * uShade;
    gl_FragColor = vec4(uDeep * 0.08, max(slot, shade));
  }`;

// the crit's flare: the light floods through the panels themselves (alabaster lit from within), brightest by the seams
const PANEL = `uniform vec3 uHot; uniform vec3 uGlow; uniform float uGap; uniform float uF; uniform float uPass;
  void main(){
    if (uF < 0.002) discard;
    int fi = faceOf(vP);
    float e = edgeDist(vP, fi);
    if (e < uGap) discard;
    float edge = exp(-(e - uGap) * 7.0);
    vec3 wp = uWRot * vP / uR;
    float shim = 0.8 + 0.4 * fn(wp * 5.0 - vec3(0.0, uTime * 0.8, 0.0));
    vec3 c = mix(uGlow, uHot, 0.55 + 0.45 * edge);
    gl_FragColor = vec4(c * uF * (0.55 + 0.9 * edge) * shim * uPass, 1.0);
  }`;

export function panels(poly, o, geometry) {
  const g = new THREE.Group();
  const R = poly.R;
  const [hot, glow, deep] = o.light || ['#fffbea', '#ffd47a', '#d9821e'];
  const gap = o.gap ?? 0.042, width = o.width ?? 0.05, height = o.height ?? 0.045;
  const U = {
    R, uSeamCol: { value: new THREE.Color(glow) }, uLevel: { value: 1 }, uLift: { value: 0 },
  };

  // 1) the frames
  const frames = new THREE.Mesh(frameGeometry(poly, { gap, width, height }), frameMaterial(o, U));
  frames.name = 'frames'; frames.frustumCulled = false;
  g.add(frames);

  // 2) the slot: darkens the die's own edge between the frames, so the gap reads as a void
  const slot = skin(poly, geometry, SLOT, { uGap: { value: gap }, uRim: { value: width }, uShade: { value: o.shade ?? 0.3 }, uDeep: { value: new THREE.Color(deep) } }, { scale: 1.002, order: 10 });
  g.add(slot);

  // 3) the light in the seams (glows in Dice So Nice's bloom pass)
  const seamU = {
    uHot: { value: new THREE.Color(hot) }, uGlow: { value: new THREE.Color(glow) }, uDeep: { value: new THREE.Color(deep) },
    uGap: { value: gap }, uInset: { value: o.inset ?? 0 }, uLevel: U.uLevel, uI: { value: o.intensity ?? 1 }, uPulse: { value: 0 }, uPulseA: { value: 0 }, uPass: { value: 1 },
  };
  g.add(skin(poly, geometry, SEAM(false), seamU, { scale: 1.003, blend: 'light', order: 11 }));
  const core = bloom(skin(poly, geometry, SEAM(true), seamU, { scale: 1.004, blend: 'light', order: 12 }));
  const coreTick = core.onBeforeRender;
  core.onBeforeRender = (...a) => { coreTick(...a); seamU.uPass.value = inBloom() ? (o.bloom ?? 0.2) * (1 + 4.0 * flareNow) : 1; };
  g.add(core);
  const panelU = { uHot: seamU.uHot, uGlow: seamU.uGlow, uGap: seamU.uGap, uF: { value: 0 }, uPass: { value: 1 } };
  const flood = bloom(skin(poly, geometry, PANEL, panelU, { scale: 1.0045, blend: 'light', order: 13 }));
  const floodTick = flood.onBeforeRender;
  flood.onBeforeRender = (...a) => { floodTick(...a); panelU.uPass.value = inBloom() ? (o.floodBloom ?? 0.5) : 1; };
  g.add(flood);

  // 4) a soft glow around the die, breathing with the core
  const haloAmt = o.halo ?? 0, flareHalo = o.flareHalo ?? 0;
  let haloU = null;   // (keep the uniforms: Dice So Nice's bloom pass swaps non-glowing meshes' materials while it renders)
  // the crit's flare also blooms out as a glow around the die (off at rest unless `halo` asks for one)
  if (haloAmt > 0 || flareHalo > 0) { const hm = halo(poly, glow, { reach: 0.35, inner: 0.0, intensity: haloAmt }); haloU = hm.material.uniforms; g.add(hm); }

  // 5) sparks: glints where the corners meet, and motes rising out of the seams in the world's frame
  const lv = levelFrame(g);
  const NC = poly.verts.length, NM = Math.round(36 * (o.sparks ?? 1)), N = NC + NM + 40;
  const pts = cloud(N, { tex: glowTexture(), additive: true, order: 15 });
  lv.add(pts);
  // dimmed in the glow pass by a uniform (attributes filled in onBeforeRender only upload on the next draw)
  const pm = pts.material;
  pm.uniforms.uDim = { value: 1 };
  pm.fragmentShader = pm.fragmentShader.replace('uniform sampler2D uMap;', 'uniform sampler2D uMap; uniform float uDim;').replace(/, a\); \}\s*$/, ', a * uDim); }');
  const cHot = new THREE.Color(hot), cGlow = new THREE.Color(glow);
  const M = Array.from({ length: NM + 40 }, (_, i) => ({ age: rnd(0, 3), life: i < NM ? rnd(1.4, 2.8) : 0, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, burst: i >= NM }));
  const wq = new THREE.Quaternion(), tmp = new THREE.Vector3();
  const edgePoint = (out) => {
    const [i, j, shared] = poly.edges[Math.floor(Math.random() * poly.edges.length)];
    const nrm = shared.reduce((s, q) => s.add(poly.planes[q].n), new THREE.Vector3()).normalize();
    return out.copy(poly.verts[i]).lerp(poly.verts[j], Math.random()).addScaledVector(nrm, R * 0.03).applyQuaternion(wq);
  };

  // ---------- life: breathing, waves, and the crit's flare ----------
  const breath = o.breath ?? 5.5, every = o.pulse ?? 7;
  let nextPulse = clock() + rnd(1.5, 4), pulseAt = -1e9, flareAt = -1e9, flareK = 1, last = null, ph = rnd(0, 6.28);
  /** Called by the crit (fx3d _radiantFlare). */
  g.userData.flare = (k = 1) => { flareAt = clock(); flareK = k; M.forEach((m) => { if (m.burst) m.life = 0; }); burstOwed = Math.round(40 * k); };
  let burstOwed = 0, flareNow = 0;
  const flareEnv = (t) => { const a = t - flareAt; if (a < 0 || a > 2.4) return 0; return a < 0.14 ? a / 0.14 : Math.pow(1 - (a - 0.14) / 2.26, 2.2); };

  pts.onBeforeRender = (renderer, scene, camera) => {
    lv.level();
    pm.uniforms.uDim.value = inBloom() ? (o.sparkGlow ?? 0.25) : 1;
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    // breathing core, plus a brighter wave every so often
    if (every > 0 && t > nextPulse) { pulseAt = t; nextPulse = t + every * rnd(0.7, 1.4); }
    const pa = (t - pulseAt) / 1.6;
    seamU.uPulse.value = Math.min(1, Math.max(0, pa));
    seamU.uPulseA.value = pa >= 0 && pa < 1 ? 0.9 * Math.sin(Math.PI * pa) : 0;
    const f = flareEnv(t) * flareK; flareNow = f; panelU.uF.value = (o.flood ?? 1.0) * f;
    const level = 0.82 + 0.18 * Math.sin((t / breath) * Math.PI * 2 + ph) + 0.12 * seamU.uPulseA.value + 3.2 * f;
    U.uLevel.value = level;
    U.uLift.value = 0.035 * f;                                  // the frames part a touch, then settle
    seamU.uGap.value = gap * (1 + 0.45 * f);                    // the light forces the seams open
    if (haloU) haloU.uI.value = haloAmt * (0.75 + 0.25 * level) + flareHalo * f;

    g.getWorldQuaternion(wq);
    let n = 0;
    // glints at the corners (point sprites: they face the camera whatever the die's rotation)
    for (let i = 0; i < NC; i++) {
      tmp.copy(poly.verts[i]).multiplyScalar(1.01).applyQuaternion(wq);
      const tw = 0.75 + 0.25 * Math.sin(t * 2.3 + i * 1.7);
      pts.fill(n++, tmp.x, tmp.y, tmp.z, cHot.r, cHot.g, cHot.b, Math.min(1, 0.4 * tw * (0.6 + 0.4 * level) + 0.6 * f), R * (0.09 + 0.05 * tw + 0.25 * f));
    }
    // motes: born in a seam, rising (world up), drifting, fading
    M.forEach((m) => {
      m.age += dt;
      if (m.age > m.life) {
        if (m.burst) { if (burstOwed <= 0) { pts.fill(n++, 0, 0, 0, 0, 0, 0, 0, 0); return; } burstOwed--; }
        m.age = 0; m.life = m.burst ? rnd(0.9, 1.8) : rnd(1.6, 3.2);
        edgePoint(m.p);
        const sp = m.burst ? rnd(0.5, 1.3) : rnd(0.12, 0.3);
        m.v.copy(m.p).normalize().multiplyScalar(sp * (m.burst ? 0.8 : 0.25) * R).add(tmp.set(rnd(-0.05, 0.05), sp, rnd(-0.05, 0.05)).multiplyScalar(R));
        m.s = rnd(0.06, 0.12) * R * (m.burst ? 1.25 : 1);
      }
      m.v.multiplyScalar(1 - 0.6 * dt);
      m.p.addScaledVector(m.v, dt);
      const u = m.age / m.life, a = Math.min(1, u * 5) * Math.pow(1 - u, 1.4);
      const c = Math.random() < 0.5 ? cHot : cGlow;
      const flick = 0.7 + 0.3 * Math.sin(t * 13 + m.s * 400);
      pts.fill(n++, m.p.x + Math.sin(t * 1.3 + m.s * 90) * 0.03 * R, m.p.y, m.p.z, c.r, c.g, c.b, a * flick * 0.9, m.s * (1 - 0.4 * u));
    });
    pts.flush(renderer, camera);
  };
  g.mixer = { update() {} };
  return g;
}
