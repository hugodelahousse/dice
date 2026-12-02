// =====================================================================================================
// MARXIM: crit / fumble set pieces for the Marxim set. Methods here are mixed into SetPieces (fx3d.js), so
// inside them `this` is the SetPieces instance: this.flash, this.shake, this.task, this.at, this.sprite, this.particles,
// this.scene, this.die, this._dim, this._dieFrame, this.shockwave, this._floorDisc, this.remove, this._disposeGroup…
// Shared helpers come from fx3d.js as `fxKit` (rand, ease, clamp01, logDepthShader, glowMat, polyTube, jagged,
// buildWarhammer, buildRapier, mergeGeometries, lightBlend…). fx3d.js imports this file and we import it back (a
// cycle): only touch fxKit inside the methods, never at the top level.
//
// _dawnHammer (crit): "Splitting Nivari's skull as the sun rose over Sacador". Time slows and the table hushes; dawn
//   breaks over it from the top of the screen, a sun rising with its light sweeping down the table; the sea of
//   Crashing Tide floods in behind the light; the gold warhammer rises toward you (he steps in front of the camera),
//   hangs a beat against the sun, and slams down. The water parts round the die, his oath blazes out of every crack,
//   the bound-hands sigil burns into the table, the impact tolls three times like a bell, white lilies burst up and
//   flutter down, and the plate steams like a man who just stepped out of the shower in his armour.
// _drizzle (fumble): "Guys, I think it's raining." A small dark cloud gathers over the die and rains on it alone;
//   the oath-light sputters like a wet candle, drops run down the plate, splashes ring the table, a sad puff of steam.
// The die's hooks (matter-marxim): userData.oathFlare(k, rise), oathSoak(k), oathSteam(k), oathSputter(dur).
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { fxKit } from './fx3d.js';

/** Call one of the die's oath hooks (on every oath piece of the die). */
function oath(sp, name, ...args) {
  sp.die?.traverse?.((o) => { if (typeof o.userData?.[name] === 'function') o.userData[name](...args); });
}

/** A lily petal: a long cupped blade (two curved rows of quads), its tip pointing along +y. */
function petalGeometry() {
  const pos = [], W = 6, H = 8;
  const P = (u, v) => {
    const w = Math.sin(Math.PI * Math.pow(v, 0.8)) * 0.5 * (1 - 0.35 * v);
    const x = (u - 0.5) * 2 * w;
    return [x * 0.12, v * 0.34, (x * x) * 0.9 * 0.12 - 0.02 * Math.sin(Math.PI * v)];
  };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const a = P(i / W, j / H), b = P((i + 1) / W, j / H), c = P((i + 1) / W, (j + 1) / H), d = P(i / W, (j + 1) / H);
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** The seal burned into the table: fine rays between two rings, a ring of beads (white on black, a mask). */
let sealTex = null;
function sealTexture() {
  if (sealTex) return sealTex;
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'), m = N / 2;
  x.fillStyle = '#000'; x.fillRect(0, 0, N, N);
  x.fillStyle = '#fff'; x.strokeStyle = '#fff';
  const ring = (r, w) => { x.lineWidth = w; x.beginPath(); x.arc(m, m, r, 0, Math.PI * 2); x.stroke(); };
  ring(m * 0.97, 5); ring(m * 0.92, 2); ring(m * 0.56, 3);
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2, long = i % 2 === 0, r0 = m * 0.6, r1 = m * (long ? 0.88 : 0.78), w = long ? 0.022 : 0.014;
    x.beginPath(); x.moveTo(m + Math.cos(a - w) * r0, m + Math.sin(a - w) * r0); x.lineTo(m + Math.cos(a) * r1, m + Math.sin(a) * r1); x.lineTo(m + Math.cos(a + w) * r0, m + Math.sin(a + w) * r0); x.fill();
  }
  for (let i = 0; i < 96; i++) { const a = (i / 96) * Math.PI * 2; x.beginPath(); x.arc(m + Math.cos(a) * m * 0.945, m + Math.sin(a) * m * 0.945, 2.2, 0, Math.PI * 2); x.fill(); }
  sealTex = new THREE.CanvasTexture(c);
  return sealTex;
}

