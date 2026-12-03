// =====================================================================================================
// FENWICK, FIREBRAND: crit / fumble set pieces. Methods here are mixed into SetPieces (fx3d.js): a theme's
// `effects.crit.preset: "foo"` calls `_foo(pos, c)`, with `this` the SetPieces instance (this.task, this.at, this.shake,
// this._dim, this.shockwave, this._floorDisc, this.particles, this.sprite, this.remove, this._dieFrame…).
// Shared helpers come from fx3d.js as `fxKit`. fx3d.js imports this file and we import it back (a cycle): only touch
// fxKit inside the methods, never at the top level.
//
// _fireFerret (nat 20): the coal draws breath: the table darkens, embers stream in to the die from all round and it
//   stokes white-hot. Then it erupts: a gout of flame, and Fenwick's ferret of living flame bursts out of it, corkscrews
//   up and races round the die low over the table, its paws setting the table alight: a ring of fire closes round the
//   die behind it. It bounds up high toward you, hangs a beat at the top of its leap, and dives head first back into
//   the coal, which blazes; a gold chrysanthemum shell bursts overhead (he is a fireworks wizard), a crackle of
//   glitter follows, gold willow stars droop and fall, and the ring of fire flares and burns down to embers.
// _dud (nat 1): a firework that won't. A fuse fizzes on top of the die, a little paper rocket pops out of it, wobbles
//   up, stalls, tips over and drops on the table beside the die, where it sputters, coughs a puff of grey smoke and a
//   last few sad sparks; the coal itself gutters to grey ash before it catches again.
// The die's hooks (matter-firebrand): userData.brandFlare(k, rise, hold), brandGutter(dur), brandSpit(n, k).
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { fxKit } from './fx3d.js';

/** Is the host rendering its glow (bloom) pass right now? (Dice So Nice's flag; Dice Forge mirrors it.) */
const inBloom = () => ((globalThis.game?.dice3d?.uniforms?.globalBloom || globalThis.diceScene?.globalBloom)?.value ?? 0) > 0.5;

