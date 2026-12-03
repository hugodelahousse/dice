// Acid set piece: acidBurst (damage-acid's crit). SetPieces methods, mixed in by fx3d.js.
import * as THREE from '../vendor/three.module.js';
import { rand, ease, logDepthShader, FX_NOISE } from './fx3d.js';

export class FxAcid {
  /** Glossy liquid material (fresnel + fake studio highlights), for globs and crowns of acid. */
  _liquidMaterial(body, hi) {
    return logDepthShader({
      uniforms: { uBody: { value: new THREE.Color(body) }, uHi: { value: new THREE.Color(hi) }, uAlpha: { value: 1 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; void main(){
        #ifdef USE_INSTANCING
          mat4 mm = modelMatrix * instanceMatrix;
        #else
          mat4 mm = modelMatrix;
        #endif
        vec4 w = mm * vec4(position,1.0); vN = normalize(mat3(mm) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform vec3 uBody; uniform vec3 uHi; uniform float uAlpha; varying vec3 vN; varying vec3 vV;
        void main(){ vec3 N = normalize(vN), V = normalize(vV); if (dot(N, V) < 0.0) N = -N;
          float f = pow(1.0 - max(0.0, dot(N, V)), 2.0); vec3 R = reflect(-V, N);
          float s = pow(max(0.0, dot(R, normalize(vec3(0.3, 0.9, 0.3)))), 60.0) * 2.0 + pow(max(0.0, dot(R, normalize(vec3(-0.6, 0.6, -0.3)))), 20.0) * 0.4;
          vec3 c = uBody * (0.7 + 0.5 * f) + uHi * f * 0.8 + vec3(1.0, 1.0, 0.9) * s;
          gl_FragColor = vec4(c, uAlpha * clamp(0.55 + f * 0.6 + s, 0.0, 1.0)); }`,
      transparent: true, depthWrite: false,
    });
  }

  // Acid: the die boils, swells and bursts. A crown of acid rears up, globs arc out and splatter across the table,
  // every splash hissing and fuming, and a corrosive pool eats into the wood around the die.
  _acidBurst(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [hi, mid, deep] = (c.colors?.length >= 3 ? c.colors : ['#f6ffb0', '#9bff1f', '#1f7a06']);
    if (!quiet) this._dim(0.35, 2.6, 0.7);
    // 1) it boils: a froth of bubbles streaming up off the die, hissing
    const swell = quiet ? 0.15 : 0.3;
    this.task(0, swell, () => {
      for (let i = 0; i < 3; i++) { const a = rand(0, Math.PI * 2), r = rand(0.3, 1.1); this.particles.glow.spawn({ x: pos.x + Math.cos(a) * r, y: pos.y + rand(-0.2, 0.6), z: pos.z + Math.sin(a) * r, vx: Math.cos(a) * 0.4, vy: rand(1, 2.5), vz: Math.sin(a) * 0.4, color: new THREE.Color(Math.random() < 0.5 ? hi : mid), size: rand(0.05, 0.12), life: rand(0.25, 0.45), gravity: 0, drag: 0.5 }); }
    });
    // 2) the burst
    this.at(swell, () => {
      this.shake((quiet ? 0.25 : 0.6) * k, 0.45);
      this.flash(pos, mid, 70 * k, 0.45);
      // a crown of acid rearing up around the die, then collapsing
      const crownMat = logDepthShader({
        uniforms: { uAge: { value: 0 }, uBody: { value: new THREE.Color(mid) }, uHi: { value: new THREE.Color(hi) }, uSeed: { value: Math.random() * 10 } },
        vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: `uniform float uAge; uniform vec3 uBody; uniform vec3 uHi; uniform float uSeed; varying vec2 vUv; varying vec3 vN; varying vec3 vV; ${FX_NOISE}
          void main(){
            float a = vUv.x * 6.2832;
            float spikes = 0.55 + 0.45 * pow(abs(sin(a * 6.0 + uSeed)), 3.0) * (0.6 + 0.4 * fn(vec3(vUv.x * 30.0, uSeed, 0.0)));
            float top = spikes * (1.0 - 0.6 * uAge);
            if (vUv.y > top) discard;
            float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
            float lip = smoothstep(top - 0.12, top, vUv.y);
            vec3 c = uBody * (0.6 + 0.6 * f) + uHi * (lip * 0.9 + f * 0.5);
            gl_FragColor = vec4(c, (0.3 + 0.5 * f + lip * 0.5) * (1.0 - smoothstep(0.6, 1.0, uAge)));
          }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      });
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.75, 1, 64, 1, true).translate(0, 0.5, 0), crownMat);
      crown.position.set(pos.x, 0.02, pos.z); crown.renderOrder = 17; crown.userData.fg = true; this.scene.add(crown);
      this.task(0, quiet ? 0.7 : 1.0, (p) => {
        const up = p < 0.35 ? ease.out(p / 0.35) : 1 - 0.7 * ease.in((p - 0.35) / 0.65);
        crown.scale.set((1.1 + 0.9 * ease.out(p)) * k, 2.4 * up * k, (1.1 + 0.9 * ease.out(p)) * k);
        crownMat.uniforms.uAge.value = p;
      }, () => this.remove(crown));
      // the corrosive pool spreading round the die, eating a dark ring into the table
      const pool = this._floorDisc(pos, 1.9 * k, `uniform vec3 uC; uniform vec3 uHi; uniform vec3 uDeep;
        void main(){
          float r = length(vU); float ang = atan(vU.y, vU.x);
          float grow = min(1.0, uAge * 3.5);
          float edge = grow * (0.62 + 0.3 * fbm(vec3(cos(ang) * 2.0, sin(ang) * 2.0, uSeed)));
          float burn = 1.0 - smoothstep(edge, edge + 0.22, r);                       // charred ring the acid has eaten
          float wet = (1.0 - smoothstep(edge - 0.03, edge, r)) * (1.0 - smoothstep(0.55, 1.0, uAge));
          vec2 bp = vU * 11.0; vec2 bi = floor(bp); float rr = h1(bi + uSeed);
          vec2 bf = fract(bp) - 0.5 - (vec2(h1(bi + 1.7), h1(bi + 8.3)) - 0.5) * 0.5;
          float u = fract(uTime * (0.8 + rr) + h1(bi + 3.0));
          float ring = smoothstep(0.04, 0.0, abs(length(bf) - 0.04 - 0.18 * u)) * step(0.8, rr) * (1.0 - u);
          float lip = smoothstep(edge - 0.08, edge - 0.02, r) * wet;
          float swirl = fbm(vec3(vU * 3.0, uTime * 0.5));
          float gloss = pow(max(0.0, fn(vec3(vU * 2.5 + 7.0, uTime * 0.2))), 10.0);
          vec3 c = mix(uDeep, uC * 0.55, smoothstep(0.3, 0.8, swirl)) + uHi * (ring * 0.6 + lip * 0.7 + gloss * 0.8);
          float charA = burn * 0.75 * (1.0 - smoothstep(0.7, 1.0, uAge));
          vec3 col = mix(vec3(0.03, 0.04, 0.01), c, wet);
          gl_FragColor = vec4(col, max(charA * 0.6, wet * 0.55));
        }`, { uC: { value: new THREE.Color(mid) }, uHi: { value: new THREE.Color(hi) }, uDeep: { value: new THREE.Color(deep) } });
      this.task(0, quiet ? 1.8 : 3.2, (p, dt) => { pool.material.uniforms.uAge.value = p; pool.material.uniforms.uTime.value += dt; }, () => this.remove(pool));
      // globs flung out, splattering where they land
      const n = Math.round((quiet ? 9 : 24) * k);
      const globMat = this._liquidMaterial(mid, hi);
      const globs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), globMat, n);
      globs.renderOrder = 18; globs.frustumCulled = false; this.scene.add(globs);
      const G = Array.from({ length: n }, () => {
        const a = rand(0, Math.PI * 2), sp = rand(2.5, 6.5) * k;
        return { p: pos.clone().add(new THREE.Vector3(Math.cos(a) * 0.6, rand(0.2, 0.8), Math.sin(a) * 0.6)), v: new THREE.Vector3(Math.cos(a) * sp, rand(3, 8) * k, Math.sin(a) * sp), r: rand(0.07, 0.2) * k, landed: false };
      });
      const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
      const splat = (g) => {
        const d = this._floorDisc(g.p, g.r * rand(3, 5), `uniform vec3 uC; uniform vec3 uHi;
          void main(){ float r = length(vU); float ang = atan(vU.y, vU.x);
            float edge = min(1.0, uAge * 6.0) * (0.55 + 0.45 * fbm(vec3(cos(ang) * 3.0, sin(ang) * 3.0, uSeed)));
            float in1 = 1.0 - smoothstep(edge - 0.06, edge, r);
            float burn = (1.0 - smoothstep(edge, edge + 0.25, r)) * 0.6;
            float fade = 1.0 - smoothstep(0.5, 1.0, uAge);
            vec3 c = uC * (0.25 + 0.35 * fbm(vec3(vU * 5.0, uTime))) + uHi * 0.7 * smoothstep(edge - 0.16, edge - 0.04, r) * in1;
            gl_FragColor = vec4(mix(vec3(0.02, 0.03, 0.0), c, in1 * fade), max(in1 * fade * 0.6, burn * 0.6 * (1.0 - smoothstep(0.75, 1.0, uAge)))); }`,
        { uC: { value: new THREE.Color(mid) }, uHi: { value: new THREE.Color(hi) } }, { order: 4, y: 0.025 });
        this.task(0, rand(1.8, 2.6), (p, dt) => {
          d.material.uniforms.uAge.value = p; d.material.uniforms.uTime.value += dt;
          if (Math.random() < 0.12 * (1 - p)) this.particles.smoke.spawn({ x: g.p.x + rand(-0.1, 0.1), y: 0.1, z: g.p.z + rand(-0.1, 0.1), vx: rand(-0.1, 0.1), vy: rand(0.6, 1.2), vz: rand(-0.1, 0.1), color: new THREE.Color('#6f8a4a'), size: rand(0.4, 0.8), life: rand(0.8, 1.4), gravity: -0.2, drag: 0.8, grow: 1.2 });
        }, () => this.remove(d));
        for (let i = 0; i < 6; i++) this.particles.glow.spawn({ x: g.p.x, y: 0.08, z: g.p.z, vx: rand(-1.5, 1.5), vy: rand(1, 2.5), vz: rand(-1.5, 1.5), color: new THREE.Color(hi), size: rand(0.05, 0.1), life: rand(0.25, 0.45), gravity: 14, drag: 0.5 });
      };
      this.task(0, 1.6, (p, dt) => {
        G.forEach((g, i) => {
          if (!g.landed) {
            g.v.y -= 18 * dt; g.p.addScaledVector(g.v, dt);
            if (g.p.y <= g.r * 0.5) { g.landed = true; g.p.y = 0.02; splat(g); }
          }
          const s = g.landed ? 0 : 1;
          const stretch = 1 + Math.min(1.5, g.v.length() * 0.08);
          Q.setFromUnitVectors(Y, dir.copy(g.v).normalize());
          globs.setMatrixAt(i, M.compose(g.p, Q, S.set(g.r * s / Math.sqrt(stretch), g.r * s * stretch, g.r * s / Math.sqrt(stretch))));
        });
        globs.instanceMatrix.needsUpdate = true;
      }, () => this._disposeGroup(globs));
      // a sheet of droplets and acid fumes boiling off
      this.particles.play('burst', pos, { colors: [hi, mid], count: Math.round(60 * k), speed: 6 * k, life: 0.5, size: 0.12 }, { strength: 1.1 * k });
      for (let e = 0; e < (quiet ? 1 : 4); e++) this.at(0.2 + e * 0.2, () => {
        for (let i = 0; i < 3; i++) { const a = rand(0, Math.PI * 2), r = rand(1.3, 2.4) * k; this.particles.smoke.spawn({ x: pos.x + Math.cos(a) * r, y: rand(0.1, 0.4), z: pos.z + Math.sin(a) * r, vx: rand(-0.2, 0.2), vy: rand(0.7, 1.4), vz: rand(-0.2, 0.2), color: new THREE.Color('#7d9a55'), size: rand(0.7, 1.2), life: rand(1, 1.6), gravity: -0.3, drag: 0.6, grow: 1.3 }); }
      });
    });
  }
}
