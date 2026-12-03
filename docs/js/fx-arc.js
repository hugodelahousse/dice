// Lightning set pieces: lightningStrike, and stormStrike (damage-lightning's crit), with the bolt helpers they share.
// SetPieces methods, mixed in by fx3d.js.
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';
import { rand, jagged, polyTube, screenUp } from './fx3d.js';

export class FxArc {
  // ---------- elemental crits ----------
  /** Strike `group` of bolt meshes: replace them with a fresh jagged bolt (core + glow) from a to b, with forks. */
  _bolt(group, a, b, { core = '#ffffff', glow = '#9cc4ff', r = 0.05, forks = 3, rough = 0.28 } = {}) {
    group.children.slice().forEach((m) => { group.remove(m); m.geometry.dispose(); });
    const main = jagged(a, b, 6, rough);
    const add = (pts, rr) => { group.add(polyTube(pts, rr * 2.4, group.userData.glow), polyTube(pts, rr, group.userData.core)); };
    group.userData.glow ||= glowMat(glow, 0.4);
    group.userData.core ||= glowMat(core, 1);
    add(main, r);
    for (let f = 0; f < forks; f++) {
      const i = Math.floor(rand(0.25, 0.8) * main.length), from = main[i];
      const dir = b.clone().sub(a).normalize().add(new THREE.Vector3(rand(-1, 1), rand(-0.6, 0.2), rand(-1, 1)).multiplyScalar(0.9)).normalize();
      add(jagged(from, from.clone().addScaledVector(dir, a.distanceTo(b) * rand(0.12, 0.3)), 4, 0.35), r * 0.55);
    }
  }
  _boltGroup() { const g = new THREE.Group(); g.renderOrder = 20; this.scene.add(g); return g; }
  _killBolt(g) { this.scene.remove(g); g.traverse((o) => o.geometry?.dispose()); g.userData.glow?.dispose(); g.userData.core?.dispose(); }

  // Lightning: a forked bolt cracks down onto the die, flickers, then chain lightning crawls across the table.
  _lightningStrike(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const up = screenUp(this.camera), glow = c.glowColor || '#a98cff';
    const from = pos.clone().addScaledVector(up, quiet ? 6 : 8).add(new THREE.Vector3(rand(-1.5, 1.5), quiet ? 5 : 12, 0));
    if (!quiet) this._dim(0.45, 1.6, 0.7);
    const bolt = this._boltGroup();
    const strikes = quiet ? [0.1, 0.2] : [0.12, 0.2, 0.34, 0.5];
    strikes.forEach((t, i) => this.at(t, () => {
      this._bolt(bolt, from, pos.clone().add(new THREE.Vector3(0, 0.6, 0)), { glow, r: i === 0 ? 0.045 : 0.032, forks: 4 });
      bolt.visible = true;
      this.flash(pos, '#dfe8ff', (i === 0 ? 110 : 50) * k * (quiet ? 0.5 : 1), 0.25);
      this.shake((i === 0 ? 0.6 : 0.2) * k * (quiet ? 0.4 : 1), 0.25);
      this.at(0.05, () => (bolt.visible = i === strikes.length - 1 ? true : false));
    }));
    this.task(strikes.at(-1), 0.35, (p) => { bolt.userData.glow.opacity = 0.55 * (1 - p); bolt.userData.core.opacity = 1 - p; }, () => this._killBolt(bolt));
    this.at(0.12, () => this.particles.play('burst', pos, { colors: ['#ffffff', '#cfe0ff', glow], count: Math.round(70 * k), speed: 8 * k, life: 0.4, size: 0.13 }, { strength: 1.3 * k }));
    // chain lightning: arcs skittering out over the table, re-forming every few frames
    const nArcs = quiet ? 3 : 6, arcs = Array.from({ length: nArcs }, () => ({ g: this._boltGroup(), to: new THREE.Vector3() }));
    arcs.forEach((a, i) => { const ang = (i / nArcs) * Math.PI * 2 + rand(-0.3, 0.3), r = rand(2.6, 4.2) * k; a.to.set(pos.x + Math.cos(ang) * r, 0.08, pos.z + Math.sin(ang) * r); });
    let next = 0;
    this.task(0.3, quiet ? 0.6 : 0.9, (p) => {
      if (this.time < next) return;
      next = this.time + 0.06;
      arcs.forEach((a) => {
        const reach = Math.min(1, p * 2.2), end = new THREE.Vector3(pos.x, 0.08, pos.z).lerp(a.to, reach);
        this._bolt(a.g, new THREE.Vector3(pos.x, 0.08, pos.z), end, { glow, r: 0.012, forks: 1, rough: 0.35 });
        a.g.visible = Math.random() < 0.75;
        a.g.userData.core.opacity = a.g.userData.glow.opacity = 1 - Math.max(0, p - 0.6) / 0.4;
      });
    }, () => arcs.forEach((a) => this._killBolt(a.g)));
  }

