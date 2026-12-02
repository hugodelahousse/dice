// =====================================================================================================
// YASHID: crit / fumble set pieces for the Yashid set. Methods here are mixed into SetPieces (fx3d.js), so
// inside them `this` is the SetPieces instance: this.flash, this.shake, this.task, this.at, this.sprite, this.particles,
// this.scene, this.die, this._dim, this._dieFrame, this.shockwave, this._floorDisc, this.remove, this._disposeGroup…
// Shared helpers come from fx3d.js as `fxKit` (rand, ease, clamp01, logDepthShader, glowMat, polyTube, jagged,
// buildWarhammer, buildRapier, mergeGeometries, lightBlend…). fx3d.js imports this file and we import it back (a
// cycle): only touch fxKit inside the methods, never at the top level.
//
// _yashidIlluminate (nat 20): the codex die blazes and its Ioun stones spin up; a giant spectral quill (his Spiritual
// Weapon) writes Ioun's sigil in gold in the air over the die; the finished sigil flares and bursts into a flock of
// gold paper cranes (his Spirit Guardians) that wheel out and dive back onto the die; as they strike, a column of
// Sacred Flame crashes down on it, the sigil falls to the table as a burning glyph (Symbol), sparks and motes rise.
// _yashidInk (nat 1): ink wells through the die's vellum, the Ioun stones drop out of orbit and clatter on the table,
// a pool of ink spreads from under the die, drops spatter, and a runnel of ink writes "no" beside it (the answer Ioun
// once gave him in spilled ink), then everything soaks away.
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { fxKit } from './fx3d.js';

/** The sigil: strokes in unit coordinates (x right, y up on screen), written in order by the quill. */
function sigilStrokes() {
  const arc = (cx, cy, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * (i / n); return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; });
  const S = [];
  S.push(arc(0, 0, 1, Math.PI / 2, Math.PI / 2 - Math.PI * 2, 72));                     // the outer circle, from the top, clockwise
  // the eye: two arcs meeting at its corners
  const eye = (sgn) => Array.from({ length: 25 }, (_, i) => { const x = -0.7 + 1.4 * (i / 24); return [x, sgn * 0.36 * (1 - (x / 0.7) ** 2) * (1 + 0.1 * (1 - (x / 0.7) ** 2))]; });
  S.push(eye(1)); S.push(eye(-1).reverse());
  S.push(arc(0, 0, 0.2, Math.PI / 2, Math.PI / 2 + Math.PI * 2, 28));                   // the iris
  // the crescent that cradles it, under the eye
  S.push(arc(0, -0.25, 0.42, Math.PI * 1.12, Math.PI * 1.88, 20));
  // three stones on the rim
  for (const a of [Math.PI / 2, Math.PI / 2 + 2.094, Math.PI / 2 + 4.189]) {
    const cx = Math.cos(a) * 0.8, cy = Math.sin(a) * 0.8;
    if (a === Math.PI / 2) { S.push(arc(0, 0.72, 0.09, 0, Math.PI * 2, 14)); continue; }
    S.push(arc(cx, cy, 0.09, 0, Math.PI * 2, 14));
  }
  return S;
}

