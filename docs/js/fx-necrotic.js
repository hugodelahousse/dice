// Necrotic set piece: wither (damage-necrotic's crit). SetPieces methods, mixed in by fx3d.js.
import * as THREE from '../vendor/three.module.js';
import { rand } from './fx3d.js';

export class FxNecrotic {
  // Necrotic: the die drinks the life around it. Darkness falls, rot races across the table in glowing green veins that
  // beat like a heart, wisps of life are torn from the air and spiral into the die, and each heartbeat booms outward.
  _wither(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [glow, hot, rot] = (c.colors?.length >= 3 ? c.colors : ['#4dff6a', '#d4ffb8', '#0b0906']);
    const life = quiet ? 1.8 : 3.2, beat = 0.85;
    if (!quiet) this._dim(0.6, life, 0.8);
    this.shake((quiet ? 0.12 : 0.3) * k, 0.4);
    const R = 5 * k;
    const blight = this._floorDisc(pos, R, `uniform vec3 uG; uniform vec3 uH; uniform vec3 uRot; uniform float uLife; uniform float uBeat;
      float heart(float ph){ ph = fract(ph); return exp(-ph * 14.0) + 0.7 * exp(-max(0.0, ph - 0.18) * 12.0) * step(0.18, ph); }
      void main(){
        float r = length(vU); float ang = atan(vU.y, vU.x);
        float t = uAge * uLife;
        float front = min(1.0, t / 0.9) * (0.75 + 0.25 * fbm(vec3(cos(ang) * 2.5, sin(ang) * 2.5, uSeed)));
        float inside = 1.0 - smoothstep(front - 0.08, front, r);
        vec3 p = vec3(vU * 3.2, uSeed);
        vec3 w = p + vec3(fbm(p * 1.3), fbm(p * 1.3 + 4.0), 0.0) * 1.5;
        float core = max(pow(max(0.0, ridge(w)), 30.0), pow(max(0.0, ridge(w * 2.2 + 3.0)), 40.0) * 0.7);
        float halo = pow(max(0.0, ridge(w)), 6.0);
        float b = heart(t / uBeat - r * 1.2);
        float fade = 1.0 - smoothstep(0.7, 1.0, uAge);
        float stain = inside * (0.55 + 0.35 * fbm(p * 2.0)) * (1.0 - r * 0.6);
        vec3 c = mix(uRot, uG * 0.5, halo * 0.3);
        c = mix(c, mix(uG * 0.7, uH * 2.4, b), core * inside);
        float a = max(stain, core * inside) * fade;
        gl_FragColor = vec4(c, a);
      }`, { uG: { value: new THREE.Color(glow) }, uH: { value: new THREE.Color(hot) }, uRot: { value: new THREE.Color(rot) }, uLife: { value: life }, uBeat: { value: beat } });
    this.task(0, life, (p) => { blight.material.uniforms.uAge.value = p; }, () => this.remove(blight));
    // heartbeats: a dark boom and a green ring rolling out on every beat
    for (let b = 0; b * beat < life * 0.75; b++) {
      this.at(b * beat, () => { this.shockwave(pos, glow, { from: 0.8, to: 5.5 * k, dur: 0.8, width: 0.015 }); this.flash(pos, glow, 25 * k, 0.3); });
      this.at(b * beat + 0.18, () => this.shockwave(pos, glow, { from: 0.8, to: 4 * k, dur: 0.7, width: 0.01 }));
    }
    // life torn out of the air, spiralling into the die
    const pull = (from) => {
      const to = pos.clone().add(new THREE.Vector3(0, 0.3, 0));
      const d = to.clone().sub(from), dist = d.length(), T = rand(0.5, 0.9);
      const tang = new THREE.Vector3(-d.z, 0, d.x).normalize().multiplyScalar(dist * 0.6 / T);
      this.particles.glow.spawn({ x: from.x, y: from.y, z: from.z, vx: d.x / T + tang.x, vy: d.y / T, vz: d.z / T + tang.z, color: new THREE.Color(Math.random() < 0.6 ? hot : glow), size: rand(0.08, 0.16), life: T, gravity: 0, drag: 0, twinkle: 0.4,
        spin: 1.2, cx: pos.x, cz: pos.z });
    };
    this.task(0.2, life * 0.7, () => {
      for (let i = 0; i < (quiet ? 2 : 5) * k; i++) { const a = rand(0, Math.PI * 2), r = rand(2.5, 5.5) * k; pull(new THREE.Vector3(pos.x + Math.cos(a) * r, rand(0.2, 2.2), pos.z + Math.sin(a) * r)); }
    });
    // ash and black smoke rising off the blighted table
    for (let e = 0; e < (quiet ? 3 : 8); e++) this.at(0.3 + e * 0.3, () => {
      for (let i = 0; i < 6; i++) {
        const a = rand(0, Math.PI * 2), r = rand(0.8, 3.5) * k;
        this.particles.smoke.spawn({ x: pos.x + Math.cos(a) * r, y: 0.15, z: pos.z + Math.sin(a) * r, vx: rand(-0.1, 0.1), vy: rand(0.4, 0.9), vz: rand(-0.1, 0.1), color: new THREE.Color('#1c1915'), size: rand(0.8, 1.4), life: rand(1.2, 2), gravity: -0.2, drag: 0.6, grow: 1.3 });
      }
    });
    // the final drink: a burst of light swallowed by the die
    this.at(life * 0.72, () => { this.flash(pos, hot, 80 * k, 0.5); this.particles.play('burst', pos, { colors: [hot, glow], count: Math.round(40 * k), speed: 3 * k, life: 0.5, size: 0.12 }, { strength: 1 }); });
  }
}
