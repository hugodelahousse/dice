// The "fire" sculpt kind (damage-fire), registered in matter.js's MATTER. Shared machinery comes from matter.js.
import * as THREE from '../vendor/three.module.js';
import { shaderMaterial, NOISE, clock, glowTexture } from './sculpt.js';
import { MAXP, shapeUniforms, SHAPE, track, levelFrame, volume, cloud, bloom, rnd } from './matter.js';

export { fire };

// =====================================================================================================
// FIRE: a die of living flame held in shape. Fire churns through its body (rising, whichever way it lies), its skin
// burns: tongues of flame lick up off it (thickest at its silhouette, so the numerals stay clear), embers spit off.
// =====================================================================================================
const FIRE_VOLUME = `vec3 sampleK(vec3 q, vec3 p){
    q = uWRot * q;                                         // world space: the fire inside doesn't turn with the die
    vec3 up = vec3(0.0, 1.0, 0.0);
    float t = uTime;
    vec3 w = q * 1.7;
    vec3 warp = vec3(fbm(w + vec3(0.0, -t * 0.7, 0.0)), fbm(w + vec3(4.2, -t * 0.6, 1.3)), fbm(w + vec3(-2.7, -t * 0.8, 3.1)));
    float n = fbm(w * 1.3 + warp * 1.6 - up * t * 1.1);
    float h = dot(q, up);                                 // hotter low in the die, licking upward
    float tongues = pow(max(0.0, ridge(w * 1.8 + warp * 2.2 - up * t * 1.6)), 4.0);
    float heat = clamp((n - 0.42) * 2.6 + tongues * 0.6 - h * 0.3 - length(q) * 0.15 + 0.35, 0.0, 1.25);
    vec3 c = heat > 0.75 ? mix(uC1, uC0, clamp((heat - 0.75) / 0.35, 0.0, 1.0))
           : heat > 0.45 ? mix(uC2, uC1, (heat - 0.45) / 0.3) : mix(uC3 * 0.35, uC2, heat / 0.45);
    return c * (0.35 + 1.1 * heat) + uC0 * pow(tongues, 3.0) * 0.5;
  }`;
/**
 * The flame itself: a volume of fire wrapped around the die's true shape (its face planes), raymarched from an
 * envelope around it. Like the stormcloud, the fire bulges out of the die in roiling billows (most at the corners),
 * ragged tongues flicker up off them, and where the billows burn out they turn to soot. Emission and soot go in one
 * premultiplied pass: flame adds light, soot takes it away. Thin over the faces that look up (numerals read from above).
 */
const FLAME_ENVELOPE = () => `uniform float uTime; uniform vec3 uDown; uniform vec3 uCam; uniform float uS; uniform float uReach; uniform float uAlpha; uniform float uSoot;
  uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3;
  varying vec3 vObj;
  ${NOISE}
  ${SHAPE}
  float sdf(vec3 p, out vec3 nf){ float m = -1e9; nf = vec3(0.0, 1.0, 0.0);
    for (int i = 0; i < ${MAXP}; i++) { if (i >= uNP) break; float s = dot(uPl[i].xyz, p) - uPl[i].w; if (s > m) { m = s; nf = uPl[i].xyz; } }
    return m; }
  vec3 heat(float t){ return t > 0.75 ? mix(uC1, uC0, (t - 0.75) / 0.35) : t > 0.4 ? mix(uC2, uC1, (t - 0.4) / 0.35) : mix(uC3, uC2, t / 0.4); }
  void main(){
    vec3 cam = uCam * uS;
    vec3 rd = normalize(vObj - cam);
    vec3 up = -normalize(uDown);
    const int N = 14;
    float outer = uR * uS * 1.04, st = outer * 1.6 / float(N);
    vec3 acc = vec3(0.0); float trans = 1.0;
    float jit = fh(vec3(gl_FragCoord.xy, fract(uTime * 7.0) * 100.0));   // dither the steps: no banding
    float tq = floor(uTime * 14.0);                                      // flames jump, they don't glide
    float reachMax = uReach * uR * 2.4 * 1.3 * 1.3;                      // the furthest any flame can get
    float t = st * jit;
    for (int i = 0; i < N; i++) {
      vec3 p = vObj + rd * t;
      if (length(p) > outer) break;
      vec3 nf; float d = sdf(p, nf);
      if (d < -0.04 * uR) break;                            // a little way into the die: its own fire takes over
      t += max(st, d - reachMax);                           // jump the empty air
      if (d > reachMax) continue;
      vec3 q = uWRot * (p / uR);                             // the flame lives in the world: it doesn't turn with the die
      float h = q.y;
      vec3 hz = vec3(q.x, 0.0, q.z);
      const vec3 wup = vec3(0.0, 1.0, 0.0);
      // roiling billows, rising and turning over (a fireball's churn)
      vec3 w = q * 2.2 - wup * uTime * 0.9;
      float b = fbm(w + vec3(fn(w * 0.7 + 2.0), fn(w * 0.7 + 6.0), 0.0) * 1.2);   // warped by a cheap single octave
      // tongues: squeezed sideways, stretched and racing up, swayed by the billows
      vec3 fc = hz * 4.0 + (b - 0.5) * 1.4 + wup * (h * 1.3 - uTime * 2.6);
      float n = fbm(fc);
      // nothing can burn here even at the tallest reach: skip the rest (most samples, and the corner search)
      float xlo = max(d, 0.0) / (uReach * uR * (1.35 + 0.6 * clamp(h + 0.4, 0.0, 1.2)) * 1.3);
      if (b * 1.5 - 0.3 - xlo * 0.55 <= 0.0 && n * 1.35 + 0.35 - xlo * 1.1 <= 0.0) continue;
      float lick = fn(fc * 2.3 + 11.0);
      float flick = fn(hz * 2.0 + vec3(3.0, tq * 0.37, tq * 0.23));
      float corner = clamp(1.0 - cornerDist(p) * 1.3, 0.0, 1.0);
      float topness = smoothstep(0.55, 0.95, dot(nf, up));
      float reach = uReach * uR * (0.45 + 0.9 * corner + 0.6 * clamp(h + 0.4, 0.0, 1.2)) * (0.7 + 0.6 * flick) * mix(1.0, 0.22, topness);
      float x = max(d, 0.0) / max(reach, 1e-3);
      float billow = smoothstep(0.0, 0.2, b * 1.5 - 0.3 - x + (lick - 0.5) * 0.5 * x);
      float tongue = smoothstep(0.0, 0.18, n * 1.35 + (lick - 0.5) * 0.7 * x - x * 1.1);
      float flame = max(billow, tongue) * (d < 0.0 ? 0.6 : 1.0);
      // soot: the billows go on past where they stop burning
      float soot = smoothstep(0.0, 0.25, b * 1.5 - 0.3 - x * 0.55) * (1.0 - flame) * smoothstep(0.6, 1.3, x) * uSoot;
      float temp = clamp(1.0 - x * 0.9 + (b - 0.5) * 0.8, 0.0, 1.0);
      float k = st / uR;
      vec3 e = heat(temp) * flame * k * 5.5 * (0.8 + 0.4 * flick)
             + (uC3 * 0.2 + uC2 * 0.08 * (1.0 - clamp(h, 0.0, 1.0))) * soot * k * 4.0;   // soot glows faintly from below
      acc += e * trans;
      trans *= 1.0 - clamp((flame * 0.12 + soot * 1.1) * k * 6.0, 0.0, 1.0);
      if (trans < 0.04) break;
    }
    gl_FragColor = vec4(clamp(acc * uAlpha, 0.0, 4.0), 1.0 - trans);
  }`;