export const fxMarxim = {
  _dawnHammer(pos, c) {
    const { rand, ease, clamp01, logDepthShader, lightBlend, buildWarhammer, tintedTexture, sunTexture, screenUp } = fxKit;
    const mix = (a2, b2, u) => a2 + (b2 - a2) * u;
    const k = c.intensity ?? 1;
    const [gold, hot, crimson, sea, foam] = [c.gold || '#f2cf6a', c.hot || '#fff6dc', c.crimson || '#b3261e', c.sea || '#2f8c8a', c.foam || '#e9fbf6'];
    const up = screenUp(this.camera), right = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize();
    const IMPACT = 1.55, END = 4.2;
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale;
    const top = pos.y + R * 0.95;

    // ---- the hush: the table darkens, the die's oath gathers (and blazes at the impact)
    this._dim(0.55, END, 0.62);
    oath(this, 'oathFlare', 1.0 * k, IMPACT);

    // ---- dawn: a sun rising at the top of the screen, its light sweeping down the table
    const sunAt = (p) => new THREE.Vector3(pos.x, 0.05, pos.z).addScaledVector(up, 5.6 - 2.0 * ease.out(p)).addScaledVector(right, -1.4);
    const dawn = this._floorDisc(pos, 13, `uniform vec2 uUp; uniform vec2 uSun; uniform float uFront; uniform float uA; uniform vec3 uC0; uniform vec3 uC1; uniform vec3 uC2;
      void main(){
        vec2 p = vU * 13.0;
        float along = dot(p, uUp);
        float lit = smoothstep(uFront - 3.0, uFront + 1.0, along);
        vec2 d = p - uSun; float r = length(d); float ang = atan(d.y, d.x);
        float rays = pow(fbm(vec3(ang * 7.0, uTime * 0.15, uSeed)), 2.2) * 1.6 + pow(fbm(vec3(ang * 23.0, uTime * 0.3, uSeed + 4.0)), 3.0);
        float fall = exp(-r * 0.16);
        float glow = exp(-r * 0.55) * 1.4;
        vec3 c = mix(uC2, uC1, clamp(fall * 1.3, 0.0, 1.0));
        c = mix(c, uC0, clamp(glow, 0.0, 1.0));
        float a = (lit * (0.32 + 0.55 * rays) * fall * 1.5 + glow) * uA * (1.0 - smoothstep(12.0, 13.0, length(p)));
        gl_FragColor = vec4(c * a, a);
      }`, {
      uUp: { value: new THREE.Vector2(up.x, -up.z) }, uSun: { value: new THREE.Vector2() }, uFront: { value: 12 }, uA: { value: 0 },
      uC0: { value: new THREE.Color('#fff3d0') }, uC1: { value: new THREE.Color('#ffc65c') }, uC2: { value: new THREE.Color('#e8873a') },
    }, { additive: true, order: 4, y: 0.03 });
    const DU = dawn.material.uniforms, dawnTmp = new THREE.Vector3();
    this.task(0, END, (p, dt) => {
      const t = p * END;
      DU.uTime.value += dt;
      const s = sunAt(clamp01(t / 1.4)); dawnTmp.copy(s).sub(dawn.position);
      DU.uSun.value.set(dawnTmp.x, -dawnTmp.z);
      DU.uFront.value = 6 - 11 * ease.inOut(clamp01(t / 1.5));
      DU.uA.value = 0.95 * k * clamp01(t / 0.5) * (t < IMPACT ? 1 : 0.35 + 0.65 * Math.exp(-(t - IMPACT) * 4)) * (1 - ease.in(clamp01((t - 2.6) / 1.5)));
    }, () => this.remove(dawn));
    // the sun itself: a hot disc and its turning sunburst, on the table plane (seen from above)
    const sun = this.sprite('glow', '#fff0c4', { additive: true, size: 1, order: 5 });
    const burst = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), lightBlend(new THREE.MeshBasicMaterial({ map: sunTexture(), color: new THREE.Color('#ffcf70'), transparent: true, depthWrite: false })));
    burst.rotation.x = -Math.PI / 2; burst.renderOrder = 5; this.scene.add(burst);
    this.task(0, END, (p, dt) => {
      const t = p * END, s = sunAt(clamp01(t / 1.4));
      const a = clamp01(t / 0.4) * (t < IMPACT ? 1 : 0.4 + 0.6 * Math.exp(-(t - IMPACT) * 4)) * (1 - ease.in(clamp01((t - 2.8) / 1.3)));
      sun.position.copy(s).setY(0.4); sun.scale.setScalar(3.4 * k); sun.material.opacity = 0.9 * a;
      burst.position.copy(s).setY(0.06); burst.scale.setScalar(4.4 * k * (1 + 0.04 * Math.sin(t * 3)));
      burst.rotation.z += dt * 0.12; burst.material.opacity = 0.55 * a;
    }, () => { this.remove(sun); this.remove(burst); });

    // ---- Crashing Tide: the sea floods in behind the light, swirls round the die, and parts when the hammer falls
    const water = this._floorDisc(pos, 9, `uniform vec2 uUp; uniform float uFront; uniform float uPart; uniform float uA; uniform vec3 uSea; uniform vec3 uFoam; uniform float uDieR;
      void main(){
        vec2 p = vU * 9.0; float r = length(p);
        float along = dot(p, uUp) + 0.8 * exp(-r * r * 0.25);                 // it heaps up against the die
        float n = fbm(vec3(p * 0.9, uTime * 0.5 + uSeed));
        float edge = uFront + (n - 0.5) * 1.6;
        float wet = smoothstep(edge - 0.15, edge + 0.15, along);
        float crest = exp(-pow((along - edge) * 3.0, 2.0)) * (0.6 + 0.8 * fn(vec3(p * 3.0, uTime * 1.5)));
        // the parting: a dry circle blown open round the die, a ring of foam at its edge
        float pr = uPart * (1.0 + 0.12 * (fn(vec3(atan(p.y, p.x) * 3.0, uTime, uSeed)) - 0.5));
        float dry = 1.0 - smoothstep(pr - 0.25, pr + 0.1, r);
        float ring = exp(-pow((r - pr - 0.05) * 3.2, 2.0)) * step(0.01, uPart);
        // caustics: a moving net of light on the sea floor
        vec3 q = vec3(p * 1.4, uTime * 0.6 + uSeed);
        float caus = pow(ridge(q) * ridge(q * 1.7 + 3.1), 4.0);
        vec3 col = uSea * (0.65 + 0.5 * n) + uFoam * caus * 0.55;
        float foam = clamp(crest + ring * 1.3, 0.0, 1.0);
        col = mix(col, uFoam, foam);
        float a = wet * (0.58 + 0.3 * foam) * (1.0 - dry) + ring * 0.6;
        a *= uA * (1.0 - smoothstep(7.5, 9.0, r)) * smoothstep(uDieR * 0.75, uDieR * 1.05, r);
        gl_FragColor = vec4(col, clamp(a, 0.0, 0.95));
      }`, {
      uUp: { value: new THREE.Vector2(up.x, -up.z) }, uFront: { value: 10 }, uPart: { value: 0 }, uA: { value: 1 },
      uSea: { value: new THREE.Color(sea) }, uFoam: { value: new THREE.Color(foam) }, uDieR: { value: R },
    }, { order: 3, y: 0.02 });
    const WU = water.material.uniforms;
    this.task(0.2, END - 0.2, (p, dt) => {
      const t = 0.2 + p * (END - 0.2);
      WU.uTime.value += dt;
      WU.uFront.value = 5.5 - 11 * ease.inOut(clamp01((t - 0.2) / 1.2));
      WU.uPart.value = t < IMPACT ? 0 : 7.5 * ease.out(clamp01((t - IMPACT) / 0.7));
      WU.uA.value = 1 - ease.in(clamp01((t - 2.4) / 1.4));
    }, () => this.remove(water));

    // ---- the hammer: seen from above, it rises toward you over the die (looming larger, its head tipping back),
    // hangs a beat against the dawn, then falls and shrinks into the die: the blow comes from where you sit
    const built = buildWarhammer({ gold: c.hammerColor || '#d9a942', leather: crimson });
    const hammer = built.group, hk = 0.34 * k, L = built.length * hk;
    hammer.scale.setScalar(hk);
    hammer.traverse((o) => { if (o.material?.emissive) { o.material.emissive = new THREE.Color('#6a4408'); o.material.emissiveIntensity = 0.9; } });
    this.scene.add(hammer);
    const h = right.clone().multiplyScalar(0.8).addScaledVector(up, -0.6).normalize();     // toward the grip: bottom right, where he stands
    const dirFinal = h.clone().negate();                                                   // haft, grip -> head
    const axis = new THREE.Vector3().crossVectors(dirFinal, new THREE.Vector3(0, 1, 0)).normalize();
    const qFinal = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(axis, dirFinal, new THREE.Vector3().crossVectors(axis, dirFinal)));
    const test = new THREE.Vector3(0, L, 0).applyQuaternion(new THREE.Quaternion().setFromAxisAngle(axis, 0.5).multiply(qFinal));
    const sign = test.y > 0 ? 1 : -1;                                                      // tilting lifts the head above the grip
    const qa = new THREE.Quaternion(), headPos = new THREE.Vector3(), H = new THREE.Vector3();
    const contact = top + 0.62 * hk;
    /** Head centre at height y (over the die, `off` up-screen), haft tipped by `tilt` (head higher than the grip). */
    const pose = (y, tilt, off = 0) => {
      hammer.quaternion.copy(qa.setFromAxisAngle(axis, sign * tilt).multiply(qFinal));
      H.set(pos.x, y, pos.z).addScaledVector(up, off);
      headPos.copy(H);
      hammer.position.copy(H).sub(new THREE.Vector3(0, L, 0).applyQuaternion(hammer.quaternion));
    };
    const UP0 = 0.4, UP1 = 1.05, DOWN = 1.33, PEAK = 1.25 * k, OFF = 1.0;
    hammer.visible = false;
    const setFade = (f) => hammer.traverse((o) => { if (o.material) { o.material.transparent = f < 1; o.material.opacity = f; } });
    // a glint on the head while it hangs against the sun
    const glint = this.sprite('glow', '#fff4d6', { additive: true, size: 1, order: 9, depthTest: false });
    glint.material.opacity = 0;
    this.task(UP0, IMPACT - UP0, (p) => {
      const t = UP0 + p * (IMPACT - UP0);
      hammer.visible = true;
      let y, tilt, off;
      if (t < UP1) { const u = ease.out((t - UP0) / (UP1 - UP0)); y = mix(contact + 0.6, PEAK, u); tilt = 0.7 * u; off = OFF * u; setFade(Math.min(1, (t - UP0) / 0.2)); }
      else if (t < DOWN) { const u = (t - UP1) / (DOWN - UP1); y = PEAK + 0.1 * Math.sin(u * Math.PI); tilt = 0.7 + 0.08 * Math.sin(u * Math.PI); off = OFF; }   // hangs: slow motion
      else { const u = ease.in((t - DOWN) / (IMPACT - DOWN)); y = mix(PEAK, contact, u); tilt = 0.7 * (1 - u); off = OFF * (1 - u); }                              // falls
      pose(y, tilt, off);
      const g = t > UP1 - 0.12 && t < DOWN + 0.06 ? Math.sin(Math.PI * clamp01((t - UP1 + 0.12) / (DOWN - UP1 + 0.18))) : 0;
      glint.position.copy(headPos).addScaledVector(up, 0.35 * hk).addScaledVector(right, -0.3 * hk); glint.scale.setScalar(0.3 + 0.9 * g); glint.material.opacity = 0.8 * g;
      if (t > DOWN) this.particles.play('sparks', headPos, { colors: [gold, hot], rate: 260, size: 0.05, life: 0.2, speed: 0.4, gravity: 0 }, { dt: 1 / 60, speed: 20, radius: 0.3 });
    }, () => this.remove(glint));
    // it bounces off the die and is gone (the die's blaze is the payoff, not the hammer)
    this.task(IMPACT, 0.3, (p) => {
      pose(contact + 0.7 * ease.out(p), 0.25 * ease.out(p), 0);
      setFade(1 - ease.in(p));
    }, () => this._disposeGroup(hammer));

    // ---- the impact
    this.at(IMPACT, () => {
      this.shake(0.6 * k, 0.6);
      // the sea is blown back: spray thrown out from the die (water, not light: drawn as droplets)
      for (let i = 0; i < 110 * k; i++) {
        const a = rand(0, Math.PI * 2), sp = rand(2.5, 6.5);
        this.particles.smoke.spawn({ x: pos.x + Math.cos(a) * R * 1.05, y: rand(0.1, 0.5), z: pos.z + Math.sin(a) * R * 1.05, vx: Math.cos(a) * sp, vy: rand(1.5, 4.5), vz: Math.sin(a) * sp,
          color: new THREE.Color(Math.random() < 0.5 ? foam : '#7fd0c8'), size: rand(0.05, 0.12), life: rand(0.45, 0.85), gravity: 13, drag: 1.0, grow: 0 });
      }
      this.particles.play('burst', { x: pos.x, y: top, z: pos.z }, { colors: [hot, gold], count: 34, speed: 7, life: 0.45, size: 0.1 }, { strength: 1 });
    });
    // the bell: it tolls three times (bong… bong… bong), each a soft ring of light rolling out over the table, the
    // table shivering, the oath answering
    for (let i = 0; i < 3; i++) {
      const at = IMPACT + i * 0.62, s = 1 - i * 0.25;
      this.at(at, () => {
        if (i) { this.shake(0.2 * s * k, 0.35); oath(this, 'oathFlare', 0.45 * s * k, 0); }
        const ring = this._floorDisc(pos, 6 * k, `uniform float uRad; uniform float uA; uniform vec3 uC; uniform vec3 uW;
          void main(){ float r = length(vU) * 6.0;
            float d = r - uRad;
            float band = exp(-d * d * 30.0) + 0.35 * exp(-pow(d + 0.35, 2.0) * 10.0) * step(d, 0.0) + 0.18 * exp(-pow(d + 0.8, 2.0) * 6.0);
            float shiver = 0.85 + 0.15 * sin(atan(vU.y, vU.x) * 24.0 + uRad * 10.0);
            float a = band * shiver * uA * (1.0 - smoothstep(5.0, 6.0, r));
            gl_FragColor = vec4(mix(uC, uW, exp(-d * d * 60.0)) * a, a); }`,
        { uRad: { value: R }, uA: { value: 0 }, uC: { value: new THREE.Color(gold) }, uW: { value: new THREE.Color(hot) } }, { additive: true, order: 5, y: 0.05 });
        const RU = ring.material.uniforms;
        this.task(0, 1.3, (p) => { RU.uRad.value = R * 0.9 + (5.2 - R) * ease.out(p) * k; RU.uA.value = 0.9 * s * (1 - p) * Math.min(1, p * 12); }, () => this.remove(ring));
      });
    }

    // ---- the sigil burned into the table: a sunburst seal, his bound hands round it, white-hot then cooling to red
    const emblem = c.emblem;
    const seal = new THREE.Group(); seal.position.set(pos.x, 0.04, pos.z); this.scene.add(seal);
    const sealMat = lightBlend(logDepthShader({
      uniforms: { uMap: { value: sealTexture() }, uHot: { value: new THREE.Color(hot) }, uGold: { value: new THREE.Color(gold) }, uRed: { value: new THREE.Color(crimson) }, uHeat: { value: 0 }, uAlpha: { value: 0 }, uSpin: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D uMap; uniform vec3 uHot; uniform vec3 uGold; uniform vec3 uRed; uniform float uHeat; uniform float uAlpha; varying vec2 vUv;
        void main(){ vec2 c = vUv - 0.5; float r = length(c) * 2.0;
          float m = texture2D(uMap, vUv).r;
          float a = clamp(m, 0.0, 1.0) * uAlpha;
          vec3 col = uHeat > 0.5 ? mix(uGold, uHot, (uHeat - 0.5) * 2.0) : mix(uRed, uGold, uHeat * 2.0);
          gl_FragColor = vec4(col * a * 1.3, a); }`,
      transparent: true, depthWrite: false,
    }));
    const sealDisc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sealMat);
    sealDisc.rotation.x = -Math.PI / 2; sealDisc.scale.setScalar(3.7 * k); sealDisc.userData.fg = true; seal.add(sealDisc);
    const marks = [];
    if (emblem) {
      const tex = tintedTexture(emblem, '#ffffff');
      for (let i = 0; i < 8; i++) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), lightBlend(new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(gold), transparent: true, depthWrite: false, opacity: 0 })));
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        m.rotation.set(-Math.PI / 2, 0, -a + Math.PI / 2);
        m.position.set(Math.cos(a) * 1.5 * k, 0.01, Math.sin(a) * 1.5 * k);
        m.scale.setScalar(0.36 * k); m.userData.fg = true;
        seal.add(m); marks.push(m);
      }
    }
    const cHot = new THREE.Color(hot), cGold = new THREE.Color(gold), cRed = new THREE.Color(crimson);
    this.task(IMPACT, END - IMPACT, (p) => {
      const t = p * (END - IMPACT);
      const heat = Math.max(0, 1 - t / 1.8);                          // white-hot, gold, then a red ember
      const a = clamp01(t / 0.06) * (1 - ease.in(clamp01((t - 1.6) / (END - IMPACT - 1.6))));
      sealMat.uniforms.uHeat.value = heat; sealMat.uniforms.uAlpha.value = a * 0.85 * k;
      sealDisc.scale.setScalar(3.7 * k * (0.9 + 0.1 * ease.out(clamp01(t / 0.25))));
      seal.rotation.y = 0.05 * t;
      const col = heat > 0.5 ? cGold.clone().lerp(cHot, (heat - 0.5) * 2) : cRed.clone().lerp(cGold, heat * 2);
      marks.forEach((m, i) => { m.material.color.copy(col); m.material.opacity = a * clamp01((t - i * 0.05) / 0.1); });
    }, () => this._disposeGroup(seal));

    // ---- white lilies: a burst of petals thrown up, turning and fluttering down
    const NPET = Math.round(34 * k);
    const petMat = logDepthShader({
      uniforms: { uC: { value: new THREE.Color('#fbf7ec') }, uTip: { value: new THREE.Color('#f4e7b8') }, uAlpha: { value: 1 } },
      vertexShader: `varying vec3 vN; varying float vY; varying vec3 vV; void main(){ mat4 mm = modelMatrix * instanceMatrix; vec4 w = mm * vec4(position, 1.0);
        vN = normalize(mat3(mm) * normal); vY = position.y / 0.34; vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform vec3 uC; uniform vec3 uTip; uniform float uAlpha; varying vec3 vN; varying float vY; varying vec3 vV;
        void main(){ vec3 N = normalize(vN); if (dot(N, vV) < 0.0) N = -N;
          float d = 0.55 + 0.45 * max(0.0, dot(N, normalize(vec3(0.3, 0.9, 0.2))));
          float sss = 0.25 * pow(1.0 - abs(dot(N, vV)), 2.0);
          vec3 c = mix(uTip, uC, smoothstep(0.0, 0.5, vY)) * (d + sss);
          gl_FragColor = vec4(c, uAlpha); }`,
      side: THREE.DoubleSide, transparent: true, depthWrite: true,
    });
    const petals = new THREE.InstancedMesh(petalGeometry(), petMat, NPET);
    petals.frustumCulled = false; petals.renderOrder = 8; petals.visible = false;
    this.scene.add(petals);
    const PS = Array.from({ length: NPET }, () => {
      const a = rand(0, Math.PI * 2), sp = rand(1.8, 4.2);
      return { p: new THREE.Vector3(pos.x + Math.cos(a) * R * 0.6, top - 0.3, pos.z + Math.sin(a) * R * 0.6), v: new THREE.Vector3(Math.cos(a) * sp, rand(2.5, 5), Math.sin(a) * sp),
        q: new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6))), w: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(),
        spin: rand(4, 11), s: rand(0.55, 0.9), ph: rand(0, 6), delay: rand(0, 0.12) };
    });
    const M = new THREE.Matrix4(), dq = new THREE.Quaternion(), SC = new THREE.Vector3();
    this.task(IMPACT, END - IMPACT + 0.4, (p, dt) => {
      const t = p * (END - IMPACT + 0.4);
      petals.visible = true;
      PS.forEach((s, i) => {
        if (t < s.delay) { petals.setMatrixAt(i, M.makeScale(0, 0, 0)); return; }
        // fling, then drag and gravity take over and they flutter down, swaying
        s.v.y -= 9.0 * dt; s.v.multiplyScalar(Math.exp(-2.2 * dt));
        if (s.v.y < -1.2) s.v.y = -1.2 + 0.4 * Math.sin(t * 5 + s.ph);
        s.p.addScaledVector(s.v, dt);
        s.p.x += Math.sin(t * 3 + s.ph) * 0.6 * dt; s.p.z += Math.cos(t * 2.6 + s.ph) * 0.6 * dt;
        if (s.p.y < 0.05) { s.p.y = 0.05; s.v.set(0, 0, 0); } else s.q.multiply(dq.setFromAxisAngle(s.w, s.spin * dt * (0.3 + 0.7 * Math.min(1, s.v.length() / 3))));
        petals.setMatrixAt(i, M.compose(s.p, s.q, SC.setScalar(s.s * k)));
      });
      petals.instanceMatrix.needsUpdate = true;
      petMat.uniforms.uAlpha.value = 1 - ease.in(clamp01((p - 0.75) / 0.25));
    }, () => this._disposeGroup(petals));

    // ---- and he steams like he just stepped out of the shower in his armour
    this.at(IMPACT + 0.9, () => { oath(this, 'oathSoak', 0.9); oath(this, 'oathSteam', 1); });
    // motes of dawn hanging in the air
    for (let e = 0; e < 3; e++) this.at(IMPACT + 0.1 + e * 0.3, () => this.particles.play('motes', pos, { colors: [gold, hot], count: 12, speed: 1.0, life: 1.8, size: 0.06 }));
  },

  _drizzle(pos, c) {
    const { rand, ease, clamp01, screenUp, logDepthShader } = fxKit;
    const up = screenUp(this.camera);
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale;
    const END = 3.6, top = pos.y + R * 0.9;
    // the cloud: small, dark, very local, low over the die and a little up-screen so the die stays in view
    const cc = new THREE.Vector3(pos.x, top + 0.35, pos.z).addScaledVector(up, 0.4);
    const puffs = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rand(-0.3, 0.3), r = i === 0 ? 0 : rand(0.12, 0.3);
      puffs.push({ x: cc.x + Math.cos(a) * r * 1.25, y: cc.y + rand(-0.05, 0.12), z: cc.z + Math.sin(a) * r * 0.75, s: rand(0.26, 0.36) * (i === 0 ? 1.3 : 1), d: rand(0, 0.25) });
    }
    const grey = [new THREE.Color('#8b94a4'), new THREE.Color('#6d7585'), new THREE.Color('#a3abb8')];
    puffs.forEach((p, i) => this.at(p.d, () => this.particles.smoke.spawn({ x: p.x, y: p.y, z: p.z, vx: rand(-0.03, 0.03), vy: 0, vz: rand(-0.03, 0.03),
      color: grey[i % 3], size: p.s, life: END - p.d - 0.3, gravity: 0, drag: 2, grow: 0.15 })));
    // a rumble of disappointment
    this.at(0.5, () => this.shake(0.04, 0.3));
    // rain: thin streaks falling from the cloud onto the die alone
    const N = 46;
    const geo = new THREE.BufferGeometry();
    const P = new Float32Array(N * 6);
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = logDepthShader({ uniforms: { uA: { value: 0 } }, vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uA; void main(){ gl_FragColor = vec4(0.78, 0.88, 0.96, 0.55 * uA); }', transparent: true, depthWrite: false });
    const rain = new THREE.LineSegments(geo, mat); rain.frustumCulled = false; rain.renderOrder = 7; this.scene.add(rain);
    const D = Array.from({ length: N }, () => ({ x: 0, y: -1, z: 0, vy: 0, on: false }));
    const lean = new THREE.Vector3(pos.x - cc.x, 0, pos.z - cc.z);
    this.task(0.4, 2.7, (p, dt) => {
      const t = 0.4 + p * 2.7, raining = t < 2.7;
      mat.uniforms.uA.value = clamp01((t - 0.4) / 0.2) * (1 - clamp01((t - 2.8) / 0.3));
      D.forEach((d, i) => {
        if (!d.on || d.y < 0.04) {
          // pitter-patter: each drop that hits the plate splashes a couple of glints up off it
          if (d.on && d.hit) for (let j = 0; j < 2; j++) this.particles.glow.spawn({ x: d.x, y: d.hy, z: d.z, vx: rand(-0.5, 0.5), vy: rand(0.4, 1.0), vz: rand(-0.5, 0.5), color: new THREE.Color('#dcefff'), size: rand(0.025, 0.04), life: rand(0.15, 0.3), gravity: 6, drag: 0.5, twinkle: 0 });
          if (!raining || Math.random() > 0.35) { d.on = false; P.fill(0, i * 6, i * 6 + 6); return; }
          const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random()) * 0.32;
          d.x = cc.x + Math.cos(a) * r * 1.2; d.y = cc.y - 0.1; d.z = cc.z + Math.sin(a) * r * 0.7; d.vy = -rand(4.5, 6); d.on = true; d.hit = false;
        }
        d.y += d.vy * dt; d.x += lean.x * 1.6 * dt; d.z += lean.z * 1.6 * dt;
        // land on the die if it's over it (inside its footprint)
        const dx = d.x - pos.x, dz = d.z - pos.z;
        if (dx * dx + dz * dz < R * R * 0.6 && d.y < top - 0.1 * Math.sqrt(dx * dx + dz * dz)) { d.hit = true; d.hy = d.y; d.y = 0.0; }
        const o = i * 6;
        P[o] = d.x; P[o + 1] = d.y; P[o + 2] = d.z; P[o + 3] = d.x - lean.x * 0.05; P[o + 4] = d.y + 0.14; P[o + 5] = d.z - lean.z * 0.05;
      });
      geo.attributes.position.needsUpdate = true;
    }, () => { this.scene.remove(rain); geo.dispose(); mat.dispose(); });
    // the die gets soaked; the oath gutters like a wet candle
    this.at(0.55, () => { oath(this, 'oathSoak', 1.3); oath(this, 'oathSputter', 2.8); });
    // then: pfft (a sad little wisp of steam)
    this.at(3.0, () => oath(this, 'oathSteam', 0.3));
  },
};
