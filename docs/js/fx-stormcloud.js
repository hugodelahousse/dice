// Thunder set pieces: thunderclap, and thunderBoom (damage-thunder's crit). SetPieces methods, mixed in by fx3d.js.
import * as THREE from '../vendor/three.module.js';
import { rand, jagged, polyTube, glowMat } from './fx3d.js';

export class FxStormcloud {
  // Thunder: a double boom. The table shatters in glowing cracks racing out from the die, dust leaps, everything shakes.
  _thunderclap(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const color = c.crackColor || '#dcecff';
    const boom = (delay, strength) => this.at(delay, () => {
      this.shake(0.9 * strength * (quiet ? 0.4 : 1), 0.45);
      this.flash(pos, '#e6f0ff', 70 * strength * (quiet ? 0.5 : 1), 0.3);
      this.particles.play('dust', pos, { colors: ['#9aa3b2', '#6b7382'], count: Math.round(9 * strength), speed: 2.4 * strength, size: 0.45 }, { strength: strength });
      this.particles.play('burst', pos, { colors: ['#ffffff', color], count: Math.round(50 * strength), speed: 8 * strength, life: 0.4, size: 0.14 }, { strength });
      const n = strength > 0.8 ? 9 : 6, cracks = [];
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * Math.PI * 2 + rand(-0.25, 0.25), r0 = 1.1, r1 = rand(3, 5.2) * strength;
        const a = new THREE.Vector3(pos.x + Math.cos(ang) * r0, 0.04, pos.z + Math.sin(ang) * r0), b = new THREE.Vector3(pos.x + Math.cos(ang) * r1, 0.04, pos.z + Math.sin(ang) * r1);
        const pts = jagged(a, b, 5, 0.18, true);
        // a branch or two off each crack
        const br = Math.random() < 0.7 ? [pts[Math.floor(pts.length * rand(0.3, 0.6))]] : [];
        cracks.push({ pts, br: br.map((f) => jagged(f, f.clone().add(new THREE.Vector3(Math.cos(ang + rand(-1, 1)) * 1.6, 0, Math.sin(ang + rand(-1, 1)) * 1.6)), 4, 0.25, true)) });
      }
      const dark = new THREE.MeshBasicMaterial({ color: '#0b0d12', transparent: true, opacity: 0.85, depthWrite: false });
      const glow = glowMat(color, 1), group = new THREE.Group(); group.renderOrder = 3; this.scene.add(group);
      this.task(0, quiet ? 1.3 : 2.2, (p) => {
        group.children.slice().forEach((m) => { group.remove(m); m.geometry.dispose(); });
        const reveal = Math.min(1, p / 0.12);
        for (const cr of cracks) {
          const k = Math.max(2, Math.round(cr.pts.length * reveal));
          const part = cr.pts.slice(0, k);
          group.add(polyTube(part, 0.05, dark, 3), polyTube(part, 0.025, glow, 3));
          if (reveal >= 1) for (const b of cr.br) group.add(polyTube(b, 0.035, dark, 3), polyTube(b, 0.018, glow, 3));
        }
        glow.opacity = p < 0.1 ? 1 : Math.max(0, 1 - (p - 0.1) / 0.35);
        dark.opacity = 0.85 * (p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3);
      }, () => { this._disposeGroup(group); dark.dispose(); glow.dispose(); });
    });
    boom(0, k);
    if (!quiet) boom(0.38, 0.65 * k);
  }

  // Thunder: BOOM… BOOM. Two claps of pressure slam out from the die: rings of force ripple the air over the table
  // and the table itself shudders.
  _thunderBoom(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [white, pale, dark] = (c.colors?.length >= 3 ? c.colors : ['#eef4ff', '#9db8ff', '#4a5878']);
    const beats = quiet ? [0, 0.32] : [0, 0.42];
    if (!quiet) this._dim(0.3, 1.6, 0.6);
    beats.forEach((b, i) => this.at(b, () => {
      const s = i ? 0.7 : 1;
      this.shake((quiet ? 0.35 : 0.8) * k * s, 0.35);
      this.flash(pos, pale, 45 * k * s, 0.25);
      this.shockwave(pos, white, { from: 0.8, to: 6.5 * k * s, dur: 0.55, width: 0.04 });
      // the pressure front: a ring that warps the air (bright crest, dark trough)
      const wave = this._floorDisc(pos, 6.5 * k * s, `uniform vec3 uW; uniform vec3 uD;
        void main(){ float r = length(vU); float f = pow(uAge, 0.6);
          float crest = exp(-pow((r - f) * 18.0, 2.0)); float trough = exp(-pow((r - f + 0.07) * 14.0, 2.0));
          float fade = 1.0 - uAge;
          gl_FragColor = vec4(mix(uD * 0.3, uW, crest / max(crest + trough, 1e-3)), (crest * 0.5 + trough * 0.35) * fade); }`,
      { uW: { value: new THREE.Color(white) }, uD: { value: new THREE.Color(dark) } }, { order: 5, y: 0.05 });
      this.task(0, 0.7, (p) => { wave.material.uniforms.uAge.value = p; }, () => this.remove(wave));
      for (let j = 0; j < 20 * k * s; j++) {
        const a = rand(0, Math.PI * 2), sp = rand(4, 8) * k;
        this.particles.glow.spawn({ x: pos.x, y: pos.y, z: pos.z, vx: Math.cos(a) * sp, vy: rand(0, 1), vz: Math.sin(a) * sp, color: new THREE.Color(pale), size: rand(0.04, 0.08), life: rand(0.25, 0.4), gravity: 0, drag: 1.5 });
      }
    }));
  }
}
