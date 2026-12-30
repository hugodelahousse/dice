// Lightweight GPU-point particle system + effect presets (sparks, bursts, fireworks, smoke…).
import * as THREE from '../vendor/three.module.js';

/**
 * "Pure light" blending: adds colour without touching the canvas's alpha. Dice So Nice draws on a transparent
 * canvas over the Foundry board; plain additive blending also adds alpha there, which shows as dark halos/silhouettes.
 */
export function lightBlend(m) {
  m.blending = THREE.CustomBlending;
  m.blendEquation = THREE.AddEquation;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendDst = THREE.OneFactor;
  m.blendEquationAlpha = THREE.AddEquation;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  return m;
}

/** 1 while a DiceScene draws its glow pass. One flag for the page: two scenes never render at the same moment. */
export const previewBloom = { value: 0 };
/** The host's glow-pass flag: Dice So Nice's in Foundry, else the DiceScene's. */
export const bloomFlag = () => globalThis.game?.dice3d?.uniforms?.globalBloom || previewBloom;
/** Is the host rendering its glow (bloom) pass right now? */
export const inBloom = () => bloomFlag().value > 0.5;

const VERT = /* glsl */ `
  attribute float size;
  attribute float alpha;
  attribute vec3 color;
  varying float vAlpha;
  varying vec3 vColor;
  uniform float uScale;
  void main() {
    vAlpha = alpha;
    vColor = color;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * uScale / -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;

const FRAG_GLOW = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  uniform float uBloom; // 1 while Dice So Nice renders its glow pass: stay dim there so bloom doesn't wash out
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float core = smoothstep(0.45, 0.0, d);
    float halo = pow(max(0.0, 1.0 - d), 2.0);
    vec3 col = mix(vColor, vec3(1.0), core * 0.35);
    gl_FragColor = vec4(col * (halo + core * 0.6) * vAlpha * (1.0 - 0.8 * uBloom), 1.0);
  }`;

