// =====================================================================================================
// FENWICK, FIREBRAND: crit / fumble set pieces. Methods here are mixed into SetPieces (fx3d.js): a theme's
// `effects.crit.preset: "foo"` calls `_foo(pos, c)`, with `this` the SetPieces instance (this.task, this.at, this.shake,
// this._dim, this._floorDisc, this.particles, this.sprite, this.remove, this._dieFrame…).
// Shared helpers come from fx3d.js as `fxKit`. fx3d.js imports this file and we import it back (a cycle): only touch
// fxKit inside the methods, never at the top level.
//
// _fireFerret (nat 20): the coal draws breath: the table darkens, embers stream in to the die from all round and it
//   stokes white-hot. Then it erupts: a gout of flame, and Fenwick's ferret of living flame bursts out of it, corkscrews
//   up and races round the die low over the table, its paws setting the table alight: a ring of fire closes round the
//   die behind it. It bounds up high toward you, hangs a beat at the top of its leap, and dives head first back into
//   the coal, which blazes; a gold chrysanthemum shell bursts overhead (he is a fireworks wizard), a crackle of
//   glitter follows, gold willow stars droop and fall, and the ring of fire flares and burns down to embers.
//
// Three fumbles (nat 1); the theme picks one with `effects.fumble.preset`:
// _ferretSneeze  "Achoo". The coal hiccups and the ferret pokes its head out of the top, looks left, looks right,
//   sniffs… ah… ah… CHOO: it sneezes a blast of soot across the table, blowing out its own flame and the coal's with
//   it. It shakes its head, blinks, and ducks back in; a sooty splat is left on the table and the coal slowly catches.
// _blowOnCoals   "Blow on it". The coal gutters out to grey ash, a thin thread of smoke curling up off it. Someone
//   (Fenwick, off-table) blows on it: a breath sweeps in over the table, a few flecks of ash lift and it glows a
//   moment, then dies. A second breath: a little more. A great big huff: it catches with a whump, and its whole crust
//   of ash blows back up into your face in a grey cloud, then sifts down again over a happily glowing coal.
// _backfire      "Backfire". It looks like a crit: the table darkens, embers stream in and the coal stokes up… then
//   it hiccups: thup. A gout of soot instead of fire: a black ring rolls out over the table and a sooty mushroom puffs
//   up, leaving a scorched starburst round a blackened, smoking coal. A beat; then, very calmly, it blows one perfect
//   smoke ring, which drifts up toward you.
// The die's hooks (matter-firebrand): userData.brandFlare(k, rise, hold), brandGutter(dur, fall, hold), brandDouse(),
// brandSpit(n, k).
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { fxKit } from './fx3d.js';

/** Is the host rendering its glow (bloom) pass right now? (Dice So Nice's flag; Dice Forge mirrors it.) */
const inBloom = () => ((globalThis.game?.dice3d?.uniforms?.globalBloom || globalThis.diceScene?.globalBloom)?.value ?? 0) > 0.5;

const FIRE = ['#fff4d6', '#ffc44d', '#ff6a14', '#a51c06'];
const SOOT = ['#3d3532', '#4b423e', '#2f2826', '#5a504b'];
const ASH = ['#8f867f', '#a69d95', '#7a716b', '#b7aea6'];
const Y = new THREE.Vector3(0, 1, 0);

/** Call one of the die's firebrand hooks. */
function brand(sp, name, ...args) {
  sp.die?.traverse?.((o) => { if (typeof o.userData?.[name] === 'function') o.userData[name](...args); });
}

/** Smooth (smoothstep) interpolation through [time, value] keys. */
function keys(k) {
  return (t) => {
    if (t <= k[0][0]) return k[0][1];
    for (let i = 1; i < k.length; i++) if (t < k[i][0]) {
      const [t0, v0] = k[i - 1], [t1, v1] = k[i], u = (t - t0) / (t1 - t0);
      return v0 + (v1 - v0) * u * u * (3 - 2 * u);
    }
    return k[k.length - 1][1];
  };
}

