// =====================================================================================================
// PSYCHIC: a die made of a mind. Inside rose glass, a folded cortex hangs in a plum dream-haze, threaded with neural
// filaments; thoughts ignite at a point and race outward through the filaments as waves of light. Each wave breaks
// over the die's skin as an iridescent interference ripple (moiré fringes), and stray thoughts in the air around it
// are drawn in, spiralling, and swallowed. On a crit (fx3d `_psychicPulse`) the whole mind surges at once.
// =====================================================================================================
// Note: matter.js imports this module and we import matter.js back (a cycle): only touch the imports inside
// functions, never at the top level (they are not initialised yet when this module is evaluated).
import * as THREE from '../vendor/three.module.js';
import { volume, skin, cloud, bloom, levelFrame, rnd } from './matter.js';
import { clock, glowTexture } from './sculpt.js';

/** The firing pattern, shared by the interior and the skin so they agree on where and when a thought fires.
 * Two staggered streams: every period a thought ignites somewhere inside and its wave races outward (fast, then
 * dies), so the mind fires in waves rather than drifting. uSurge (clock time) is set by the crit: everything at once. */
const IMPULSE = `uniform float uPeriod; uniform float uSurge;
  float surgeAge(){ return uTime - uSurge; }
  // .x = the wave's intensity at q, .y = distance to that stream's origin, .z = seconds since it fired (strongest stream)
  vec3 impulse(vec3 q){
    float s = 0.0; vec2 best = vec2(9.0, 9.0); float bw = -1.0;
    for (int j = 0; j < 2; j++) {
      float tt = uTime / uPeriod - float(j) * 0.47;
      float k = floor(tt), a = (tt - k) * uPeriod;
      vec3 o = (vec3(fh(vec3(k, float(j), 1.0)), fh(vec3(k, float(j), 2.0)), fh(vec3(k, float(j), 3.0))) - 0.5) * 1.3;
      float d = length(q - o);
      float front = a * 2.1;
      float w = exp(-pow((d - front) * 6.0, 2.0)) * exp(-a * 1.3)          // the wave
              + exp(-d * 6.0) * exp(-a * 7.0) * 0.9;                      // the ignition
      s += w;
      if (w > bw) { bw = w; best = vec2(d, a); }
    }
    float sa = surgeAge();
    if (sa > 0.0 && sa < 3.0) {
      float d = length(q);
      s += (exp(-pow((d - sa * 2.6) * 4.0, 2.0)) * 2.0 + 0.45) * exp(-sa * 2.2);
    }
    return vec3(s, best);
  }`;

// The interior is composited, not averaged (volume() averages, which flattens a solid core to a haze): the march
// runs from the far side toward the eye, so each sample is laid OVER what is behind it. sampleK4 returns colour + cover.
const PSYCHE_VOLUME = `${IMPULSE}
  uniform float uCore;
  vec3 sampleK(vec3 q, vec3 p){ return vec3(0.0); }
  mat3 spin(float t){ float c = cos(t), s = sin(t), c2 = cos(t * 0.6), s2 = sin(t * 0.6);
    return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c) * mat3(1.0, 0.0, 0.0, 0.0, c2, s2, 0.0, -s2, c2); }
  vec4 sampleK4(vec3 q, vec3 p){
    vec3 im = impulse(q);
    float imp = min(im.x, 1.1);
    // the mind: a folded, lobed core, slowly turning in the die
    vec3 m = spin(uTime * 0.35) * q;
    float lobes = fbm(m * 1.8 + 3.0);
    vec3 wp = vec3(fbm(m * 2.0 + 1.7), fbm(m * 2.0 + 5.3), 0.0) * 1.2;
    float fold = ridge(m * 3.4 + wp);
    float d = uCore * (0.8 + 0.5 * lobes) + 0.09 * fold - length(m * vec3(1.0, 1.12, 0.92));
    float cover = smoothstep(-0.02, 0.05, d);
    float crest = smoothstep(0.55, 0.97, fold);
    float rim = 1.0 - smoothstep(0.0, 0.12, d);                     // its edge glows (a lit membrane)
    vec3 cc = mix(uC3 * 1.6, uC2 * 1.05, crest) * (0.8 + 0.4 * rim) + uC1 * rim * 0.35 + uC1 * crest * imp * 2.2 + uC0 * crest * imp * imp * 1.5;
    // around it: neural filaments reaching to the faces, and a world-space dream-haze
    float fil = pow(max(0.0, ridge(q * 2.4 + wp * 0.7 + 11.0)), 30.0);
    vec3 wq = uWRot * q;
    float haze = fbm(wq * 1.7 + vec3(uTime * 0.5, -uTime * 0.7, uTime * 0.35));
    vec3 hc = uC3 * (0.4 + 1.6 * haze * haze) + uC2 * pow(haze, 4.0) * 0.6 + uC1 * fil * (0.25 + 4.0 * imp) + uC0 * fil * imp * imp * 3.0;
    float ha = clamp(0.14 + fil * (0.3 + imp), 0.0, 1.0);
    vec4 outer = vec4(hc, ha);
    return mix(outer, vec4(cc, 1.0), cover);
  }`;

