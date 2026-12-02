// =====================================================================================================
// ELANDAR: crit / fumble set pieces for the Elandar set. Methods here are mixed into SetPieces (fx3d.js), so
// inside them `this` is the SetPieces instance: this.flash, this.shake, this.task, this.at, this.sprite, this.particles,
// this.scene, this.die, this._dim, this._dieFrame, this.shockwave, this._floorDisc, this.remove, this._disposeGroup…
// Shared helpers come from fx3d.js as `fxKit` (rand, ease, clamp01, logDepthShader, glowMat, polyTube, jagged,
// buildWarhammer, buildRapier, mergeGeometries, lightBlend…). fx3d.js imports this file and we import it back (a
// cycle): only touch fxKit inside the methods, never at the top level.
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { fxKit } from './fx3d.js';
import { sharedLeaf, leafMaterial } from './matter-elandar.js';

/** The die's own gale (matter-elandar), if it has one. */
function dieGale(die) {
  let g = null;
  die?.traverse?.((o) => { if (o.userData?.gale) g = o.userData.gale; });
  return g;
}

/** Elandar's Staff of Striking: dark oiled walnut, iron bands and iron-shod ends. Striking end at the origin, the
 * haft along +y. `glow` is an additive gold sleeve over the striking end (the staff glows on a hit). */
function buildStaff(R) {
  const { lightBlend } = fxKit;
  const L = R * 3.6, r = R * 0.075;
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: '#4a3220', roughness: 0.42, metalness: 0 });
  const iron = new THREE.MeshStandardMaterial({ color: '#77736b', roughness: 0.32, metalness: 0.9 });
  const haft = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.92, r, L, 12).translate(0, L / 2, 0), wood);
  g.add(haft);
  for (const [y, h] of [[0.0, 0.05], [0.16, 0.025], [0.36, 0.02], [0.64, 0.02], [0.84, 0.025], [0.95, 0.05]]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.22, r * 1.22, L * h, 12).translate(0, L * (y + h / 2), 0), iron);
    g.add(b);
  }
  const glowM = lightBlend(new THREE.MeshBasicMaterial({ color: '#ffcf6a', transparent: true, opacity: 0, depthWrite: false }));
  const glow = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.45, r * 1.45, L * 0.22, 12).translate(0, L * 0.11, 0), glowM);
  glow.renderOrder = 9;
  g.add(glow);
  g.userData = { L, glow: glowM };
  g.traverse((o) => { o.frustumCulled = false; });
  return g;
}

/** A tomato, a bite out of it (flesh and seeds showing), its calyx on top. Radius 1, bite toward +x+y. */
function buildTomato() {
  const geo = new THREE.SphereGeometry(1, 48, 32);
  const p = geo.attributes.position, col = [], v = new THREE.Vector3(), n = new THREE.Vector3();
  const bite = new THREE.Vector3(0.75, 0.55, 0.3).normalize(), C = bite.clone().multiplyScalar(1.22);
  const red = new THREE.Color('#b8281a'), red2 = new THREE.Color('#d24a22'), flesh = new THREE.Color('#ef8b55'), seed = new THREE.Color('#f6d684'), core = new THREE.Color('#f7b27a');
  const ax = new THREE.Vector3(0, 1, 0).cross(bite).normalize(), ay = bite.clone().cross(ax);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); n.copy(v).normalize();
    // lobes and a squat shape with a dimple round the stem
    const phi = Math.atan2(n.z, n.x), st = Math.sqrt(1 - n.y * n.y);
    let r = 1 + 0.028 * Math.cos(5 * phi) * st * st - 0.1 * Math.exp(-((1 - n.y) * 9));
    v.copy(n).multiplyScalar(r); v.y *= 0.82;
    c.copy(red).lerp(red2, 0.5 + 0.5 * Math.sin(phi * 5 + n.y * 3) * 0.6);
    // the bite: scooped by a scalloped sphere (tooth marks round its rim)
    const d = v.clone().sub(C), psi = Math.atan2(d.dot(ay), d.dot(ax));
    const br = 0.66 * (1 + 0.07 * Math.cos(7 * psi));
    if (d.length() < br) {
      v.copy(C).addScaledVector(d.normalize(), br);
      const depth = v.length();
      c.copy(flesh).lerp(core, Math.max(0, 0.9 - depth) * 2);
      if (Math.random() < 0.12) c.copy(seed);
    }
    p.setXYZ(i, v.x, v.y, v.z);
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.26, metalness: 0 })));
  const green = new THREE.MeshStandardMaterial({ color: '#4d6a28', roughness: 0.6, side: THREE.DoubleSide });
  for (let i = 0; i < 5; i++) {
    const sep = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.62, 5).rotateZ(-Math.PI / 2).translate(0.31, 0, 0).scale(1, 0.25, 1), green);
    sep.rotation.y = (i / 5) * Math.PI * 2 + 0.3; sep.rotation.z = -0.25; sep.position.y = 0.72;
    g.add(sep);
  }
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.32, 6).translate(0, 0.16, 0), green);
  stem.position.y = 0.72; stem.rotation.z = 0.35;
  g.add(stem);
  g.userData.bite = bite;
  g.traverse((o) => { o.frustumCulled = false; });
  return g;
}

