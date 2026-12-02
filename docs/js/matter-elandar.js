// =====================================================================================================
// ELANDAR — GALE: a die made of a gust. Clear glass with a living vortex inside it: streaks of wind wound round the
// world's up axis (so the storm stands upright however the die lies), dust and flecks of gold leaf caught in it, and a
// warm calm eye at its heart. Over its skin the wind runs in fast, thin comet streaks (strongest at the silhouette,
// calm over the numerals) and a gold backlight rims it. Around it, autumn leaves (real geometry, instanced) whirl in
// the gust and tumble, and ribbons of moving air wrap it. The wind breathes in gusts.
// Hooks for the crit and fumble (fx-elandar.js): userData.gale.surge(k) (the vortex erupts), .freeze(dur) (time
// stops: leaves hang in the air), .calm(dur) (the wind dies, the leaves flutter down onto the table and lie there).
//
// { "kind": "gale", "colors": [gold, khaki, olive, deep] (vortex), "leaves": count per die, "leafColors": [...],
//   "ribbons": count, "ribbon": colour, "rim": gold rim colour, "spin": vortex speed, "gust": seconds between gusts }
// =====================================================================================================
// Note: matter.js imports this module and we import matter.js back (a cycle): only touch the imports inside
// functions, never at the top level (they are not initialised yet when this module is evaluated).
import * as THREE from '../vendor/three.module.js';
import { volume, skin, levelFrame, floorDepth, rnd } from './matter.js';
import { clock, shaderMaterial } from './sculpt.js';
import { lightBlend } from './particles.js';

// The wind field, shared by the interior and the skin: everything turns round world up (uWRot), faster near the axis,
// sped up by the gust (uGust) and the crit's surge (uSurge). uPhase is the integrated spin angle (set on the CPU so a
// freeze can stop it dead and a surge can whip it round without the pattern jumping).
const WIND = `uniform float uPhase; uniform float uGust; uniform float uSurge; uniform float uCalm;
  mat2 rot2(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
  // a world-frame point carried round by the wind: a rigid turn (uPhase) plus a fixed spiral twist (inner radii lead)
  vec3 swirl(vec3 w){ float r = length(w.xz); vec3 s = w; s.xz = rot2(uPhase + (1.0 - min(r, 1.0)) * 1.6 + w.y * 0.9) * w.xz; return s; }
  // the gust's streaks: spiral arms of moving air wound round world up, broken into arcs. .x streak, .y arm (0..1)
  vec2 gustField(vec3 w){
    vec3 s = swirl(w);
    float r = length(w.xz);
    float th = atan(s.z, s.x);
    float warp = fbm(s * 1.5 + 2.0);
    float arm = 0.5 + 0.5 * cos(r * 23.0 - th * 4.0 + w.y * 3.0 + warp * 3.6);
    float fine = 0.5 + 0.5 * cos(r * 43.0 - th * 5.0 - w.y * 2.0 + warp * 6.0 + 1.3);
    float arcs = smoothstep(0.36, 0.7, fn(s * 2.2 + vec3(0.0, 7.0, 0.0)));
    float arcs2 = smoothstep(0.45, 0.75, fn(s * 3.1 + vec3(5.0, 1.0, 0.0)));
    float fade = (1.0 - smoothstep(0.75, 1.05, r)) * smoothstep(0.08, 0.3, r);
    return vec2((pow(arm, 14.0) * arcs + pow(fine, 24.0) * arcs2 * 0.7) * fade, arm);
  }`;

const GALE_VOLUME = `${WIND}
  vec3 sampleK(vec3 q, vec3 p){ return vec3(0.0); }
  vec4 sampleK4(vec3 q, vec3 p){
    vec3 w = uWRot * q;
    float r = length(w.xz);
    vec3 s = swirl(w);
    vec2 gf = gustField(w);
    float streak = gf.x * (0.8 + 0.6 * uGust + 1.6 * uSurge);
    // fine dust carried round in it
    float dust = pow(max(0.0, fn(s * 6.5 + 11.0)), 6.0) * 1.4;
    // flecks of gold leaf, spinning with the wind
    vec3 fp = s * 7.0; vec3 fi = floor(fp); vec3 fr = h3(fi);
    float fleck = smoothstep(0.16, 0.0, length(fract(fp) - 0.5 - (fr - 0.5) * 0.5)) * step(0.88, fr.x);
    float tw = 0.5 + 0.5 * sin(uTime * (3.0 + 4.0 * fr.y) + fr.z * 30.0);
    // the calm eye at the heart: a warm glow
    float eye = exp(-dot(w, w) * 9.0);
    float haze = fbm(s * 1.2 + 5.0);
    vec3 c = mix(uC3, uC2, smoothstep(0.3, 0.8, haze) * (0.5 + 0.5 * r)) * (0.8 + 0.5 * haze) + uC1 * dust * 0.5
           + mix(uC1, uC0, gf.y) * streak * 2.4
           + uC0 * (fleck * tw * 2.2 + eye * (0.55 + 0.6 * uSurge));
    float a = clamp(0.3 + streak * 1.2 + fleck * 0.8 + eye * 0.5, 0.0, 1.0);
    return vec4(c, a);
  }`;