function fire(poly, o, geometry) {
  const g = new THREE.Group();
  const cols = o.colors || ['#fff6d8', '#ffb02e', '#ff4a0e', '#5a0a02'];
  const k = poly.R / 1.25;
  g.add(bloom(volume(poly, geometry, FIRE_VOLUME, cols, o, 6)));
  // the flame around it
  const S = o.envelope ?? 1.32;
  const mat = shaderMaterial({
    uniforms: { ...shapeUniforms(poly), uS: { value: S }, uReach: { value: o.reach ?? 0.2 }, uAlpha: { value: o.flames ?? 0.75 }, uSoot: { value: o.soot ?? 0.7 },
      uC0: { value: new THREE.Color(cols[0]) }, uC1: { value: new THREE.Color(cols[1]) }, uC2: { value: new THREE.Color(cols[2]) }, uC3: { value: new THREE.Color(cols[3]) } },
    vertexShader: 'uniform float uS; varying vec3 vObj; void main(){ vObj = position * uS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: FLAME_ENVELOPE(),
    transparent: true, depthWrite: false,
    // premultiplied: the flame's light adds, the soot covers
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const env = bloom(new THREE.Mesh(new THREE.IcosahedronGeometry(poly.R, 3), mat));
  env.name = 'flame envelope';
  env.scale.setScalar(S); env.renderOrder = 14; env.frustumCulled = false;
  track(env, [mat]);
  g.add(env);
  // a few sparks spitting off
  const lv = levelFrame(g);
  const NE = 12, embers = cloud(NE, { tex: glowTexture(), additive: true, order: 16 });
  lv.add(bloom(embers));
  const E = Array.from({ length: NE }, () => ({ age: rnd(0, 2), life: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0 }));
  const hot = new THREE.Color(cols[1]);
  let last = null;
  embers.onBeforeRender = (renderer, scene, camera) => {
    lv.level();
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    E.forEach((e, i) => {
      e.age += dt;
      if (e.age > e.life) {
        e.age = 0; e.life = rnd(0.8, 1.6);
        const a = rnd(0, Math.PI * 2), r = poly.R * rnd(0.5, 1);
        e.p.set(Math.cos(a) * r, rnd(0.3, 0.9) * poly.R, Math.sin(a) * r);
        e.v.set(rnd(-0.3, 0.3), rnd(1, 2), rnd(-0.3, 0.3)).multiplyScalar(k); e.s = rnd(0.02, 0.035) * poly.R;
      }
      e.v.x += Math.sin(t * 7 + i) * 0.8 * k * dt;
      e.p.addScaledVector(e.v, dt);
      const u = e.age / e.life;
      embers.fill(i, e.p.x, e.p.y, e.p.z, hot.r, hot.g, hot.b, (1 - u) * (0.6 + 0.4 * Math.sin(t * 30 + i * 7)), e.s);
    });
    embers.flush(renderer, camera);
  };
  g.mixer = { update() {} };
  return g;
}