/** Call one of the die's firebrand hooks. */
function brand(sp, name, ...args) {
  sp.die?.traverse?.((o) => { if (typeof o.userData?.[name] === 'function') o.userData[name](...args); });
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

export const fxFirebrand = {
  _fireFerret(pos, c) {
    const { rand, ease, clamp01, screenUp, flameMaterial } = fxKit;
    const P = this.particles;
    const k = c.intensity ?? 1;
    const hexes = c.colors?.length >= 4 ? c.colors : ['#fff4d6', '#ffc44d', '#ff6a14', '#a51c06'];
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
    const L = 4.8 * S, SEG = 64;                         // body length; spine segments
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

    // ---- the body: the sculpted weasel bent along its flight, drawn as living flame (core + 3 shells) ----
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
        const U = m.material.uniforms;
        U.uScale.value = L / len;
        // (the effect runtime draws it over the dice, clearing depth first, and dims it in the host's glow pass)
        m.frustumCulled = false; m.visible = false;
        this.scene.add(m);
        flames.push(m); FU.push(U);
      }
    }
    const tan = new THREE.Vector3(), side = new THREE.Vector3(), p0 = new THREE.Vector3(), q = new THREE.Vector3();
    const spine = Array.from({ length: SEG + 1 }, () => ({ p: new THREE.Vector3(), side: new THREE.Vector3(), tan: new THREE.Vector3(), s: 0, tt: 0, roll: 0, grow: 0 }));
    const white = new THREE.Color('#ffffff');
    const radius = (sv) => sv < 0.08 ? 0.2 + 2.2 * sv : sv < 0.16 ? 0.37 - 1.6 * (sv - 0.08) : sv < 0.6 ? 0.23 + 0.12 * Math.sin(((sv - 0.16) / 0.44) * Math.PI) : Math.max(0.04, 0.23 - 0.42 * (sv - 0.6));
    const ferretFrame = (headDist, time, fade) => {
      for (let i = 0; i <= SEG; i++) {
        const sv = i / SEG, sp = spine[i];
        const raw = (headDist - sv * L) / plen, tt = Math.min(1, Math.max(0, raw));
        path.getPointAt(tt, p0); path.getTangentAt(tt, tan);
        side.set(-tan.z, 0, tan.x); if (side.lengthSq() < 1e-6) side.copy(right); side.normalize();
        const wave = Math.sin(sv * 9 - time * 8) * 0.28 * S * Math.min(1, 0.1 + sv * 1.6) * (tt < tEnter ? 1 : 0);   // serpentine
        sp.p.copy(p0).addScaledVector(side, wave);
        sp.s = sv; sp.tt = tt;
        // out of the die, and not yet back into it: full size; inside it: collapsed onto the spine
        sp.grow = clamp01(raw * plen / (0.6 * s)) * clamp01((tEnter - raw) * plen / (0.5 * s));
      }
      for (let i = 0; i <= SEG; i++) {
        const a = spine[Math.max(0, i - 1)].p, b = spine[Math.min(SEG, i + 1)].p, sp = spine[i];
        tan.subVectors(a, b);
        if (tan.lengthSq() > 1e-10) sp.tan.copy(tan.normalize()); else if (sp.tan.lengthSq() < 0.5) sp.tan.copy(right);
        if (Math.abs(sp.tan.y) < 0.98) sp.side.set(-sp.tan.z, 0, sp.tan.x).normalize(); else sp.side.copy(right);
      }
      for (let i = 0; i <= SEG; i++) {
        const a = spine[Math.max(0, i - 2)].tan, b = spine[Math.min(SEG, i + 2)].tan, sp = spine[i];
        const turn = a.z * b.x - a.x * b.z;
        sp.roll = Math.max(-1, Math.min(1, turn * 3.2)) + 0.45 * Math.sin(sp.s * 4.5 - time * 2.2) * Math.min(1, sp.s * 4);
      }
      if (geo) {
        const sc = L / len, pa = posAttr.array, na = nrmAttr.array, ta = tanAttr.array;
        for (let v = 0, n3 = rest.length; v < n3; v += 3) {
          // legs stride (diagonal pairs together): shift leg vertices along the body
          let rx = rest[v];
          if (rest[v + 1] < -0.14 && Math.abs(rest[v + 2]) > 0.14) {
            const front = rx > 0.9 && rx < 1.9, hind = rx > -1.3 && rx < -0.2;
            if (front || hind) rx += Math.sin(time * 11 + ((rest[v + 2] > 0) === front ? 0 : Math.PI)) * 0.3 * Math.min(1, (-rest[v + 1] - 0.14) / 0.3);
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
          const grow = A.grow + (B.grow - A.grow) * w;
          const y = rest[v + 1] * sc * grow, z = rest[v + 2] * sc * grow;
          pa[v] = px + ux * y + sx * z; pa[v + 1] = py + uy * y + sy * z; pa[v + 2] = pz + uz * y + sz * z;
          const nx = restN[v], ny = restN[v + 1], nz = restN[v + 2];
          ta[v] = tx * grow; ta[v + 1] = ty * grow; ta[v + 2] = tz * grow;
          na[v] = tx * nx + ux * ny + sx * nz; na[v + 1] = ty * nx + uy * ny + sy * nz; na[v + 2] = tz * nx + uz * ny + sz * nz;
        }
        posAttr.needsUpdate = true; nrmAttr.needsUpdate = true; tanAttr.needsUpdate = true;
        flames.forEach((m, i) => { m.visible = fade > 0.001; FU[i].uOpacity.value = fade; FU[i].uTime.value = time; });
      } else {
        // (the model hasn't loaded: a ferret-shaped stream of flame instead)
        for (const sp of spine) {
          if (sp.grow < 0.5 || Math.random() > 0.5) continue;
          const r = radius(sp.s) * S;
          P.glow.spawn({ x: sp.p.x + rand(-r, r), y: sp.p.y + rand(-r, r) * 0.8, z: sp.p.z + rand(-r, r), vx: -sp.tan.x, vy: rand(0.2, 0.8), vz: -sp.tan.z,
            color: sp.s < 0.2 ? cG : sp.s < 0.6 ? cO : cR, size: (0.1 + r * 0.6) * fade, life: rand(0.12, 0.22), gravity: 1, drag: 2, twinkle: 0.3 });
        }
      }
      // white-hot eyes, and embers shed along the body and off the tail
      const hd = spine[4];
      if (hd.grow > 0.5) for (const sgn of [-1, 1]) {
        q.copy(hd.p).addScaledVector(hd.side, sgn * 0.08 * S);
        P.glow.spawn({ x: q.x, y: q.y + 0.14 * S, z: q.z, color: white, size: 0.12 * S, life: 0.05, gravity: 0, drag: 0 });
      }
      for (let n = 0; n < 3; n++) {
        const sp = spine[Math.floor(rand(0.2, 1) * SEG)];
        if (sp.grow < 0.5 || fade < 0.5) continue;
        P.glow.spawn({ x: sp.p.x, y: sp.p.y, z: sp.p.z, vx: rand(-0.8, 0.8) * s, vy: rand(-0.2, 0.8) * s, vz: rand(-0.8, 0.8) * s, color: Math.random() < 0.5 ? cG : cO,
          size: rand(0.05, 0.11) * S, life: rand(0.4, 0.9), gravity: -1.2 * s, drag: 1, twinkle: 0.8 });
      }
      return spine[0];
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
    }, () => { for (const m of flames) { this.scene.remove(m); m.material.dispose(); } geo?.dispose(); });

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

  _dud(pos, c) {
    const { rand, ease, clamp01, logDepthShader, screenUp } = fxKit;
    const P = this.particles;
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale, s = R / 1.2;
    const up = screenUp(this.camera), right = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize().negate();
    const top = new THREE.Vector3(pos.x, pos.y + R * 0.85, pos.z);
    const spark = new THREE.Color('#ffc44d'), hot = new THREE.Color('#fff2c4'), dull = new THREE.Color('#c2410c');
    const smokeC = [new THREE.Color('#5c524d'), new THREE.Color('#463d39'), new THREE.Color('#6e645e')];
    const T_POP = 0.7, T_STALL = 1.25, T_LAND = 1.75, END = 3.6;

    // 1) the fuse: a spark fizzing on top of the die
    this.task(0, T_POP, (p) => {
      for (let i = 0; i < 6; i++) P.glow.spawn({ x: top.x + rand(-0.05, 0.05) * s, y: top.y, z: top.z + rand(-0.05, 0.05) * s, vx: rand(-2.6, 2.6) * s, vy: rand(0.5, 2) * s, vz: rand(-2.6, 2.6) * s,
        color: Math.random() < 0.4 ? hot : spark, size: rand(0.07, 0.13) * s, life: rand(0.15, 0.35), gravity: -6 * s, drag: 1, twinkle: 0.9 });
      P.glow.spawn({ x: top.x, y: top.y, z: top.z, color: hot, size: 0.35 * s * (0.8 + 0.4 * Math.random()) * (0.6 + 0.6 * p), life: 0.04, gravity: 0, drag: 0 });
    });
    this.at(0.1, () => brand(this, 'brandSpit', 6, 1));

    // 2) the rocket: a little paper tube with a gold band, popping out of the die
    const tube = new THREE.Group();
    const paper = logDepthShader({
      uniforms: { uC: { value: new THREE.Color('#c8321e') }, uBand: { value: new THREE.Color('#d9a646') }, uChar: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying float vY; void main(){ vY = position.y; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uC; uniform vec3 uBand; uniform float uChar; varying vec3 vN; varying float vY;
        void main(){ float l = 0.9 + 0.6 * max(0.0, dot(normalize(vN), normalize(vec3(0.3, 1.0, 0.2))));
          vec3 c = abs(vY - 0.1) < 0.05 ? uBand : uC;
          c = mix(c, vec3(0.08, 0.06, 0.05), uChar * smoothstep(-0.05, -0.25, vY));   // the burnt end
          gl_FragColor = vec4(c * l, 1.0); }`,
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.5, 14), paper);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.16, 14).translate(0, 0.33, 0), paper);
    tube.add(body, nose);
    const TS = 2.8 * s;                                 // tube scale (it has to read from a camera looking down)
    tube.scale.setScalar(TS); tube.visible = false;
    tube.traverse((o) => { o.frustumCulled = false; o.renderOrder = 8; });
    this.scene.add(tube);
    const PU = paper.uniforms;
    const side = right.clone().multiplyScalar(0.8).addScaledVector(up, -0.6).normalize();   // where it ends up
    const land = pos.clone().addScaledVector(side, 3.0 * s).setY(0.075 * TS);
    const apex = pos.clone().addScaledVector(side, 1.3 * s).addScaledVector(up, 0.6 * s).setY(pos.y + 2.0 * s);
    const Y = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), prev = new THREE.Vector3(), cur = new THREE.Vector3();
    const qLand = new THREE.Quaternion().setFromUnitVectors(Y, side.clone().negate().setY(0).normalize());
    this.at(T_POP, () => {
      tube.visible = true;
      this.shake(0.05 * s, 0.12);
      P.play('burst', top, { colors: ['#ffc44d', '#fff2c4'], count: 12, speed: 2.2 * s, life: 0.3, size: 0.08 * s }, { strength: 0.6 });
      for (let i = 0; i < 6; i++) P.smoke.spawn({ x: top.x + rand(-0.2, 0.2) * s, y: top.y, z: top.z + rand(-0.2, 0.2) * s, vx: rand(-0.4, 0.4) * s, vy: rand(0.3, 0.8) * s, vz: rand(-0.4, 0.4) * s,
        color: smokeC[i % 3], size: rand(0.5, 0.8) * s, life: rand(0.8, 1.2), gravity: 0.2, drag: 1.2, grow: 1.2 });
    });
    // up, wobbling, losing heart; it stalls, tips over and drops
    prev.copy(top);
    this.task(T_POP, T_LAND - T_POP, (p, dt) => {
      const t = T_POP + p * (T_LAND - T_POP);
      if (t < T_STALL) {
        const u = (t - T_POP) / (T_STALL - T_POP), e = 1 - (1 - u) * (1 - u);
        cur.lerpVectors(top, apex, e);
        cur.addScaledVector(right, Math.sin(u * 14) * 0.18 * s * u).addScaledVector(up, Math.cos(u * 11) * 0.14 * s * u);
        dir.copy(cur).sub(prev); if (dir.lengthSq() > 1e-8) tube.quaternion.setFromUnitVectors(Y, dir.normalize());
        // its sputtering tail: thinner and redder as it goes
        for (let i = 0; i < 5; i++) P.glow.spawn({ x: cur.x - dir.x * 0.3 * TS, y: cur.y - dir.y * 0.3 * TS, z: cur.z - dir.z * 0.3 * TS, vx: rand(-0.5, 0.5) * s, vy: -rand(0.5, 1.5) * s, vz: rand(-0.5, 0.5) * s,
          color: u < 0.5 ? spark : dull, size: rand(0.05, 0.11) * s * (1 - 0.6 * u), life: rand(0.15, 0.35), gravity: -3 * s, drag: 1, twinkle: 0.9 });
        if (Math.random() < 0.3) P.smoke.spawn({ x: cur.x, y: cur.y - 0.2 * s, z: cur.z, vx: 0, vy: 0.2 * s, vz: 0, color: smokeC[0], size: 0.35 * s, life: 0.8, gravity: 0, drag: 1, grow: 1 });
      } else {
        // stalled: it tips over, nose down, and drops beside the die
        const u = (t - T_STALL) / (T_LAND - T_STALL);
        cur.lerpVectors(apex, land, u); cur.y = apex.y + (land.y - apex.y) * u * u;
        tube.quaternion.setFromUnitVectors(Y, dir.set(0, 1, 0).lerp(side.clone().setY(-1.4), ease.inOut(clamp01(u * 1.6))).normalize());
        if (Math.random() < 0.4) P.smoke.spawn({ x: cur.x, y: cur.y, z: cur.z, vx: 0, vy: 0.15 * s, vz: 0, color: smokeC[1], size: 0.3 * s, life: 0.7, gravity: 0, drag: 1, grow: 1 });
      }
      tube.position.copy(cur); prev.copy(cur);
      PU.uChar.value = clamp01((t - T_POP) / 0.8);
    });
    // 3) on the table: a bounce, lying on its side, a last cough of smoke and three sad sparks
    this.at(T_LAND, () => {
      this.shake(0.06 * s, 0.15);
      for (let i = 0; i < 10; i++) P.smoke.spawn({ x: land.x + rand(-0.2, 0.2) * s, y: 0.15 * s, z: land.z + rand(-0.2, 0.2) * s, vx: rand(-0.6, 0.6) * s, vy: rand(0.4, 1) * s, vz: rand(-0.6, 0.6) * s,
        color: smokeC[i % 3], size: rand(0.5, 0.9) * s, life: rand(1.1, 1.8), gravity: 0.15, drag: 1.1, grow: 1.4 });
    });
    this.task(T_LAND, END - T_LAND, (p) => {
      const t = T_LAND + p * (END - T_LAND), b = t - T_LAND;
      const hop = b < 0.3 ? Math.sin((b / 0.3) * Math.PI) * 0.25 * s : 0;
      tube.position.copy(land).setY(land.y + hop);
      tube.quaternion.copy(qLand).premultiply(new THREE.Quaternion().setFromAxisAngle(Y, b < 0.5 ? b * 2.5 : 1.25));
      // the fizzle: a few weak sparks out of its end, then nothing
      if (b > 0.5 && b < 1.4 && Math.random() < 0.2) {
        const e = new THREE.Vector3(0, -0.3 * TS, 0).applyQuaternion(tube.quaternion).add(tube.position);
        P.glow.spawn({ x: e.x, y: e.y + 0.05 * s, z: e.z, vx: rand(-0.3, 0.3) * s, vy: rand(0.3, 0.8) * s, vz: rand(-0.3, 0.3) * s, color: dull, size: rand(0.04, 0.07) * s, life: rand(0.3, 0.6), gravity: -2 * s, drag: 1, twinkle: 0.9 });
      }
      if (b > 1.5 && b < 1.6) {                          // "pff": the last gasp
        const e = new THREE.Vector3(0, -0.3 * TS, 0).applyQuaternion(tube.quaternion).add(tube.position);
        P.smoke.spawn({ x: e.x, y: e.y + 0.1 * s, z: e.z, vx: 0, vy: 0.5 * s, vz: 0, color: smokeC[2], size: 0.6 * s, life: 1.4, gravity: 0, drag: 1, grow: 1.6 });
      }
      if (t > END - 0.5) tube.scale.setScalar(TS * Math.max(0.001, (END - t) / 0.5));
    }, () => { this.scene.remove(tube); body.geometry.dispose(); nose.geometry.dispose(); paper.dispose(); });

    // 4) the coal gutters to grey (embarrassed), then catches again
    this.at(T_STALL, () => brand(this, 'brandGutter', 2.6));
    this._dim(0.18, END, 0.7);
    // a thin wisp of smoke off the die while it gutters
    this.task(T_STALL + 0.2, 1.8, () => {
      if (Math.random() < 0.35) P.smoke.spawn({ x: top.x + rand(-0.3, 0.3) * s, y: top.y, z: top.z + rand(-0.3, 0.3) * s, vx: up.x * 0.3 * s, vy: rand(0.5, 0.9) * s, vz: up.z * 0.3 * s,
        color: smokeC[2], size: rand(0.35, 0.55) * s, life: rand(1.2, 1.8), gravity: 0.1, drag: 0.8, grow: 1.3 });
    });
  },
};