const GALE_SKIN = `${WIND}
  uniform vec3 uStreak; uniform vec3 uHot; uniform vec3 uRim; uniform float uRimI; uniform float uStreakI; uniform float uInner;
  void main(){
    int fi = faceOf(vP);
    float e = edgeDist(vP, fi);
    vec3 q = vP / uR;
    vec3 w = uWRot * q;
    vec3 s = swirl(w);
    float ndv = abs(dot(normalize(vWN), normalize(vWV)));
    float fres = pow(1.0 - ndv, 2.5);
    // the wind racing over the skin: thin lines running round world up (constant height), cut into comet dashes
    float warp = fbm(s * 1.8 + 4.0) * 0.9;
    float F = w.y * 7.0 + warp * 1.4;
    float line = pow(1.0 - abs(fract(F) - 0.5) * 2.0, 26.0);
    float dash = smoothstep(0.5, 0.78, fn(s * vec3(1.6, 3.0, 1.6) + vec3(0.0, floor(F) * 1.7, 0.0)));
    float lines = line * dash;
    // a second, finer set, faster
    float F2 = w.y * 15.0 - warp * 2.0 + 0.37;
    float line2 = pow(1.0 - abs(fract(F2) - 0.5) * 2.0, 30.0) * smoothstep(0.6, 0.85, fn(s * vec3(3.0, 5.0, 3.0) + 21.0));
    // the vortex seen through the glass: a few samples under the skin along the view ray (additive: glass alone can't be bright)
    vec3 dl = normalize(uCam - vP);
    float inner = 0.0;
    for (int i = 0; i < 3; i++) inner += gustField(uWRot * (q - dl * (0.15 + 0.22 * float(i)))).x;
    inner = inner / 3.0 * uInner * (0.8 + 0.6 * uGust + 1.8 * uSurge) * (1.0 - 0.75 * uCalm);
    // keep the numerals calm: the wind shows at the edges and the silhouette
    float calm = mix(0.18, 1.0, max(1.0 - smoothstep(0.03, 0.17, e), smoothstep(0.25, 0.75, 1.0 - ndv)));
    float k = (lines + line2 * 0.6) * calm * uStreakI * (0.75 + 0.5 * uGust + 1.4 * uSurge) * (1.0 - 0.9 * uCalm);
    float ic = inner * mix(0.45, 1.0, calm);
    vec3 c = mix(uStreak, uHot, clamp(lines * 1.4, 0.0, 1.0)) * k + mix(uStreak, uHot, 0.4) * ic
           + uRim * fres * uRimI * (0.8 + 0.4 * uGust + uSurge);
    gl_FragColor = vec4(c, clamp(k + ic + fres * uRimI * 0.6, 0.0, 1.0));
  }`;

// ---------- autumn leaves ----------

/** One leaf, built along +y from its stem (y=0) to its tip (y=1): an ovate blade, finely serrated, folded along the
 * midrib and curled; vertex colours shade the veins and brown the rim. A short stem below. */
