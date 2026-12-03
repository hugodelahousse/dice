// Frost set piece: frostNova (damage-frost's crit). SetPieces methods, mixed in by fx3d.js.
import * as THREE from '../vendor/three.module.js';
import { mergeGeometries } from '../vendor/utils/BufferGeometryUtils.js';
import { rand, ease, clamp01, logDepthShader } from './fx3d.js';

export class FxFrost {
  // Frost: the air freezes. A wave of hoarfrost races out across the table, a ring of ice spikes bursts up around the
  // die in its wake, diamond dust hangs in the air; then the spikes shatter into tinkling shards.
  _frostNova(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [white, pale, deep] = (c.colors?.length >= 3 ? c.colors : ['#ffffff', '#bfe9ff', '#3d8fcc']);
    if (!quiet) this._dim(0.4, 3.0, 0.75);
    this.flash(pos, pale, 60 * k, 0.5);
    this.shake((quiet ? 0.15 : 0.35) * k, 0.35);
    this.shockwave(pos, white, { from: 0.8, to: 5 * k, dur: 0.6, width: 0.02 });
    const R = 3.3 * k, life = quiet ? 1.6 : 3.0;
    // hoarfrost spreading over the table: feathery, branching, crisp at its front
    const frost = this._floorDisc(pos, R, `uniform vec3 uW; uniform vec3 uP; uniform float uLife;
      void main(){
        float r = length(vU); float ang = atan(vU.y, vU.x);
        float front = min(1.0, uAge * uLife / 0.5) * (0.82 + 0.18 * fbm(vec3(cos(ang) * 3.0, sin(ang) * 3.0, uSeed)));
        if (r > front) discard;
        // crystalline frost: hatching along three directions 60 degrees apart (ice is hexagonal), in patches
        float hatch = 0.0;
        for (int i = 0; i < 3; i++) {
          float an = float(i) * 1.0472 + uSeed;
          vec2 d = vec2(cos(an), sin(an));
          float w = fbm(vec3(vU * 3.0, float(i) + uSeed)) * 0.6;
          float line = abs(fract(dot(vU, d) * 34.0 + w * 6.0) - 0.5);
          float pz = smoothstep(0.58, 0.78, fbm(vec3(vU * 4.0 + float(i) * 3.1, uSeed)));
          hatch = max(hatch, smoothstep(0.07, 0.0, line) * pz);
        }
        // feathers: long needles radiating from the die, with barbs
        float needle = pow(max(0.0, ridge(vec3(ang * 9.0 / 6.2832 * 6.0, r * 0.6, uSeed))), 24.0) * smoothstep(0.1, 0.3, r) * (1.0 - smoothstep(0.5, 0.9, r));
        float barbs = pow(max(0.0, ridge(vec3(ang * 40.0 / 6.2832 * 6.0 + r * 9.0, r * 3.0, uSeed + 2.0))), 8.0) * needle * 2.0;
        float fern = clamp(hatch * 0.6 + needle * 0.8 + barbs, 0.0, 1.0);
        float edgeGlow = smoothstep(front - 0.08, front, r);
        float melt = 1.0 - smoothstep(0.65, 1.0, uAge);
        float a = clamp((fern * 0.8 + 0.04) * (1.0 - r * 0.7) + edgeGlow * 0.45, 0.0, 1.0) * melt;
        gl_FragColor = vec4(mix(uP, uW, fern + edgeGlow), a * 0.5);
      }`, { uW: { value: new THREE.Color(white) }, uP: { value: new THREE.Color(pale) }, uLife: { value: life } });
    this.task(0, life, (p) => { frost.material.uniforms.uAge.value = p; }, () => this.remove(frost));
    // ice spikes erupting in the frost's wake, leaning out from the die
    const prism = new THREE.CylinderGeometry(0.14, 0.2, 0.7, 6, 1).translate(0, 0.35, 0).toNonIndexed();
    const tip = new THREE.ConeGeometry(0.14, 0.45, 6, 1).translate(0, 0.92, 0).toNonIndexed();
    [prism, tip].forEach((g) => g.deleteAttribute('uv'));
    const geo = mergeGeometries([prism, tip]); geo.computeVertexNormals();
    // ice: faceted, translucent blue body, bright white along its facets' rims, a cold glint
    const mat = logDepthShader({
      uniforms: { uW: { value: new THREE.Color(white) }, uP: { value: new THREE.Color(pale) }, uD: { value: new THREE.Color(deep) } },
      vertexShader: `varying vec3 vW; varying vec3 vL; void main(){ mat4 mm = modelMatrix * instanceMatrix; vec4 w = mm * vec4(position, 1.0); vW = w.xyz; vL = position; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform vec3 uW; uniform vec3 uP; uniform vec3 uD; varying vec3 vW; varying vec3 vL;
        void main(){ vec3 N = normalize(cross(dFdx(vW), dFdy(vW))); vec3 V = normalize(cameraPosition - vW); if (dot(N, V) < 0.0) N = -N;
          float f = pow(1.0 - max(0.0, dot(N, V)), 1.5);
          float key = max(0.0, dot(N, normalize(vec3(0.4, 0.9, 0.3))));
          float spec = pow(max(0.0, dot(reflect(-V, N), normalize(vec3(0.3, 0.9, 0.35)))), 40.0);
          float tipGlow = smoothstep(0.5, 1.15, vL.y);
          vec3 c = mix(uD, uP, 0.35 + 0.5 * key) + uW * (f * 0.9 + spec * 1.6 + tipGlow * 0.35);
          gl_FragColor = vec4(c, clamp(0.55 + f * 0.5 + spec, 0.0, 0.95)); }`,
      transparent: true, depthWrite: true,
    });
    const n = Math.round((quiet ? 14 : 30) * k);
    const spikes = new THREE.InstancedMesh(geo, mat, n);
    spikes.frustumCulled = false; spikes.renderOrder = 8; spikes.userData.fg = true; this.scene.add(spikes);
    const S = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 + rand(-0.15, 0.15), r = rand(1.5, 3.2) * k;
      const lean = new THREE.Vector3(Math.cos(a), rand(2.2, 3.6), Math.sin(a)).normalize();
      return { p: new THREE.Vector3(pos.x + Math.cos(a) * r, 0, pos.z + Math.sin(a) * r), q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), lean),
        len: rand(0.6, 1.3) * k * (1.3 - (r / (3.2 * k)) * 0.5), w: rand(0.8, 1.3), at: (r / R) * 0.5 * life / 3, broke: false };
    });
    const M = new THREE.Matrix4(), V = new THREE.Vector3(), Z = new THREE.Vector3();
    const shatterAt = life * 0.62;
    this.task(0, life, (p) => {
      const t = p * life;
      S.forEach((s, i) => {
        let g = ease.out(clamp01((t - s.at) / 0.18));
        if (t > shatterAt + s.at * 0.3) {
          if (!s.broke) {
            s.broke = true;
            const tipP = s.p.clone().add(new THREE.Vector3(0, s.len * 0.6, 0));
            for (let j = 0; j < 7; j++) this.particles.glow.spawn({ x: tipP.x + rand(-0.15, 0.15), y: rand(0.1, s.len), z: tipP.z + rand(-0.15, 0.15), vx: rand(-1.5, 1.5), vy: rand(0.5, 2.5), vz: rand(-1.5, 1.5), color: new THREE.Color(Math.random() < 0.5 ? white : pale), size: rand(0.05, 0.11), life: rand(0.4, 0.8), gravity: 12, drag: 0.4, twinkle: 0.6 });
          }
          g = 0;
        }
        spikes.setMatrixAt(i, M.compose(s.p, s.q, V.set(s.w * s.len * 0.8 * g, s.len * g, s.w * s.len * 0.8 * g)));
      });
      spikes.instanceMatrix.needsUpdate = true;
    }, () => this._disposeGroup(spikes));
    this.at(shatterAt, () => { this.shake(0.2 * k, 0.25); });
    // diamond dust: glittering motes hanging in the cold air, drifting down
    for (let e = 0; e < (quiet ? 3 : 8); e++) this.at(e * 0.18, () => {
      for (let i = 0; i < 14 * k; i++) {
        const a = rand(0, Math.PI * 2), r = rand(0.3, 3.5) * k;
        this.particles.glow.spawn({ x: pos.x + Math.cos(a) * r, y: rand(0.3, 2.6), z: pos.z + Math.sin(a) * r, vx: rand(-0.15, 0.15), vy: rand(-0.4, -0.1), vz: rand(-0.15, 0.15), color: new THREE.Color(Math.random() < 0.6 ? white : pale), size: rand(0.04, 0.09), life: rand(1, 2), gravity: 0.2, drag: 0.8, twinkle: 1 });
      }
    });
    // cold breath rolling out low over the table
    for (let i = 0; i < (quiet ? 3 : 10); i++) {
      const a = rand(0, Math.PI * 2);
      this.particles.smoke.spawn({ x: pos.x + Math.cos(a) * 0.8, y: 0.25, z: pos.z + Math.sin(a) * 0.8, vx: Math.cos(a) * rand(1.5, 3) * k, vy: 0.05, vz: Math.sin(a) * rand(1.5, 3) * k, color: new THREE.Color('#9fb3c4'), size: rand(0.9, 1.5), life: rand(1, 1.6), gravity: 0, drag: 1.4, grow: 1.4 });
    }
  }
}
