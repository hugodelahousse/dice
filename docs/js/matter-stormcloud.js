// The "stormcloud" sculpt kind (damage-thunder), registered in matter.js's MATTER. Shared machinery comes from matter.js.
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';
import { shaderMaterial, clock } from './sculpt.js';
import { volume, bloom, shell } from './matter.js';

export { stormcloud };

// =====================================================================================================
// THUNDER: a die of compressed stormcloud that booms. Cloud billows through it; on every boom (boom… boom) it flashes
// from inside, a pressure ripple races across its skin, it shudders, and dust is thrown up off the table around it.
// =====================================================================================================
const THUNDER_VOLUME = `uniform float uPeriod;
  // a boom's light: a main strike and its re-strikes (lightning flickers: on, off, on), then the second boom
  float env(float a){
    float st = 0.55 + 0.45 * step(0.35, fh(vec3(floor(uTime * 26.0), 2.0, 9.0)));
    return (exp(-a * 5.0) + 0.8 * exp(-abs(a - 0.11) * 28.0) + 0.75 * step(0.45, a) * exp(-(a - 0.45) * 5.0)) * st; }
  vec3 sampleK(vec3 q, vec3 p){
    float k = floor(uTime / uPeriod), a = uTime - k * uPeriod;
    vec3 up = -normalize(uDown);
    vec3 src = (vec3(fh(vec3(k, 1.0, 2.0)), fh(vec3(k, 3.0, 4.0)), fh(vec3(k, 5.0, 6.0))) - 0.5) * 0.9;
    vec3 w = q * 1.6 + vec3(uTime * 0.05, 0.0, -uTime * 0.04);
    vec3 warp = vec3(fbm(w + 1.3), fbm(w + 4.7), fbm(w + 8.1)) * 1.2;
    float cl = fbm(w + warp);
    // billows lit from above: compare the density a little higher up (self-shadowing)
    float above = fbm(w + warp + up * 0.25);
    float light = clamp(0.55 + (cl - above) * 4.0 + dot(q, up) * 0.35, 0.0, 1.3);
    float dense = smoothstep(0.32, 0.62, cl);
    float lit = env(a) * 3.2 / (1.0 + 5.0 * dot(q - src, q - src));
    // between the booms the storm never rests: quick strikes in random cells, a few times a second
    float sl = floor(uTime * 5.0), sa = uTime * 5.0 - sl;
    vec3 src2 = (vec3(fh(vec3(sl, 7.0, 1.0)), fh(vec3(sl, 8.0, 2.0)), fh(vec3(sl, 9.0, 3.0))) - 0.5) * 1.1;
    lit += step(0.45, fh(vec3(sl, 5.0, 5.0))) * exp(-sa * 9.0) * 1.8 / (1.0 + 9.0 * dot(q - src2, q - src2));
    float sheet = step(0.84, fh(vec3(floor(uTime * 12.0), 4.0, 1.0))) * 0.5;
    vec3 c = mix(uC3, uC2 * light, dense);
    c += uC0 * dense * (lit + sheet) + uC1 * (lit + sheet) * 0.3;
    return c;
  }`;
const THUNDER_VERT = () => `uniform float uTime; uniform float uR; uniform float uPeriod; uniform float uAmp;
  varying vec3 vW; varying vec3 vN; varying float vRing; varying vec3 vP;
  vec3 h3(vec3 p){ return fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))) * 43758.5453); }
  void main(){
    vec3 n = normalize(normal);
    float k = floor(uTime / uPeriod), a = uTime - k * uPeriod;
    float ring = 0.0;
    for (int b = 0; b < 2; b++) {
      float s = a - (b == 0 ? 0.0 : 0.45);
      if (s < 0.0) continue;
      vec3 hit = normalize(h3(vec3(k, float(b), 7.0)) - 0.5);
      float d = acos(clamp(dot(normalize(position), hit), -1.0, 1.0));   // distance over the die from the struck point
      float front = s * 3.5;
      float strength = (b == 0 ? 1.0 : 0.7) * exp(-s * 1.8);
      ring += strength * exp(-pow((d - front) * 5.0, 2.0));
    }
    float shudder = sin(uTime * 70.0) * exp(-a * 9.0) * 0.012;
    vec3 p = position + n * uR * (ring * uAmp + shudder);
    vRing = ring; vP = position / uR;
    vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * n);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const THUNDER_FRAG = () => `uniform vec3 uColor; uniform float uAlpha;
  varying vec3 vW; varying vec3 vN; varying float vRing; varying vec3 vP;
  void main(){
    vec3 V = normalize(cameraPosition - vW);
    float rim = pow(1.0 - abs(dot(normalize(vN), V)), 2.5);
    float a = clamp(vRing * 0.6 + rim * vRing * 0.8, 0.0, 1.0) * uAlpha;
    gl_FragColor = vec4(uColor * 0.9, a);
  }`;

function stormcloud(poly, o, geometry) {
  const g = new THREE.Group();
  const cols = o.colors || ['#ffffff', '#a9c4ff', '#9aa3ba', '#161a24'];
  const period = o.period ?? 2.2;
  const vol = volume(poly, geometry, THUNDER_VOLUME, cols, o, 9);
  vol.material.uniforms.uPeriod = { value: period };
  g.add(vol);
  g.add((shell(poly, o, THUNDER_VERT(), THUNDER_FRAG(), {
    uPeriod: { value: period }, uAmp: { value: o.ripple ?? 0.06 }, uColor: { value: new THREE.Color(o.color || cols[0]) }, uAlpha: { value: o.intensity ?? 0.8 },
  }, { round: 0.05, order: 13 })));
  // on every boom a pressure front leaves the die: its own shape, swelling out through the air and fading,
  // bright only at its rim (a ripple in the air rather than a thing)
  const fronts = [0, 1].map(() => {
    const m = bloom(new THREE.Mesh(geometry, lightBlend(shaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(o.color || cols[1]) }, uAlpha: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying vec3 vN; varying vec3 vV; void main(){ float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 9.0); gl_FragColor = vec4(uColor * 1.2, rim * uAlpha); }',
      transparent: true, depthWrite: false,
    }))));
    m.renderOrder = 15; m.frustumCulled = false; g.add(m);
    return m;
  });
  const volTick = vol.onBeforeRender; // driven from the cloud (always drawn): the fronts hide between booms
  vol.onBeforeRender = (...args) => {
    volTick(...args);
    const t = clock(), kb = Math.floor(t / period), a = t - kb * period;
    [0, 0.45].forEach((b, i) => {
      const sTime = a - b, m = fronts[i];
      const u = sTime >= 0 && sTime < 0.7 ? sTime / 0.7 : -1;
      m.visible = u >= 0;
      if (u < 0) return;
      m.scale.setScalar(1.04 + (o.reach ?? 0.9) * (1 - Math.pow(1 - u, 2)) * (i ? 0.75 : 1));
      m.material.uniforms.uAlpha.value = (i ? 0.22 : 0.35) * Math.pow(1 - u, 2) * (o.intensity ?? 1);
    });
  };
  g.mixer = { update() {} };
  return g;
}