function leafGeometry() {
  const L = 14, W = 4, pos = [], col = [], idx = [];
  const half = (t) => 0.34 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05)), 0.75) * (1 - 0.25 * t) * (1 + 0.06 * Math.sin(t * 60));
  for (let i = 0; i <= L; i++) {
    const t = i / L;
    for (let j = -W; j <= W; j++) {
      const u = j / W, x = u * half(t), ax = Math.abs(u);
      const y = 0.12 + t * 0.88;
      const z = ax * half(t) * 0.55 + 0.12 * t * t - 0.05 * Math.sin(Math.PI * t);
      pos.push(x, y, z);
      // shading: lighter midrib, side veins at an angle, browner toward the rim and tip
      const vein = Math.max(0, 1 - ax * 9) * 0.25 + 0.12 * Math.pow(Math.max(0, Math.cos((t * 7 - ax * 2.2) * Math.PI)), 12) * (1 - ax);
      const rim = Math.pow(ax, 3) * 0.35 + t * t * 0.12;
      const b = 1 + vein - rim;
      col.push(b, b * (1 - rim * 0.4), b * (1 - rim * 0.8));
    }
  }
  const row = 2 * W + 1;
  for (let i = 0; i < L; i++) for (let j = 0; j < 2 * W; j++) {
    const a = i * row + j, b = a + 1, c = a + row, d = c + 1;
    idx.push(a, b, d, a, d, c);
  }
  // the stem
  const s0 = pos.length / 3, sw = 0.018;
  pos.push(-sw, -0.05, 0, sw, -0.05, 0, -sw, 0.14, 0, sw, 0.14, 0);
  for (let i = 0; i < 4; i++) col.push(0.55, 0.42, 0.3);
  idx.push(s0, s0 + 1, s0 + 3, s0, s0 + 3, s0 + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.translate(0, -0.5, 0);
  g.computeVertexNormals();
  return g;
}
let leafGeo = null;
export const sharedLeaf = () => (leafGeo ||= leafGeometry());

export function leafMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0, side: THREE.DoubleSide });
  // leaves are thin: light coming through them from behind (sub-surface), without an emissive (which would wake Dice So
  // Nice's glow pipeline)
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>',
      'outgoingLight += diffuseColor.rgb * 0.22 * (0.6 + 0.4 * (1.0 - abs(dot(normalize(vNormal), vec3(0.0, 0.0, 1.0)))));\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'forge-gale-leaf';
  return m;
}

// ---------- ribbons of moving air ----------
const RIBBON_FRAG = `uniform vec3 uColor; uniform float uHead; uniform float uA; varying vec2 vU;
  void main(){
    float across = 1.0 - pow(abs(vU.y * 2.0 - 1.0), 2.0);
    float d = uHead - vU.x;                                   // behind the head
    float tail = d >= 0.0 ? exp(-d * 12.0) : exp(d * 60.0);
    float a = across * tail * uA;
    gl_FragColor = vec4(uColor, clamp(a, 0.0, 1.0));
  }`;

