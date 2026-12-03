// The "acid" sculpt kind (damage-acid), registered in matter.js's MATTER. Shared machinery comes from matter.js.
import * as THREE from '../vendor/three.module.js';
import { shaderMaterial, NOISE, clock } from './sculpt.js';
import { HASH, inside, restMeter, levelFrame, floorDepth, volume, skin, track, blobGeometry, rnd } from './matter.js';

export { acid };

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