/** A floor disc that also glows in the host's glow pass (at `glow` strength): its light adds, its char covers. */
function glowingFloor(disc, glow) {
  const U = disc.material.uniforms;   // (kept: Dice So Nice's glow pass swaps materials while it renders)
  disc.layers.enableAll();
  Object.assign(disc.material, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  disc.onBeforeRender = () => { U.uPass.value = inBloom() ? glow : 1; };
  return U;
}

// the ring of fire on the table: alight from where the ferret's paws touched it, burning down to embers and char
const RING = `uniform float uPass; uniform float uRd; uniform float uRc; uniform float uStart; uniform float uSweep; uniform float uDir;
  uniform float uBurn; uniform float uChar; uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2; uniform vec3 uC3;
  vec3 ramp(float h){ h = clamp(h, 0.0, 1.2);
    return h < 0.35 ? mix(uC3 * 0.3, uC3, h / 0.35) : h < 0.65 ? mix(uC3, uC2, (h - 0.35) / 0.3) : h < 0.9 ? mix(uC2, uC1, (h - 0.65) / 0.25) : mix(uC1, uC0, (h - 0.9) / 0.3); }
  void main(){
    vec2 p = vU * uRd; float r = length(p); float a = atan(p.y, p.x);
    float rel = mod((a - uStart) * uDir, 6.2832);
    float lit = uSweep >= 6.2832 ? 1.0 : smoothstep(uSweep, uSweep - 0.25, rel);
    float since = uSweep >= 6.2832 ? 3.0 : max(0.0, uSweep - rel);
    float fresh = exp(-since * 1.2);
    // ragged band of flame round the die, tongues licking out
    float n = fbm(vec3(cos(a) * 3.0, sin(a) * 3.0, uTime * 0.6 + uSeed));
    float tongue = fbm(vec3(a * 7.0, (r - uRc) * 4.0 - uTime * 3.5, uSeed));
    float w = (0.07 + 0.08 * n + 0.08 * fresh) * (0.75 + 0.3 * min(uBurn, 1.5));
    float d = abs(r - uRc - (n - 0.5) * 0.5);
    float band = smoothstep(w, w * 0.2, d) * (0.55 + 0.9 * tongue);
    float flame = band * lit * uBurn;
    // char: a scorched ring where it has burned, ember specks in it
    float scorch = smoothstep(w * 1.8, w * 0.4, d) * lit * uChar;
    vec2 ep = p * 5.0; vec2 ei = floor(ep); vec2 ef = fract(ep) - 0.5;
    float ember = smoothstep(0.22, 0.0, length(ef - (vec2(h1(ei + uSeed), h1(ei + 7.1)) - 0.5) * 0.5)) * step(0.7, h1(ei + 3.3)) * scorch
      * (0.5 + 0.5 * sin(uTime * 6.0 + h1(ei) * 40.0));
    vec3 light = ramp(0.25 + flame * 0.45 + fresh * 0.25) * flame * 0.6 +uC2 * ember * 0.9 * (1.0 - min(1.0, uBurn));
    float cover = clamp(scorch * 0.55 + flame * 0.3, 0.0, 0.8);
    float edge = 1.0 - smoothstep(0.85, 1.0, length(vU));
    if (uPass < 0.99) { gl_FragColor = vec4(light * uPass * edge, 0.0); return; }
    gl_FragColor = vec4(uC3 * 0.04 * cover * edge + light * edge, cover * edge);
  }`;
// the table glowing under the die (the light of the coal)
const HEAT = `uniform float uPass; uniform float uA; uniform vec3 uC1; uniform vec3 uC2;
  void main(){ float r = length(vU); float g = exp(-r * r * 6.0) * (0.85 + 0.15 * fbm(vec3(vU * 6.0, uTime * 1.5)));
    vec3 c = mix(uC2, uC1, exp(-r * r * 20.0)) * g * uA;
    gl_FragColor = vec4(c * uPass, 0.0); }`;
// soot on the table: a sneezed splat (a fan spraying out from uFrom along uDir) or a scorched starburst round the die
// (uStar), flecked with pale ash and a few embers cooling in it. uReach reveals it outward, uFade takes it away.
const SOOTED = `uniform float uPass; uniform float uReach; uniform float uFade; uniform float uEmber; uniform float uStar;
  uniform vec2 uDir; uniform vec3 uE1; uniform vec3 uE2;
  void main(){
    vec2 p = vU; float n = fbm(vec3(p * 3.2, uSeed)), m = fbm(vec3(p * 9.0, uSeed + 4.0));
    float cover, reach;
    if (uStar > 0.5) {
      // a starburst of soot: ragged rays out of a scorched core
      float r = length(p), a = atan(p.y, p.x);
      float k = a * 13.0 / 6.2832 + uSeed, id = floor(k + 0.5), f = abs(k - id);
      float len = 0.5 + 0.45 * h1(vec2(id, uSeed));
      float ray = smoothstep(0.42 * (1.0 - r / len) + 0.04, 0.05, f) * smoothstep(len, len * 0.6, r);
      float core = smoothstep(0.42, 0.2, r + (n - 0.5) * 0.25);
      cover = max(ray * (0.6 + 0.5 * n), core) ; reach = r;
    } else {
      // a fan of soot sprayed from uFrom: thick in the middle, spattered at its edges
      vec2 d = vec2(dot(p, uDir), dot(p, vec2(-uDir.y, uDir.x)));
      float along = (d.x + 0.95) / 1.9, across = abs(d.y) / (0.18 + 0.42 * clamp(along, 0.0, 1.0));
      float body = smoothstep(1.0, 0.25, across + (n - 0.5) * 0.4) * smoothstep(0.0, 0.2, along) * smoothstep(1.0, 0.6, along + (n - 0.5) * 0.2);
      // spatter round its edges (smooth noise: thresholded single-octave noise comes out blocky)
      float spat = smoothstep(0.6, 0.72, fbm(vec3(p * 6.0, uSeed + 7.0))) * smoothstep(1.6, 0.9, across) * smoothstep(1.0, 0.5, along) * smoothstep(0.1, 0.25, along);
      cover = max(body * (0.6 + 0.4 * n), spat * 0.6); reach = length(d + vec2(0.95, 0.0)) / 1.9;
    }
    cover *= smoothstep(uReach, uReach - 0.12, reach) * uFade * (1.0 - smoothstep(0.88, 1.0, length(vU)));
    // pale ash flecks on the soot (they read on any table), and embers cooling in it
    float ash = smoothstep(0.55, 0.75, m) * cover;
    vec2 ep = p * 14.0, ei = floor(ep); vec2 ef = fract(ep) - 0.5;
    float ember = smoothstep(0.3, 0.0, length(ef - (vec2(h1(ei + uSeed), h1(ei + 1.3)) - 0.5) * 0.5)) * step(0.82, h1(ei + 5.5)) * cover
      * uEmber * (0.55 + 0.45 * sin(uTime * 5.0 + h1(ei) * 30.0));
    vec3 light = mix(uE2, uE1, h1(ei + 2.0)) * ember * 1.4;
    if (uPass < 0.99) { gl_FragColor = vec4(light * uPass, 0.0); return; }
    float a = clamp(cover * 0.82, 0.0, 0.85);
    gl_FragColor = vec4(vec3(0.016, 0.012, 0.01) * a + vec3(0.30, 0.28, 0.26) * ash * 0.55 + light, a);
  }`;

/**
 * Fenwick's ferret of living flame: the sculpted weasel (docs/models/ferret.glb) bent along a spine and drawn as fire,
 * a core and three shells of flame licking off it. Set rig.spine[i].p (i = 0 at the nose … SEG at the tip of the tail)
 * and .grow (0 = collapsed onto the spine, say inside the die; 1 = full size) each frame, then rig.pose(time, opts).
 */
function flameFerret(sp, hexes, L, right) {
  const { rand, flameMaterial } = fxKit;
  const P = sp.particles;
  const SEG = 64, S = L / 4.8;
  const [, cG, cO, cR] = hexes.map((h) => new THREE.Color(h));
  const white = new THREE.Color('#ffffff');
  const spine = Array.from({ length: SEG + 1 }, (_, i) => ({ p: new THREE.Vector3(), side: new THREE.Vector3(), tan: new THREE.Vector3(), s: i / SEG, tt: 0, roll: 0, grow: 0 }));
  const fg = fxKit.ferretGeometry();
  const flames = [], FU = [];
  let rest = null, restN = null, posAttr = null, nrmAttr = null, tanAttr = null, x1 = 0, len = 1, geo = null;
  if (fg) {
    geo = fg.clone();
    rest = Float32Array.from(geo.attributes.position.array);
    restN = Float32Array.from(geo.attributes.normal.array);
    x1 = fg.boundingBox.max.x; len = fg.boundingBox.max.x - fg.boundingBox.min.x;
    const aS = new Float32Array(rest.length / 3);
    for (let v = 0; v < aS.length; v++) aS[v] = (x1 - rest[v * 3]) / len;
    geo.setAttribute('aS', new THREE.BufferAttribute(aS, 1));
    geo.setAttribute('aRest', new THREE.BufferAttribute(rest, 3));
    geo.setAttribute('aT', new THREE.BufferAttribute(new Float32Array(rest.length), 3));
    posAttr = geo.attributes.position; nrmAttr = geo.attributes.normal; tanAttr = geo.attributes.aT;
    for (const a of [posAttr, nrmAttr, tanAttr]) a.setUsage(THREE.DynamicDrawUsage);
    for (const shell of [0, 0.3, 0.6, 1]) {
      const m = new THREE.Mesh(geo, flameMaterial(hexes, shell));
      const U = m.material.uniforms;   // (kept: Dice So Nice's glow pass swaps materials while it renders)
      U.uScale.value = L / len;
      // (the effect runtime draws it over the dice, clearing depth first, and dims it in the host's glow pass)
      m.frustumCulled = false; m.visible = false;
      sp.scene.add(m);
      flames.push(m); FU.push(U);
    }
  }
  const tan = new THREE.Vector3(), q = new THREE.Vector3();
  const radius = (sv) => sv < 0.08 ? 0.2 + 2.2 * sv : sv < 0.16 ? 0.37 - 1.6 * (sv - 0.08) : sv < 0.6 ? 0.23 + 0.12 * Math.sin(((sv - 0.16) / 0.44) * Math.PI) : Math.max(0.04, 0.23 - 0.42 * (sv - 0.6));
  return {
    spine, SEG, S,
    /** Bend the body onto the spine. stride: leg swing; sway: idle roll; eyes: eye size (0 = shut); embers: shed per frame. */
    pose(time, { fade = 1, stride = 1, sway = 1, eyes = 1, embers = 3 } = {}) {
      for (let i = 0; i <= SEG; i++) {
        const a = spine[Math.max(0, i - 1)].p, b = spine[Math.min(SEG, i + 1)].p, s = spine[i];
        tan.subVectors(a, b);
        if (tan.lengthSq() > 1e-10) s.tan.copy(tan.normalize()); else if (s.tan.lengthSq() < 0.5) s.tan.copy(right);
        if (Math.abs(s.tan.y) < 0.98) s.side.set(-s.tan.z, 0, s.tan.x).normalize(); else s.side.copy(right);
      }
      for (let i = 0; i <= SEG; i++) {
        const a = spine[Math.max(0, i - 2)].tan, b = spine[Math.min(SEG, i + 2)].tan, s = spine[i];
        const turn = a.z * b.x - a.x * b.z;
        s.roll = Math.max(-1, Math.min(1, turn * 3.2)) + sway * 0.45 * Math.sin(s.s * 4.5 - time * 2.2) * Math.min(1, s.s * 4);
      }
      if (geo) {
        const sc = L / len, pa = posAttr.array, na = nrmAttr.array, ta = tanAttr.array;
        for (let v = 0, n3 = rest.length; v < n3; v += 3) {
          // legs stride (diagonal pairs together): shift leg vertices along the body
          let rx = rest[v];
          if (stride && rest[v + 1] < -0.14 && Math.abs(rest[v + 2]) > 0.14) {
            const front = rx > 0.9 && rx < 1.9, hind = rx > -1.3 && rx < -0.2;
            if (front || hind) rx += stride * Math.sin(time * 11 + ((rest[v + 2] > 0) === front ? 0 : Math.PI)) * 0.3 * Math.min(1, (-rest[v + 1] - 0.14) / 0.3);
          }
          const f = Math.min(SEG - 0.001, Math.max(0, ((x1 - rx) / len) * SEG)), i0 = Math.floor(f), w = f - i0;
          const A = spine[i0], B = spine[i0 + 1];
          const px = A.p.x + (B.p.x - A.p.x) * w, py = A.p.y + (B.p.y - A.p.y) * w, pz = A.p.z + (B.p.z - A.p.z) * w;
          let tx = A.tan.x + (B.tan.x - A.tan.x) * w, ty = A.tan.y + (B.tan.y - A.tan.y) * w, tz = A.tan.z + (B.tan.z - A.tan.z) * w;
          const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
          let sx = A.side.x + (B.side.x - A.side.x) * w, sz = A.side.z + (B.side.z - A.side.z) * w; const sl = Math.hypot(sx, sz) || 1; sx /= sl; sz /= sl;
          let sy = 0, ux = sy * tz - sz * ty, uy = sz * tx - sx * tz, uz = sx * ty - sy * tx;   // up = side × tangent
          const roll = A.roll + (B.roll - A.roll) * w, cr = Math.cos(roll), sr = Math.sin(roll);
          const s0x = sx, s0z = sz;
          sx = s0x * cr + ux * sr; sy = uy * sr; sz = s0z * cr + uz * sr;
          ux = ux * cr - s0x * sr; uy = uy * cr; uz = uz * cr - s0z * sr;
          const grow = A.grow + (B.grow - A.grow) * w, gn = Math.max(grow, 1e-3);
          const y = rest[v + 1] * sc * grow, z = rest[v + 2] * sc * grow;
          pa[v] = px + ux * y + sx * z; pa[v + 1] = py + uy * y + sy * z; pa[v + 2] = pz + uz * y + sz * z;
          const nx = restN[v], ny = restN[v + 1], nz = restN[v + 2];
          ta[v] = tx * grow; ta[v + 1] = ty * grow; ta[v + 2] = tz * grow;
          na[v] = (tx * nx + ux * ny + sx * nz) * gn; na[v + 1] = (ty * nx + uy * ny + sy * nz) * gn; na[v + 2] = (tz * nx + uz * ny + sz * nz) * gn;
        }
        posAttr.needsUpdate = true; nrmAttr.needsUpdate = true; tanAttr.needsUpdate = true;
        flames.forEach((m, i) => { m.visible = fade > 0.001; FU[i].uOpacity.value = fade; FU[i].uTime.value = time; });
      } else {
        // (the model hasn't loaded: a ferret-shaped stream of flame instead)
        for (const s of spine) {
          if (s.grow < 0.5 || Math.random() > 0.5) continue;
          const r = radius(s.s) * S;
          P.glow.spawn({ x: s.p.x + rand(-r, r), y: s.p.y + rand(-r, r) * 0.8, z: s.p.z + rand(-r, r), vx: -s.tan.x, vy: rand(0.2, 0.8), vz: -s.tan.z,
            color: s.s < 0.2 ? cG : s.s < 0.6 ? cO : cR, size: (0.1 + r * 0.6) * fade, life: rand(0.12, 0.22), gravity: 1, drag: 2, twinkle: 0.3 });
        }
      }
      // white-hot eyes, and embers shed along the body
      const hd = spine[4];
      if (hd.grow > 0.5 && eyes > 0.05) for (const sgn of [-1, 1]) {
        q.copy(hd.p).addScaledVector(hd.side, sgn * 0.08 * S);
        P.glow.spawn({ x: q.x, y: q.y + 0.14 * S, z: q.z, color: white, size: 0.12 * S * eyes, life: 0.05, gravity: 0, drag: 0 });
      }
      for (let n = 0; n < embers; n++) {
        const s = spine[Math.floor(rand(0.2, 1) * SEG)];
        if (s.grow < 0.5 || fade < 0.5) continue;
        P.glow.spawn({ x: s.p.x, y: s.p.y, z: s.p.z, vx: rand(-0.8, 0.8) * S, vy: rand(-0.2, 0.8) * S, vz: rand(-0.8, 0.8) * S, color: Math.random() < 0.5 ? cG : cO,
          size: rand(0.05, 0.11) * S, life: rand(0.4, 0.9), gravity: -1.2 * S, drag: 1, twinkle: 0.8 });
      }
      return spine[0];
    },
    dispose() { for (const m of flames) { sp.scene.remove(m); m.material.dispose(); } geo?.dispose(); },
  };
}

/** A soft ribbon of moving air lying over the table along `pts` (a breath): a streak runs along it as uHead goes 0 → 1.4. */
function breathRibbon(pts, width) {
  const { logDepthShader } = fxKit;
  const P = [], AU = [], AV = [], idx = [];
  const n = pts.length, d = new THREE.Vector3(), side = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    d.subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).setY(0).normalize();
    side.crossVectors(Y, d).normalize();
    const u = i / (n - 1), w = width * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, u * 1.15)));
    for (const sg of [-1, 1]) { const p = pts[i].clone().addScaledVector(side, sg * w); P.push(p.x, p.y, p.z); AU.push(u); AV.push(sg); }
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('aU', new THREE.Float32BufferAttribute(AU, 1)); g.setAttribute('aV', new THREE.Float32BufferAttribute(AV, 1));
  g.setIndex(idx);
  const mat = logDepthShader({
    uniforms: { uHead: { value: 0 }, uAlpha: { value: 0 }, uColor: { value: new THREE.Color('#ece6df') } },
    vertexShader: 'attribute float aU; attribute float aV; varying float vU; varying float vV; void main(){ vU = aU; vV = aV; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uHead; uniform float uAlpha; uniform vec3 uColor; varying float vU; varying float vV;
      void main(){
        float tail = smoothstep(uHead - 0.55, uHead - 0.08, vU) * smoothstep(uHead + 0.04, uHead - 0.02, vU);
        float a = tail * (1.0 - vV * vV) * uAlpha;
        gl_FragColor = vec4(uColor, a * 0.75);
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false; m.renderOrder = 9;
  return m;
}

export const fxFirebrand = {
  _fireFerret(pos, c) {
    const { rand, clamp01, screenUp } = fxKit;
    const P = this.particles;
    const k = c.intensity ?? 1;
    const hexes = c.colors?.length >= 4 ? c.colors : FIRE;
    const [cW, cG, cO, cR] = hexes.map((h) => new THREE.Color(h));
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale, s = R / 1.2;
    const up = screenUp(this.camera), right = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize().negate();
    const at = (rr, u, y) => new THREE.Vector3(pos.x, pos.y + y * s, pos.z).addScaledVector(right, rr * s).addScaledVector(up, u * s);

    // ---- the beats ----
    const T_ERUPT = 0.62, FLY0 = T_ERUPT - 0.05;

    // ---- the ferret's flight: out of the die, a corkscrew up, round the die low over the table, a bound up toward
    // you, and a dive straight back down into the coal ----
    const Rc = 2.6;                                     // the ring it runs (in die-of-1.2 units)
    const pts = [at(0, 0, -0.2), at(0.15, 0.2, 1.4), at(0.9, 0.9, 2.3), at(1.9, 1.3, 1.6)];
    const a0 = Math.atan2(1.3, 1.9);                    // start the circle where the corkscrew left off
    const TURN = 1.15 * Math.PI * 2;
    for (let i = 1; i <= 12; i++) {
      const a = a0 - (i / 12) * TURN, rr = Rc + 0.15 * Math.sin(i * 1.7);
      pts.push(at(Math.cos(a) * rr, Math.sin(a) * rr, 0.75 + 0.2 * Math.sin(i * 1.3)));
    }
    const aEnd = a0 - TURN;
    pts.push(at(Math.cos(aEnd - 0.5) * 1.7, Math.sin(aEnd - 0.5) * 1.7, 2.4), at(Math.cos(aEnd - 0.9) * 0.6, Math.sin(aEnd - 0.9) * 0.6, 4.0),
      at(0.05, 0.05, 2.6), at(0, 0, 0.9), at(0, 0, 0));
    const path = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const plen = path.getLength();
    const S = (c.size || 1.05) * s;                     // creature scale
    const L = 4.8 * S;                                  // body length
    const total = plen + L;
    // where the dive enters the die (from there on, the body drains into it)
    let tEnter = 1;
    for (let u = 1; u > 0.5; u -= 0.002) { if (path.getPointAt(u).distanceTo(pos) > R * 0.75) { tEnter = u; break; } }
    // timing along the path: quick out of the die, a steady run, accelerating into the dive
    const FLY = 2.85;
    const distAt = (p) => total * (0.72 * p + 0.28 * p * p * p);
    let pImp = 1; for (let p = 0; p <= 1; p += 0.002) if (distAt(p) >= plen * tEnter) { pImp = p; break; }
    const T_IMPACT = FLY0 + pImp * FLY, END = T_IMPACT + 1.9;

    // ---- the hush, the coal stoking up ----
    this._dim(0.5 * k, END, 0.78);
    brand(this, 'brandFlare', 0.6 * k, T_ERUPT, 0.15);
    this.at(T_IMPACT, () => brand(this, 'brandFlare', 0.65 * k, 0, 0.4));
    [0.15, 0.35, 0.5].forEach((t) => this.at(t, () => brand(this, 'brandSpit', 10, 1.4)));
    this.shake(0.04 * s, T_ERUPT);
    // embers streaming in to the die from all round (the fire draws breath)
    this.task(0, T_ERUPT, (p) => {
      for (let i = 0; i < 5; i++) {
        const a = rand(0, Math.PI * 2), rr = rand(2.2, 3.6) * s, life = rand(0.3, 0.5);
        const x = pos.x + Math.cos(a) * rr, z = pos.z + Math.sin(a) * rr, y = rand(0.1, 1.2) * s;
        P.glow.spawn({ x, y, z, vx: (pos.x - x) / life, vy: (pos.y - y) / life, vz: (pos.z - z) / life, color: Math.random() < 0.3 ? cG : cO,
          size: rand(0.05, 0.1) * s * (0.6 + p), life, gravity: 0, drag: 0, twinkle: 0.4 });
      }
    });

    // ---- the table: glowing under the coal, and the ring of fire ----
    const heat = this._floorDisc(pos, 3.2 * s, HEAT, { uPass: { value: 1 }, uA: { value: 0 }, uC1: { value: cG }, uC2: { value: cO } }, { order: 3, y: 0.025 });
    const HU = glowingFloor(heat, 0.2);
    this.task(0, END, (p, dt) => {
      const t = p * END; HU.uTime.value += dt;
      const stoke = clamp01(t / T_ERUPT), after = t > T_IMPACT ? Math.exp(-(t - T_IMPACT) * 1.6) : 0;
      HU.uA.value = k * (0.2 * stoke * stoke + 0.12 * (t > T_ERUPT ? Math.exp(-(t - T_ERUPT) * 2) : 0) + 0.22 * after) * (1 - clamp01((t - END + 0.6) / 0.6));
    }, () => this.remove(heat));
    const RD = (Rc + 1.4) * s;
    const ring = this._floorDisc(pos, RD, RING, {
      uPass: { value: 1 }, uRd: { value: RD }, uRc: { value: Rc * s }, uStart: { value: 0 }, uSweep: { value: 0 }, uDir: { value: 1 }, uBurn: { value: 0 }, uChar: { value: 0 },
      uC0: { value: cW }, uC1: { value: cG }, uC2: { value: cO }, uC3: { value: cR },
    }, { order: 4, y: 0.03 });
    const RU = glowingFloor(ring, 0.25);
    let sweep = 0, lastAng = null, started = false, burn = 0;
    const floorAng = (v) => Math.atan2(-(v.z - pos.z), v.x - pos.x);   // angle in the disc's own coordinates

    // ---- the body: the sculpted weasel bent along its flight, drawn as living flame ----
    const rig = flameFerret(this, hexes, L, right), spine = rig.spine, SEG = rig.SEG;
    const tan = new THREE.Vector3(), side = new THREE.Vector3(), p0 = new THREE.Vector3();
    const ferretFrame = (headDist, time, fade) => {
      for (let i = 0; i <= SEG; i++) {
        const sv = i / SEG, sp = spine[i];
        const raw = (headDist - sv * L) / plen, tt = Math.min(1, Math.max(0, raw));
        path.getPointAt(tt, p0); path.getTangentAt(tt, tan);
        side.set(-tan.z, 0, tan.x); if (side.lengthSq() < 1e-6) side.copy(right); side.normalize();
        const wave = Math.sin(sv * 9 - time * 8) * 0.28 * S * Math.min(1, 0.1 + sv * 1.6) * (tt < tEnter ? 1 : 0);   // serpentine
        sp.p.copy(p0).addScaledVector(side, wave);
        sp.tt = tt;
        // out of the die, and not yet back into it: full size; inside it: collapsed onto the spine
        sp.grow = clamp01(raw * plen / (0.6 * s)) * clamp01((tEnter - raw) * plen / (0.5 * s));
      }
      return rig.pose(time, { fade });
    };

    // ---- the eruption: a gout of flame, and out it comes ----
    this.at(T_ERUPT, () => {
      this.shake(0.3 * k * s, 0.4);
      P.play('burst', pos, { colors: [hexes[1], hexes[2], hexes[3]], count: 22, speed: 5 * s, life: 0.5, size: 0.12 * s }, { strength: 0.7 });
    });
    let owedGout = 0;
    this.task(T_ERUPT, 0.5, (p, dt) => {
      owedGout += 150 * k * (1 - p) * (dt || 1 / 60);
      const n = Math.floor(owedGout); owedGout -= n;
      for (let i = 0; i < n; i++) {
        const a = rand(0, Math.PI * 2), rr = rand(0, 0.55) * s;
        P.glow.spawn({ x: pos.x + Math.cos(a) * rr, y: pos.y + rand(0, 0.6) * s, z: pos.z + Math.sin(a) * rr, vx: Math.cos(a) * rand(0.2, 1) * s, vy: rand(3, 7) * s, vz: Math.sin(a) * rand(0.2, 1) * s,
          color: Math.random() < 0.08 ? cW : Math.random() < 0.4 ? cG : Math.random() < 0.7 ? cO : cR, size: rand(0.1, 0.2) * s, life: rand(0.25, 0.45), gravity: -2, drag: 1.5, grow: -0.6 });
      }
    });

    // ---- the flight ----
    let time = 0;
    this.task(FLY0, T_IMPACT - FLY0 + 0.45, (pp, dt) => {
      time += dt;
      const t = FLY0 + pp * (T_IMPACT - FLY0 + 0.45);
      const pf = (t - FLY0) / FLY;
      const d = pf <= pImp ? distAt(pf) : plen * tEnter + (t - T_IMPACT) / 0.45 * (total - plen * tEnter + 0.2 * L);
      const fade = clamp01((t - FLY0) / 0.12);
      const head = ferretFrame(d, time, fade);
      // its paws light the table: the ring of fire follows it round
      const hp = head.p, hr = Math.hypot(hp.x - pos.x, hp.z - pos.z) / s;
      if (hr > Rc - 0.7 && hr < Rc + 0.7 && hp.y < pos.y + 1.4 * s && head.tt < 0.85) {
        const ang = floorAng(hp);
        if (!started) { started = true; RU.uStart.value = ang; lastAng = ang; burn = 1; }
        let da = ang - lastAng; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
        if (RU.uDir.value === 1 && sweep === 0 && da < 0) RU.uDir.value = -1;
        sweep = Math.max(sweep, sweep + da * RU.uDir.value); lastAng = ang;
        RU.uSweep.value = Math.min(6.3, sweep);
        // sparks kicked up where it runs
        for (let i = 0; i < 3; i++) P.glow.spawn({ x: hp.x + rand(-0.3, 0.3) * s, y: 0.1 * s, z: hp.z + rand(-0.3, 0.3) * s, vx: rand(-1, 1) * s, vy: rand(1, 2.5) * s, vz: rand(-1, 1) * s,
          color: Math.random() < 0.5 ? cG : cW, size: rand(0.06, 0.12) * s, life: rand(0.3, 0.6), gravity: -5 * s, drag: 1, twinkle: 0.6 });
      }
    }, () => rig.dispose());

    // the ring burns: flames rising off the lit arc; flares at the impact; burns down to embers and char
    let owed = 0;
    this.task(0, END + 0.6, (p, dt) => {
      const t = p * (END + 0.6);
      RU.uTime.value += dt;
      if (!started) return;
      const flare = t > T_IMPACT ? 1 + 0.45 * Math.exp(-(t - T_IMPACT) * 3) : 1;
      const down = t > T_IMPACT + 0.5 ? Math.max(0, 1 - (t - T_IMPACT - 0.5) / 1.2) : 1;
      RU.uBurn.value = burn * flare * down * k;
      RU.uChar.value = Math.min(1, RU.uSweep.value / 2) * (1 - clamp01((t - END + 0.2) / 0.6));
      // flames licking up off the arc that's alight
      owed += 60 * RU.uBurn.value * Math.min(1, RU.uSweep.value / 6.28 + 0.3) * (dt || 1 / 60);
      const n = Math.floor(owed); owed -= n;
      for (let i = 0; i < n; i++) {
        const rel = rand(0, Math.min(6.2832, RU.uSweep.value)), a = RU.uStart.value + rel * RU.uDir.value, rr = (Rc + rand(-0.25, 0.25)) * s;
        const x = pos.x + Math.cos(a) * rr, z = pos.z - Math.sin(a) * rr;
        const fresh = Math.exp(-(RU.uSweep.value - rel) * 1.2);
        P.glow.spawn({ x, y: 0.08 * s, z, vx: rand(-0.2, 0.2) * s, vy: rand(1.2, 2.6) * s * (0.8 + 0.6 * fresh), vz: rand(-0.2, 0.2) * s,
          color: Math.random() < 0.15 + 0.35 * fresh ? cG : Math.random() < 0.55 ? cO : cR, size: rand(0.08, 0.16) * s * (0.8 + 0.5 * fresh), life: rand(0.3, 0.55), gravity: -2, drag: 1.4, grow: -0.5 });
      }
    }, () => this.remove(ring));

    // ---- the dive: it plunges into the coal, which blazes; fireworks over the table ----
    this.at(T_IMPACT, () => {
      this.shake(0.45 * k * s, 0.5);
      P.play('burst', pos, { colors: [hexes[1], hexes[2]], count: 26, speed: 5.5 * s, life: 0.45, size: 0.1 * s }, { strength: 0.7 });
      brand(this, 'brandSpit', 24, 2.4);
    });
    this._brandShell(at(-0.4, 0.5, 4.2), T_IMPACT + 0.18, s, k, [cW, cG, cG, cO], 1);
    this._brandShell(at(1.7, 1.2, 3.4), T_IMPACT + 0.62, s, k * 0.7, [cG, cO, cW], 0.75);
    this._brandShell(at(-1.6, -0.9, 3.4), T_IMPACT + 0.9, s, k * 0.6, [cW, cG], 0.65);
  },

  /** A chrysanthemum shell bursting at `p` at time t0: streaking stars, a crackle of glitter, gold willow falling. */
  _brandShell(p, t0, s, k, cols, big = 1) {
    const { rand } = fxKit;
    const P = this.particles;
    const white = new THREE.Color('#ffffff'), gold = new THREE.Color('#ffd27a');
    // the rocket going up to it (a bright point and its tail), from the die
    const from = new THREE.Vector3(p.x, 0.6 * s, p.z);
    const T = 0.28;
    this.task(t0 - T, T, (u) => {
      const x = from.x + (p.x - from.x) * u, y = from.y + (p.y - from.y) * (1 - (1 - u) * (1 - u)), z = from.z + (p.z - from.z) * u;
      P.glow.spawn({ x, y, z, color: white, size: 0.16 * s, life: 0.04, gravity: 0, drag: 0 });
      P.glow.spawn({ x, y, z, vx: rand(-0.2, 0.2), vy: -0.5, vz: rand(-0.2, 0.2), color: gold, size: 0.08 * s, life: 0.35, gravity: -2, drag: 1, twinkle: 0.8 });
    });
    this.at(t0, () => {
      this.shake(0.12 * big * s, 0.2);
      const n = Math.round(80 * big * k);
      for (let i = 0; i < n; i++) {
        const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
        const dx = r * Math.cos(th), dy = u, dz = r * Math.sin(th);
        const sp = 5.2 * big * s * rand(0.9, 1.05), col = cols[i % cols.length], life = rand(1.0, 1.4);
        for (let j = 0; j < 4; j++) {                    // a star and its streak
          const f = 1 - j * 0.1;
          P.glow.spawn({ x: p.x, y: p.y, z: p.z, vx: dx * sp * f, vy: dy * sp * f, vz: dz * sp * f, color: j ? gold : col, size: 0.09 * s * (j ? 0.55 : 1),
            life: life * (j ? 0.7 : 1), gravity: -2.4 * s, drag: 2, twinkle: j ? 0.9 : 0.3 });
        }
      }
      P.glow.spawn({ x: p.x, y: p.y, z: p.z, color: gold, size: 0.6 * big * s, life: 0.1, gravity: 0, drag: 0 });
    });
    // crackle: glitter popping all through the burst
    this.task(t0 + 0.42, 0.35, () => {
      for (let i = 0; i < 6 * big; i++) {
        const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u), d = rand(0.6, 1.5) * big * s;
        P.glow.spawn({ x: p.x + r * Math.cos(th) * d, y: p.y + u * d - 0.4 * s, z: p.z + r * Math.sin(th) * d, color: white, size: rand(0.06, 0.12) * s, life: rand(0.06, 0.18), gravity: 0, drag: 0, twinkle: 1 });
      }
    });
    // gold willow: slow heavy stars that droop and fall, trailing
    if (big >= 1) this.at(t0 + 0.08, () => {
      for (let i = 0; i < 26; i++) {
        const th = (i / 26) * Math.PI * 2, sp = rand(1.6, 2.4) * s;
        for (let j = 0; j < 3; j++) P.glow.spawn({ x: p.x, y: p.y, z: p.z, vx: Math.cos(th) * sp * (1 - j * 0.12), vy: rand(0.3, 1) * s, vz: Math.sin(th) * sp * (1 - j * 0.12),
          color: gold, size: 0.1 * s * (j ? 0.6 : 1), life: rand(1.8, 2.3) * (j ? 0.8 : 1), gravity: -1.6 * s, drag: 1, twinkle: 0.6 });
      }
    });
  },

  /** The table lit by the coal for `dur` s, dimming while `dark(t)` (0–1) says the coal is out. Returns its uniforms. */
  _brandHeat(pos, s, dur, cols, level, dark = () => 0) {
    const { clamp01 } = fxKit;
    const heat = this._floorDisc(pos, 3 * s, HEAT, { uPass: { value: 1 }, uA: { value: 0 }, uC1: { value: cols[1] }, uC2: { value: cols[2] } }, { order: 3, y: 0.025 });
    const HU = glowingFloor(heat, 0.15);
    this.task(0, dur, (p, dt) => {
      const t = p * dur; HU.uTime.value += dt;
      HU.uA.value = level(t) * (1 - dark(t)) * clamp01(t / 0.2) * (1 - clamp01((t - dur + 0.5) / 0.5));
    }, () => this.remove(heat));
    return HU;
  },

  /** Soot on the table round `centre`: a sneezed fan (`dir` given) or a scorched starburst. Returns its uniforms. */
  _brandSoot(centre, radius, t0, dur, { dir = null, ember = 1, reach = 0.25 } = {}) {
    const { clamp01, ease } = fxKit;
    const disc = this._floorDisc(centre, radius, SOOTED, {
      uPass: { value: 1 }, uReach: { value: 0 }, uFade: { value: 1 }, uEmber: { value: ember }, uStar: { value: dir ? 0 : 1 },
      uDir: { value: new THREE.Vector2(dir ? dir.x : 1, dir ? -dir.z : 0).normalize() },
      uE1: { value: new THREE.Color('#ffc44d') }, uE2: { value: new THREE.Color('#ff5a10') },
    }, { order: 4, y: 0.03 });
    const SU = glowingFloor(disc, 0.12);
    disc.visible = false;
    this.task(t0, dur, (p, dt) => {
      const t = p * dur; disc.visible = true; SU.uTime.value += dt;
      SU.uReach.value = 0.1 + 1.1 * ease.out(clamp01(t / reach));
      SU.uEmber.value = ember * Math.exp(-t * 0.9);
      SU.uFade.value = 1 - clamp01((t - dur + 0.7) / 0.7);
    }, () => this.remove(disc));
    return SU;
  },

  // ======================================= the fumbles =======================================

  /** "Achoo": the ferret pokes its head out, looks round, sniffs, and sneezes a blast of soot across the table. */
  _ferretSneeze(pos, c) {
    const { rand, clamp01, screenUp } = fxKit;
    const P = this.particles;
    const hexes = c.colors?.length >= 4 ? c.colors : FIRE;
    const cols = hexes.map((h) => new THREE.Color(h));
    const soot = SOOT.map((h) => new THREE.Color(h)), ash = ASH.map((h) => new THREE.Color(h));
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale, s = R / 1.2;
    const up = screenUp(this.camera), right = new THREE.Vector3().crossVectors(up, Y).normalize().negate();
    // it faces across the table, a little toward you
    const face = right.clone().multiplyScalar(0.75).addScaledVector(up, -0.66).normalize();
    const lat = new THREE.Vector3().crossVectors(Y, face).normalize();
    const END = 3.9;

    // ---- the neck's path: straight up out of the coal's top, curling over to look out across the table ----
    const at = (f, y) => pos.clone().addScaledVector(face, f * s).setY(pos.y + y * s);
    // (from the table camera anything over the die is lost against it: the head has to lean right out past its edge)
    const path = new THREE.CatmullRomCurve3([at(0, -1.4), at(0, 0), at(0.1, 0.95), at(0.6, 1.38), at(1.25, 1.32), at(1.85, 1.0), at(2.45, 0.75), at(3.2, 0.55)], false, 'centripetal');
    const plen = path.getLength();
    let dOut = 0;
    for (let u = 0; u <= 1; u += 0.004) { const q = path.getPointAt(u); if (q.y > pos.y && q.distanceTo(pos) > R * 0.92) { dOut = u * plen; break; } }
    const L = 4.8 * s, SHOW = 0.44 * L;                 // body length; how much of it comes out
    const rig = flameFerret(this, hexes, L, right), spine = rig.spine, SEG = rig.SEG;

    // ---- the performance (all in seconds) ----
    const headD = keys([[0.28, dOut - 0.12 * L], [0.62, dOut + SHOW * 1.08], [0.75, dOut + SHOW], [1.72, dOut + SHOW], [2.12, dOut + SHOW - 0.08 * L],
      [2.2, dOut + SHOW + 0.04 * L], [2.95, dOut + SHOW], [3.28, dOut - 0.2 * L]]);
    const look = keys([[0.75, 0], [0.92, 0.55], [1.08, 0.55], [1.28, -0.55], [1.42, -0.55], [1.56, 0]]);
    const sniff = (t) => [1.6, 1.74].reduce((a, t0) => a + Math.max(0, Math.sin(clamp01((t - t0) / 0.1) * Math.PI)), 0);
    const rear = keys([[1.82, 0], [1.94, 0.32], [2.02, 0.26], [2.13, 0.62], [2.2, -0.05], [2.4, 0]]);
    const jerk = keys([[2.15, 0], [2.21, 0.75], [2.42, 0.18], [2.7, 0]]);
    const eyes = keys([[1.82, 1], [1.92, 0.55], [2.12, 0.45], [2.18, 0], [2.42, 0], [2.5, 1.1], [2.56, 0.2], [2.64, 1]]);   // squint, shut, blink
    const fadeOf = keys([[0.28, 0], [0.4, 1], [2.2, 1], [2.3, 0.45], [2.9, 0.85]]);
    const T_SNEEZE = 2.2;

    let time = 0;
    const off = new THREE.Vector3();
    this.task(0.28, 3.05, (pp, dt) => {
      time += dt;
      const t = 0.28 + pp * 3.05;
      const hd = headD(t), lk = look(t) + (t > 2.45 && t < 2.95 ? 0.32 * Math.sin((t - 2.45) * 48) * (1 - (t - 2.45) / 0.5) : 0);   // brrr: it shakes its head
      const rr = rear(t), jk = jerk(t) + 0.08 * sniff(t);
      for (let i = 0; i <= SEG; i++) {
        const sp = spine[i], d = hd - sp.s * L;
        path.getPointAt(Math.min(1, Math.max(0, d / plen)), sp.p);
        // the head and neck do the acting (the body stays in the coal)
        const w = Math.pow(clamp01(1 - sp.s / 0.3), 1.5);
        off.copy(lat).multiplyScalar(lk * s).addScaledVector(Y, (rr - 0.45 * jk) * s).addScaledVector(face, (jk - 0.55 * rr) * s);
        sp.p.addScaledVector(off, w);
        sp.grow = clamp01((d - dOut) / (0.3 * s));
      }
      rig.pose(time, { fade: fadeOf(t), stride: 0, sway: 0.4, eyes: eyes(t), embers: 1 });
      // sniffing (and the "ah… ah…"): flecks of ash and ember drawn up the table into its nose
      if ((sniff(t) > 0.2 || (t > 1.82 && t < 2.15)) && Math.random() < 0.8) {
        const n = spine[0].p, a = rand(-0.7, 0.7), d = rand(0.9, 1.6) * s, life = rand(0.18, 0.3);
        const from = n.clone().addScaledVector(face, Math.cos(a) * d).addScaledVector(lat, Math.sin(a) * d).setY(rand(0.1, 0.5) * s);
        P.glow.spawn({ x: from.x, y: from.y, z: from.z, vx: (n.x - from.x) / life, vy: (n.y - from.y) / life, vz: (n.z - from.z) / life,
          color: Math.random() < 0.5 ? ash[1] : cols[2], size: rand(0.05, 0.08) * s, life, gravity: 0, drag: 0, twinkle: 0.3 });
      }
    }, () => rig.dispose());

    // ---- the coal hiccups, and out it pops ----
    this.at(0.05, () => { brand(this, 'brandSpit', 6, 0.9); this.shake(0.03 * s, 0.12); });
    this.at(0.32, () => {
      brand(this, 'brandSpit', 10, 1.3);
      for (let i = 0; i < 8; i++) P.smoke.spawn({ x: pos.x + rand(-0.3, 0.3) * s, y: pos.y + R * 0.9, z: pos.z + rand(-0.3, 0.3) * s, vx: rand(-0.8, 0.8) * s, vy: rand(0.3, 0.8) * s, vz: rand(-0.8, 0.8) * s,
        color: ash[i % 4], size: rand(0.3, 0.5) * s, life: rand(0.5, 0.8), gravity: 0.1, drag: 2, grow: 1 });
    });

    // ---- CHOO ----
    const dirS = new THREE.Vector3();
    this.at(T_SNEEZE + 0.01, () => {
      const n = spine[0].p.clone();
      this.shake(0.11 * s, 0.3);
      for (let i = 0; i < 54; i++) {
        dirS.copy(face).addScaledVector(lat, rand(-0.8, 0.8)).addScaledVector(Y, rand(-0.4, 0.3)).normalize();
        const v = rand(0.6, 3.6) * s;
        // (grey soot with paler ash in it: pure black would vanish on a dark table)
        P.smoke.spawn({ x: n.x, y: n.y, z: n.z, vx: dirS.x * v, vy: dirS.y * v, vz: dirS.z * v, color: i % 3 ? ash[i % 4] : soot[i % 4], size: rand(0.5, 0.95) * s, life: rand(1.1, 1.9),
          gravity: 0.12 * s, drag: 2.3, grow: 1.8 });
      }
      for (let i = 0; i < 34; i++) {
        dirS.copy(face).addScaledVector(lat, rand(-0.6, 0.6)).addScaledVector(Y, rand(-0.5, 0.3)).normalize();
        const v = rand(3, 9) * s;
        P.glow.spawn({ x: n.x, y: n.y, z: n.z, vx: dirS.x * v, vy: dirS.y * v, vz: dirS.z * v, color: i % 3 ? ash[i % 4] : cols[i % 2 ? 2 : 1],
          size: rand(0.04, 0.09) * s, life: rand(0.8, 1.5), gravity: -2 * s, drag: 1.8, twinkle: 0.5 });
      }
      brand(this, 'brandGutter', 1.9, 0.06, 0.4);          // it blows the coal out too
    });
    const splat = pos.clone().addScaledVector(face, 2.5 * s);
    this._brandSoot(splat, 1.8 * s, T_SNEEZE + 0.06, END - T_SNEEZE - 0.06, { dir: face, ember: 0.6, reach: 0.3 });

    // ---- ducked back in: a last little cough of soot out of the top ----
    this.at(3.32, () => {
      brand(this, 'brandSpit', 3, 0.6);
      for (let i = 0; i < 9; i++) P.smoke.spawn({ x: pos.x + rand(-0.15, 0.15) * s, y: pos.y + R * 0.9, z: pos.z + rand(-0.15, 0.15) * s,
        vx: rand(-0.3, 0.3) * s + up.x * 0.8 * s, vy: rand(0.8, 1.4) * s, vz: rand(-0.3, 0.3) * s + up.z * 0.8 * s, color: soot[i % 4], size: rand(0.3, 0.45) * s, life: rand(0.7, 1.1), gravity: 0.2, drag: 1.5, grow: 1.4 });
    });

    // the table glows under the coal, and goes dark while it is out
    const gut = keys([[T_SNEEZE, 0], [T_SNEEZE + 0.1, 0.85], [T_SNEEZE + 0.8, 0.85], [END, 0.1]]);
    this._brandHeat(pos, s, END, cols, () => 0.16, gut);
  },

  /** "Blow on it": the coal goes out; three breaths over the table; it catches, and blows its ash back in your face. */
  _blowOnCoals(pos, c) {
    const { rand, clamp01, screenUp } = fxKit;
    const P = this.particles;
    const hexes = c.colors?.length >= 4 ? c.colors : FIRE;
    const cols = hexes.map((h) => new THREE.Color(h));
    const ash = ASH.map((h) => new THREE.Color(h)), soot = SOOT.map((h) => new THREE.Color(h));
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale, s = R / 1.2;
    const up = screenUp(this.camera), right = new THREE.Vector3().crossVectors(up, Y).normalize().negate();
    const top = new THREE.Vector3(pos.x, pos.y + R * 0.85, pos.z);
    const END = 4.2;
    // the beats: [breath starts, how long it takes to arrive, how strong]
    const PUFFS = [[0.95, 0.32, 0.35], [1.6, 0.3, 0.6], [2.3, 0.22, 1]];
    const T_CATCH = PUFFS[2][0] + PUFFS[2][1];

    // ---- it goes out: the glow drains to grey ash, a thread of smoke curls up off it ----
    brand(this, 'brandGutter', 3.6, 0.16, (T_CATCH + 0.05) / 3.6);
    this.at(0.05, () => brand(this, 'brandSpit', 3, 0.5));
    this.task(0.15, PUFFS[0][0] + 0.2, (p) => {
      if (Math.random() > 0.55) return;
      const a = rand(0, Math.PI * 2);
      P.smoke.spawn({ x: top.x + Math.cos(a) * 0.08 * s, y: top.y, z: top.z + Math.sin(a) * 0.08 * s, vx: up.x * 0.35 * s, vy: rand(0.9, 1.3) * s, vz: up.z * 0.35 * s,
        color: ash[Math.floor(rand(0, 3))], size: rand(0.14, 0.24) * s * (1 - 0.5 * p), life: rand(1.2, 1.7), gravity: 0.15 * s, drag: 0.4, grow: 2.2,
        spin: 2.4, cx: top.x + up.x * 0.25 * s, cz: top.z + up.z * 0.25 * s });
    });

    // ---- the breaths: from your side of the table, sweeping in over it to the coal ----
    const ribbons = [];
    for (const [t0, dur, k] of PUFFS) {
      const n = k < 0.5 ? 3 : k < 1 ? 4 : 6;
      for (let i = 0; i < n; i++) {
        const o = (i / (n - 1) - 0.5) * 2.2 * (0.7 + 0.5 * k), bend = rand(-0.5, 0.5);
        const a = pos.clone().addScaledVector(up, -(3.7 + rand(0, 0.5)) * s).addScaledVector(right, o * s);
        const b = pos.clone().addScaledVector(up, -1.2 * s).addScaledVector(right, o * 0.35 * s);
        const ctl = a.clone().lerp(b, 0.5).addScaledVector(right, bend * s);
        const pts = [], ph = rand(0, 6.28);
        for (let j = 0; j <= 28; j++) {
          const u = j / 28;
          // a wavering gust (the cartoon wind line), curling a little as it reaches the coal
          pts.push(a.clone().multiplyScalar((1 - u) * (1 - u)).addScaledVector(ctl, 2 * u * (1 - u)).addScaledVector(b, u * u)
            .addScaledVector(right, Math.sin(u * 9 + ph) * 0.14 * s * (0.4 + u)).setY((0.35 + 0.5 * u) * s));
        }
        const m = breathRibbon(pts, (0.07 + 0.07 * k) * s);
        m.visible = false;
        this.scene.add(m);
        const U = m.material.uniforms;
        ribbons.push(m);
        const delay = rand(0, 0.08);
        this.task(t0 + delay, dur + 0.25, (p) => { m.visible = true; U.uHead.value = p * 1.45; U.uAlpha.value = (0.45 + 0.35 * k) * (1 - clamp01((p - 0.8) / 0.2)); }, () => { m.visible = false; });
      }
      // dust carried on the breath
      this.task(t0, dur, (p) => {
        for (let i = 0; i < 2 * k + 1; i++) {
          const x = pos.clone().addScaledVector(up, -(4.4 - 3.2 * p) * s).addScaledVector(right, rand(-1.4, 1.4) * s * (1 - 0.6 * p));
          P.glow.spawn({ x: x.x, y: rand(0.3, 0.8) * s, z: x.z, vx: up.x * 6 * s, vy: 0, vz: up.z * 6 * s, color: ash[3], size: rand(0.03, 0.06) * s, life: rand(0.15, 0.3), gravity: 0, drag: 0.5, twinkle: 0.5 });
        }
      });
    }
    this.task(END - 0.2, 0.1, () => {}, () => ribbons.forEach((m) => this.remove(m)));
    // the first two: ash lifts off and blows away up the table, it glows a moment (a few sparks), and dies again
    for (const [t0, dur, k] of PUFFS.slice(0, 2)) this.at(t0 + dur, () => {
      brand(this, 'brandFlare', 0.12 + 0.16 * k, 0, 0.05);
      brand(this, 'brandSpit', Math.round(2 + 5 * k), 0.8);
      for (let i = 0; i < 26 * k; i++) {
        const v = rand(1.5, 3.5) * s;
        P.glow.spawn({ x: top.x + rand(-0.5, 0.5) * s, y: top.y, z: top.z + rand(-0.5, 0.5) * s, vx: up.x * v + rand(-0.6, 0.6) * s, vy: rand(0.4, 1.4) * s, vz: up.z * v + rand(-0.6, 0.6) * s,
          color: ash[i % 4], size: rand(0.05, 0.09) * s, life: rand(0.7, 1.2), gravity: -1.2 * s, drag: 1.3, twinkle: 0.2 });
      }
      for (let i = 0; i < 14 * k; i++) P.smoke.spawn({ x: top.x + rand(-0.4, 0.4) * s, y: top.y, z: top.z + rand(-0.4, 0.4) * s, vx: up.x * rand(1.5, 3) * s, vy: rand(0.3, 0.8) * s, vz: up.z * rand(1.5, 3) * s,
        color: ash[i % 4], size: rand(0.3, 0.55) * s, life: rand(0.7, 1.1), gravity: 0.1, drag: 1.6, grow: 1.4 });
    });

    // ---- the big huff: WHUMP, it catches, and its ash comes back up at you ----
    this.at(T_CATCH, () => {
      brand(this, 'brandFlare', 0.55, 0, 0.15);
      brand(this, 'brandSpit', 18, 2);
      this.shake(0.09 * s, 0.3);
      P.play('burst', top, { colors: [hexes[1], hexes[2]], count: 16, speed: 3.5 * s, life: 0.4, size: 0.1 * s }, { strength: 0.6 });
      for (let i = 0; i < 74; i++) {
        const a = rand(0, Math.PI * 2), r = rand(0, 0.9) * s, back = rand(0.5, 2.6) * s;
        P.smoke.spawn({ x: top.x + Math.cos(a) * r, y: top.y + rand(0, 0.4) * s, z: top.z + Math.sin(a) * r,
          vx: -up.x * back + Math.cos(a) * rand(0.5, 2) * s, vy: rand(4, 11) * s, vz: -up.z * back + Math.sin(a) * rand(0.5, 2) * s,
          color: i % 5 ? ash[i % 4] : soot[i % 4], size: rand(0.6, 1.3) * s, life: rand(0.9, 1.5), gravity: 0.4 * s, drag: 1.9, grow: 3.2 });
      }
    });
    // and it sifts back down over the table (dim: falling ash, not stars)
    const dimAsh = new THREE.Color('#4a4440');
    this.task(T_CATCH + 0.6, 1.1, () => {
      if (Math.random() < 0.5) return;
      const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random()) * 2.6 * s;
      P.glow.spawn({ x: pos.x + Math.cos(a) * r, y: pos.y + rand(2.5, 4) * s, z: pos.z + Math.sin(a) * r, vx: rand(-0.2, 0.2) * s, vy: -rand(0.3, 0.7) * s, vz: rand(-0.2, 0.2) * s,
        color: dimAsh, size: rand(0.04, 0.07) * s, life: rand(1.2, 1.8), gravity: -0.4 * s, drag: 0.6 });
    });
    const dark = (t) => clamp01(t / 0.6) * (1 - clamp01((t - T_CATCH) / 0.15));
    this._brandHeat(pos, s, END, cols, (t) => 0.14 + 0.22 * Math.exp(-Math.max(0, t - T_CATCH) * 2.5) * (t > T_CATCH ? 1 : 0), dark);
  },

  /** "Backfire": a crit that isn't. It stokes up… thup: soot instead of fire, a scorched star, one perfect smoke ring. */
  _backfire(pos, c) {
    const { rand, clamp01, screenUp, logDepthShader } = fxKit;
    const P = this.particles;
    const hexes = c.colors?.length >= 4 ? c.colors : FIRE;
    const cols = hexes.map((h) => new THREE.Color(h));
    const soot = SOOT.map((h) => new THREE.Color(h)), ash = ASH.map((h) => new THREE.Color(h));
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale, s = R / 1.2;
    const up = screenUp(this.camera);
    const top = new THREE.Vector3(pos.x, pos.y + R * 0.85, pos.z);
    const T_THUP = 1.1, T_RING = 2.25, END = 4.0;

    // ---- the fake-out: just like a crit, the table darkens, embers stream in, it stokes up ----
    this._dim(0.42, T_THUP + 0.25, 0.8);
    brand(this, 'brandFlare', 0.95, T_THUP, 0.2);
    [0.3, 0.6, 0.85].forEach((t) => this.at(t, () => brand(this, 'brandSpit', 8, 1.3)));
    this.shake(0.035 * s, T_THUP);
    this.task(0, T_THUP, (p) => {
      for (let i = 0; i < 3 + 4 * p; i++) {
        const a = rand(0, Math.PI * 2), rr = rand(2.2, 3.6) * s, life = rand(0.3, 0.5);
        const x = pos.x + Math.cos(a) * rr, z = pos.z + Math.sin(a) * rr, y = rand(0.1, 1.2) * s;
        P.glow.spawn({ x, y, z, vx: (pos.x - x) / life, vy: (pos.y - y) / life, vz: (pos.z - z) / life, color: Math.random() < 0.3 ? cols[1] : cols[2],
          size: rand(0.05, 0.1) * s * (0.6 + p), life, gravity: 0, drag: 0, twinkle: 0.4 });
      }
    });

    // ---- thup ----
    this.at(T_THUP, () => {
      brand(this, 'brandDouse');
      brand(this, 'brandGutter', 2.9, 0.03, 0.55);
      this.shake(0.16 * s, 0.3);
      P.glow.spawn({ x: pos.x, y: pos.y, z: pos.z, color: cols[2], size: 2.4 * s, life: 0.1, gravity: 0, drag: 0 });
      // a black ring rolling out low over the table
      for (let i = 0; i < 44; i++) {
        const a = (i / 44) * Math.PI * 2 + rand(-0.05, 0.05), v = rand(4.5, 6.5) * s;
        P.smoke.spawn({ x: pos.x + Math.cos(a) * 0.9 * s, y: rand(0.15, 0.4) * s, z: pos.z + Math.sin(a) * 0.9 * s, vx: Math.cos(a) * v, vy: rand(0, 0.4) * s, vz: Math.sin(a) * v,
          color: soot[i % 4], size: rand(0.45, 0.75) * s, life: rand(0.9, 1.3), gravity: 0.05, drag: 2.6, grow: 1.6 });
      }
      // a sooty mushroom puffing up (and drifting up the screen, so it doesn't sit on the die)
      for (let i = 0; i < 30; i++) {
        const a = rand(0, Math.PI * 2), r = rand(0, 0.5) * s;
        P.smoke.spawn({ x: top.x + Math.cos(a) * r, y: top.y, z: top.z + Math.sin(a) * r, vx: Math.cos(a) * rand(0.3, 1.2) * s + up.x * 1.5 * s, vy: rand(2.5, 5) * s, vz: Math.sin(a) * rand(0.3, 1.2) * s + up.z * 1.5 * s,
          color: soot[i % 4], size: rand(0.5, 0.9) * s, life: rand(1.2, 1.8), gravity: 0.2, drag: 2.1, grow: 2 });
      }
      // a few limp sparks
      for (let i = 0; i < 10; i++) {
        const a = rand(0, Math.PI * 2), v = rand(0.5, 1.5) * s;
        P.glow.spawn({ x: top.x, y: top.y, z: top.z, vx: Math.cos(a) * v, vy: rand(0.5, 1.5) * s, vz: Math.sin(a) * v, color: cols[i % 2 ? 2 : 3],
          size: rand(0.05, 0.08) * s, life: rand(0.5, 0.9), gravity: -4 * s, drag: 1, twinkle: 0.9 });
      }
    });
    this._brandSoot(pos, 3.4 * s, T_THUP, END - T_THUP, { ember: 1, reach: 0.22 });
    const dark = (t) => (t < T_THUP ? 0 : 1 - clamp01((t - T_THUP - 1.2) / 1.6));
    this._brandHeat(pos, s, END, cols, (t) => 0.05 + 0.25 * clamp01(t / T_THUP) ** 2, dark);

    // ---- blackened, smoking ----
    this.task(T_THUP + 0.25, T_RING - T_THUP + 0.3, () => {
      if (Math.random() > 0.45) return;
      const a = rand(0, Math.PI * 2), r = rand(0.2, 0.6) * s;
      P.smoke.spawn({ x: top.x + Math.cos(a) * r, y: top.y, z: top.z + Math.sin(a) * r, vx: up.x * 0.5 * s, vy: rand(0.7, 1.1) * s, vz: up.z * 0.5 * s,
        color: soot[Math.floor(rand(0, 4))], size: rand(0.16, 0.26) * s, life: rand(1, 1.5), gravity: 0.15 * s, drag: 0.5, grow: 2 });
    });

    // ---- … and one perfect smoke ring ----
    const ringMat = logDepthShader({
      uniforms: { uAlpha: { value: 0 }, uTime: { value: 0 }, uC0: { value: new THREE.Color('#2e2724') }, uC1: { value: new THREE.Color('#9b928b') } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main(){ vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz);
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float uAlpha; uniform float uTime; uniform vec3 uC0; uniform vec3 uC1; varying vec3 vN; varying vec3 vV; varying vec3 vP;
        float hh(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
        float nz(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hh(i), hh(i + vec3(1,0,0)), f.x), mix(hh(i + vec3(0,1,0)), hh(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(hh(i + vec3(0,0,1)), hh(i + vec3(1,0,1)), f.x), mix(hh(i + vec3(0,1,1)), hh(i + vec3(1,1,1)), f.x), f.y), f.z); }
        void main(){
          vec3 N = normalize(vN); float f = abs(dot(N, normalize(vV)));
          float n = 0.6 * nz(vP * 5.0 + vec3(0.0, uTime * 0.9, uTime * 0.4)) + 0.4 * nz(vP * 11.0 - vec3(uTime * 0.7));
          float a = pow(f, 1.4) * (0.45 + 0.75 * n) * uAlpha;
          vec3 c = mix(uC0, uC1, clamp(N.y * 0.5 + 0.5 + (n - 0.5) * 0.3, 0.0, 1.0));
          gl_FragColor = vec4(c, clamp(a, 0.0, 0.9));
        }`,
      transparent: true, depthWrite: false,
    });
    const smokeRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.34, 14, 48).rotateX(Math.PI / 2), ringMat);
    smokeRing.frustumCulled = false; smokeRing.renderOrder = 9; smokeRing.visible = false;
    this.scene.add(smokeRing);
    const RU = ringMat.uniforms;
    const D = END - T_RING;
    this.at(T_RING - 0.02, () => { this.shake(0.02 * s, 0.1); brand(this, 'brandSpit', 2, 0.4); });
    this.task(T_RING, D, (p, dt) => {
      const t = p * D, e = 1 - Math.pow(1 - clamp01(t / D), 1.6);
      smokeRing.visible = true;
      RU.uTime.value += dt;
      const r = (0.32 + 1.05 * e) * s;
      smokeRing.scale.set(r * (1 + 0.05 * Math.sin(t * 5)), r * (0.9 - 0.25 * e), r * (1 + 0.05 * Math.cos(t * 4.3)));
      smokeRing.position.copy(top).addScaledVector(up, 0.9 * e * s).setY(top.y + 0.1 * s + 2.6 * e * s);
      smokeRing.rotation.set(0.12 * Math.sin(t * 2.1), t * 0.6, 0.1 * Math.cos(t * 1.7));
      RU.uAlpha.value = clamp01(t / 0.18) * (1 - clamp01((t - D + 0.8) / 0.8));
    }, () => this.remove(smokeRing));
  },
};