/** A ribbon of air: an arc of a helix, `turn` radians round the die at radius r, climbing `rise`. */
function ribbonGeometry(r, turn, rise, width, n = 64) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = t * turn, rr = r * (1 + 0.08 * Math.sin(t * Math.PI));
    const y = rise * (t - 0.5), w = width * Math.sin(Math.PI * Math.min(1, t * 1.15)) + width * 0.2;
    const c = Math.cos(a), sn = Math.sin(a);
    pos.push(c * (rr - w * 0.5), y - w * 0.35, sn * (rr - w * 0.5), c * (rr + w * 0.5), y + w * 0.35, sn * (rr + w * 0.5));
    uv.push(t, 0, t, 1);
    if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 3, k, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function gale(poly, o, geometry) {
  const g = new THREE.Group();
  const R = poly.R;
  const cols = o.colors || ['#ffd98a', '#efe2bb', '#7c8a4c', '#2c3218'];
  const shared = { uPhase: { value: 0 }, uGust: { value: 0 }, uSurge: { value: 0 }, uCalm: { value: 0 } };

  // 1) the vortex inside, refracted by the glass (composited back to front, like the psyche volume)
  const vol = volume(poly, geometry, GALE_VOLUME, cols, o, o.steps ?? 8, { transmissionScale: o.transmissionScale ?? 0.6 });
  Object.assign(vol.material.uniforms, shared);
  const fs = vol.material.fragmentShader, step = 'acc += sampleK(p / uR, p); n += 1.0;';
  if (!fs.includes(step)) throw new Error('gale: volume() loop changed');
  vol.material.fragmentShader = fs.replace(step, '{ vec4 s4 = sampleK4(p / uR, p); acc = mix(acc, s4.rgb, s4.a); } n = 1.0;');
  g.add(vol);

  // 2) the skin: wind streaks racing over it, a gold backlight at the rim (additive)
  const sk = skin(poly, geometry, GALE_SKIN, {
    ...shared,
    uStreak: { value: new THREE.Color(o.streak || '#efe4c4') }, uHot: { value: new THREE.Color(o.hot || '#ffe6a8') },
    uRim: { value: new THREE.Color(o.rim || '#e7b866') }, uRimI: { value: o.rimIntensity ?? 0.45 }, uStreakI: { value: o.streakIntensity ?? 0.9 }, uInner: { value: o.glow ?? 2.4 },
  }, { scale: 1.004, blend: 'light' });
  g.add(sk);

  // 3) the leaves and the ribbons live in a level frame (world up), whirling round the die
  const lv = levelFrame(g);
  // only the d20 has its leaves whirling outside (orbits round every die were distracting); the others hold a
  // small whirl of leaves inside the glass, and no wind ribbons
  const outside = o.outside ?? poly.planes.length === 20;
  const NL = outside ? (o.leaves ?? 11) : (o.innerLeaves ?? 7);
  const leafCols = (o.leafColors || ['#c9562a', '#d9822b', '#e7b866', '#8a3b1c', '#7d8a3a', '#b5541c']).map((c) => new THREE.Color(c));
  const leaves = new THREE.InstancedMesh(sharedLeaf(), leafMaterial(), NL);
  leaves.name = 'leaves'; leaves.frustumCulled = false;
  leaves.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const LF = Array.from({ length: NL }, (_, i) => {
    const near = Math.random();
    return {
      a: (i / NL) * Math.PI * 2 * 0.8 + rnd(-0.2, 0.2), r: outside ? R * (1.08 + 0.3 * near) : poly.inr * (0.6 + 0.25 * near), y: outside ? R * rnd(-0.25, 0.55) : poly.inr * rnd(-0.35, 0.35), w: rnd(1.5, 2.1) * (1.15 - 0.3 * near),
      bob: (outside ? R : poly.inr * 0.5) * rnd(0.05, 0.14), bf: rnd(0.8, 2.0), ph: rnd(0, 6.28), size: (outside ? R : poly.inr * 0.95) * rnd(0.26, 0.36),
      ax: new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize(), tr: rnd(2, 6) * (Math.random() < 0.5 ? -1 : 1),
      // fumble: where it comes to rest on the table
      fallA: 0, fallR: 0, rest: new THREE.Quaternion(), fy: 0,
    };
  });
  LF.forEach((l, i) => leaves.setColorAt(i, leafCols[i % leafCols.length]));
  // inside the glass the vortex volume would bury them: draw them after the die, through it, a little faded
  if (!outside) Object.assign(leaves.material, { transparent: true, opacity: o.innerOpacity ?? 0.8, depthTest: false, depthWrite: false }), (leaves.renderOrder = 16);
  lv.add(leaves);

  const NR = outside ? (o.ribbons ?? 3) : 0;
  const ribCol = new THREE.Color(o.ribbon || '#f3e7c6');
  const ribbons = Array.from({ length: NR }, (_, i) => {
    const mat = lightBlend(shaderMaterial({
      uniforms: { uColor: { value: ribCol }, uHead: { value: 0 }, uA: { value: 0 } },
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: RIBBON_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    const m = new THREE.Mesh(ribbonGeometry(R * rnd(1.05, 1.25), Math.PI * rnd(1.2, 1.7), R * rnd(0.3, 0.7) * (i % 2 ? -1 : 1), R * 0.11), mat);
    m.name = 'ribbon'; m.frustumCulled = false; m.renderOrder = 15;
    m.rotation.set(rnd(-0.35, 0.35), rnd(0, 6.28), rnd(-0.35, 0.35));
    // U kept: Dice So Nice's glow pass swaps meshes' materials while it renders
    m.userData = { t0: rnd(0, 3), period: rnd(1.6, 2.6), spin: rnd(1.6, 2.4), y: R * rnd(-0.35, 0.45), U: mat.uniforms };
    m.position.y = m.userData.y;
    lv.add(m);
    return m;
  });

  // ---------- life ----------
  const gustEvery = o.gust ?? 5;
  let last = null, phase = rnd(0, 6), nextGust = clock() + rnd(1, 3), gustAt = -1e9;
  let surgeAt = -1e9, surgeK = 1, freezeAt = -1e9, freezeDur = 0, calmAt = -1e9, calmDur = 0, calmSeeded = false;
  const spinRate = o.spin ?? 1.3;
  g.userData.gale = {
    surge(k = 1) { surgeAt = clock(); surgeK = k; },
    freeze(dur = 0.6) { freezeAt = clock(); freezeDur = dur; },
    calm(dur = 3) { calmAt = clock(); calmDur = dur; calmSeeded = false; },
  };
  const surgeEnv = (t) => { const a = t - surgeAt; if (a < 0 || a > 3) return 0; return (a < 0.25 ? a / 0.25 : Math.pow(1 - (a - 0.25) / 2.75, 1.8)) * surgeK; };
  // time scale: 1 normally, ~0 while frozen (eases back), 0 once the wind has died (fumble), back after
  const timeScale = (t) => {
    const fa = t - freezeAt;
    if (fa >= 0 && fa < freezeDur + 0.35) return fa < freezeDur ? 0.03 : 0.03 + 0.97 * ((fa - freezeDur) / 0.35);
    return 1;
  };
  const calmEnv = (t) => { const a = t - calmAt; if (a < 0 || a > calmDur + 1.2) return 0; if (a < 0.9) return a / 0.9; if (a < calmDur) return 1; return 1 - (a - calmDur) / 1.2; };

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Qt = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), tmp = new THREE.Vector3();
  const inv = new THREE.Matrix4(), down = new THREE.Vector3(), Up = new THREE.Vector3(0, 1, 0);
  let wtime = 0;
  leaves.onBeforeRender = () => {
    lv.level();
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    if (gustEvery > 0 && t > nextGust) { gustAt = t; nextGust = t + gustEvery * rnd(0.6, 1.4); }
    const ga = (t - gustAt) / 1.8, gust = ga >= 0 && ga < 1 ? Math.sin(Math.PI * ga) ** 2 : 0;
    const surge = surgeEnv(t), ts = timeScale(t), calm = calmEnv(t);
    const speed = ts * (1 + 0.8 * gust + 3.5 * surge) * (1 - calm);
    wtime += dt * speed;
    phase += dt * spinRate * speed;
    shared.uPhase.value = phase; shared.uGust.value = gust * (1 - calm); shared.uSurge.value = surge; shared.uCalm.value = calm;
    // where the table is, in the level frame
    inv.copy(g.matrixWorld).invert();
    down.set(0, -1, 0).transformDirection(inv);
    const floor = floorDepth(poly, down);
    if (calm > 0 && !calmSeeded) {
      calmSeeded = true;
      LF.forEach((l) => { l.fallA = l.a + rnd(-0.6, 0.6); l.fallR = l.r * rnd(1.15, 1.9); l.rest.setFromAxisAngle(tmp.set(1, 0, 0), -Math.PI / 2 + rnd(-0.2, 0.2)).premultiply(Qt.setFromAxisAngle(Up, rnd(0, 6.28))); l.fy = rnd(0, 0.004) * R; });
    }
    LF.forEach((l, i) => {
      l.a += dt * l.w * speed;
      const lift = surge * R * (0.5 + 1.4 * ((i * 0.618) % 1));            // the vortex throws them up and out
      const rr = l.r * (1 + 0.5 * surge) + Math.sin(wtime * 0.7 + l.ph) * R * 0.06;
      P.set(Math.cos(l.a) * rr, l.y + Math.sin(wtime * l.bf + l.ph) * l.bob + lift, Math.sin(l.a) * rr);
      Q.setFromAxisAngle(l.ax, wtime * l.tr + l.ph);
      // face along the wind: the leaf's tip leads round the orbit
      Qt.setFromUnitVectors(Up, tmp.set(-Math.sin(l.a), 0.25, Math.cos(l.a)).normalize());
      Q.premultiply(Qt);
      if (calm > 0) {
        // the wind dies: each leaf side-slips down to the table and lies flat
        const fallP = tmp.set(Math.cos(l.fallA) * l.fallR, -floor + 0.012 * R + l.fy, Math.sin(l.fallA) * l.fallR);
        const c = THREE.MathUtils.smoothstep(calm, 0, 1);
        const sway = Math.sin(t * 5 + l.ph) * (1 - c) * R * 0.15;
        P.lerp(fallP, c); P.x += sway;
        Q.slerp(l.rest, c);
      }
      leaves.setMatrixAt(i, M.compose(P, Q, S.setScalar(l.size)));
    });
    leaves.instanceMatrix.needsUpdate = true;
    // ribbons: a head of moving air races along each, then the next one
    ribbons.forEach((m) => {
      const u = m.userData;
      m.rotation.y -= dt * u.spin * speed;
      const k = ((t - u.t0) / u.period) % 1;
      u.U.uHead.value = k * 1.6;
      u.U.uA.value =(0.2 + 0.8 * gust + 1.2 * surge) * (1 - calm) * (o.ribbonAlpha ?? 0.9) * (ts < 0.5 ? 1.4 : 1);
      m.scale.setScalar(1 + 0.45 * surge);
      m.position.y = u.y + surge * R * 0.4;
    });
  };
  g.mixer = { update() {} };
  return g;
}
