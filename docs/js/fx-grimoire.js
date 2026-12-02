// =====================================================================================================
// FENWICK, PYROMANCER'S GRIMOIRE: crit / fumble set pieces. Methods here are mixed into SetPieces (fx3d.js), so
// inside them `this` is the SetPieces instance: this.shake, this.task, this.at, this.sprite, this.particles,
// this.scene, this.die, this._dim, this._dieFrame, this.shockwave, this._floorDisc, this.remove, this._disposeGroup…
// Shared helpers come from fx3d.js as `fxKit` (rand, ease, clamp01, logDepthShader, glowMat, polyTube, jagged,
// mergeGeometries, lightBlend…). fx3d.js imports this file and we import it back (a cycle): only touch fxKit inside
// the methods, never at the top level.
//
// _phoenixPages (nat 20): the grimoire's heart floods and its light pours out; a storm of spell pages bursts from the
// die and whirls round it, then folds itself, page by page, into a parchment phoenix (body first, then the wings,
// then the tail) that catches fire, violet-and-gold with ember edges (Fenwick's colours meeting Mel's), circles the
// die trailing sparks, dives back at it and bursts into a slow rain of glowing letters.
// _grimoireGolem (nat 1): the book snaps shut in a puff of soot and its heart gutters; then a page climbs out of the
// die on its own, crumpled into a little parchment golem on stick legs, looks round, hops down onto the table and
// scuttles off, the way his lab papers once chased him through a purple fissure.
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { fxKit } from './fx3d.js';
import { glyphTexture, glyphCloud, GLYPHS } from './matter-grimoire.js';

/** Call a hook on the die's grimoire pieces. */
function onDie(die, name, ...a) { die?.traverse?.((o) => { if (typeof o.userData?.[name] === 'function') o.userData[name](...a); }); }