const PSYCHE_SKIN = `${IMPULSE}
  uniform vec3 uFil; uniform vec3 uHot; uniform float uIri; uniform float uSpark;
  uniform vec3 uCool;
  // thin-film hues kept to the mind's palette: rose -> pearl -> ice blue (never olive)
  vec3 film(float x){ float s = 0.5 + 0.5 * sin(6.2832 * x); return mix(uFil, uCool, s) + uHot * 0.25 * pow(1.0 - abs(s - 0.5) * 2.0, 4.0); }
  void main(){
    int fi = faceOf(vP);
    float e = edgeDist(vP, fi);
    vec3 q = vP / uR;
    vec3 dl = normalize(uCam - vP);
    float ndv = abs(dot(normalize(vWN), normalize(vWV)));
    float fres = pow(1.0 - ndv, 3.0);
    // the firing seen through the glass: a few samples under the skin, along the view ray (bright, so it blooms)
    float glow = 0.0;
    for (int i = 0; i < 3; i++) {
      vec3 s = q - dl * (0.12 + 0.2 * float(i));
      float fil = pow(max(0.0, ridge(s * 2.6 + fn(s * 1.4 + 2.0) * 1.4 + 11.0)), 30.0);
      glow += fil * min(impulse(s).x, 1.5);
    }
    glow = min(glow / 3.0, 1.2);
    // neurons: somas hanging at fixed points in the die, faint at rest, flaring as a wave passes through them
    float neur = 0.0;
    for (int i = 0; i < 3; i++) {
      vec3 s = q - dl * (0.18 + 0.26 * float(i));
      vec3 ci = floor(s * 2.3); vec3 r = h3(ci + 17.0);
      vec3 np = (ci + 0.2 + 0.6 * r) / 2.3;
      if (r.x < 0.3 || length(np) > 0.8) continue;
      vec3 rel = np - q; float d = length(rel - dl * dot(rel, dl));
      float fire = min(impulse(np).x, 1.2);
      neur += (exp(-pow(d / 0.014, 2.0)) + 0.35 * exp(-pow(d / 0.045, 2.0))) * (0.35 + 1.5 * fire) * (0.6 + 0.4 * r.y);
    }
    // the thought breaking over the skin: interference fringes riding the wave front
    vec3 im = impulse(q);
    float front = im.z * 2.1;
    float band = exp(-pow((im.y - front) * 4.0, 2.0)) * exp(-im.z * 1.5);
    float fringe = pow(0.5 + 0.5 * sin(im.y * 70.0 - im.z * 24.0 + fn(q * 6.0) * 3.0), 3.0);
    float sa = surgeAge();
    float surge = (sa > 0.0 && sa < 3.0) ? exp(-pow((length(q) * 0.9 - sa * 2.0) * 3.0, 2.0)) * exp(-sa * 1.5) : 0.0;
    float rip = (band + surge) * fringe;
    // thin-film sheen at grazing angles (pearl), the hue shifting with angle and as the ripple passes
    vec3 iri = film(ndv * 1.7 + fn(q * 3.0) * 0.6 + rip * 0.4);
    // keep the face centres (the numerals) calm
    float calm = 1.0 - 0.75 * smoothstep(0.06, 0.22, e);
    vec3 c = iri * fres * uIri + film(im.y * 3.0 + im.z) * rip * 0.3 * calm
           + uFil * glow * uSpark * calm + uHot * min(glow * glow, 1.0) * uSpark * 0.35 * calm
           + mix(uFil, uHot, clamp(neur - 0.4, 0.0, 1.0)) * neur * calm;
    float a = clamp(fres * uIri * 0.8 + rip * 0.3 * calm + glow * uSpark * calm + neur * calm, 0.0, 1.0);
    // soft ceiling: a flare can glow, never white out the face it is behind
    c = (1.0 - exp(-c * 1.4)) / 1.4 * mix(1.0, 1.6, calm);
    gl_FragColor = vec4(c, a);
  }`;

