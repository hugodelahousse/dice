// Radiant set pieces: divineLight, and radiantFlare (damage-radiant's crit). SetPieces methods, mixed in by fx3d.js.
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';
import { rand, ease } from './fx3d.js';

export class FxPanels {
  // Holy: light breaks over the die. A blinding bloom from above, soft rays wheeling out across the table, a ring
  // of light rolling outward, motes of light drifting up.
  _divineLight(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet, T = quiet ? 0.6 : 1;
    const gold = c.color || '#ffe2a0';
    if (!quiet) this._dim(0.4, 2.6, 0.75);
    // light pours down: a bright bloom gathering over the die
    const bloom = this.sprite('glow', gold, { additive: true, size: 1, order: 18, depthTest: false });
    bloom.position.copy(pos).add(new THREE.Vector3(0, 1.2, 0));
    this.task(0, 2.4 * T, (p) => {
      const g = p < 0.2 ? ease.out(p / 0.2) : 1;
      bloom.scale.setScalar(1.0 + 1.6 * k * g + 0.15 * Math.sin(p * 12));
      bloom.material.opacity = (p < 0.2 ? g : p > 0.6 ? 1 - (p - 0.6) / 0.4 : 1) * 0.5;
    }, () => this.remove(bloom));
    // soft rays fanning out on the table, slowly turning (wide, feathered: light, not spikes)
    const rays = new THREE.Group(); rays.position.set(pos.x, 0.05, pos.z); rays.renderOrder = 3; this.scene.add(rays);
    const rayMat = lightBlend(new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(gold) }, uAlpha: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying vec2 vUv; void main(){ float across = 1.0 - abs(vUv.x * 2.0 - 1.0); float a = smoothstep(0.0, 1.0, across) * pow(max(0.0, 1.0 - vUv.y), 1.8) * uAlpha; gl_FragColor = vec4(uColor * 1.4 * a, a); }',
      transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    const rg = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    for (let i = 0; i < 9; i++) { const m = new THREE.Mesh(rg, rayMat); m.rotation.set(-Math.PI / 2, 0, (i / 9) * Math.PI * 2 + rand(-0.15, 0.15)); m.scale.set(rand(1.4, 2.0), rand(3.2, 4.6), 1); m.position.y = 0; rays.add(m); }
    this.task(0.2, 2.2 * T, (p, dt) => { rays.rotation.y += dt * 0.35; rayMat.uniforms.uAlpha.value = 0.55 * k * (p < 0.15 ? p / 0.15 : p > 0.6 ? 1 - (p - 0.6) / 0.4 : 1); rays.scale.setScalar(k * 0.6 + k * 0.4 * ease.out(Math.min(1, p / 0.3))); },
      () => { this.scene.remove(rays); rg.dispose(); rayMat.dispose(); });
    this.at(0.25, () => {
      this.flash(pos, '#fff1c8', 40 * k, 0.6);
      if (!quiet) this.shake(0.2, 0.35);
      if (!quiet) this.shockwave(pos, gold, { from: 1, to: 1 + 3.5 * k, dur: 1.1 * T, width: 0.06 });
      this.particles.play('halo', pos, { colors: [gold, '#fff6dc', '#ffffff'], rings: 2, count: Math.round(50 * k), speed: 1.8, life: 1.6 * T, size: 0.12 });
      for (let e = 0; e < (quiet ? 2 : 4); e++) this.at(e * 0.3, () => this.particles.play('motes', pos, { colors: [gold, '#ffffff'], count: Math.round(30 * k), speed: 1.4, life: 2 }));
    });
  }

  /**
   * RADIANT: the die's own light flares. On a panel die (sculpt kind `panels`) the core flares: the seams blaze and
   * widen, light floods through the panels, the frames part a touch and settle, sparks
   * spill out of the seams. No screen flash (a sprite that big greys the whole table): motes drifting up: no rings, nothing on the table (it plays on every max damage die, so it stays graceful).
   */
  _radiantFlare(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [white, gold] = (c.colors?.length >= 2 ? c.colors : ['#fffbe8', '#ffd77e']);
    if (!quiet) this._dim(0.3, 2.2, 0.7);
    // the die's own light (panels builder): flare it
    this.die?.traverse?.((o) => { if (typeof o.userData?.flare === 'function') o.userData.flare(k * (quiet ? 1.3 : 1.6)); });
    // a burst of light from the die (soft even when quiet); a full crit adds a stronger one and a nudge
    if (!quiet) this.shake(0.15, 0.3);
    // motes of light drifting up from it
    for (let e = 0; e < (quiet ? 2 : 4); e++) this.at(0.1 + e * 0.25, () => this.particles.play('motes', pos, { colors: [gold, white], count: Math.round((quiet ? 14 : 30) * k), speed: 1.1, life: 1.8, size: 0.06 }));
  }
}