const FRAG_SMOKE = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  uniform float uBloom;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    if (uBloom > 0.5) discard; // smoke never glows
    gl_FragColor = vec4(vColor, vAlpha * smoothstep(1.0, 0.15, d) * 0.8);
  }`;

class Pool {
  constructor(max, additive) {
    this.max = max;
    this.next = 0;
    this.live = 0;
    const f = (n) => new Float32Array(max * n);
    this.pos = f(3); this.vel = f(3); this.col = f(3);
    this.size = f(1); this.size0 = f(1); this.alpha = f(1);
    this.life = f(1); this.maxLife = f(1);
    this.gravity = f(1); this.drag = f(1); this.twinkle = f(1); this.grow = f(1);
    this.cx = f(1); this.cz = f(1); this.spin = f(1);
    this.onDeath = new Array(max);
    const g = (this.geometry = new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 }, uBloom: { value: 0 } },
      vertexShader: VERT,
      fragmentShader: additive ? FRAG_GLOW : FRAG_SMOKE,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    if (additive) lightBlend(this.material);
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
  }

  spawn(p) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    if (this.life[i] <= 0) this.live++;
    const i3 = i * 3;
    this.pos[i3] = p.x; this.pos[i3 + 1] = p.y; this.pos[i3 + 2] = p.z;
    this.vel[i3] = p.vx || 0; this.vel[i3 + 1] = p.vy || 0; this.vel[i3 + 2] = p.vz || 0;
    this.col[i3] = p.color.r; this.col[i3 + 1] = p.color.g; this.col[i3 + 2] = p.color.b;
    this.size[i] = this.size0[i] = p.size;
    this.life[i] = this.maxLife[i] = p.life;
    this.gravity[i] = p.gravity ?? -6;
    this.drag[i] = p.drag ?? 1.5;
    this.twinkle[i] = p.twinkle || 0;
    this.grow[i] = p.grow || 0;
    this.spin[i] = p.spin || 0; // rad/s around the vertical axis through (cx, cz)
    this.cx[i] = p.cx ?? p.x;
    this.cz[i] = p.cz ?? p.z;
    this.alpha[i] = 1;
    this.onDeath[i] = p.onDeath || null;
  }

  update(dt, t) {
    if (!this.live) return;
    let live = 0;
    const deaths = [];
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const i3 = i * 3;
      if (this.life[i] <= 0) {
        this.size[i] = 0;
        this.alpha[i] = 0;
        if (this.onDeath[i]) deaths.push([this.onDeath[i], this.pos[i3], this.pos[i3 + 1], this.pos[i3 + 2]]);
        continue;
      }
      live++;
      const k = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i3] *= k; this.vel[i3 + 2] *= k;
      this.vel[i3 + 1] = this.vel[i3 + 1] * k + this.gravity[i] * dt;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      if (this.spin[i]) {
        const a = this.spin[i] * dt, ca = Math.cos(a), sa = Math.sin(a);
        const dx = this.pos[i3] - this.cx[i], dz = this.pos[i3 + 2] - this.cz[i];
        this.pos[i3] = this.cx[i] + dx * ca - dz * sa;
        this.pos[i3 + 2] = this.cz[i] + dx * sa + dz * ca;
      }
      if (this.pos[i3 + 1] < 0.02) { this.pos[i3 + 1] = 0.02; this.vel[i3 + 1] *= -0.3; }
      const lf = this.life[i] / this.maxLife[i]; // 1 -> 0
      let a = Math.min(1, lf * 2.2) * Math.min(1, (1 - lf) * 12 + 0.2);
      if (this.twinkle[i]) a *= 1 - this.twinkle[i] * 0.5 * (1 + Math.sin(t * 40 + i * 7.3));
      this.alpha[i] = a;
      this.size[i] = this.size0[i] * (1 + this.grow[i] * (1 - lf));
    }
    this.live = live;
    const g = this.geometry.attributes;
    g.position.needsUpdate = g.color.needsUpdate = g.size.needsUpdate = g.alpha.needsUpdate = true;
    for (const [fn, x, y, z] of deaths) fn(x, y, z);
  }
}

const rand = (a, b) => a + Math.random() * (b - a);
function randomDir() {
  const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
  return [r * Math.cos(th), u, r * Math.sin(th)];
}

/** Default looks for each preset; theme values override these. */
export const PRESETS = {
  sparks: { colors: ['#ffd27a', '#ffffff'], size: 0.16, life: 0.5, speed: 1.2, gravity: -3, rate: 50 },
  burst: { colors: ['#ffd27a', '#ffffff'], size: 0.18, life: 0.45, speed: 5, gravity: -9, count: 14 },
  firework: { colors: ['#ffcf5c', '#ff8fb8', '#cdb8ff', '#ffffff'], size: 0.3, life: 1.3, speed: 7, count: 110, shells: 3, height: 4.5 },
  fizzle: { colors: ['#8d84a3', '#5f5873'], sparkColors: ['#ffcf5c'], size: 0.55, life: 1.8, count: 22 },
  ripple: { colors: ['#cdb8ff', '#ffffff'], size: 0.2, life: 0.9, speed: 7, count: 70 },
  motes: { colors: ['#cdb8ff', '#ffffff'], size: 0.15, life: 2.2, speed: 1.2, count: 60 },
  swirl: { colors: ['#d9822b', '#b5541c', '#e8c070', '#ffffff'], size: 0.22, life: 1.8, speed: 2.2, count: 120, spin: 5, radius: 1.4 },
  halo: { colors: ['#ffd98a', '#ffffff'], size: 0.17, life: 1.5, speed: 2.2, count: 60, rings: 3 },
  smite: { colors: ['#fff1c1', '#ffd36b', '#ffffff'], size: 0.24, life: 1.1, speed: 9, count: 140 },
  nova: { colors: ['#e8e4ff', '#b9a6ff', '#ffffff'], size: 0.2, life: 1.8, speed: 3.2, count: 140 },
  dust: { colors: ['#b0a080', '#8a7a5c'], size: 0.6, life: 1.1, speed: 1.6, count: 10 },
};

export class ParticleSystem {
  constructor(scene) {
    this.glow = new Pool(6000, true);
    this.smoke = new Pool(600, false);
    scene.add(this.glow.points, this.smoke.points);
    this.time = 0;
    this._c = new THREE.Color();
  }

  /** Horizontal direction (x, z) that points up the screen for the current camera. */
  setScreenUp(camera) {
    const v = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    v.y = 0;
    if (v.lengthSq() < 1e-6) v.set(0, 0, -1);
    v.normalize();
    this.screenUp = { x: v.x, z: v.z };
  }

  setScale(px) {
    this.glow.material.uniforms.uScale.value = px;
    this.smoke.material.uniforms.uScale.value = px;
  }

  get active() {
    return this.glow.live > 0 || this.smoke.live > 0;
  }

  update(dt) {
    this.time += dt;
    this.glow.update(dt, this.time);
    this.smoke.update(dt, this.time);
  }

  color(list) {
    return this._c.set(list[(Math.random() * list.length) | 0]).clone();
  }

  /** Run a preset at a position. cfg = preset defaults merged with the theme's settings. */
  play(preset, pos, cfg = {}, extra = {}) {
    if (Array.isArray(cfg)) { // layered effects: [{preset, ...}, {preset, ...}]
      for (const c of cfg) this.play(c.preset || preset, pos, c, extra);
      return;
    }
    const c = { ...PRESETS[preset], ...cfg };
    const fn = this['_' + preset];
    if (fn) fn.call(this, pos, c, extra);
  }

  // trail: call every frame with dt and the die's speed
  _sparks(pos, c, { dt = 1 / 60, speed = 10, radius = 1 }) {
    const n = c.rate * dt * Math.min(2, speed / 12);
    let k = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
    while (k--) {
      const [dx, dy, dz] = randomDir();
      this.glow.spawn({
        x: pos.x + dx * radius * 0.8, y: pos.y + dy * radius * 0.8, z: pos.z + dz * radius * 0.8,
        vx: dx * c.speed, vy: dy * c.speed + 0.5, vz: dz * c.speed,
        color: this.color(c.colors), size: c.size * rand(0.6, 1.2), life: c.life * rand(0.6, 1.2),
        gravity: c.gravity, drag: 2, twinkle: 0.6,
      });
    }
  }

  _burst(pos, c, { strength = 1 }) {
    const n = Math.round(c.count * Math.min(2, strength));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const up = rand(0.3, 1);
      const sp = c.speed * rand(0.5, 1.1) * Math.min(1.6, strength);
      this.glow.spawn({
        x: pos.x, y: Math.max(0.05, pos.y), z: pos.z,
        vx: Math.cos(a) * sp, vy: up * sp, vz: Math.sin(a) * sp,
        color: this.color(c.colors), size: c.size * rand(0.6, 1.1), life: c.life * rand(0.6, 1.2),
        gravity: c.gravity, drag: 2.5, twinkle: 0.3,
      });
    }
  }

  // Rocket shells launched from the die, each bursting into a sphere of glittering stars.
  _firework(pos, c) {
    const shells = c.shells || 1;
    for (let s = 0; s < shells; s++) {
      setTimeout(() => {
        const colors = shuffle(c.colors).slice(0, 2);
        // rockets rise and also travel "up the screen", so they read as shooting upward even from a top-down camera
        const up = this.screenUp || { x: 0, z: 0 };
        // bursts spread around and just above the die (wider for big shows), staying in frame from overhead
        const spread = shells > 3 ? 2.6 : 1.8;
        const lift = rand(0.8, 1.8);
        const side = { x: -up.z, z: up.x };
        const sx = rand(-spread, spread);
        const target = new THREE.Vector3(pos.x + side.x * sx + up.x * lift, c.height * rand(0.8, 1.1), pos.z + side.z * sx + up.z * lift);
        const t = 0.55; // rocket flight time
        const g = -4;
        const rocket = {
          x: pos.x, y: pos.y + 0.6, z: pos.z,
          vx: (target.x - pos.x) / t, vy: (target.y - pos.y - 0.5 * g * t * t) / t, vz: (target.z - pos.z) / t,
          color: this._c.set('#fff2c4').clone(), size: c.size * 1.4, life: t, gravity: g, drag: 0,
          onDeath: (x, y, z) => this._shell({ x, y, z }, c, colors, c.styles ? c.styles[s % c.styles.length] : 'peony', s === shells - 1 && c.finale),
        };
        this.glow.spawn(rocket);
        // rocket tail
        const tailSteps = 16;
        for (let i = 1; i <= tailSteps; i++) {
          const tt = (t * i) / tailSteps;
          setTimeout(() => {
            this.glow.spawn({
              x: pos.x + rocket.vx * tt, y: pos.y + 0.6 + rocket.vy * tt + 0.5 * g * tt * tt, z: pos.z + rocket.vz * tt,
              vx: rand(-0.3, 0.3), vy: rand(-0.6, 0), vz: rand(-0.3, 0.3),
              color: this._c.set('#ffd27a').clone(), size: c.size * 0.6, life: 0.45, gravity: -2, drag: 1, twinkle: 0.8,
            });
          }, tt * 1000);
        }
      }, s * (c.interval || 380));
    }
  }

  _shell(p, c, colors, style = 'peony', finale = false) {
    const big = finale ? 1.35 : 1;
    const n = Math.round(c.count * big);
    const star = (x, y, z, vx, vy, vz, col, size, life, extra = {}) => {
      for (let k = 0; k < 3; k++) { // star + short ember trail so bursts read as streaks
        const f = 1 - k * 0.12;
        this.glow.spawn({ x, y, z, vx: vx * f, vy: vy * f, vz: vz * f, color: col, size: size * (k ? 0.55 : 1), life: life * (k ? 0.7 : 1),
          gravity: -3, drag: 2, twinkle: k ? 0.9 : 0.35, ...extra });
      }
    };
    const up = this.screenUp || { x: 0, z: -1 };
    for (let i = 0; i < n; i++) {
      let [dx, dy, dz] = randomDir();
      if (style === 'ring') { // a flat ring facing the camera (in the table plane from top-down)
        const a = (i / n) * Math.PI * 2;
        dx = Math.cos(a); dz = Math.sin(a); dy = rand(-0.08, 0.08);
      }
      const sp = c.speed * big * rand(0.9, 1);
      const col = this.color(colors);
      const life = c.life * rand(0.75, 1.05);
      if (style === 'willow') {
        // long-lived gold stars that droop and leave trails
        star(p.x, p.y, p.z, dx * sp * 0.7, dy * sp * 0.7, dz * sp * 0.7, this._c.set('#ffd27a').clone(), c.size * 0.8, life * 1.7, { gravity: -2.2, drag: 1.2, twinkle: 0.6 });
      } else if (style === 'crossette' && i % 3 === 0) {
        // fewer, heavier stars that split into four mid-flight
        star(p.x, p.y, p.z, dx * sp, dy * sp, dz * sp, col, c.size * 1.2, 0.45, {
          onDeath: (x, y, z) => {
            for (let q = 0; q < 4; q++) {
              const a = (q / 4) * Math.PI * 2 + rand(0, 1);
              star(x, y, z, Math.cos(a) * sp * 0.45, rand(-1, 1) * sp * 0.2, Math.sin(a) * sp * 0.45, col, c.size * 0.8, life * 0.6);
            }
          },
        });
      } else if (style !== 'crossette') {
        star(p.x, p.y, p.z, dx * sp, dy * sp, dz * sp, col, c.size * rand(0.8, 1.1), life);
      }
    }
    // crackle: glittering pops scattered through the burst a moment later
    if (c.crackle || finale) {
      setTimeout(() => {
        for (let i = 0; i < 25 * big; i++) {
          const [dx, dy, dz] = randomDir();
          const r = c.speed * big * rand(0.3, 0.75) * 0.35;
          this.glow.spawn({ x: p.x + dx * r, y: p.y + dy * r, z: p.z + dz * r, color: this._c.set('#ffffff').clone(), size: c.size * rand(0.5, 0.9),
            life: rand(0.08, 0.25), gravity: 0, drag: 0, twinkle: 1 });
        }
      }, 380);
    }
    // bright flash at the centre
    this.glow.spawn({ x: p.x, y: p.y, z: p.z, color: this.color(colors), size: c.size * (finale ? 4.5 : 3), life: 0.12, gravity: 0, drag: 0 });
    void up;
  }

  // A sad puff of smoke with a couple of dying sparks (fumbles).
  _fizzle(pos, c) {
    // drift up the screen too: from a top-down camera, rising smoke would sit right on top of the die
    const up = this.screenUp || { x: 0, z: 0 };
    for (let i = 0; i < c.count; i++) {
      setTimeout(() => {
        this.smoke.spawn({
          x: pos.x + rand(-0.3, 0.3) + up.x * 0.8, y: pos.y + 1.4 + rand(0, 0.3), z: pos.z + rand(-0.3, 0.3) + up.z * 0.8,
          vx: rand(-0.35, 0.35) + up.x * 1.6, vy: rand(1.4, 2.4), vz: rand(-0.35, 0.35) + up.z * 1.6,
          color: this.color(c.colors), size: c.size * rand(0.7, 1.3), life: c.life * rand(0.7, 1.1),
          gravity: 0.3, drag: 1.2, grow: 1.6,
        });
      }, i * 25);
    }
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2;
      this.glow.spawn({
        x: pos.x, y: pos.y + 1, z: pos.z, vx: Math.cos(a) * 1.2, vy: rand(1, 2.5), vz: Math.sin(a) * 1.2,
        color: this.color(c.sparkColors || c.colors), size: 0.14, life: rand(0.3, 0.7), gravity: -8, drag: 1.5, twinkle: 0.9,
      });
    }
  }

  // Expanding ring along the floor (time ripple / shockwave).
  _ripple(pos, c) {
    for (let ring = 0; ring < 2; ring++) {
      setTimeout(() => {
        for (let i = 0; i < c.count; i++) {
          const a = (i / c.count) * Math.PI * 2;
          this.glow.spawn({
            x: pos.x + Math.cos(a) * 0.8, y: 0.15, z: pos.z + Math.sin(a) * 0.8,
            vx: Math.cos(a) * c.speed, vy: 0, vz: Math.sin(a) * c.speed,
            color: this.color(c.colors), size: c.size, life: c.life, gravity: 0, drag: 1.8, twinkle: 0.2,
          });
        }
      }, ring * 220);
    }
  }

  // Slowly rising magical motes.
  _motes(pos, c) {
    for (let i = 0; i < c.count; i++) {
      const a = Math.random() * Math.PI * 2, r = rand(0.3, 1.6);
      this.glow.spawn({
        x: pos.x + Math.cos(a) * r, y: rand(0.1, 0.8), z: pos.z + Math.sin(a) * r,
        vx: rand(-0.2, 0.2), vy: c.speed * rand(0.5, 1.2), vz: rand(-0.2, 0.2),
        color: this.color(c.colors), size: c.size * rand(0.6, 1.2), life: c.life * rand(0.6, 1.2), gravity: 0.2, drag: 0.4, twinkle: 0.8,
      });
    }
  }
}

// Wind: a whirlwind of leaves/streaks spiralling up around the die.
ParticleSystem.prototype._swirl = function (pos, c) {
  for (let i = 0; i < c.count; i++) {
    setTimeout(() => {
      const a = Math.random() * Math.PI * 2, r = c.radius * rand(0.5, 1.2);
      this.glow.spawn({
        x: pos.x + Math.cos(a) * r, y: rand(0.1, 0.6), z: pos.z + Math.sin(a) * r, cx: pos.x, cz: pos.z,
        vx: 0, vy: c.speed * rand(0.6, 1.3), vz: 0, spin: c.spin * rand(0.7, 1.2),
        color: this.color(c.colors), size: c.size * rand(0.6, 1.2), life: c.life * rand(0.7, 1.1), gravity: 0.4, drag: 0.6, twinkle: 0.2,
      });
    }, (i / c.count) * 500);
  }
};

// Divine: rings of light rising from the die, one after another.
ParticleSystem.prototype._halo = function (pos, c) {
  for (let r = 0; r < c.rings; r++) {
    setTimeout(() => {
      for (let i = 0; i < c.count; i++) {
        const a = (i / c.count) * Math.PI * 2;
        this.glow.spawn({
          x: pos.x + Math.cos(a) * 1.3, y: pos.y + 0.2, z: pos.z + Math.sin(a) * 1.3, cx: pos.x, cz: pos.z,
          vx: Math.cos(a) * 0.4, vy: c.speed, vz: Math.sin(a) * 0.4, spin: 1.2,
          color: this.color(c.colors), size: c.size, life: c.life, gravity: 0, drag: 0.8, twinkle: 0.3,
        });
      }
    }, r * 260);
  }
};

// Radiant smite: a column of light slamming up from the die plus a shockwave on the floor.
ParticleSystem.prototype._smite = function (pos, c) {
  for (let i = 0; i < c.count; i++) {
    const a = Math.random() * Math.PI * 2, r = rand(0, 0.5);
    this.glow.spawn({
      x: pos.x + Math.cos(a) * r, y: rand(0.1, 1), z: pos.z + Math.sin(a) * r,
      vx: Math.cos(a) * 0.3, vy: c.speed * rand(0.5, 1.2), vz: Math.sin(a) * 0.3,
      color: this.color(c.colors), size: c.size * rand(0.6, 1.3), life: c.life * rand(0.6, 1.1), gravity: -2, drag: 1.2, twinkle: 0.3,
    });
  }
  for (let i = 0; i < 70; i++) {
    const a = (i / 70) * Math.PI * 2;
    this.glow.spawn({
      x: pos.x, y: 0.15, z: pos.z, vx: Math.cos(a) * 8, vy: 0, vz: Math.sin(a) * 8,
      color: this.color(c.colors), size: c.size * 0.8, life: 0.6, gravity: 0, drag: 2.5,
    });
  }
  this.glow.spawn({ x: pos.x, y: pos.y + 0.5, z: pos.z, color: this._c.set(c.colors[0]).clone(), size: c.size * 9, life: 0.2, gravity: 0, drag: 0 });
};

// Starlight: a slow, twinkling sphere of stars blooming out from the die.
ParticleSystem.prototype._nova = function (pos, c) {
  for (let i = 0; i < c.count; i++) {
    const [dx, dy, dz] = randomDir();
    const sp = c.speed * rand(0.4, 1);
    this.glow.spawn({
      x: pos.x, y: pos.y + 0.3, z: pos.z, vx: dx * sp, vy: Math.abs(dy) * sp + 0.6, vz: dz * sp,
      color: this.color(c.colors), size: c.size * rand(0.5, 1.4), life: c.life * rand(0.6, 1.2), gravity: -0.3, drag: 1.4, twinkle: 1,
    });
  }
};

// Dust kicked up on impact (smoke layer).
ParticleSystem.prototype._dust = function (pos, c, { strength = 1 }) {
  // a billowing puff that rises and drifts up the screen (visible from a top-down camera too)
  const up = this.screenUp || { x: 0, z: 0 };
  const n = Math.round(c.count * Math.min(2, strength) * 1.6);
  for (let i = 0; i < n; i++) {
    setTimeout(() => {
      const a = Math.random() * Math.PI * 2, sp = c.speed * rand(0.4, 1);
      this.smoke.spawn({
        x: pos.x + Math.cos(a) * 0.6, y: rand(0.3, 1.2), z: pos.z + Math.sin(a) * 0.6,
        vx: Math.cos(a) * sp + up.x * 1.3, vy: rand(0.6, 1.4), vz: Math.sin(a) * sp + up.z * 1.3,
        color: this.color(c.colors), size: c.size * rand(1.1, 1.7), life: c.life * rand(1.3, 1.9), gravity: 0.2, drag: 1.4, grow: 1.8,
      });
    }, i * 18);
  }
};

function shuffle(a) {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}