export function psyche(poly, o, geometry) {
  const g = new THREE.Group();
  const cols = o.colors || ['#fff2fa', '#ff7cc4', '#c02a8c', '#140a3c'];
  const period = o.period ?? 1.6;
  const k = poly.R / 1.25;
  const surge = { value: -100 };   // shared: the crit sets it on every piece at once

  // 1) the mind: cortex, filaments and haze, refracted by the glass
  const vol = volume(poly, geometry, PSYCHE_VOLUME, cols, o, o.steps ?? 8, { transmissionScale: o.transmissionScale ?? 0.5 });
  Object.assign(vol.material.uniforms, { uPeriod: { value: period }, uSurge: surge, uCore: { value: o.core ?? 0.4 } });
  const fs = vol.material.fragmentShader, step = 'acc += sampleK(p / uR, p); n += 1.0;';
  if (!fs.includes(step)) throw new Error('psyche: volume() loop changed');
  vol.material.fragmentShader = fs.replace(step, '{ vec4 s4 = sampleK4(p / uR, p); acc = mix(acc, s4.rgb, s4.a); } n = 1.0;');
  g.add(vol);

  // 2) the skin: thoughts firing seen through it, interference ripples, pearl sheen (additive, blooms)
  const sk = bloom(skin(poly, geometry, PSYCHE_SKIN, {
    uPeriod: { value: period }, uSurge: surge,
    uFil: { value: new THREE.Color(o.glow || cols[1]) }, uHot: { value: new THREE.Color(cols[0]) },
    uIri: { value: o.sheen ?? 0.35 }, uSpark: { value: o.spark ?? 0.65 }, uCool: { value: new THREE.Color(o.cool || '#9fc8ff') },
  }, { scale: 1.004, blend: 'light' }));
  g.add(sk);

  // 3) stray thoughts in the air, drawn in: motes spiralling into the die, faster as they near it, swallowed
  const lv = levelFrame(g);
  const NM = o.motes ?? 14, motes = cloud(NM, { tex: glowTexture(), additive: true, order: 16 });
  lv.add(motes);
  const M = Array.from({ length: NM }, () => ({ age: rnd(0, 2.5), life: 1, a: 0, r: 0, y: 0, spin: 1, s: 0, warm: 0 }));
  const ca = new THREE.Color(cols[0]), cb = new THREE.Color(cols[1]);
  let last = null;
  motes.onBeforeRender = (renderer, scene, camera) => {
    lv.level();
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    const sa = t - surge.value;
    M.forEach((m, i) => {
      m.age += dt * (sa > 0 && sa < 1.2 ? 2.5 : 1);
      if (m.age > m.life) { m.age = 0; m.life = rnd(1.4, 2.4); m.a = rnd(0, Math.PI * 2); m.r = poly.R * rnd(1.5, 2.3); m.y = poly.R * rnd(-0.3, 0.9); m.spin = rnd(1.6, 2.6) * (Math.random() < 0.5 ? -1 : 1); m.s = rnd(0.05, 0.09) * poly.R; m.warm = Math.random(); }
      const u = m.age / m.life, pull = u * u * u;               // drawn in, accelerating
      const r = m.r * (1 - pull) + poly.R * 0.55 * pull;
      const ang = m.a + m.spin * (u + pull * 1.5);
      const alpha = Math.min(1, u * 4) * (1 - Math.pow(u, 6)) * (o.moteAlpha ?? 1);
      const c = m.warm < 0.3 ? ca : cb;
      motes.fill(i, Math.cos(ang) * r, m.y * (1 - pull), Math.sin(ang) * r, c.r, c.g, c.b, alpha, m.s * (1 - 0.5 * pull));
    });
    motes.flush(renderer, camera);
  };
  g.userData.psycheSurge = surge;
  g.mixer = { update() {} };
  return g;
}
