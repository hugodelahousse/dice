// Force set pieces: eldritchBlast, and forceBurst (damage-force's crit). SetPieces methods, mixed in by fx3d.js.
import * as THREE from '../vendor/three.module.js';
import { mergeGeometries } from '../vendor/utils/BufferGeometryUtils.js';
import { lightBlend } from './particles.js';
import { rand, ease, logDepthShader, FX_NOISE } from './fx3d.js';

export class FxForce {
  // Eldritch: the void answers. A rift tears open beneath the die and shadowy tendrils, rimmed in violet force, rise out
  // of it, curl over the die, grip it, then sink back as the rift closes.
  _eldritchBlast(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet, color = c.color || '#c84dff', T = quiet ? 0.7 : 1;
    if (!quiet) this._dim(0.5, 2.4, 0.7);
    const rift = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 }, uColor: { value: new THREE.Color(color) } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uTime; uniform float uAlpha; uniform vec3 uColor; varying vec2 vP; ${FX_NOISE}
        void main(){ float r = length(vP); float a = atan(vP.y, vP.x);
          float sw = fbm(vec3(cos(a + uTime * 1.5 + r * 4.0) * 2.0, sin(a + uTime * 1.5 + r * 4.0) * 2.0, uTime));
          float edge = smoothstep(0.8, 0.97, r + 0.18 * (sw - 0.5));
          vec3 col = mix(vec3(0.0, 0.0, 0.01), uColor * 0.9, edge) * (1.0 - smoothstep(0.94, 1.0, r));
          gl_FragColor = vec4(max(col, 0.0), (1.0 - smoothstep(0.9, 1.0, r)) * uAlpha); }`,
      transparent: true, depthWrite: false,
    }));
    rift.rotation.x = -Math.PI / 2; rift.position.set(pos.x, 0.05, pos.z); rift.renderOrder = -1; this.scene.add(rift);
    const dur = 1.8 * T, R = 1.9 * k;
    this.task(0, dur, (p, dt) => {
      rift.material.uniforms.uTime.value += dt;
      rift.scale.setScalar(R * (p < 0.15 ? ease.out(p / 0.15) : p > 0.8 ? 1 - ease.in((p - 0.8) / 0.2) : 1));
    }, () => this.remove(rift));
    // tendrils: tapered tubes along a curling path, rebuilt each frame as they reach, sway and withdraw
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uAlpha: { value: 1 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform vec3 uColor; uniform float uAlpha; varying vec3 vN; varying vec3 vV; void main(){ float rim = pow(max(0.0, 1.0 - abs(dot(normalize(vN), normalize(vV)))), 3.5); vec3 col = mix(vec3(0.02, 0.0, 0.035), uColor * 1.6, rim); gl_FragColor = vec4(col, uAlpha); }',
      transparent: true,
    });
    const n = quiet ? 4 : 6, SEG = 28, tendrils = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
      tendrils.push({ a, curl: rand(0.6, 1.2) * (Math.random() < 0.5 ? -1 : 1), ph: rand(0, 6), h: rand(1.2, 1.9) * k, mesh: null });
    }
    const centre = new THREE.Vector3(pos.x, 0, pos.z);
    this.task(0.12 * T, dur - 0.2 * T, (p) => {
      const reach = p < 0.3 ? ease.out(p / 0.3) : p > 0.7 ? 1 - ease.in((p - 0.7) / 0.3) : 1;
      for (const t of tendrils) {
        if (t.mesh) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); }
        if (reach < 0.02) { t.mesh = null; continue; }
        const pts = [];
        for (let j = 0; j <= 6; j++) {
          const u = (j / 6) * reach;
          // rise from the rift's edge, arc up and inward over the die, curling at the tip
          const ang = t.a + t.curl * u * 1.6 + 0.15 * Math.sin(this.time * 3 + t.ph + u * 4);
          const rad = R * 0.85 * (1 - 0.75 * Math.sin(u * Math.PI * 0.6));
          pts.push(new THREE.Vector3(centre.x + Math.cos(ang) * rad, 0.05 + t.h * Math.sin(u * Math.PI * 0.75) * (1 + 0.6 * u), centre.z + Math.sin(ang) * rad));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const geo = new THREE.TubeGeometry(curve, SEG, 0.16 * k, 8, false);
        // taper toward the tip
        const P = geo.attributes.position, ctr = new THREE.Vector3(), v = new THREE.Vector3();
        for (let s2 = 0; s2 <= SEG; s2++) {
          curve.getPointAt(s2 / SEG, ctr);
          const taper = Math.pow(1 - s2 / SEG, 0.8) * 0.9 + 0.1;
          for (let r = 0; r <= 8; r++) { const idx = s2 * 9 + r; v.fromBufferAttribute(P, idx).sub(ctr).multiplyScalar(taper).add(ctr); P.setXYZ(idx, v.x, v.y, v.z); }
        }
        geo.computeVertexNormals();
        t.mesh = new THREE.Mesh(geo, mat); t.mesh.renderOrder = 6; t.mesh.frustumCulled = false; this.scene.add(t.mesh);
      }
      mat.uniforms.uAlpha.value = Math.min(1, reach * 3);
    }, () => { for (const t of tendrils) if (t.mesh) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); } mat.dispose(); });
    // the grip
    this.at(0.5 * T, () => {
      this.shake(quiet ? 0.15 : 0.4, 0.35);
      this.flash(pos, color, 20 * k, 0.4);
      this.particles.play('swirl', pos, { colors: [color, '#7a2cff', '#f0c8ff'], count: Math.round(70 * k), radius: 1.1, size: 0.13 });
    });
  }

  /** Glowing rods along a polyhedron's edges (die-local), merged into one geometry. */
  _edgeCage(poly, radius) {
    const parts = [];
    const Y = new THREE.Vector3(0, 1, 0);
    for (const [i, j] of poly.edges) {
      const A = poly.verts[i], B = poly.verts[j], L = A.distanceTo(B);
      const g = new THREE.CylinderGeometry(radius, radius, L, 6, 1, true);
      g.deleteAttribute('uv');
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, B.clone().sub(A).normalize()));
      g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
      parts.push(g.toNonIndexed());
    }
    for (const v of poly.verts) { const s = new THREE.IcosahedronGeometry(radius * 2.2, 0); s.deleteAttribute('uv'); s.translate(v.x, v.y, v.z); parts.push(s.toNonIndexed()); }
    return mergeGeometries(parts);
  }

  /**
   * FORCE: the die's force gathers, then lets go. Cages of light in the die's own shape close in on it, then burst
   * outward in nested shells, tumbling apart, and shatter into faceted shards of hard light that rain onto the table.
   */
  _forceBurst(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [white, lav, deep] = (c.colors?.length >= 3 ? c.colors : ['#ffffff', '#c9b6ff', '#6a4bd8']);
    if (!quiet) this._dim(0.4, 1.8, 0.7);
    const frame = this._dieFrame(pos), poly = frame.poly, R = poly.R * frame.scale;
    const gather = quiet ? 0.28 : 0.4, life = quiet ? 1.1 : 1.6;

    // --- the cages: nested shells of the die's shape (edges of light, faces a faint fresnel film)
    const glowMat = (alpha) => {
      const m = logDepthShader({
        uniforms: { uC: { value: new THREE.Color(lav) }, uW: { value: new THREE.Color(white) }, uA: { value: 0 }, uHot: { value: 0 } },
        vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: `uniform vec3 uC; uniform vec3 uW; uniform float uA; uniform float uHot; varying vec3 vN; varying vec3 vV;
          void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), ${alpha ? '3.0' : '0.6'});
            gl_FragColor = vec4(mix(uC, uW, uHot) * (${alpha ? '0.6 + 0.8 * f' : '1.0 + 0.6 * f'}), uA * ${alpha ? 'f' : '1.0'}); }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      });
      return lightBlend(m);
    };
    const faceGeo = new THREE.BufferGeometry();
    {
      // convex faces of the polyhedron, fanned from each face's centre
      const pos3 = [];
      poly.planes.forEach((pl) => {
        const vs = poly.verts.filter((v) => Math.abs(pl.n.dot(v) - pl.d) < 1e-3);
        if (vs.length < 3) return;
        const ctr = vs.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(vs.length);
        const ax = vs[0].clone().sub(ctr).normalize(), ay = pl.n.clone().cross(ax);
        vs.sort((p, q) => Math.atan2(p.clone().sub(ctr).dot(ay), p.clone().sub(ctr).dot(ax)) - Math.atan2(q.clone().sub(ctr).dot(ay), q.clone().sub(ctr).dot(ax)));
        for (let i = 0; i < vs.length; i++) { const a = vs[i], b = vs[(i + 1) % vs.length]; pos3.push(ctr.x, ctr.y, ctr.z, a.x, a.y, a.z, b.x, b.y, b.z); }
      });
      faceGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos3, 3));
      faceGeo.computeVertexNormals();
    }
    const cageGeo = this._edgeCage(poly, poly.R * 0.008);
    const shells = [0, 1].map((i) => {
      const g = new THREE.Group();
      const edges = new THREE.Mesh(cageGeo, glowMat(false));
      const film = new THREE.Mesh(faceGeo, glowMat(true));
      edges.renderOrder = 19; film.renderOrder = 18;
      g.add(film, edges);
      g.position.copy(pos); g.quaternion.copy(frame.quaternion);
      // each shell tumbles off on its own axis once released
      g.userData.axis = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize();
      g.userData.spin = rand(0.5, 1.2) * (i % 2 ? -1 : 1);
      this.scene.add(g);
      return g;
    });
    const q0 = frame.quaternion.clone(), tq = new THREE.Quaternion();
    this.task(0, life, (p) => {
      const t = p * life;
      shells.forEach((g, i) => {
        const [edges, film] = [g.children[1], g.children[0]];
        let s, a, hot;
        if (t < gather) {
          // closing in: from wide and faint to hugging the die, brightening
          const u = ease.in(t / gather);
          s = frame.scale * (1 + (0.5 + 0.35 * i) * (1 - u));
          a = u * (0.35 + 0.35 * u); hot = u * u * 0.6;
          g.quaternion.copy(q0).multiply(tq.setFromAxisAngle(g.userData.axis, (1 - u) * 0.8 * g.userData.spin));
        } else {
          // released: nested shells thrown out at different speeds, tumbling apart and thinning to nothing
          const u = (t - gather) / (life - gather);
          const out = ease.out(Math.min(1, u * (1.4 - 0.25 * i)));
          s = frame.scale * (1.02 + (1.1 + 0.7 * i) * out * k);
          a = 0.7 * Math.pow(1 - u, 2.2 + 0.6 * i); hot = Math.max(0, 0.6 - u * 3);
          g.quaternion.copy(q0).multiply(tq.setFromAxisAngle(g.userData.axis, u * u * 1.2 * g.userData.spin));
        }
        g.scale.setScalar(s);
        edges.material.uniforms.uA.value = a * (i === 0 ? 1 : 0.7);
        edges.material.uniforms.uHot.value = hot;
        film.material.uniforms.uA.value = a * 0.25 * (i === 0 ? 1 : 0.4);
        film.material.uniforms.uHot.value = hot;
      });
    }, () => { shells.forEach((g) => { g.children.forEach((m) => m.material.dispose()); this.scene.remove(g); }); cageGeo.dispose(); faceGeo.dispose(); });

    // --- the release
    this.at(gather, () => {
      this.shake((quiet ? 0.18 : 0.45) * k, 0.25);

      // the outer shell shatters: faceted shards of hard light flung out, tumbling, falling to the table
      const n = Math.round((quiet ? 26 : 54) * k);
      const shardGeo = new THREE.TetrahedronGeometry(1, 0); shardGeo.scale(1, 0.22, 0.55);
      const shardMat = logDepthShader({
        uniforms: { uC: { value: new THREE.Color(lav) }, uW: { value: new THREE.Color(white) }, uD: { value: new THREE.Color(deep) }, uA: { value: 1 } },
        vertexShader: `varying vec3 vW; void main(){
          #ifdef USE_INSTANCING
            vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
          #else
            vec4 w = modelMatrix * vec4(position, 1.0);
          #endif
          vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: `uniform vec3 uC; uniform vec3 uW; uniform vec3 uD; uniform float uA; varying vec3 vW;
          void main(){
            vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
            vec3 v = normalize(cameraPosition - vW);
            float facing = abs(dot(n, v));
            float glint = pow(abs(dot(n, normalize(vec3(0.4, 1.0, 0.3)))), 24.0);   // each facet catches the light
            vec3 col = mix(uC, uD, facing * 0.6) + uW * (glint * 1.5 + pow(1.0 - facing, 3.0) * 0.8);
            gl_FragColor = vec4(col, uA * (0.45 + 0.55 * (1.0 - facing)));
          }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      });
      lightBlend(shardMat);
      const shards = new THREE.InstancedMesh(shardGeo, shardMat, n);
      shards.renderOrder = 19; shards.frustumCulled = false;
      this.scene.add(shards);
      const S = Array.from({ length: n }, () => {
        // born on the die's skin, thrown outward and up
        const d = new THREE.Vector3(rand(-1, 1), rand(-0.1, 1), rand(-1, 1)).normalize();
        return {
          p: pos.clone().addScaledVector(d, R * 1.05), v: d.multiplyScalar(rand(2.5, 5.5) * k).add(new THREE.Vector3(0, rand(0.5, 2), 0)),
          q: new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6))),
          w: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), ws: rand(6, 16),
          s: rand(0.07, 0.16) * R,
        };
      });
      const floor = pos.y - R * 0.8, m4 = new THREE.Matrix4(), dq = new THREE.Quaternion(), one = new THREE.Vector3();
      let prev = 0;
      const sdur = quiet ? 0.75 : 1.1;
      this.task(0, sdur, (p) => {
        const t = p * sdur, dt = Math.max(0, t - prev); prev = t;
        S.forEach((sh, i) => {
          sh.v.y -= 9 * dt; sh.v.multiplyScalar(1 - 1.6 * dt);
          sh.p.addScaledVector(sh.v, dt);
          if (sh.p.y < floor) { sh.p.y = floor; sh.v.y *= -0.3; sh.v.x *= 0.6; sh.v.z *= 0.6; sh.ws *= 0.6; }
          sh.q.multiply(dq.setFromAxisAngle(sh.w, sh.ws * dt));
          const sc = sh.s * (p < 0.08 ? p / 0.08 : 1);
          shards.setMatrixAt(i, m4.compose(sh.p, sh.q, one.set(sc, sc, sc)));
        });
        shards.instanceMatrix.needsUpdate = true;
        shardMat.uniforms.uA.value = Math.pow(1 - p, 1.3);
      }, () => { this.remove(shards); });
    });
  }
}