// A page: parchment, a few ruled lines of fire-runes, ragged edges; it ignites (body tinted gold to violet, the runes
// glowing, edges burning ember) and chars away. Instanced: aSeed (0..1), aTint (0 = gold heart .. 1 = violet tips).
const PAGE_VERT = `attribute float aSeed; attribute float aTint; uniform float uTime; uniform float uCurl;
  varying vec2 vUv; varying float vSeed; varying float vTint; varying vec3 vN; varying vec3 vV;
  void main(){
    vUv = uv; vSeed = aSeed; vTint = aTint;
    vec3 p = position;
    float c = (aSeed - 0.5) * 2.0 * uCurl + 0.12 * sin(uTime * 7.0 + aSeed * 40.0) * uCurl;
    p.y += c * (p.x * p.x) * 1.6 + 0.08 * uCurl * sin(p.z * 3.0 + uTime * 5.0 + aSeed * 20.0);
    vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
    vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * vec3(0.0, 1.0, 0.0));
    vV = normalize(cameraPosition - w.xyz);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const PAGE_FRAG = `uniform sampler2D uMap; uniform float uIgnite; uniform float uAlpha; uniform float uChar;
  uniform vec3 uParch; uniform vec3 uInk; uniform vec3 uGold; uniform vec3 uViolet; uniform vec3 uEmber; uniform vec3 uHot;
  varying vec2 vUv; varying float vSeed; varying float vTint; varying vec3 vN; varying vec3 vV;
  float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hh(i), hh(i + vec2(1.0, 0.0)), f.x), mix(hh(i + vec2(0.0, 1.0)), hh(i + vec2(1.0, 1.0)), f.x), f.y); }
  void main(){
    vec2 uv = vUv;
    float rag = 0.035 * vn(uv * 18.0 + vSeed * 30.0);
    float de = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)) - rag;
    float holes = vn(uv * 5.0 + vSeed * 11.0) * 0.7 + vn(uv * 13.0 - vSeed * 7.0) * 0.3;
    float charF = uChar * 1.15 - 0.1;
    if (de < 0.0 || holes < charF) discard;
    // the text: rows of runes in a ruled block
    float ink = 0.0;
    vec2 tb = (uv - vec2(0.14, 0.12)) / vec2(0.72, 0.74);
    if (tb.x > 0.0 && tb.x < 1.0 && tb.y > 0.0 && tb.y < 1.0) {
      vec2 g = tb * vec2(5.0, 8.0); vec2 ci = floor(g), cf = fract(g);
      float gi = floor(hh(ci + vSeed * 17.0) * 12.0);
      float on = step(0.18, hh(ci * 1.7 + vSeed * 5.0));
      vec2 cell = vec2(mod(gi, 4.0), floor(gi / 4.0));
      vec2 tuv = (cell + vec2(cf.x, cf.y)) / 4.0; tuv.y = 1.0 - tuv.y;
      ink = texture2D(uMap, tuv).a * on;
    }
    vec3 N = normalize(vN), V = normalize(vV);
    float facing = abs(dot(N, V));
    vec3 col = uParch * (0.7 + 0.3 * facing) * (0.88 + 0.12 * vn(uv * 9.0 + vSeed));
    col = mix(col, uParch * 0.62, smoothstep(0.1, 0.0, de) * 0.6);             // foxed, darker edges
    col = mix(col, uInk, ink * 0.85);
    // ignition: the page becomes fire, gold at the bird's heart and violet at its tips, the runes white-hot
    vec3 tint = mix(uGold, uViolet, vTint);
    col = mix(col, tint * 1.05, uIgnite * (0.45 + 0.4 * vTint));
    col += uHot * ink * uIgnite * 0.8;
    float burn = smoothstep(0.09, 0.0, de) * uIgnite + smoothstep(charF + 0.12, charF, holes) * step(0.0, charF);
    col = mix(col, uEmber * 1.6 + uHot * 0.4 * burn, clamp(burn, 0.0, 1.0));
    gl_FragColor = vec4(col, uAlpha);
  }`;

// The phoenix: page slots in its own frame (x = right wing, y = up, z = forward), with each page's heading (yaw),
// length (die radii), tint (0 heart .. 1 tips), side (-1 left wing, 1 right, 0 body), and folding order.
function phoenixSlots() {
  const S = [];
  const add = (x, y, z, dx, dz, len, tint, side, order) => S.push({ p: new THREE.Vector3(x, y, z), yaw: Math.atan2(dx, dz), len, tint, side, order });
  // body and neck: a spine of pages, the head a small one with a three-page crest
  for (let i = 0; i < 4; i++) add(0, 0.06 + 0.01 * i, -0.55 + 0.38 * i, 0, 1, 0.75, 0.05, 0, 0);
  add(0, 0.1, 1.05, 0, 1, 0.55, 0.0, 0, 0.05);
  add(0, 0.12, 1.42, 0, 1, 0.42, 0.0, 0, 0.08);
  for (const a of [-0.5, 0, 0.5]) add(Math.sin(a) * 0.2, 0.13, 1.62 + Math.cos(a) * 0.12, Math.sin(a), Math.cos(a) - 0.4, 0.32, 0.4, 0, 0.1);
  // wings: an arm from the shoulder to the wrist, secondaries hanging back from it, primaries fanning from the wrist
  for (const sd of [-1, 1]) {
    const sh = [0.25, 0.25], wr = [1.55, 0.6];
    for (let j = 0; j < 4; j++) {                    // secondaries
      const t = (j + 0.5) / 4, ax = sh[0] + (wr[0] - sh[0]) * t, az = sh[1] + (wr[1] - sh[1]) * t;
      const a = 0.12 + 0.25 * t, len = 0.95 + 0.15 * t;
      add(sd * (ax + Math.sin(a) * len * 0.5), 0.02 + 0.01 * j, az - Math.cos(a) * len * 0.5, sd * Math.sin(a), -Math.cos(a), len, 0.3 + 0.2 * t, sd, 0.2 + 0.08 * j);
      add(sd * (ax + Math.sin(a) * 0.2), 0.08, az - 0.15, sd * Math.sin(a), -Math.cos(a), 0.45, 0.12, sd, 0.22 + 0.08 * j);   // a covert over it
    }
    for (let j = 0; j < 6; j++) {                    // primaries
      const t = j / 5, a = 0.55 + 1.35 * t, len = 1.25 + 0.45 * Math.sin(Math.PI * (0.25 + 0.6 * t));
      add(sd * (wr[0] + Math.sin(a) * len * 0.5), 0.0 - 0.01 * j, wr[1] - Math.cos(a) * len * 0.5, sd * Math.sin(a), -Math.cos(a), len, 0.55 + 0.45 * (1 - Math.abs(t - 0.6)), sd, 0.5 + 0.06 * j);
    }
  }
  // tail: a fan of long pages, two streamers
  for (let j = 0; j < 7; j++) {
    const a = (j / 6 - 0.5) * 1.0, len = 1.3 + 0.35 * Math.cos(a * 2);
    add(Math.sin(a) * len * 0.5, 0.0, -0.75 - Math.cos(a) * len * 0.5, Math.sin(a), -Math.cos(a), len, 0.5 + 0.4 * Math.abs(a), 0, 0.75 + 0.03 * j);
  }
  for (const sd of [-1, 1]) add(sd * 0.35, -0.02, -2.4, sd * 0.3, -1, 1.5, 0.95, 0, 0.95);
  return S;
}

export const fxGrimoire = {
  /** Nat 20: the page storm folds itself into a burning parchment phoenix, which circles the die and bursts into letters. */
  _phoenixPages(pos, c) {
    const { rand, ease, clamp01, logDepthShader, lightBlend, screenUp } = fxKit;
    const k = c.intensity ?? 1;
    const gold = c.gold || '#ffd36b', violet = c.violet || '#9a4ff0', ember = c.ember || '#ff7a2e', hot = c.hot || '#fff1c8';
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale;
    const total = 7.0;
    this._dim(0.5, total, 0.85);
    // beat 0: the heart floods, its light pours out
    onDie(this.die, 'grimoireFlare', 1.0 * k);
    this.shake(0.05 * R, 0.25);
    const core = this.sprite('glow', ember, { additive: true, size: 1, order: 9, depthTest: false });
    core.position.copy(pos);
    this.task(0, 1.0, (p) => { const a = p < 0.2 ? p / 0.2 : 1 - (p - 0.2) / 0.8; const s = R * (2 + 4 * ease.out(p)); core.scale.set(s, s, 1); core.material.opacity = 0.75 * a; }, () => this.remove(core));

    // the pages
    const slots = phoenixSlots(), N = slots.length;
    const geo = new THREE.PlaneGeometry(0.74, 1, 4, 4).rotateX(-Math.PI / 2);   // long axis along z
    const seeds = new Float32Array(N), tints = new Float32Array(N);
    slots.forEach((s, i) => { seeds[i] = Math.random(); tints[i] = s.tint; });
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tints, 1));
    const PU = {
      uMap: { value: glyphTexture() }, uIgnite: { value: 0 }, uAlpha: { value: 1 }, uChar: { value: 0 }, uTime: { value: 0 }, uCurl: { value: 1 },
      uParch: { value: new THREE.Color('#efdcae') }, uInk: { value: new THREE.Color('#5a1a10') }, uGold: { value: new THREE.Color(gold) },
      uViolet: { value: new THREE.Color(violet) }, uEmber: { value: new THREE.Color(ember) }, uHot: { value: new THREE.Color(hot) },
    };
    const mat = logDepthShader({ uniforms: PU, vertexShader: PAGE_VERT, fragmentShader: PAGE_FRAG, side: THREE.DoubleSide });
    const pages = new THREE.InstancedMesh(geo, mat, N);
    pages.frustumCulled = false; pages.renderOrder = 12;
    pages.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    { const z = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < N; i++) pages.setMatrixAt(i, z); }
    this.scene.add(pages);

    // each page's storm: its own orbit round the die, tumbling
    const storm = slots.map(() => ({ a0: rand(0, Math.PI * 2), w: rand(2.2, 3.6), r: rand(1.3, 2.4), h: rand(0.2, 1.9), ax: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), spin: rand(4, 9) }));
    const up = screenUp(this.camera);
    const right = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize().negate();
    const Y = new THREE.Vector3(0, 1, 0);
    // the bird's flight: it forms above the die, circles it, dives back into it
    const Rorb = 2.4 * R * k, hov = 1.5 * R, B = 0.62 * k;   // B: the bird's size (die radii per unit)
    const tForm = 1.15, tFormed = 2.15, tDive = 4.0, tBurst = 4.25;
    const th0 = Math.atan2(-up.z, -up.x);                                   // start below the die on screen, heading right
    const birdAt = (t, outP, outQ) => {
      const u = Math.max(0, t - tForm);
      const th = th0 + 2.6 * u + 0.9 * u * u * 0.5;
      const rr = Rorb * (0.55 + 0.45 * ease.out(clamp01(u / 1.0)));
      outP.set(pos.x + Math.cos(th) * rr, pos.y + hov + 0.25 * R * Math.sin(u * 3.0), pos.z + Math.sin(th) * rr);
      const fwd = new THREE.Vector3(-Math.sin(th), 0, Math.cos(th));
      const bank = 0.42;
      outQ.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(Y, fwd), Y, fwd)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -bank));
      if (t > tDive) {   // the dive: down onto the die
        const d = ease.in(clamp01((t - tDive) / (tBurst - tDive)));
        outP.lerp(new THREE.Vector3(pos.x, pos.y + 0.4 * R, pos.z), d);
      }
    };
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), p = new THREE.Vector3(), p2 = new THREE.Vector3(), sc = new THREE.Vector3();
    const bP = new THREE.Vector3(), bQ = new THREE.Quaternion(), rq = new THREE.Quaternion(), slotQ = new THREE.Quaternion();
    const fire = [new THREE.Color(gold), new THREE.Color(violet), new THREE.Color(ember), new THREE.Color(hot)];
    const tips = [];
    slots.forEach((s, i) => { if (s.tint > 0.85) tips.push(i); });
    const world = slots.map(() => new THREE.Vector3());
    let t = 0;
    this.task(0.15, tBurst - 0.15, (pp, dt) => {
      t = 0.15 + pp * (tBurst - 0.15);
      PU.uTime.value = t;
      birdAt(t, bP, bQ);
      const flap = Math.sin(t * 8.5) * 0.55 * clamp01((t - tFormed + 0.2) / 0.4);
      PU.uIgnite.value = clamp01((t - 1.75) / 0.5);
      PU.uCurl.value = 1 - 0.7 * clamp01((t - tForm) / 1.0);
      slots.forEach((s, i) => {
        const st = storm[i];
        // the storm
        const u = clamp01((t - 0.15) / 0.5);
        const a = st.a0 + st.w * t;
        const r = R * (0.3 + st.r * ease.out(u));
        p.set(pos.x + Math.cos(a) * r, pos.y + R * (0.2 + st.h * ease.out(u)), pos.z + Math.sin(a) * r);
        q.setFromAxisAngle(st.ax, st.spin * t);
        const sz = R * 0.55 * (0.2 + 0.8 * ease.out(u));
        // the slot on the bird
        const b = ease.inOut(clamp01((t - tForm - s.order * 0.65) / 0.4));
        if (b > 0) {
          const roll = s.side * flap * (s.side ? 1 : 0);
          p2.copy(s.p).multiplyScalar(R * B);
          if (s.side) { const cx = Math.abs(p2.x); p2.x = s.side * cx * Math.cos(flap); p2.y += cx * Math.sin(flap); }
          rq.setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll);
          slotQ.setFromAxisAngle(Y, s.yaw).premultiply(rq).premultiply(bQ);
          p2.applyQuaternion(bQ).add(bP);
          p.lerp(p2, b); q.slerp(slotQ, b);
          sc.set(1, 1, 1).multiplyScalar(sz + (R * B * s.len - sz) * b);
        } else sc.setScalar(sz);
        world[i].copy(p);
        m4.compose(p, q, sc);
        pages.setMatrixAt(i, m4);
      });
      pages.instanceMatrix.needsUpdate = true;
      // fire streaming off the burning bird
      if (PU.uIgnite.value > 0.2) {
        const n = Math.round(8 * k);
        for (let j = 0; j < n; j++) {
          const i = Math.random() < 0.5 ? tips[Math.floor(Math.random() * tips.length)] : Math.floor(Math.random() * N);
          const w = world[i];
          this.particles.glow.spawn({ x: w.x + rand(-0.15, 0.15) * R, y: w.y, z: w.z + rand(-0.15, 0.15) * R, vx: rand(-0.3, 0.3) * R, vy: rand(-0.1, 0.5) * R, vz: rand(-0.3, 0.3) * R,
            color: fire[Math.floor(Math.random() * 4)], size: rand(0.1, 0.22) * R, life: rand(0.35, 0.8), gravity: 0.5, drag: 2.5, twinkle: 0.6 });
        }
      }
    });
    // its glow
    const aura = this.sprite('glow', ember, { additive: true, size: 1, order: 11, depthTest: false });
    aura.material.opacity = 0;
    this.task(1.7, tBurst - 1.7, (pp) => {
      const tt = 1.7 + pp * (tBurst - 1.7);
      aura.position.copy(bP);
      const s = R * 3.2 * (1 + 0.08 * Math.sin(tt * 17));
      aura.scale.set(s, s, 1);
      aura.material.opacity = 0.14 * clamp01((tt - 1.7) / 0.4);
    }, () => this.remove(aura));
    // its cry as it catches: a ring of sparks
    this.at(1.95, () => this.particles.play('burst', bP, { colors: [gold, violet, hot], count: Math.round(40 * k), speed: 3.2 * R, life: 0.6, size: 0.14 * R, gravity: 0 }, { strength: 0.8 }));

    // the burst: the bird dives into the die and explodes into falling, glowing letters
    const NL = Math.round(130 * k);
    const letters = glyphCloud(NL, { order: 19, depthTest: false });
    this.scene.add(letters);
    const L = Array.from({ length: NL }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), age: 0, life: rand(1.6, 2.6), s: rand(0.2, 0.32) * R, r: rand(-0.6, 0.6), w: rand(-2, 2), g: Math.floor(Math.random() * GLYPHS), c: fire[Math.floor(Math.random() * 4)] }));
    let lt = -1, last = 0;
    this.at(tBurst, () => {
      lt = 0;
      L.forEach((l, i) => {
        const a = rand(0, Math.PI * 2), r0 = rand(1.0, 1.6) * R;
        l.p.set(pos.x + Math.cos(a) * r0, pos.y + rand(0.2, 1.4) * R, pos.z + Math.sin(a) * r0);
        const d = new THREE.Vector3(Math.cos(a), rand(0.1, 0.9), Math.sin(a)).normalize();
        l.v.copy(d).multiplyScalar(rand(2.0, 6.0) * R);
      });
      this.remove(pages);
      onDie(this.die, 'grimoireFlare', 1.3 * k);
      this.shake(0.35 * R * k, 0.45);
      for (let i = 0; i < 90 * k; i++) { const a = rand(0, Math.PI * 2), sp = rand(2, 6) * R; this.particles.glow.spawn({ x: pos.x + Math.cos(a) * 1.1 * R, y: pos.y + rand(0, 0.8) * R, z: pos.z + Math.sin(a) * 1.1 * R, vx: Math.cos(a) * sp, vy: rand(0.5, 2.5) * R, vz: Math.sin(a) * sp, color: fire[i % 4], size: rand(0.1, 0.2) * R, life: rand(0.5, 1.1), gravity: -3, drag: 2, twinkle: 0.5 }); }
    });
    letters.onBeforeRender = (renderer, scene, camera) => {
      if (lt < 0) { for (let i = 0; i < NL; i++) letters.fill(i, 0, 0, 0, 0, 0, 0, 0, 0); letters.flush(renderer, camera); return; }
      const now = this.time, dt = last ? Math.min(0.05, now - last) : 0; last = now; lt += dt;
      L.forEach((l, i) => {
        l.age += dt;
        l.v.multiplyScalar(1 - 2.2 * dt); l.v.y -= 1.1 * R * dt;
        l.p.addScaledVector(l.v, dt);
        l.p.x += Math.sin(lt * 2 + i) * 0.15 * R * dt;
        const u = l.age / l.life, a = u > 1 ? 0 : Math.min(1, u * 8) * Math.pow(1 - u, 1.3) * (0.75 + 0.25 * Math.sin(lt * 14 + i));
        const clear = THREE.MathUtils.smoothstep(Math.hypot(l.p.x - pos.x, l.p.z - pos.z), 0.9 * R, 1.5 * R);
        letters.fill(i, l.p.x, l.p.y, l.p.z, l.c.r, l.c.g, l.c.b, a * clear, l.s, l.r + l.w * l.age, l.g);
      });
      letters.flush(renderer, camera);
    };
    this.task(0, total, () => {}, () => { this.remove(letters); this.remove(pages); });
  },

  /** Nat 1: the book snaps shut in soot; a page crumples into a little golem, climbs out and scuttles off. */
  _grimoireGolem(pos, c) {
    const { rand, ease, clamp01, screenUp } = fxKit;
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale;
    const total = 3.8;
    const up = screenUp(this.camera);
    const right = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize().negate();
    // the snap: soot and a few dying sparks; the heart gutters
    onDie(this.die, 'grimoireSnap');
    this.at(0.04, () => this.shake(0.12 * R, 0.18));
    const soot = [new THREE.Color('#2a2522'), new THREE.Color('#3d3530'), new THREE.Color('#1a1614')];
    for (let i = 0; i < 40; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(1.2, 2.6) * R;
      this.particles.smoke.spawn({ x: pos.x + Math.cos(a) * 1.1 * R, y: pos.y + rand(0.3, 1.0) * R, z: pos.z + Math.sin(a) * 1.1 * R, vx: Math.cos(a) * sp + up.x * 0.8 * R, vy: rand(0.3, 1.0) * R, vz: Math.sin(a) * sp + up.z * 0.8 * R,
        color: soot[i % 3], size: rand(0.3, 0.55) * R, life: rand(0.7, 1.2), gravity: 0.2, drag: 2.4, grow: 1.4 });
    }
    for (let i = 0; i < 9; i++) {
      const a = rand(0, Math.PI * 2);
      this.particles.glow.spawn({ x: pos.x, y: pos.y + 0.6 * R, z: pos.z, vx: Math.cos(a) * R, vy: rand(0.6, 1.6) * R, vz: Math.sin(a) * R, color: new THREE.Color(i % 2 ? '#ff7a2e' : '#ffc15a'), size: 0.09 * R, life: rand(0.3, 0.6), gravity: -6, drag: 1.5, twinkle: 0.9 });
    }

    // the golem: a crumpled page (its runes on it), stick legs and arms in ink
    const golem = new THREE.Group();
    const body = (() => {
      const g = new THREE.IcosahedronGeometry(1, 2).toNonIndexed();
      const P = g.attributes.position, v = new THREE.Vector3();
      const crumple = new Map();
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i);
        const key = v.x.toFixed(3) + v.y.toFixed(3) + v.z.toFixed(3);
        if (!crumple.has(key)) crumple.set(key, 0.72 + 0.42 * Math.random());
        v.multiplyScalar(crumple.get(key));
        P.setXYZ(i, v.x * 0.5, v.y * 0.62, v.z * 0.38);
      }
      g.computeVertexNormals();
      return g;
    })();
    const tex = (() => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 128;
      const x = cv.getContext('2d');
      x.fillStyle = '#ead8aa'; x.fillRect(0, 0, 128, 128);
      const atlas = glyphTexture().image;
      x.globalAlpha = 0.75;
      for (let r = 0; r < 7; r++) for (let cc = 0; cc < 7; cc++) {
        if (Math.random() < 0.2) continue;
        const gi = Math.floor(Math.random() * GLYPHS);
        x.drawImage(atlas, (gi % 4) * 64, Math.floor(gi / 4) * 64, 64, 64, 6 + cc * 17, 6 + r * 17, 14, 14);
      }
      x.globalCompositeOperation = 'multiply'; x.globalAlpha = 1;
      x.fillStyle = 'rgba(150,110,70,0.3)'; x.fillRect(0, 0, 128, 128);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const paper = new THREE.MeshStandardMaterial({ color: '#ffffff', map: tex, roughness: 0.92, metalness: 0, flatShading: true, transparent: true });
    const inkMat = new THREE.MeshStandardMaterial({ color: '#c9a978', roughness: 0.85, transparent: true });
    const bodyM = new THREE.Mesh(body, paper); bodyM.castShadow = true;
    const S = 0.85 * R;                                // the golem's size
    const legH = 0.62 * S;
    bodyM.scale.setScalar(S); bodyM.position.y = legH + 0.55 * S;
    golem.add(bodyM);
    // two embers for eyes, low on its front
    const eyeMat = new THREE.MeshBasicMaterial({ color: '#ffb04a', transparent: true });
    for (const sd of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.06 * S, 8, 6), eyeMat); e.position.set(sd * 0.13 * S, legH + 0.68 * S, 0.36 * S); golem.add(e); }
    const stick = (len) => { const g = new THREE.CylinderGeometry(0.05 * S, 0.04 * S, len, 5).translate(0, -len / 2, 0); return g; };
    const legs = [];
    for (const [sx, sz, ph] of [[-1, 1, 0], [1, 1, Math.PI], [-1, -1, Math.PI], [1, -1, 0]]) {
      const hip = new THREE.Group(); hip.position.set(sx * 0.26 * S, legH + 0.18 * S, sz * 0.16 * S);
      const thigh = new THREE.Mesh(stick(0.5 * S), inkMat); hip.add(thigh);
      const knee = new THREE.Group(); knee.position.y = -0.5 * S; hip.add(knee);
      const shin = new THREE.Mesh(stick(0.5 * S), inkMat); knee.add(shin);
      hip.rotation.order = "YZX"; hip.rotation.y = sz * 0.45; hip.rotation.z = sx * 1.15; knee.rotation.z = -sx * 1.6;
      golem.add(hip); legs.push({ hip, knee, sx, ph });
    }
    const arms = [];
    for (const sx of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(sx * 0.42 * S, legH + 0.75 * S, 0.05 * S);
      sh.add(new THREE.Mesh(stick(0.42 * S), inkMat)); sh.rotation.z = sx * 0.9;
      golem.add(sh); arms.push({ sh, sx });
    }
    golem.visible = false;
    golem.traverse((o) => { o.userData.fg = true; o.renderOrder = 12; });   // keep the depth test: it climbs out of the die, not through it
    this.scene.add(golem);

    const dieMesh = this.die?.isMesh ? this.die : this.die?.getObjectByProperty?.("isMesh", true);
    const ctr = dieMesh ? this.local(dieMesh) : pos.clone();
    const top = ctr.y + frame.poly.inr * frame.scale;   // standing on the die's upper face
    const land = pos.clone().addScaledVector(right, 1.9 * R).setY(0);
    const away = land.clone().addScaledVector(right, 9 * R).addScaledVector(up, 1.5 * R);
    const face = (dir) => Math.atan2(dir.x, dir.z);
    const dirRun = away.clone().sub(land).setY(0).normalize();
    const tOut = 0.45, tStand = 1.0, tHop = 1.5, tRun = 1.9;
    const perch = new THREE.Vector3(pos.x, 0, pos.z).addScaledVector(right, 0.42 * R);   // on the edge of the top face, off the numeral
    this.task(tOut, total - tOut, (pp) => {
      const t = tOut + pp * (total - tOut);
      golem.visible = true;
      let gait = 0, armUp = 0;
      if (t < tStand) {                                  // it climbs out of the die, uncrumpling
        const u = ease.out(clamp01((t - tOut) / (tStand - tOut)));
        golem.position.set(perch.x, top - (1 - u) * 0.9 * S, perch.z);
        golem.scale.set(0.3 + 0.7 * u, 0.15 + 0.85 * u, 0.3 + 0.7 * u);
        golem.rotation.y = face(right.clone().negate()) + (1 - u) * 2.5;
      } else if (t < tHop) {                              // looks round, waves its arms in a huff
        const u = (t - tStand) / (tHop - tStand);
        golem.position.set(perch.x, top, perch.z); golem.scale.setScalar(1);
        golem.rotation.y = face(right) + 0.7 * Math.sin(u * Math.PI * 3) * (1 - u);
        armUp = Math.abs(Math.sin(u * Math.PI * 4));
      } else if (t < tRun) {                              // hops down onto the table
        const u = (t - tHop) / (tRun - tHop);
        const from = new THREE.Vector3(perch.x, top, perch.z);
        golem.position.lerpVectors(from, land, u); golem.position.y += Math.sin(Math.PI * u) * 0.9 * R;
        golem.rotation.y = face(right);
        golem.scale.set(1, 1 - 0.25 * Math.sin(Math.PI * u * 2) * (u > 0.5 ? 1 : 0), 1);
        armUp = 1;
      } else {                                            // and scuttles off
        const u = (t - tRun) / (total - tRun);
        golem.position.lerpVectors(land, away, ease.in(u) * 0.6 + u * 0.4);
        golem.position.y = Math.abs(Math.sin(t * 22)) * 0.06 * R;
        golem.rotation.y = face(dirRun) + Math.sin(t * 22) * 0.12;
        golem.rotation.z = Math.sin(t * 11) * 0.08;
        gait = 1; armUp = 0.6 + 0.4 * Math.sin(t * 22);
        const fade = clamp01((1 - u) / 0.25);
        paper.opacity = inkMat.opacity = fade; eyeMat.opacity = fade;
        if (Math.random() < 0.35) this.particles.smoke.spawn({ x: golem.position.x, y: 0.05 * R, z: golem.position.z, vx: rand(-0.2, 0.2) * R, vy: 0.2 * R, vz: rand(-0.2, 0.2) * R, color: soot[1], size: 0.25 * R, life: 0.5, gravity: 0, drag: 2, grow: 1.5 });
      }
      legs.forEach((l) => {
        const s = Math.sin(t * 22 + l.ph) * gait;
        l.hip.rotation.x = s * 0.7; l.knee.rotation.x = Math.max(0, -s) * 0.9;
      });
      arms.forEach((a) => { a.sh.rotation.z = a.sx * (0.9 + 1.4 * armUp); a.sh.rotation.x = Math.sin(t * 9 + a.sx) * 0.3; });
    }, () => { this._disposeGroup(golem); tex.dispose(); });
  },
};
