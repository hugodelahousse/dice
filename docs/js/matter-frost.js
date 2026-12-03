// The "frost" sculpt kind (damage-frost), registered in matter.js's MATTER. Shared machinery comes from matter.js.
import * as THREE from '../vendor/three.module.js';
import { clock, glowTexture } from './sculpt.js';
import { levelFrame, floorDepth, volume, skin, cloud, wispTexture, rnd } from './matter.js';

export { frost };

// =====================================================================================================
// FROST: a die carved out of glacial ice. Fracture planes and trapped air deep inside, rime feathering in from its
// edges, a fur of freezer-burn ice crystals standing up off its faces (thick at the edges, thin over the numerals), and cold mist pouring off it.
// =====================================================================================================
const FROST_VOLUME = `vec3 sampleK(vec3 q, vec3 p){
    // fracture planes: thin bright walls between cells, a few of them, fixed in the ice
    vec3 fp = q * 1.25 + 4.1; vec3 i = floor(fp), f = fract(fp); float d1 = 8.0, d2 = 8.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 gg = vec3(float(x), float(y), float(z)); vec3 r = gg + h3(i + gg) - f; float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
    float gap = sqrt(d2) - sqrt(d1);
    float wall = 1.0 - smoothstep(0.0, 0.045, gap);
    float veil = fbm(q * 3.0 + 1.7);
    wall *= smoothstep(0.3, 0.7, veil);                   // planes fade in and out, like real cleavage
    float sheen = (1.0 - smoothstep(0.0, 0.25, gap)) * 0.25 * veil; // milky haze along each fracture
    // trapped air: strings of tiny bubbles
    vec3 bp = q * 11.0; vec3 bi = floor(bp); vec3 bf = fract(bp) - 0.5 - (h3(bi) - 0.5) * 0.7;
    float bub = smoothstep(0.1, 0.03, length(bf)) * step(0.86, h3(bi + 2.0).y);
    // a slow glint wandering through the ice
    float glint = pow(max(0.0, fn(q * 2.2 + vec3(uTime * 0.15, -uTime * 0.1, uTime * 0.07))), 6.0);
    float depth = smoothstep(0.0, 1.0, length(q));
    vec3 c = mix(uC3, uC2, 0.15 + 0.6 * depth);           // deeper blue at the heart
    c += uC1 * (fbm(q * 1.6) - 0.4) * 0.3;
    c += uC0 * (wall * 1.6 + sheen + bub * 1.2 + glint * 0.5);
    return c;
  }`;

const FROST_SKIN = `uniform vec3 uRime; uniform float uReach; uniform float uBreath;
  void main(){
    int fi = faceOf(vP);
    float e = edgeDist(vP, fi), cd = cornerDist(vP);
    vec3 q = vP / uR;
    // feathery hoarfrost: ridged, branching noise, growing in from the edges and thickest at the corners
    float fern = pow(max(0.0, ridge(q * 9.0 + fbm(q * 4.0) * 1.5)), 3.0) * 0.6 + pow(max(0.0, ridge(q * 21.0 + 2.3)), 5.0) * 0.5;
    float grow = uReach * (0.85 + 0.15 * sin(uTime * 0.5 + fbm(q * 2.0) * 6.0) * uBreath);
    float field = max(1.0 - smoothstep(0.0, grow, e - 0.04 * fbm(q * 7.0)), 1.0 - smoothstep(0.0, grow * 2.4, cd - 0.05));
    float frost = clamp(field * (0.35 + fern * 1.4), 0.0, 1.0);
    // glitter: tiny facets catching the light, changing as the die turns
    vec3 sp = q * 40.0; vec3 si = floor(sp); vec3 sr = h3(si);
    float tw = pow(max(0.0, dot(normalize(sr - 0.5), normalize(vWV + vWN))), 30.0) * step(0.6, sr.x);
    float spark = smoothstep(0.35, 0.0, length(fract(sp) - 0.5)) * tw * (0.3 + field);
    float fres = pow(1.0 - abs(dot(normalize(vWN), normalize(vWV))), 3.0);
    vec3 c = uRime * (0.85 + 0.6 * spark);
    gl_FragColor = vec4(c, clamp(frost * 0.85 + spark * 0.9 + fres * 0.18, 0.0, 1.0));
  }`;