/** Additive streak along a curve (uv.x along it), a bright head racing along with a tail behind. */
function streakMaterial(color) {
  const { lightBlend, logDepthShader } = fxKit;
  return lightBlend(logDepthShader({
    uniforms: { uColor: { value: new THREE.Color(color) }, uHead: { value: 0 }, uA: { value: 1 }, uTail: { value: 10 } },
    vertexShader: 'varying vec2 vU; varying vec3 vN; varying vec3 vV; void main(){ vU = uv; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uColor; uniform float uHead; uniform float uA; uniform float uTail; varying vec2 vU; varying vec3 vN; varying vec3 vV;
      void main(){
        float f = pow(abs(dot(normalize(vN), normalize(vV))), 1.5);
        float d = uHead - vU.x;
        float tail = d >= 0.0 ? exp(-d * uTail) : exp(d * 80.0);
        float a = clamp(f * tail * uA, 0.0, 1.0);
        gl_FragColor = vec4(uColor * (1.0 + 0.6 * exp(-d * 30.0)), a);
      }`,
    transparent: true, depthWrite: false,
  }));
}

export const fxElandar = {
  /**
   * NAT 20: FLURRY OF BLOWS. Time stops (the die's gale freezes, its leaves hang in the air, afterimages of the die
   * smear behind it); then the Staff of Striking lands seven blows from seven sides in a second, each a gold spark
   * burst with the staff's afterimages streaking behind it, the last one straight down; the die's vortex erupts into a
   * tornado of autumn leaves wound with racing streaks of wind; and Step of the Wind blows it all out across the table.
   */
  _galeFlurry(pos, c) {
    const { rand, ease, clamp01, lightBlend } = fxKit;
    const k = c.intensity ?? 1;
    const cols = c.colors?.length >= 3 ? c.colors : ['#fff1c8', '#e7b866', '#c9562a'];
    const [white, gold] = cols;
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale;
    const gale = dieGale(this.die);
    const camP = this.local(this.camera);
    const T_FLURRY = 0.5, T_TORNADO = 1.62, T_RELEASE = 2.95, T_END = 3.8;
    this._dim(0.45, T_END, 0.82);

    // ---- beat 1: time stops ----
    gale?.freeze(T_FLURRY);
    const mesh = this.die?.isMesh ? this.die : this.die?.getObjectByProperty?.('isMesh', true);
    const ghostDie = (offset, op, life, color = '#f3e7c6') => {
      if (!mesh?.geometry) return;
      const gm = this._ghost(mesh.geometry, color, op);
      gm.material.depthWrite = false;
      gm.position.copy(pos).add(offset); gm.quaternion.copy(frame.quaternion); gm.scale.setScalar(frame.scale);
      this.scene.add(gm);
      this.task(0, life, (p) => { gm.material.uniforms.uOpacity.value = op * (1 - p) * (1 - p); }, () => this.remove(gm));
    };
    // afterimages: the die smeared back along the way it came in, held, then gone when time restarts
    const smear = new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)).normalize();
    for (let i = 1; i <= 4; i++) this.at(0.02 * i, () => ghostDie(smear.clone().multiplyScalar(R * 0.42 * i), 0.3 / i, T_FLURRY + 0.1));
    // dust and gold leaf hanging motionless in the air
    for (let i = 0; i < 40 * k; i++) {
      const a = rand(0, Math.PI * 2), r = R * rand(1.2, 3.2);
      this.particles.glow.spawn({ x: pos.x + Math.cos(a) * r, y: rand(0.2, 2.6) * R, z: pos.z + Math.sin(a) * r, color: new THREE.Color(Math.random() < 0.5 ? white : gold), size: rand(0.03, 0.07) * R, life: T_FLURRY + rand(0, 0.2), gravity: 0, drag: 0, twinkle: 0.3 });
    }

    // ---- beat 2: the flurry ----
    const staff = buildStaff(R);
    staff.visible = false;
    this.scene.add(staff);
    const Y = new THREE.Vector3(0, 1, 0);
    const ghostMat = () => lightBlend(new THREE.MeshBasicMaterial({ color: gold, transparent: true, opacity: 0, depthWrite: false }));
    const ghostGeo = new THREE.CylinderGeometry(R * 0.09, R * 0.09, staff.userData.L, 8).translate(0, staff.userData.L / 2, 0);
    const N = 7;
    const times = [0, 0.13, 0.25, 0.36, 0.47, 0.6, 0.86];
    const base = rand(0, Math.PI * 2);
    for (let i = 0; i < N; i++) {
      const last = i === N - 1;
      const th = base + i * 2.4;
      const d = last ? new THREE.Vector3(Math.cos(th) * 0.25, 1, Math.sin(th) * 0.25).normalize() : new THREE.Vector3(Math.cos(th), rand(0.35, 0.8), Math.sin(th)).normalize();
      const side = new THREE.Vector3().crossVectors(d, Y).normalize();
      if (side.lengthSq() < 0.1) side.set(1, 0, 0);
      const hit = pos.clone().addScaledVector(d, R * 0.92);
      const from = pos.clone().addScaledVector(d, R * 4.2).addScaledVector(side, R * (i % 2 ? 1.6 : -1.6));
      const away = pos.clone().addScaledVector(d, R * 2.2).addScaledVector(side, R * (i % 2 ? -0.9 : 0.9));
      const t0 = T_FLURRY + times[i];
      const swing = last ? 0.16 : 0.08;
      const place = (p, out) => {
        // the striking end travels from -> hit -> away; the haft trails back behind it, along where it came from
        const tip = p < 1 ? from.clone().lerp(hit, ease.in(p)) : hit.clone().lerp(away, ease.out(p - 1));
        const back = (p < 1 ? from.clone().addScaledVector(d, R * 1.5) : away.clone().addScaledVector(d, R * 2.5)).sub(tip).normalize();
        out.position.copy(tip); out.quaternion.setFromUnitVectors(Y, back);
      };
      // afterimages of the staff along its swing
      const trail = [0.35, 0.6, 0.8].map(() => { const m = new THREE.Mesh(ghostGeo, ghostMat()); m.renderOrder = 8; m.frustumCulled = false; m.visible = false; this.scene.add(m); return m; });
      this.task(t0, swing, (p) => {
        staff.visible = true;
        place(p, staff);
        staff.userData.glow.opacity = 0.1 + 0.2 * p;
        trail.forEach((m, j) => { m.visible = true; place(Math.max(0, p - (j + 1) * 0.2), m); m.material.opacity = 0.22 * (1 - j * 0.3); });
      }, () => {
        // HIT
        staff.userData.glow.opacity = 0.45;
        const kk = last ? 1.8 : 1;
        this.shake((last ? 0.5 : 0.14) * k, last ? 0.45 : 0.12);
        const fl = this.sprite('glow', gold, { additive: true, size: R * 1.5 * kk, order: 10, depthTest: false });
        fl.position.copy(hit);
        this.task(0, last ? 0.35 : 0.16, (p) => { fl.material.opacity = (1 - p) * 0.9; fl.scale.setScalar(R * (1.2 + p * 1.6) * kk); }, () => this.remove(fl));
        for (let j = 0; j < (last ? 60 : 20) * k; j++) {
          const v = d.clone().multiplyScalar(rand(0.5, 1.5)).add(new THREE.Vector3(rand(-1, 1), rand(-0.3, 1), rand(-1, 1))).normalize().multiplyScalar(rand(3, 9) * R * (last ? 1.3 : 1));
          this.particles.glow.spawn({ x: hit.x, y: hit.y, z: hit.z, vx: v.x, vy: v.y, vz: v.z, color: new THREE.Color(Math.random() < 0.4 ? white : gold), size: rand(0.03, 0.07) * R, life: rand(0.25, 0.6), gravity: 9 * R, drag: 3, twinkle: 0.3 });
        }
        // the die, knocked: a pale afterimage shoved off the blow
        ghostDie(d.clone().multiplyScalar(-R * (last ? 0.35 : 0.22)), last ? 0.5 : 0.35, 0.28, white);
        if (last) gale?.surge(1.6 * k);
        this.task(0, 0.14, (p) => {
          place(1 + p, staff);
          staff.userData.glow.opacity = 0.45 * (1 - p);
          trail.forEach((m, j) => { place(Math.max(0, 1 - (j + 1) * 0.15 * (1 - p)), m); m.material.opacity = 0.22 * (1 - j * 0.3) * (1 - p); });
        }, () => { staff.visible = !last && false; trail.forEach((m) => { this.scene.remove(m); m.material.dispose(); }); });
      });
    }
    this.at(T_TORNADO + 0.05, () => { this._disposeGroup(staff); ghostGeo.dispose(); });

    // ---- beat 3: the leaf tornado ----
    const NL = Math.round(170 * k);
    const leaves = new THREE.InstancedMesh(sharedLeaf(), leafMaterial(), NL);
    leaves.frustumCulled = false; leaves.renderOrder = 6;
    const lc = (c.leafColors || ['#c9562a', '#d9822b', '#e7b866', '#8a3b1c', '#7d8a3a', '#b5541c', '#e0a43a']).map((x) => new THREE.Color(x));
    const L = Array.from({ length: NL }, (_, i) => ({
      born: rand(0, 0.5), a: rand(0, Math.PI * 2), w: rand(5, 9), climb: rand(1.6, 3.4) * R, jit: rand(-0.25, 0.25) * R, size: rand(0.22, 0.36) * R,
      ax: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), tr: rand(4, 12), out: rand(4, 9) * R, up: rand(-0.5, 2) * R,
    }));
    L.forEach((l, i) => leaves.setColorAt(i, lc[i % lc.length]));
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), zero = new THREE.Vector3(0, 0, 0);
    leaves.visible = false;
    this.scene.add(leaves);
    // streaks of wind wound round the funnel
    const helices = [];
    for (let h = 0; h < 6; h++) {
      const pts = [], turns = rand(1.6, 2.4), a0 = rand(0, Math.PI * 2), top = rand(3.5, 5.5) * R;
      for (let i = 0; i <= 60; i++) {
        const u = i / 60, y = u * top, r = R * (1.05 + 0.55 * y / R * 0.5) + R * 0.1 * Math.sin(u * 9 + h);
        const a = a0 + u * turns * Math.PI * 2;
        pts.push(new THREE.Vector3(pos.x + Math.cos(a) * r, Math.max(0.05, y), pos.z + Math.sin(a) * r));
      }
      const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, R * rand(0.018, 0.032), 5, false), streakMaterial(h % 3 ? '#f3e7c6' : gold));
      m.frustumCulled = false; m.renderOrder = 9; m.visible = false;
      m.userData = { d0: rand(0, 0.4), sp: rand(1.1, 1.7) };
      this.scene.add(m); helices.push(m);
    }
    const dur = T_END - T_TORNADO;
    this.task(T_TORNADO - 0.2, dur + 0.2, (p) => {
      const t = p * (dur + 0.2) - 0.2;                 // seconds since the tornado began
      const rel = t - (T_RELEASE - T_TORNADO);         // seconds since the release
      leaves.visible = true;
      L.forEach((l, i) => {
        const age = t + 0.2 - l.born;
        if (age < 0) { leaves.setMatrixAt(i, M.compose(pos, Q.identity(), S.copy(zero))); return; }
        const climb = Math.min(age * l.climb, 5.2 * R);
        const ang = l.a + age * l.w * (1 - 0.3 * climb / (5.2 * R));
        let r = R * 1.1 + climb * 0.42 + l.jit;
        let y = 0.1 * R + climb;
        let s = l.size * Math.min(1, age * 4);
        if (rel > 0) {
          // Step of the Wind: flung out across the table
          const e = ease.out(clamp01(rel / 0.85));
          r += l.out * e; y += l.up * e - 2.5 * R * Math.max(0, rel - 0.4) ** 2;
          s *= 1 - clamp01((rel - 0.45) / 0.4);
        }
        P.set(pos.x + Math.cos(ang) * r, Math.max(0.02, y), pos.z + Math.sin(ang) * r);
        Q.setFromAxisAngle(l.ax, age * l.tr);
        leaves.setMatrixAt(i, M.compose(P, Q, S.setScalar(Math.max(0, s))));
      });
      leaves.instanceMatrix.needsUpdate = true;
      helices.forEach((m) => {
        const u = m.material.uniforms, a = t - m.userData.d0;
        m.visible = a > 0;
        u.uHead.value = (a * m.userData.sp) % 1.6;
        u.uA.value = (rel > 0 ? Math.max(0, 1 - rel / 0.4) : Math.min(1, a * 4)) * 0.85;
      });
    }, () => {
      this.scene.remove(leaves); leaves.material.dispose(); leaves.dispose();
      helices.forEach((m) => { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); });
    });
    this.at(T_TORNADO, () => {
      gale?.surge(1.8 * k);
      this.shake(0.12 * k, 0.6);
      for (let i = 0; i < 8 * k; i++) {
        const a = rand(0, Math.PI * 2);
        this.particles.smoke.spawn({ x: pos.x + Math.cos(a) * R, y: 0.2 * R, z: pos.z + Math.sin(a) * R, vx: -Math.sin(a) * 4 * R + Math.cos(a) * R, vy: rand(1, 3) * R, vz: Math.cos(a) * 4 * R + Math.sin(a) * R, color: new THREE.Color('#6d6853'), size: rand(0.5, 0.8) * R, life: rand(0.6, 0.9), gravity: 0, drag: 1.2, grow: 1.2, spin: 4, cx: pos.x, cz: pos.z });
      }
    });

    // ---- beat 4: Step of the Wind ----
    this.at(T_RELEASE, () => {
      this.shake(0.28 * k, 0.4);
      gale?.surge(1.2 * k);
      for (let i = 0; i < 90 * k; i++) {
        const a = rand(0, Math.PI * 2), sp = rand(6, 13) * R, y = rand(0.1, 2.5) * R;
        this.particles.glow.spawn({ x: pos.x + Math.cos(a) * R, y, z: pos.z + Math.sin(a) * R, vx: Math.cos(a) * sp, vy: rand(-0.5, 1) * R, vz: Math.sin(a) * sp, color: new THREE.Color(Math.random() < 0.6 ? '#f3e7c6' : gold), size: rand(0.025, 0.05) * R, life: rand(0.35, 0.7), gravity: 0, drag: 2.5, twinkle: 0 });
      }
      for (let e = 0; e < 3; e++) this.at(0.15 + e * 0.2, () => this.particles.play('motes', pos, { colors: [gold, white], count: Math.round(18 * k), speed: 1, life: 1.6, size: 0.05 }));
    });
  },

  /**
   * NAT 1: the wind dies. The die's gale falls still, its leaves flutter down and lie on the table, a sigh of dust; and
   * a tomato (one bite gone: he never could leave a garden alone) rolls slowly in and bumps to a stop against the
   * die. A last leaf drifts down onto it.
   */
  _windfall(pos, c) {
    const { rand, ease, clamp01, screenUp } = fxKit;
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale;
    const gale = dieGale(this.die);
    const life = 3.8;
    gale?.calm(life - 1.0);
    this._dim(0.2, life, 0.8);
    // a sigh of dust as the wind gives out
    for (let i = 0; i < 6; i++) {
      const a = rand(0, Math.PI * 2);
      this.particles.smoke.spawn({ x: pos.x + Math.cos(a) * R * 0.9, y: 0.15 * R, z: pos.z + Math.sin(a) * R * 0.9, vx: Math.cos(a) * 0.8 * R, vy: 0.05, vz: Math.sin(a) * 0.8 * R, color: new THREE.Color('#5f5a48'), size: rand(0.5, 0.8) * R, life: rand(1.0, 1.4), gravity: 0, drag: 1.5, grow: 0.8 });
    }
    // the tomato
    const tom = buildTomato();
    const rt = R * 0.4;
    tom.scale.setScalar(rt);
    const up = screenUp(this.camera), right = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize().negate();
    const rest = pos.clone().addScaledVector(up, -R * 1.35).addScaledVector(right, R * 0.55); rest.y = rt * 0.82;
    const rollDir = right.clone().negate().addScaledVector(up, -0.3).normalize();     // it comes from the right, toward the die
    const start = rest.clone().addScaledVector(rollDir, -R * 4.2);
    const axis = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), rollDir).normalize();
    // at rest, the bite looks up and toward the camera
    const camP = this.local(this.camera);
    const look = camP.clone().sub(rest).normalize().add(new THREE.Vector3(0, 0.6, 0)).normalize();
    const Qf = new THREE.Quaternion().setFromUnitVectors(tom.userData.bite, look);
    const Qr = new THREE.Quaternion();
    const dist = start.distanceTo(rest);
    tom.visible = false;
    this.scene.add(tom);
    const tRoll = 0.25, dRoll = 1.3;
    this.task(tRoll, dRoll, (p) => {
      tom.visible = true;
      const e = ease.out(p);
      tom.position.lerpVectors(start, rest, e);
      // a last little bump against the die
      tom.position.addScaledVector(rollDir, -Math.sin(clamp01((p - 0.85) / 0.15) * Math.PI) * R * 0.04);
      Qr.setFromAxisAngle(axis, -(1 - e) * dist / rt);
      tom.quaternion.copy(Qr).multiply(Qf);
    }, () => this.shake(0.03, 0.12));
    // a last leaf drifts down onto it
    const leaf = new THREE.Mesh(sharedLeaf(), leafMaterial());
    leaf.material.color.set('#c9562a');
    leaf.scale.setScalar(R * 0.32); leaf.visible = false; leaf.frustumCulled = false;
    this.scene.add(leaf);
    const landAt = rest.clone().addScaledVector(rollDir, rt * 1.6).addScaledVector(up, -rt * 0.6); landAt.y = 0.02 * R;
    this.task(1.2, 1.5, (p) => {
      leaf.visible = true;
      const e = ease.out(p);
      const sway = Math.sin(p * 9) * (1 - e) * R * 0.5;
      leaf.position.set(landAt.x + sway, landAt.y + (1 - e) * R * 2.6, landAt.z + Math.cos(p * 7) * (1 - e) * R * 0.3);
      leaf.rotation.set(-Math.PI / 2 + Math.sin(p * 9) * (1 - e) * 0.8, p * 2, Math.cos(p * 8) * (1 - e) * 0.6);
    });
    // fade away at the end
    const mats = [];
    [tom, leaf].forEach((o) => o.traverse((x) => { if (x.material) { x.material.transparent = true; mats.push(x.material); } }));
    this.task(life - 0.5, 0.5, (p) => mats.forEach((m) => { m.opacity = 1 - p; }), () => { this._disposeGroup(tom); this.scene.remove(leaf); leaf.material.dispose(); });
  },
};
