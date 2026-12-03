// Psychic set piece: psychicPulse (damage-psychic's crit). SetPieces methods, mixed in by fx3d.js.
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';
import { rand, ease, logDepthShader } from './fx3d.js';

export class FxPsyche {
  /**
   * PSYCHIC: the mind lashes out. The die's whole mind fires at once (its sculpt surges), and neural dendrites reach
   * out of it into the air, branching as they grow, a thought racing out along each to its tip; a second, paler thought
   * follows, then they let go, their tips scattering into motes. Nothing touches the table.
   */
  _psychicPulse(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [pearl, rose, deep] = (c.colors?.length >= 3 ? c.colors : ['#fff2fa', '#ff7cc4', '#b02a86']);
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale;
    const life = quiet ? 1.15 : 1.8, grow = quiet ? 0.38 : 0.55;
    if (!quiet) this._dim(0.4, life + 0.2, 0.7);
    // the die's own mind surges (matter-psyche reads this clock time)
    const now = performance.now() / 1000;
    this.die?.traverse?.((o) => { if (o.userData?.psycheSurge) o.userData.psycheSurge.value = now; });
    if (!quiet) this.flash(pos, rose, 40 * k, 0.35);
    this.shake((quiet ? 0.06 : 0.18) * k, 0.3);

    const mat = () => lightBlend(logDepthShader({
      uniforms: { uGrow: { value: 0 }, uPulse: { value: -1 }, uFade: { value: 1 }, uC: { value: new THREE.Color(rose) }, uW: { value: new THREE.Color(pearl) }, uD: { value: new THREE.Color(deep) } },
      vertexShader: 'varying float vL; varying vec3 vN; varying vec3 vV; void main(){ vL = uv.x; vec4 w = modelMatrix * vec4(position, 1.0); vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform float uGrow; uniform float uPulse; uniform float uFade; uniform vec3 uC; uniform vec3 uW; uniform vec3 uD; varying float vL; varying vec3 vN; varying vec3 vV;
        void main(){
          float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);           // a soft line: bright on its axis
          float grown = 1.0 - smoothstep(uGrow - 0.03, uGrow, vL);
          float head = exp(-pow((vL - uGrow) * 16.0, 2.0)) * step(uGrow, 1.02);
          float pulse = exp(-pow((vL - uPulse) * 12.0, 2.0));
          float taper = 1.0 - 0.75 * vL;
          float a = (grown * (0.55 + 0.9 * pulse) * taper + head * 1.3) * f * uFade;
          vec3 col = mix(mix(uD, uC, 0.6 + 0.4 * taper), uW, clamp(head + pulse * 0.8, 0.0, 1.0));
          gl_FragColor = vec4(col * 1.7, clamp(a, 0.0, 1.0));
        }`,
      transparent: true, depthWrite: false,
    }));
    // a dendrite: a curving path that wanders as it grows (no zig-zag: nerves, not lightning)
    const path = (from, dir, len, n) => {
      const pts = [from.clone()], d = dir.clone().normalize(), p = from.clone(), turn = new THREE.Vector3();
      for (let i = 0; i < n; i++) {
        turn.set(rand(-1, 1), rand(-0.6, 1), rand(-1, 1)).multiplyScalar(0.45);
        d.add(turn).normalize();
        if (d.y < 0.05) d.y = 0.05;                              // never down into the table
        p.addScaledVector(d, len / n); pts.push(p.clone());
      }
      return pts;
    };
    const group = new THREE.Group(); group.renderOrder = 19; this.scene.add(group);
    const branches = [];
    const add = (pts, radius, delay, span) => {
      const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 5, radius, 5, false), mat());
      m.frustumCulled = false; m.renderOrder = 19; group.add(m);
      branches.push({ m, delay, span, tip: pts[pts.length - 1] });
    };
    const n = Math.round((quiet ? 11 : 16) * k + 1);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
      const dir = new THREE.Vector3(Math.cos(a), rand(0.3, 1.1), Math.sin(a)).normalize();
      const from = pos.clone().addScaledVector(dir, R * 0.85);
      const len = R * rand(1.3, 2.3) * (quiet ? 1 : 1.35) * k;
      const pts = path(from, dir, len, 8);
      const d0 = rand(0, 0.08);
      add(pts, R * 0.032, d0, grow);
      // one or two side branches, sprouting as the main one's head passes
      for (let b = 0; b < 2; b++) {
        const j = 2 + Math.floor(rand(0, 4)), at = pts[j];
        const bd = pts[j + 1].clone().sub(at).normalize().add(new THREE.Vector3(rand(-1, 1), rand(0, 0.6), rand(-1, 1)).multiplyScalar(0.9));
        add(path(at, bd, len * rand(0.3, 0.5), 5), R * 0.022, d0 + grow * (j / 8) * 0.8, grow * 0.6);
      }
    }
    const tipsDone = new Set();
    this.task(0, life, (p) => {
      const t = p * life;
      branches.forEach((b, i) => {
        const u = THREE.MathUtils.clamp((t - b.delay) / b.span, 0, 1);
        const U = b.m.material.uniforms;
        U.uGrow.value = ease.out(u) * 1.04;
        // a second, paler thought follows the first out
        const pu = (t - b.delay - b.span * 0.7) / (b.span * 0.9);
        U.uPulse.value = pu > 0 && pu < 1.2 ? pu : -1;
        U.uFade.value = 1 - THREE.MathUtils.smoothstep(t, life * 0.55, life);
        if (u >= 1 && !tipsDone.has(i)) {
          tipsDone.add(i);
          for (let j = 0; j < 3; j++) this.particles.glow.spawn({ x: b.tip.x, y: b.tip.y, z: b.tip.z, vx: rand(-0.5, 0.5), vy: rand(0.1, 0.7), vz: rand(-0.5, 0.5), color: new THREE.Color(Math.random() < 0.5 ? pearl : rose), size: rand(0.05, 0.1) * R, life: rand(0.5, 0.9), gravity: -0.2, drag: 1.2, twinkle: 0.6 });
        }
      });
    }, () => { group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); this.scene.remove(group); });
  }
}
