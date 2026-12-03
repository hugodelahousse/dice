// The "necrotic" sculpt kind (damage-necrotic), registered in matter.js's MATTER. Shared machinery comes from matter.js.
import * as THREE from '../vendor/three.module.js';
import { clock } from './sculpt.js';
import { levelFrame, floorDepth, skin, cloud, wispTexture, flakeTexture, halo, rnd } from './matter.js';

export { necrotic };

// =====================================================================================================
// NECROTIC: a die of dead bone. Rot creeps in from its edges as black veins that pulse with a sickly light, the
// bone bruises and crumbles to ash at the corners, and what life is left seeps out of it as pale wisps.
// =====================================================================================================
const NECRO_SKIN = `uniform vec3 uRot; uniform vec3 uBruise; uniform vec3 uGlow; uniform vec3 uGlowHot; uniform float uReach; uniform float uPeriod; uniform float uBeat;
  // a slow heartbeat: lub-dub, then rest
  float heart(float ph){ ph = fract(ph); return exp(-ph * 18.0) + 0.65 * exp(-max(0.0, ph - 0.16) * 16.0) * step(0.16, ph); }
  void main(){
    int fi = faceOf(vP);
    float e = edgeDist(vP, fi), cd = cornerDist(vP);
    vec3 q = vP / uR;
    float t = uTime;
    // the rot breathes: creeping in, then grudgingly back
    float breath = 0.5 - 0.5 * cos(6.2832 * t / uPeriod);
    float reach = uReach * (0.8 + 0.4 * breath);
    float jag = (fbm(q * 6.0 + 2.0) - 0.5) * 0.1;
    // charred, rotted rim along every edge, heavier at the corners
    float rim = 1.0 - smoothstep(reach * 0.25, reach, e + jag);
    rim = max(rim, 1.0 - smoothstep(reach * 0.6, reach * 2.6, cd + jag));
    // veins: a branching network spreading in from the rim
    vec3 w = q * 2.4 + vec3(fbm(q * 2.2), fbm(q * 2.2 + 4.0), fbm(q * 2.2 + 8.0)) * 1.6;
    float r1 = ridge(w), r2 = ridge(w * 2.1 + 5.0);
    float core = max(pow(max(0.0, r1), 34.0), pow(max(0.0, r2), 44.0) * 0.75);   // the vein itself
    float halo = max(pow(max(0.0, r1), 14.0), pow(max(0.0, r2), 20.0) * 0.6);      // dead bone around it
    float tendril = 1.0 - smoothstep(reach * 0.9, reach * 3.4 + 0.05 * breath, e + jag * 2.0);
    core *= tendril; halo *= tendril;
    // the pulse: each heartbeat surges out from the corners along the veins
    // a smooth 'flow' field: along any vein it rises steadily, so each heartbeat travels down the veins
    float flow = fbm(q * 1.3 + 7.0) * 3.0 + fbm(w * 0.6) * 1.2;
    float beat = heart(t / uBeat - flow);
    float mott = fbm(q * 9.0);
    vec3 c = mix(uBruise, uRot, smoothstep(0.35, 0.95, rim + mott * 0.25));
    float a = rim * (0.55 + 0.45 * mott);
    c = mix(c, uRot, halo * 0.7);
    a = max(a, halo * 0.6);
    // glowing vein: dim sickly green at rest, white-hot green on the beat (blooms)
    vec3 vein = mix(uGlow * 0.55, uGlowHot * 2.6, beat);
    c = mix(c, vein, core);
    a = max(a, core);
    // pitting at the corners: bone crumbling away
    vec3 pp = q * 22.0; vec3 pi = floor(pp); vec3 pf = fract(pp) - 0.5;
    float pit = smoothstep(0.3, 0.12, length(pf - (h3(pi) - 0.5) * 0.3)) * step(0.5, h3(pi + 9.0).x) * (1.0 - smoothstep(0.0, 0.2, cd));
    c = mix(c, uRot * 0.3, pit * (1.0 - core)); a = max(a, pit);
    gl_FragColor = vec4(c, clamp(a, 0.0, 1.0));
  }`;