  // Lightning: a bolt cracks down onto the die out of nowhere, strikes again, and the charge it leaves arcs off the die
  // into the table, scorching where each arc lands.
  _stormStrike(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [core, glow, deep] = (c.colors?.length >= 3 ? c.colors : ['#f4f9ff', '#9cc8ff', '#2f58d0']);
    if (!quiet) this._dim(0.45, 1.8, 0.7);
    const coreMat = lightBlend(new THREE.MeshBasicMaterial({ color: new THREE.Color(core).multiplyScalar(2), transparent: true, depthWrite: false }));
    const glowMat = lightBlend(new THREE.MeshBasicMaterial({ color: new THREE.Color(glow), transparent: true, opacity: 0.45, depthWrite: false }));
    const up = screenUp(this.camera);
    const bolt = (a, b, r, life, rough = 0.22) => {
      const g = new THREE.Group(); g.renderOrder = 20;
      const pts = jagged(a, b, 6, rough);
      g.add(polyTube(pts, r * 0.35, coreMat), polyTube(pts, r, glowMat));
      for (let f = 0; f < 2; f++) { // forks
        const i = Math.floor(rand(0.2, 0.7) * pts.length), s = pts[i];
        const end = s.clone().add(new THREE.Vector3(rand(-1, 1), rand(-1.2, -0.3), rand(-1, 1)).multiplyScalar(a.distanceTo(b) * 0.25));
        const fp = jagged(s, end, 4, 0.3);
        g.add(polyTube(fp, r * 0.2, coreMat), polyTube(fp, r * 0.5, glowMat));
      }
      this.scene.add(g);
      this.task(0, life, (p) => { g.visible = p < 0.3 || (p > 0.45 && p < 0.65) || Math.random() < 0.3 * (1 - p); }, () => { this.scene.remove(g); g.traverse((o) => o.geometry?.dispose()); });
    };
    const top = pos.clone().add(new THREE.Vector3(0, 9, 0)).addScaledVector(up, 3);
    const strikes = quiet ? 1 : 2;
    for (let s = 0; s < strikes; s++) this.at(s * 0.22, () => {
      bolt(top.clone().add(new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1))), pos.clone().add(new THREE.Vector3(0, 0.6, 0)), 0.09 * k, 0.28);
      this.flash(pos, glow, 90 * k, 0.3);
      this.shake((quiet ? 0.2 : 0.5) * k, 0.25);
      this.particles.play('burst', pos, { colors: [core, glow], count: Math.round(40 * k), speed: 7 * k, life: 0.35, size: 0.1 }, { strength: 1 });
    });
    // the charge arcing off into the table
    const arcs = Math.round((quiet ? 3 : 6) * k);
    for (let i = 0; i < arcs; i++) this.at(0.15 + i * 0.07, () => {
      const a = rand(0, Math.PI * 2), r = rand(1.6, 3.2) * k;
      const hit = new THREE.Vector3(pos.x + Math.cos(a) * r, 0.03, pos.z + Math.sin(a) * r);
      bolt(pos.clone().add(new THREE.Vector3(Math.cos(a) * 0.6, 0.3, Math.sin(a) * 0.6)), hit, 0.04 * k, 0.22, 0.3);
      for (let j = 0; j < 8; j++) this.particles.glow.spawn({ x: hit.x, y: 0.1, z: hit.z, vx: rand(-2, 2), vy: rand(1, 3), vz: rand(-2, 2), color: new THREE.Color(Math.random() < 0.5 ? core : glow), size: rand(0.04, 0.08), life: rand(0.2, 0.4), gravity: 12, drag: 0.5 });
      const scorch = this._floorDisc(hit, 0.5 * k, `void main(){ float r = length(vU); float a = (1.0 - smoothstep(0.2, 1.0, r)) * (0.6 + 0.4 * fn(vec3(vU * 8.0, uSeed)));
          float glowA = (1.0 - smoothstep(0.0, 0.4, r)) * (1.0 - smoothstep(0.0, 0.25, uAge));
          gl_FragColor = vec4(mix(vec3(0.02), vec3(0.6, 0.8, 1.0) * 2.0, glowA), max(a * 0.7, glowA) * (1.0 - smoothstep(0.6, 1.0, uAge))); }`, {}, { order: 4 });
      this.task(0, 1.4, (p) => { scorch.material.uniforms.uAge.value = p; }, () => this.remove(scorch));
    });
  }
}
