// The "force" sculpt kind (damage-force), registered in matter.js's MATTER. Shared machinery comes from matter.js.
import * as THREE from '../vendor/three.module.js';
import { shaderMaterial, NOISE, clock } from './sculpt.js';
import { shapeUniforms, SHAPE, HASH, track, volume, skin, bloom } from './matter.js';

export { force };

// =====================================================================================================
// FORCE: a die of solid force. Near-clear, a hexagonal force lattice shimmering on its skin, rippling where it is
// struck; inside, a core of the same shape, drawn in light, slowly turns.
// =====================================================================================================
const FORCE_SKIN = `uniform vec3 uLine; uniform vec3 uHot; uniform float uScale; uniform float uPeriod;
  float hexd(vec2 p){ p = abs(p); return max(dot(p, vec2(0.8660254, 0.5)), p.y); }
  vec2 hexCell(vec2 p, out vec2 id){
    vec2 r = vec2(1.0, 1.7320508), h = r * 0.5;
    vec2 a = mod(p, r) - h, b = mod(p - h, r) - h;
    vec2 g = dot(a, a) < dot(b, b) ? a : b;
    id = p - g; return g; }
  void main(){
    int fi = faceOf(vP); vec3 n = uPl[fi].xyz;
    float e = edgeDist(vP, fi);
    vec3 u = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))); vec3 v = cross(n, u);
    vec2 uv = vec2(dot(vP, u), dot(vP, v)) / uR * uScale;
    vec2 id; vec2 gq = hexCell(uv, id);
    float hd = hexd(gq);
    float line = smoothstep(0.44, 0.5, hd);                         // the lattice
    // impacts: a ripple spreading over the die from a struck point, every period
    float k = floor(uTime / uPeriod), a = uTime - k * uPeriod;
    vec3 hit = normalize(h3(vec3(k, 4.0, 2.0)) - 0.5);
    float d = acos(clamp(dot(normalize(vP), hit), -1.0, 1.0));
    float wave = exp(-pow((d - a * 2.6) * 5.0, 2.0)) * exp(-a * 1.2);
    float shimmer = 0.25 + 0.2 * sin(uTime * 2.0 + h3(vec3(id, float(fi))).x * 6.28);
    float edge = exp(-e * 70.0);                                    // crisp bright ridges
    float rim = exp(-e * 28.0);                                     // the impact runs along the ridges, not over the faces
    float a1 = line * shimmer + edge * (0.45 + wave * 2.2) + line * rim * wave * 1.2;
    vec3 c = uLine * a1 + uHot * (edge * (0.25 + wave * 1.6) + line * rim * wave * 0.8);
    gl_FragColor = vec4(c, clamp(a1, 0.0, 1.0));
  }`;
const FORCE_CORE = `uniform vec3 uLine; uniform vec3 uFill;
  void main(){
    int fi = faceOf(vP);
    float e = edgeDist(vP, fi);
    float edge = exp(-e * 22.0);
    float pulse = 0.75 + 0.25 * sin(uTime * 2.2);
    gl_FragColor = vec4(uFill * (0.25 + 0.15 * pulse) + uLine * edge * 2.2 * pulse, 1.0);
  }`;

function force(poly, o, geometry) {
  const g = new THREE.Group();
  const cols = o.colors || ['#ffffff', '#c9b6ff', '#6a4bd8', '#0a0618'];
  // the dark, clear backdrop inside (so the glass reads as clear, not white)
  g.add(volume(poly, geometry, `vec3 sampleK(vec3 q, vec3 p){ float h = fbm(q * 1.5 + uTime * 0.05); return uC3 * (0.8 + 0.6 * h) + uC2 * pow(h, 4.0) * 0.4; }`, cols, o, 6));
  // the core: the die's own shape, drawn in light, turning slowly (opaque, so the force glass refracts it)
  const coreMat = shaderMaterial({
    uniforms: { ...shapeUniforms(poly), uLine: { value: new THREE.Color(cols[1]) }, uFill: { value: new THREE.Color(cols[2]) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; uniform vec3 uDown; uniform vec3 uCam; varying vec3 vP; ${NOISE} ${HASH} ${SHAPE} ${FORCE_CORE}`,
  });
  const core = bloom(new THREE.Mesh(geometry, coreMat));
  core.scale.setScalar(o.core ?? 0.42);
  track(core, [coreMat]);
  const spin = core.onBeforeRender;
  core.onBeforeRender = (...a) => { spin(...a); const t = clock(); core.rotation.set(t * 0.21, t * 0.33, t * 0.13); };
  g.add(core);
  // the lattice skin
  g.add(bloom(skin(poly, geometry, FORCE_SKIN, {
    uLine: { value: new THREE.Color(cols[1]) }, uHot: { value: new THREE.Color(cols[0]) }, uScale: { value: o.cells ?? 7 }, uPeriod: { value: o.period ?? 6 },
  }, { scale: 1.004, blend: 'light' })));
  g.mixer = { update() {} };
  return g;
}
