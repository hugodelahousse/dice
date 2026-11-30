// Lightweight GPU-point particle system + effect presets (sparks, bursts, fireworks, smoke…).
import * as THREE from '../vendor/three.module.js';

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
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float core = smoothstep(0.45, 0.0, d);
    float halo = pow(1.0 - d, 2.0);
    vec3 col = mix(vColor, vec3(1.0), core * 0.35);
    gl_FragColor = vec4(col * (halo + core * 0.6) * vAlpha, 1.0);
  }`;

const FRAG_SMOKE = /* glsl */ `
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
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
    this.onDeath = new Array(max);
    const g = (this.geometry = new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: VERT,
      fragmentShader: additive ? FRAG_GLOW : FRAG_SMOKE,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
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
};

export class ParticleSystem {
  constructor(scene) {
    this.glow = new Pool(6000, true);
    this.smoke = new Pool(600, false);
    scene.add(this.glow.points, this.smoke.points);
    this.time = 0;
    this._c = new THREE.Color();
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
        const target = new THREE.Vector3(pos.x + rand(-2.5, 2.5), c.height * rand(0.8, 1.15), pos.z + rand(-2, 1));
        const t = 0.55; // rocket flight time
        const g = -4;
        const rocket = {
          x: pos.x, y: pos.y + 0.6, z: pos.z,
          vx: (target.x - pos.x) / t, vy: (target.y - pos.y - 0.5 * g * t * t) / t, vz: (target.z - pos.z) / t,
          color: this._c.set('#fff2c4').clone(), size: c.size * 1.4, life: t, gravity: g, drag: 0,
          onDeath: (x, y, z) => this._shell({ x, y, z }, c, colors),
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
      }, s * 380);
    }
  }

  _shell(p, c, colors) {
    const n = c.count;
    for (let i = 0; i < n; i++) {
      const [dx, dy, dz] = randomDir();
      const sp = c.speed * rand(0.9, 1);
      const col = this.color(colors);
      // a star and a short trail of embers behind it, so bursts read as streaks
      for (let k = 0; k < 3; k++) {
        const f = 1 - k * 0.12;
        this.glow.spawn({
          x: p.x, y: p.y, z: p.z, vx: dx * sp * f, vy: dy * sp * f, vz: dz * sp * f,
          color: col, size: c.size * (k ? 0.55 : 1) * rand(0.8, 1.1), life: c.life * rand(0.75, 1.05) * (k ? 0.7 : 1),
          gravity: -3, drag: 2, twinkle: k ? 0.9 : 0.35,
        });
      }
    }
    // bright flash at the centre
    this.glow.spawn({ x: p.x, y: p.y, z: p.z, color: this.color(colors), size: c.size * 6, life: 0.14, gravity: 0, drag: 0 });
  }

  // A sad puff of smoke with a couple of dying sparks (fumbles).
  _fizzle(pos, c) {
    for (let i = 0; i < c.count; i++) {
      setTimeout(() => {
        this.smoke.spawn({
          x: pos.x + rand(-0.3, 0.3), y: pos.y + 1.4 + rand(0, 0.3), z: pos.z + rand(-0.3, 0.3),
          vx: rand(-0.35, 0.35), vy: rand(1.4, 2.4), vz: rand(-0.35, 0.35),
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

function shuffle(a) {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [b[i], b[j]] = [b[j], b[i]]; }
  return b;
}