/** A frost needle lying on a face: a flat, faceted blade from y=0 to y=1, widest a third of the way along, with a
 * low ridge down its spine (z up off the face), so it catches the light like a real ice crystal. */
function needleGeometry() {
  const B = [0, 0, 0], T = [0, 1, 0], L = [-0.5, 0.32, 0], R = [0.5, 0.32, 0], S = [0, 0.32, 1], S2 = [0, 0.7, 0.55];
  const pos = [B, R, S, R, S2, S, R, T, S2, T, L, S2, L, S, S2, L, B, S].flat();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Seeded random from a die's shape, so the same die always grows the same frost. */
function seeded(n) {
  let s = (n * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

function frost(poly, o, geometry) {
  const g = new THREE.Group();
  const cols = o.colors || ['#f4fbff', '#8fd0ff', '#1d5d93', '#010812'];
  const k = poly.R / 1.25;
  g.add(volume(poly, geometry, FROST_VOLUME, cols, o));
  g.add(skin(poly, geometry, FROST_SKIN, {
    uRime: { value: new THREE.Color(o.rime || '#f4fbff') }, uReach: { value: o.reach ?? 0.09 }, uBreath: { value: o.breath ?? 1 },
  }, { scale: 1.004 }));

  // freezer burn: a thick fur of tiny ice crystals standing up off every face, heaviest along the edges and corners and
  // on the side the cold hit, in drifts (noise), thinning toward the middle of each face so the numeral stays
  const rand = seeded(poly.verts.length * 7 + poly.planes.length * 13 + 3);
  const wind = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
  const density = o.crystals ?? 1, R = poly.R, tol = 1e-3 * R, mats = [];
  const noise3 = (v) => { const a = Math.sin(v.x * 7.1 + v.y * 3.3) + Math.sin(v.y * 6.3 - v.z * 4.7) + Math.sin(v.z * 5.9 + v.x * 2.9); return 0.5 + a / 6; };
  const Z = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion(), spin = new THREE.Quaternion(), sc = new THREE.Vector3(), P = new THREE.Vector3();
  for (const pl of poly.planes) {
    const vs = poly.verts.filter((v) => Math.abs(pl.n.dot(v) - pl.d) < tol);
    if (vs.length < 3) continue;
    const n = pl.n, ctr = vs.reduce((acc, v) => acc.add(v), new THREE.Vector3()).divideScalar(vs.length);
    const ax = vs[0].clone().sub(ctr).normalize(), ay = n.clone().cross(ax);
    const V = vs.map((v) => { const d = v.clone().sub(ctr); return [d.dot(ax), d.dot(ay)]; }).sort((p, r) => Math.atan2(p[1], p[0]) - Math.atan2(r[1], r[0]));
    const E = V.map((p, i) => { const r2 = V[(i + 1) % V.length], dx = r2[0] - p[0], dy = r2[1] - p[1], l = Math.hypot(dx, dy); let nx = dy / l, ny = -dx / l; if (-(p[0] * nx + p[1] * ny) < 0) { nx = -nx; ny = -ny; } return { p, nx, ny }; });
    const edgeDist = (x, y) => Math.min(...E.map((e) => (x - e.p[0]) * e.nx + (y - e.p[1]) * e.ny));
    const inr = edgeDist(0, 0), span = Math.max(...V.map((p) => Math.hypot(p[0], p[1])));
    const lee = 0.35 + 0.65 * (0.5 + 0.5 * n.dot(wind));
    const target = Math.round((o.fur ?? 260) * density * (inr / (0.3 * R)) ** 2 * lee);
    for (let tries = 0, made = 0; made < target && tries < target * 6; tries++) {
      const x = (rand() * 2 - 1) * span, y = (rand() * 2 - 1) * span, e = edgeDist(x, y);
      if (e < 0.004 * R) continue;
      P.copy(ctr).addScaledVector(ax, x).addScaledVector(ay, y);
      const toEdge = 1 - Math.min(1, e / inr);                         // 1 at the edge, 0 in the middle
      const drift = noise3(P.clone().multiplyScalar(3 / R));
      const w = Math.pow(toEdge, 1.3) * (0.45 + 0.9 * drift) + 0.06;
      if (rand() > w) continue;
      made++;
      const h = R * (0.012 + 0.05 * Math.pow(rand(), 2.2)) * (0.5 + toEdge) * (0.7 + 0.6 * drift);
      // stands up off the face, leaning every which way (crystals grow toward the cold, not tidily)
      const dir = n.clone().multiplyScalar(0.9).add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(1.5)).normalize();
      if (dir.dot(n) < 0.25) dir.addScaledVector(n, 0.6).normalize();
      q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir).multiply(spin.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2));
      P.addScaledVector(n, -0.004 * R);                                 // rooted in the surface
      mats.push(new THREE.Matrix4().compose(P.clone(), q.clone(), sc.set(h * (0.35 + 0.4 * rand()), h, h * (0.12 + 0.1 * rand()))));
    }
  }
  const ice = new THREE.MeshPhysicalMaterial({
    color: o.crystalColor || '#f2f9ff', roughness: 0.35, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.2,
    specularIntensity: 1, flatShading: true, transparent: true, opacity: 0.9,   // no emissive: it would switch Dice So Nice's (costly) glow pipeline on
  });
  if (mats.length) {
    const crystals = new THREE.InstancedMesh(needleGeometry(), ice, mats.length);
    mats.forEach((m, i) => crystals.setMatrixAt(i, m));
    crystals.name = 'hoarfrost';
    g.add(crystals);
  }

  // cold mist pouring off the die and creeping across the table, plus a glitter of diamond dust
  const lv = levelFrame(g);
  const NM = 16, mist = cloud(NM, { tex: wispTexture(), order: 15 });
  const ND = 10, dust = cloud(ND, { tex: glowTexture(), additive: true, order: 16 });
  lv.add(mist, dust);
  const M = Array.from({ length: NM }, () => ({ age: rnd(0, 4), life: 1, a: 0, r0: 0, y0: 0, s: 0, rot: 0 }));
  const D = Array.from({ length: ND }, () => ({ age: rnd(0, 3), life: 1, p: new THREE.Vector3(), v: new THREE.Vector3() }));
  const mc = new THREE.Color(o.mist || '#dff3ff'), down = new THREE.Vector3(), inv = new THREE.Matrix4();
  let last = null;
  mist.onBeforeRender = (renderer, scene, camera) => {
    lv.level();
    const t = clock(), dt = last == null ? 0 : Math.min(0.05, t - last); last = t;
    inv.copy(g.matrixWorld).invert();
    down.set(0, -1, 0).transformDirection(inv);
    const floor = floorDepth(poly, down);
    M.forEach((m, i) => {
      m.age += dt;
      if (m.age > m.life) { m.age = 0; m.life = rnd(3, 5); m.a = rnd(0, Math.PI * 2); m.r0 = poly.R * rnd(0.3, 0.8); m.y0 = rnd(-0.2, 0.5) * poly.R; m.s = rnd(0.6, 1.0) * poly.R; m.rot = rnd(0, 6); }
      const u = m.age / m.life;
      // spills down the sides, then spreads out low across the table
      const fall = Math.min(1, u * 2.2);
      const y = Math.max(-floor + 0.15 * poly.R, m.y0 - (m.y0 + floor) * fall * fall);
      const r = m.r0 + poly.R * 1.5 * Math.max(0, u - 0.25);
      const alpha = Math.sin(Math.PI * u) * (o.mistAlpha ?? 0.07);
      mist.fill(i, Math.cos(m.a) * r, y, Math.sin(m.a) * r, mc.r, mc.g, mc.b, alpha, m.s * (0.8 + 1.2 * u), m.rot + u);
    });
    mist.flush(renderer, camera);
    D.forEach((d, i) => {
      d.age += dt;
      if (d.age > d.life) { d.age = 0; d.life = rnd(1.5, 3); d.p.set(rnd(-1, 1), rnd(0, 1), rnd(-1, 1)).multiplyScalar(poly.R * 1.2); d.v.set(rnd(-0.1, 0.1), rnd(-0.15, -0.05), rnd(-0.1, 0.1)).multiplyScalar(k); }
      d.p.addScaledVector(d.v, dt);
      const u = d.age / d.life, tw = Math.max(0, Math.sin(t * 13 + i * 3.1));
      dust.fill(i, d.p.x, d.p.y, d.p.z, 0.85, 0.95, 1, Math.sin(Math.PI * u) * tw * 0.6, 0.05 * poly.R);
    });
    dust.flush(renderer, camera);
  };
  g.mixer = { update() {} };
  return g;
}