/** An origami crane (x = forward, y = up), wings out along ±z; aWing marks the wing tips (flap in the shader). */
function craneGeometry() {
  const P = [], W = [];
  const tri = (a, b, c, w = [0, 0, 0]) => { P.push(...a, ...b, ...c); W.push(...w); };
  tri([-0.25, 0, 0], [0, 0.1, 0.05], [0.25, 0, 0]); tri([-0.25, 0, 0], [0.25, 0, 0], [0, 0.1, -0.05]);
  tri([-0.25, 0, 0], [0.25, 0, 0], [0, -0.08, 0]);
  tri([0.12, 0, 0], [0.55, 0.42, 0], [0.2, 0.06, 0]);                                    // neck
  tri([0.55, 0.42, 0], [0.72, 0.34, 0], [0.5, 0.36, 0]);                                  // head
  tri([-0.12, 0, 0], [-0.6, 0.36, 0], [-0.2, 0.06, 0]);                                   // tail
  tri([-0.14, 0.04, 0], [0.14, 0.04, 0], [0.02, 0.06, 0.62], [0, 0, 1]);                  // wings
  tri([0.14, 0.04, 0], [-0.14, 0.04, 0], [0.02, 0.06, -0.62], [0, 0, -1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(W, 1));
  return g;
}

/** The quill's vane and shaft, nib at the origin, pointing along +x, length 1. */
function quillGeometry() {
  const vane = new THREE.Shape();
  vane.moveTo(0.2, 0.012);
  vane.quadraticCurveTo(0.45, 0.17, 0.82, 0.12);
  vane.quadraticCurveTo(1.0, 0.08, 1.04, 0.0);
  vane.quadraticCurveTo(0.95, -0.07, 0.7, -0.085);
  vane.quadraticCurveTo(0.4, -0.09, 0.24, -0.012);
  vane.lineTo(0.2, 0.012);
  const shaft = new THREE.Shape();
  shaft.moveTo(0, 0); shaft.lineTo(0.06, 0.012); shaft.lineTo(1.05, 0.006); shaft.lineTo(1.05, -0.006); shaft.lineTo(0.06, -0.012); shaft.lineTo(0, 0);
  const a = new THREE.ShapeGeometry(vane, 12), b = new THREE.ShapeGeometry(shaft, 1);
  [a, b].forEach((g) => { g.deleteAttribute('normal'); g.deleteAttribute('uv'); });
  return fxKit.mergeGeometries([a, b]);
}

export const fxYashid = {
  _yashidIlluminate(pos, c) {
    const { rand, ease, clamp01, logDepthShader, lightBlend, FX_NOISE } = fxKit;
    const k = c.intensity ?? 1;
    const [white, gold, amber] = (c.colors?.length >= 3 ? c.colors : ['#fff8e0', '#ffd36b', '#f0a33a']);
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale;
    const total = 4.0;
    this._dim(0.5, total, 0.78);
    // the die's own light: stones spin up, the vellum floods, every margin is written at once
    this.die?.traverse?.((o) => { if (typeof o.userData?.codexFlare === 'function') o.userData.codexFlare(k); });
    this.shake(0.06, 0.3);

    // the frame of the sigil: a plane between the die and the eye
    const cam = this.local(this.camera);
    const sight = cam.clone().sub(pos).normalize();
    const sy = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);       // screen up, in the sigil's plane
    sy.addScaledVector(sight, -sy.dot(sight)).normalize();
    const sx = new THREE.Vector3().crossVectors(sy, sight).normalize();                   // screen right
    const C = pos.clone().addScaledVector(sight, 1.6 * R);
    const Rs = 1.7 * R * k;
    const at2 = (x, y, out = new THREE.Vector3()) => out.copy(C).addScaledVector(sx, x * Rs).addScaledVector(sy, y * Rs);

    // ---------- beat 1: the quill writes the sigil ----------
    const lineMat = () => lightBlend(logDepthShader({
      uniforms: { uGrow: { value: 0 }, uAlpha: { value: 1 }, uFlare: { value: 0 }, uC: { value: new THREE.Color(gold) }, uW: { value: new THREE.Color(white) } },
      vertexShader: 'varying float vL; varying vec3 vN; varying vec3 vV; void main(){ vL = uv.x; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform float uGrow; uniform float uAlpha; uniform float uFlare; uniform vec3 uC; uniform vec3 uW; varying float vL; varying vec3 vN; varying vec3 vV;
        void main(){
          float f = pow(abs(dot(normalize(vN), normalize(vV))), 1.5);
          float grown = 1.0 - smoothstep(uGrow - 0.004, uGrow, vL);
          float head = exp(-pow((vL - uGrow) * 30.0, 2.0)) * step(uGrow, 0.999) * step(0.001, uGrow);
          float a = (grown * (0.85 + 0.8 * uFlare) + head * 1.6) * f * uAlpha;
          gl_FragColor = vec4(mix(uC, uW, clamp(head + uFlare * 0.7 + 0.15, 0.0, 1.0)) * 1.5, clamp(a, 0.0, 1.0));
        }`,
      transparent: true, depthWrite: false, depthTest: false,
    }));
    const sigil = new THREE.Group(); sigil.renderOrder = 18; this.scene.add(sigil);
    const strokes = sigilStrokes().map((pts2) => {
      const pts = pts2.map(([x, y]) => at2(x, y));
      const curve = new THREE.CatmullRomCurve3(pts);
      const len = curve.getLength();
      const m = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(12, pts.length * 3), 0.035 * R, 5, false), lineMat());
      m.frustumCulled = false; m.renderOrder = 18; sigil.add(m);
      return { m, curve, len };
    });
    // the finishing flourish (not quill-written): ticks round the rim and an inner ring, flaring in when it completes
    {
      const parts = [];
      for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2, r0 = 0.9, r1 = i % 3 ? 0.95 : 1.0;
        parts.push(new THREE.TubeGeometry(new THREE.LineCurve3(at2(Math.cos(a) * r0, Math.sin(a) * r0), at2(Math.cos(a) * r1, Math.sin(a) * r1)), 1, 0.022 * R, 4, false));
      }
      const ring = new THREE.CatmullRomCurve3(Array.from({ length: 64 }, (_, i) => at2(Math.cos(i / 64 * 6.2832) * 0.88, Math.sin(i / 64 * 6.2832) * 0.88)), true);
      parts.push(new THREE.TubeGeometry(ring, 128, 0.02 * R, 4, true));
      const m = new THREE.Mesh(fxKit.mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g; })), lineMat());
      m.frustumCulled = false; m.renderOrder = 18; m.material.uniforms.uGrow.value = 0; sigil.add(m);
      strokes.flourish = m;
    }
    const totalLen = strokes.reduce((s, x) => s + x.len, 0);
    let acc = 0;
    strokes.forEach((s) => { s.from = acc / totalLen; acc += s.len; s.to = acc / totalLen; });

    // the quill: a giant spectral scribe's quill (Spiritual Weapon)
    const QL = 2.9 * R;
    const quillMat = lightBlend(logDepthShader({
      uniforms: { uAlpha: { value: 0 }, uC: { value: new THREE.Color(gold) }, uW: { value: new THREE.Color(white) }, uTime: { value: 0 } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uAlpha; uniform vec3 uC; uniform vec3 uW; uniform float uTime; varying vec2 vP;
        void main(){
          float y = abs(vP.y), x = vP.x;
          float shaft = smoothstep(0.016, 0.004, y);
          float barbs = 0.55 + 0.45 * smoothstep(0.3, 0.7, fract((x * 1.1 + y * 2.4) * 34.0));
          float split = smoothstep(0.02, 0.0, abs(fract(x * 7.0 + y * 13.0 + 0.3) - 0.5) - 0.47);      // a few parted barbs
          float vane = (1.0 - shaft) * barbs * (1.0 - split * 0.8) * (0.6 + 0.4 * smoothstep(0.0, 0.1, y)) * (1.0 - smoothstep(0.75, 1.05, x) * 0.5);
          float nib = smoothstep(0.08, 0.0, x);
          float shimmer = 0.85 + 0.15 * sin(x * 40.0 - uTime * 8.0);
          vec3 c = mix(uC, uW, shaft * 0.6 + nib + 0.4) * shimmer * (1.0 + 0.6 * (1.0 - shaft));
          float a = clamp((vane * 0.9 + shaft * 1.0 + nib) * uAlpha, 0.0, 1.0);
          gl_FragColor = vec4(c * 1.4, a);                    // (light blending multiplies by alpha itself)
        }`,
      transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    }));
    const quill = new THREE.Mesh(quillGeometry(), quillMat);
    quill.scale.set(QL, QL * 1.7, QL); quill.renderOrder = 19; quill.frustumCulled = false;
    this.scene.add(quill);
    const qDir = new THREE.Vector3(), qY = new THREE.Vector3(), qZ = new THREE.Vector3(), basis = new THREE.Matrix4(), nibP = new THREE.Vector3(), tmp = new THREE.Vector3();
    const T0 = 0.15, TW = 0.95;                                     // writing starts, writing takes
    const placeQuill = (p, t) => {
      qDir.copy(sy).multiplyScalar(0.72).addScaledVector(sx, 0.42 + 0.06 * Math.sin(t * 9)).addScaledVector(sight, 0.55).normalize();
      qY.crossVectors(sight, qDir).normalize(); qZ.crossVectors(qDir, qY);
      basis.makeBasis(qDir, qY, qZ);
      quill.quaternion.setFromRotationMatrix(basis);
      quill.position.copy(p);
    };
    at2(0, 1, nibP).addScaledVector(sight, 0.6 * R); placeQuill(nibP, 0);
    this.task(0, T0 + TW + 0.5, (p, dt) => {
      const t = p * (T0 + TW + 0.5);
      quillMat.uniforms.uTime.value = t;
      const w = clamp01((t - T0) / TW);
      const ew = ease.inOut(w) * 0.15 + w * 0.85;
      // grow each stroke; the nib follows the head (lifting off between strokes)
      let head = null;
      strokes.forEach((s) => {
        const u = clamp01((ew - s.from) / (s.to - s.from));
        s.m.material.uniforms.uGrow.value = u;
        if (ew >= s.from && ew <= s.to) head = s.curve.getPointAt(u, tmp);
      });
      if (head) nibP.lerp(head, Math.min(1, dt * 40));
      else if (w >= 1) nibP.addScaledVector(sy, dt * R * 3).addScaledVector(sight, dt * R * 2.5);
      placeQuill(nibP, t);
      quillMat.uniforms.uAlpha.value = Math.min(1, t / 0.2) * (1 - clamp01((t - T0 - TW) / 0.45));
      if (head && Math.random() < 0.6) this.particles.glow.spawn({ x: head.x, y: head.y, z: head.z, vx: rand(-0.3, 0.3), vy: rand(-0.2, 0.4), vz: rand(-0.3, 0.3), color: new THREE.Color(Math.random() < 0.5 ? white : gold), size: rand(0.05, 0.1) * R, life: rand(0.3, 0.6), gravity: 0.5, drag: 1.5, twinkle: 0.5 });
    }, () => this.remove(quill));

    // ---------- beat 2: the sigil flares, bursts into a flock of gold paper cranes that wheel out and dive ----------
    const TF = T0 + TW + 0.05;
    this.at(TF, () => {
      this.shake(0.12 * k, 0.25);
      for (let i = 0; i < 40; i++) {
        const a = rand(0, Math.PI * 2), p = at2(Math.cos(a), Math.sin(a));
        this.particles.glow.spawn({ x: p.x, y: p.y, z: p.z, vx: (p.x - C.x) * 1.5, vy: rand(-0.5, 1), vz: (p.z - C.z) * 1.5, color: new THREE.Color(Math.random() < 0.5 ? white : gold), size: rand(0.06, 0.12) * R, life: rand(0.4, 0.8), gravity: 1, drag: 1.2, twinkle: 0.5 });
      }
    });
    this.task(TF, 0.4, (p) => {
      const fl = Math.sin(Math.PI * p);
      strokes.forEach((s) => (s.m.material.uniforms.uFlare.value = fl));
      strokes.flourish.material.uniforms.uGrow.value = 1.02;
      strokes.flourish.material.uniforms.uFlare.value = fl;
      sigil.scale.setScalar(1);
    });
    const NC = Math.round(26 * k);
    const crane = craneGeometry();
    const inst = new THREE.InstancedMesh(crane, logDepthShader({
      uniforms: { uOpacity: { value: 1 }, uTime: { value: 0 }, uC: { value: new THREE.Color(gold) }, uW: { value: new THREE.Color(white) }, uD: { value: new THREE.Color(amber) } },
      vertexShader: `attribute float aWing; uniform float uTime; varying vec3 vW; varying float vTip;
        void main(){
          vec3 p = position;
          float ph = float(gl_InstanceID) * 1.7;
          float th = (0.15 + 0.85 * sin(uTime * 16.0 + ph)) * abs(aWing);   // both wings beat together
          p.y += abs(p.z) * sin(th); p.z *= cos(th);
          vTip = abs(aWing);
          vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0); vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float uOpacity; uniform vec3 uC; uniform vec3 uW; uniform vec3 uD; varying vec3 vW; varying float vTip;
        void main(){
          vec3 N = normalize(cross(dFdx(vW), dFdy(vW))); vec3 V = normalize(cameraPosition - vW); if (dot(N, V) < 0.0) N = -N;
          float key = max(0.0, dot(N, normalize(vec3(0.3, 1.0, 0.25))));
          float rim = pow(1.0 - max(0.0, dot(N, V)), 2.0);
          vec3 c = mix(mix(uD, uC, 0.4 + 0.6 * key), uW, 0.25 + 0.3 * key) + uW * (rim * 0.5 + vTip * 0.2);
          gl_FragColor = vec4(c, uOpacity);
        }`,
      transparent: true, depthWrite: true, side: THREE.DoubleSide,
    }), NC);
    inst.frustumCulled = false; inst.renderOrder = 17; inst.visible = false;
    this.scene.add(inst);
    const X = new THREE.Vector3(1, 0, 0);
    const birds = Array.from({ length: NC }, (_, i) => ({
      a: (i / NC) * Math.PI * 2 + rand(-0.15, 0.15), r: rand(1.6, 3.0) * R * k, h: rand(0.5, 2.2) * R, spin: rand(1.2, 2.2) * (i % 2 ? 1 : -1),
      dive: rand(0, 0.25), s: rand(0.5, 0.7) * R, p: new THREE.Vector3(), prev: new THREE.Vector3(), hit: false,
    }));
    const TC = TF + 0.1, TOut = 0.6, TDive = 0.45;
    const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), S3 = new THREE.Vector3(), vel = new THREE.Vector3(), up = new THREE.Vector3(), side = new THREE.Vector3(), B = new THREE.Matrix4();
    this.task(TC, TOut + TDive + 0.4, (p, dt) => {
      const t = p * (TOut + TDive + 0.4);
      inst.visible = true;
      inst.material.uniforms.uTime.value = t;
      birds.forEach((b, i) => {
        b.prev.copy(b.p);
        const u = clamp01(t / TOut);
        const ang = b.a + b.spin * t;
        // wheel out of the sigil, rising toward the eye
        const r = b.r * ease.out(u), h = b.h * ease.out(u);
        const wheel = C.clone().addScaledVector(sx, Math.cos(ang) * (0.25 * R + r)).addScaledVector(sy, Math.sin(ang) * (0.25 * R + r)).addScaledVector(sight, h);
        // then dive onto the die
        const dv = clamp01((t - TOut - b.dive * TDive) / (TDive * (1 - b.dive * 0.5)));
        b.p.copy(wheel).lerp(pos, ease.in(dv));
        let sc = b.s * Math.min(1, t * 6);
        if (dv >= 1) {
          sc = 0;
          if (!b.hit) {
            b.hit = true;
            for (let j = 0; j < 6; j++) this.particles.glow.spawn({ x: pos.x + rand(-0.4, 0.4) * R, y: pos.y + rand(0, 0.6) * R, z: pos.z + rand(-0.4, 0.4) * R, vx: rand(-2, 2) * R, vy: rand(0.5, 2.5) * R, vz: rand(-2, 2) * R, color: new THREE.Color(Math.random() < 0.5 ? white : gold), size: rand(0.06, 0.12) * R, life: rand(0.3, 0.6), gravity: 3, drag: 1, twinkle: 0.5 });
          }
        }
        if (t < 0.02) b.prev.copy(b.p).addScaledVector(sx, -0.01);
        vel.subVectors(b.p, b.prev); if (vel.lengthSq() < 1e-10) vel.copy(sx);
        vel.normalize();
        side.crossVectors(sight, vel).normalize(); up.crossVectors(vel, side).normalize();
        B.makeBasis(vel, up, side.negate()); Q.setFromRotationMatrix(B);
        inst.setMatrixAt(i, M4.compose(b.p, Q, S3.setScalar(sc)));
      });
      inst.instanceMatrix.needsUpdate = true;
    }, () => this._disposeGroup(inst));
    // the sigil itself fades as the cranes leave it, and comes back as a burning glyph when it falls to the table
    this.task(TF + 0.3, 0.4, (p) => { strokes.forEach((s) => (s.m.material.uniforms.uAlpha.value = 1 - 0.85 * p)); strokes.flourish.material.uniforms.uAlpha.value = 1 - 0.85 * p; });
    strokes.flourish.material.uniforms.uAlpha.value = 1;

    // ---------- beat 3: a column of Sacred Flame crashes down onto the die ----------
    const TS = TC + TOut + TDive - 0.05;
    const beamDir = sight.clone().multiplyScalar(0.72).addScaledVector(sy, 0.7).normalize();     // slanting down from the top of the screen
    const H = 9 * R;
    const beamGeo = new THREE.CylinderGeometry(0.95 * R, 0.8 * R, H, 48, 1, true).translate(0, H / 2, 0);
    const beamMat = lightBlend(logDepthShader({
      uniforms: { uAlpha: { value: 0 }, uTime: { value: 0 }, uReach: { value: 0 }, uC: { value: new THREE.Color(gold) }, uW: { value: new THREE.Color(white) }, uD: { value: new THREE.Color(amber) } },
      vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform float uAlpha; uniform float uTime; uniform float uReach; uniform vec3 uC; uniform vec3 uW; uniform vec3 uD; varying vec2 vUv; varying vec3 vN; varying vec3 vV; ${FX_NOISE}
        void main(){
          float y = vUv.y;
          if (y < 1.0 - uReach) discard;                                   // the flame front comes down from the sky
          float facing = abs(dot(normalize(vN), normalize(vV)));
          float core = pow(facing, 1.4);
          float fl = fbm(vec3(vUv.x * 9.0, y * 7.0 + uTime * 6.0, uTime * 0.7));
          float tongues = smoothstep(0.35, 0.85, fl + core * 0.35);
          float front = smoothstep(1.0 - uReach, 1.0 - uReach + 0.06, y);
          float foot = 1.0 + 1.5 * exp(-y * 12.0);
          float a = (core * 0.75 + tongues * 0.6) * front * foot * (0.6 + 0.4 * y) * uAlpha;
          vec3 c = mix(uD, uC, smoothstep(0.2, 0.7, fl)); c = mix(c, uW, core * core);
          gl_FragColor = vec4(c * 1.5 * a, clamp(a, 0.0, 1.0));
        }`,
      transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    }));
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.copy(pos).addScaledVector(beamDir, -0.4 * R);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), beamDir);
    beam.renderOrder = 16; beam.frustumCulled = false;
    this.scene.add(beam);
    const TB = 1.35;
    this.task(TS - 0.12, TB, (p, dt) => {
      const t = p * TB;
      beamMat.uniforms.uTime.value += dt;
      beamMat.uniforms.uReach.value = ease.in(clamp01(t / 0.16));
      beamMat.uniforms.uAlpha.value = 0.8 * (t < 0.16 ? 0.6 + 2.0 * t : 1.0) * (1 - ease.in(clamp01((t - 0.45) / (TB - 0.45))));
      beam.scale.set(1 + 0.3 * Math.sin(Math.PI * clamp01(t / 0.6)), 1, 1 + 0.3 * Math.sin(Math.PI * clamp01(t / 0.6)));
    }, () => this.remove(beam));
    this.at(TS + 0.04, () => {
      this.shake(0.45 * k, 0.5);
      this.die?.traverse?.((o) => { if (typeof o.userData?.codexFlare === 'function') o.userData.codexFlare(k * 1.3); });
      this.shockwave(pos, gold, { from: 0.6 * R, to: 5.5 * R * k, dur: 0.7, width: 0.05 });
      this.particles.play('smite', pos, { colors: [white, gold, amber], count: Math.round(70 * k), speed: 7 * k, size: 0.13 });
    });
    for (let e = 0; e < 5; e++) this.at(TS + 0.1 + e * 0.22, () => this.particles.play('motes', pos, { colors: [gold, white], count: Math.round(22 * k), speed: 1.4, life: 1.8, size: 0.07 }));
    // the sigil falls to the table and burns there as a glyph, then fades
    const sigilDrop = new THREE.Vector3().copy(pos).setY(0.04).sub(C);
    const fallStart = sigil.position.clone();
    this.task(TS - 0.1, total - (TS - 0.1), (p) => {
      const u = ease.in(clamp01(p / 0.12));
      sigil.position.copy(fallStart).addScaledVector(sigilDrop, u);
      const sc = 1 + 0.35 * ease.out(clamp01(p / 0.4));
      sigil.scale.setScalar(sc);
      // scale about the die's foot, not the scene origin
      sigil.position.addScaledVector(C, 1 - sc);
      const a = u * (1 - ease.in(clamp01((p - 0.35) / 0.65)));
      strokes.forEach((s) => { s.m.material.uniforms.uAlpha.value = Math.max(0.15 * (1 - u), a); s.m.material.uniforms.uFlare.value = 0.6 * a; });
      strokes.flourish.material.uniforms.uAlpha.value = Math.max(0.15 * (1 - u), a);
    }, () => this._disposeGroup(sigil));
  },

  _yashidInk(pos, c) {
    const { rand, ease, clamp01 } = fxKit;
    const [ink, sheen, gold] = (c.colors?.length >= 3 ? c.colors : ['#10142a', '#5d6fa8', '#d9a83e']);
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale;
    const life = 3.4;
    this._dim(0.15, life, 0.8);
    this.die?.traverse?.((o) => { if (typeof o.userData?.codexBlot === 'function') o.userData.codexBlot(); });
    this.at(0.55, () => this.shake(0.05, 0.15));                    // the stones clatter on the table
    // "no", written in the ink, to the right of the die (screen right)
    const can = document.createElement('canvas'); can.width = 256; can.height = 128;
    const g = can.getContext('2d');
    g.fillStyle = '#fff'; g.font = 'italic 700 112px Georgia, "Times New Roman", serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('no', 128, 60);
    const tex = new THREE.CanvasTexture(can);
    const upv = fxKit.screenUp(this.camera), rightv = new THREE.Vector3(-upv.z, 0, upv.x);   // screen right, on the table
    const RAD = 4.2 * R;
    // in the disc's own coordinates (it lies flat: its x = world x, its y = -world z)
    const toDisc = (v) => new THREE.Vector2(v.x, -v.z);
    const disc = this._floorDisc(pos, RAD, `uniform vec3 uInk; uniform vec3 uSheen; uniform vec3 uGold; uniform sampler2D uText; uniform vec2 uRight; uniform vec2 uUp; uniform float uR; uniform float uLife;
      void main(){
        float t = uAge * uLife;
        vec2 q = vU * ${RAD.toFixed(4)} / uR;                     // in die radii
        float r = length(q), ang = atan(q.y, q.x);
        // the pool: wells out from under the die, ragged, then soaks away
        float grow = 1.9 * (1.0 - exp(-max(t - 0.15, 0.0) * 2.4));
        float edge = grow * (0.72 + 0.4 * fbm(vec3(cos(ang) * 1.6, sin(ang) * 1.6, uSeed)) + 0.08 * fn(vec3(q * 4.0, uSeed)));
        float pool = smoothstep(edge, edge - 0.05, r);
        // spatter: drops flung out, landing
        float drops = 0.0;
        for (int i = 0; i < 9; i++) {
          float fi = float(i);
          float a = h1(vec2(fi, uSeed)) * 6.2832, d = 1.6 + 1.4 * h1(vec2(fi, uSeed + 3.0));
          float land = 0.15 + 0.25 * h1(vec2(fi, uSeed + 7.0));
          vec2 c = vec2(cos(a), sin(a)) * d;
          float rr = (0.07 + 0.08 * h1(vec2(fi, uSeed + 9.0))) * smoothstep(land, land + 0.08, t);
          if (rr > 1e-3) drops = max(drops, smoothstep(rr, rr * 0.6, length(q - c)));
        }
        // a runnel of ink writing "no" beside the die, left to right
        vec2 tc = vec2(dot(q, uRight), dot(q, uUp)) - vec2(2.75, -0.1);
        vec2 tu = tc / vec2(2.0, 1.0) + 0.5;
        float txt = 0.0;
        if (tu.x > 0.0 && tu.x < 1.0 && tu.y > 0.0 && tu.y < 1.0) {
          float wr = smoothstep(0.0, 0.05, (t - 0.5) * 0.9 - tu.x + 0.05 * fn(vec3(tc * 6.0, uSeed)));
          txt = texture2D(uText, tu).r * wr;
        }
        float a = max(max(pool, drops), txt);
        float soak = 1.0 - smoothstep(0.72, 1.0, uAge);
        if (a * soak < 0.004) discard;
        // wet ink: near black-blue, a sheen of light along its edges and a soft gloss
        float rim = smoothstep(edge - 0.12, edge - 0.02, r) * pool;
        float gloss = pow(max(0.0, fn(vec3(q * 1.3 + 2.0, uSeed))), 3.0);
        vec3 col = uInk + uSheen * (rim * 0.5 + gloss * 0.35) + uGold * txt * 0.3;
        gl_FragColor = vec4(col, a * soak * 0.94);
      }`, {
      uInk: { value: new THREE.Color(ink) }, uSheen: { value: new THREE.Color(sheen) }, uGold: { value: new THREE.Color(gold) }, uText: { value: tex },
      uRight: { value: toDisc(rightv) }, uUp: { value: toDisc(upv) }, uR: { value: R }, uLife: { value: life },
    }, { additive: false, order: 3 });
    this.task(0, life, (p) => { disc.material.uniforms.uAge.value = p; }, () => { this.remove(disc); tex.dispose(); });
    // one sad spark
    this.at(0.3, () => this.particles.glow.spawn({ x: pos.x, y: pos.y + R, z: pos.z, vx: 0.2, vy: 0.4, vz: 0, color: new THREE.Color(gold), size: 0.08 * R, life: 0.9, gravity: 2, drag: 0.5, twinkle: 1 }));
  },
};