function necrotic(poly, o, geometry) {
  const g = new THREE.Group();
  const k = poly.R / 1.25;
  g.add(skin(poly, geometry, NECRO_SKIN, {
    uRot: { value: new THREE.Color(o.rot || '#120e0a') }, uBruise: { value: new THREE.Color(o.bruise || '#5a4a30') },
    uGlow: { value: new THREE.Color(o.glow || '#5dff7a') }, uGlowHot: { value: new THREE.Color(o.glowHot || '#d8ffc0') },
    uReach: { value: o.reach ?? 0.16 }, uPeriod: { value: o.period ?? 7 }, uBeat: { value: o.beat ?? 1.7 },
  }, { scale: 1.004 }));
  g.children[0].layers.enableAll(); // the veins bloom in Dice So Nice

  const lv = levelFrame(g);
  // ash flaking off the corners and drifting down; pale wisps of life seeping out and rising
  const NA = 30, ash = cloud(NA, { tex: flakeTexture(), order: 15 });
  const NW = 16, wisps = cloud(NW, { tex: wispTexture(), additive: true, order: 16 });
  lv.add(ash, wisps);
  const A = Array.from({ length: NA }, () => ({ age: rnd(0, 3), life: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, rot: 0, spin: 0 }));
  const W = Array.from({ length: NW }, () => ({ age: rnd(0, 4), life: 1, p: new THREE.Vector3(), s: 0, rot: 0 }));
  const ac = new THREE.Color(o.ash || '#2a2520'), wc = new THREE.Color(o.wisp || '#9effb0');
  const down = new THREE.Vector3(), inv = new THREE.Matrix4(), wq = new THREE.Quaternion(), vtmp = new THREE.Vector3();
  let last = null;
  ash.onBeforeRender = (renderer, scene, camera) => {
    lv.level();
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    inv.copy(g.matrixWorld).invert();
    down.set(0, -1, 0).transformDirection(inv);
    const floor = floorDepth(poly, down);
    g.getWorldQuaternion(wq);
    // corners in the level frame (rotate the die's corners by its world rotation)
    const corner = () => vtmp.copy(poly.verts[Math.floor(Math.random() * poly.verts.length)]).applyQuaternion(wq);
    A.forEach((a, i) => {
      a.age += dt;
      if (a.age > a.life || a.p.y < -floor) {
        a.age = 0; a.life = rnd(1.6, 3);
        a.p.copy(corner()).multiplyScalar(rnd(0.85, 1)); a.v.set(rnd(-0.25, 0.25), rnd(-0.05, 0.15), rnd(-0.25, 0.25)).multiplyScalar(k);
        a.s = rnd(0.025, 0.06) * poly.R; a.rot = rnd(0, 6); a.spin = rnd(-3, 3);
      }
      a.v.y -= 0.35 * k * dt; a.v.multiplyScalar(1 - 1.2 * dt);
      a.p.addScaledVector(a.v, dt);
      const u = a.age / a.life;
      ash.fill(i, a.p.x + Math.sin(t * 3 + i) * 0.02 * k, Math.max(-floor + 0.01, a.p.y), a.p.z, ac.r, ac.g, ac.b, Math.min(1, u * 6) * (1 - u) * 0.95, a.s, a.rot + a.spin * a.age);
    });
    ash.flush(renderer, camera);
    W.forEach((w, i) => {
      w.age += dt;
      if (w.age > w.life) { w.age = 0; w.life = rnd(2.5, 4); w.p.copy(corner()).multiplyScalar(0.7); w.s = rnd(0.35, 0.6) * poly.R; w.rot = rnd(0, 6); }
      const u = w.age / w.life;
      const y = w.p.y + u * poly.R * 1.6;
      wisps.fill(i, w.p.x * (1 + u * 0.4) + Math.sin(t + i) * 0.1 * k, y, w.p.z * (1 + u * 0.4), wc.r, wc.g, wc.b, Math.sin(Math.PI * u) * (o.wispAlpha ?? 0.09), w.s * (0.6 + u), w.rot + u * 1.5);
    });
    wisps.flush(renderer, camera);
  };
  g.mixer = { update() {} };
  return g;
}
