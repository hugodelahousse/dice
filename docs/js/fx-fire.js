// Fire set pieces: fireball, and inferno (damage-fire's crit). SetPieces methods, mixed in by fx3d.js.
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';
import { rand, ease, screenUp, artTexture, FX_NOISE } from './fx3d.js';

export class FxFire {
  // Fire: a fireball. A bead of flame streaks in and erupts into a roiling ball of fire, scorching the table.
  _fireball(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const up = screenUp(this.camera);
    const from = pos.clone().addScaledVector(up, 9).add(new THREE.Vector3(0, 6, 0));
    const bead = this.sprite('glow', '#ffd27a', { additive: true, size: 1.1, order: 20, depthTest: false });
    const travel = 0.42;
    this.task(0, travel, (p) => {
      const e = ease.in(p);
      bead.position.lerpVectors(from, pos, e);
      bead.scale.setScalar(0.7 + 0.6 * e);
      for (let i = 0; i < 6; i++) this.particles.glow.spawn({ x: bead.position.x + rand(-0.15, 0.15), y: bead.position.y + rand(-0.15, 0.15), z: bead.position.z + rand(-0.15, 0.15),
        vx: rand(-0.4, 0.4), vy: rand(0.2, 1), vz: rand(-0.4, 0.4), color: new THREE.Color(Math.random() < 0.5 ? '#ffb13b' : '#ff5a14'), size: rand(0.15, 0.3), life: rand(0.25, 0.5), gravity: 2, drag: 2 });
    }, () => this.remove(bead));
    this.at(travel, () => {
      this.shake(0.7 * k * (quiet ? 0.4 : 1), 0.5);
      this.flash(pos, '#ffb347', 90 * k, 0.5);
      // the fireball: a sphere of turbulent fire swelling and burning out into smoke
      const mat = new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 }, uAge: { value: 0 } },
        vertexShader: 'varying vec3 vP; varying vec3 vN; varying vec3 vV; void main(){ vP = position; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
        fragmentShader: `uniform float uTime; uniform float uAlpha; uniform float uAge; varying vec3 vP; varying vec3 vN; varying vec3 vV; ${FX_NOISE}
          void main(){
            float facing = abs(dot(normalize(vN), normalize(vV)));
            float n = fbm(vP * 2.2 + vec3(0.0, -uTime * 2.5, uTime * 0.7));
            float heat = clamp(n * 1.25 + 0.55 * facing - uAge * 0.9, 0.0, 1.4);
            vec3 c = heat > 1.0 ? mix(vec3(1.0, 0.75, 0.3), vec3(1.0, 0.96, 0.8), heat - 1.0) : heat > 0.55 ? mix(vec3(1.0, 0.33, 0.06), vec3(1.0, 0.75, 0.3), (heat - 0.55) / 0.45) : mix(vec3(0.25, 0.04, 0.0), vec3(1.0, 0.33, 0.06), heat / 0.55);
            float a = smoothstep(0.15, 0.6, n + facing * 0.4 - uAge * 0.5) * uAlpha;
            gl_FragColor = vec4(c * 1.8 * a, a);
          }`,
        transparent: true, depthWrite: false, depthTest: false,
      });
      lightBlend(mat);
      const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 5), mat);
      ball.position.copy(pos); ball.renderOrder = 19; this.scene.add(ball);
      this.task(0, quiet ? 0.9 : 1.4, (p, dt) => {
        mat.uniforms.uTime.value += dt; mat.uniforms.uAge.value = p;
        ball.scale.setScalar((0.3 + 1.9 * ease.out(Math.min(1, p * 1.6))) * k);
        mat.uniforms.uAlpha.value = p < 0.55 ? 1 : 1 - (p - 0.55) / 0.45;
      }, () => this.remove(ball));
      // scorch mark on the table
      const scorch = new THREE.Mesh(new THREE.CircleGeometry(2.4 * k, 48), new THREE.MeshBasicMaterial({ map: artTexture('glow', '#000000'), color: '#1a0802', transparent: true, opacity: 0, depthWrite: false }));
      scorch.rotation.x = -Math.PI / 2; scorch.position.set(pos.x, 0.03, pos.z); scorch.renderOrder = 2; this.scene.add(scorch);
      this.task(0, 2.6, (p) => { scorch.material.opacity = 0.55 * (p < 0.1 ? p / 0.1 : 1 - Math.max(0, p - 0.5) / 0.5); }, () => this.remove(scorch));
      this.particles.play('burst', pos, { colors: ['#fff1b0', '#ffb13b', '#ff5a14'], count: Math.round(90 * k), speed: 8 * k, life: 0.6, size: 0.18 }, { strength: 1.3 * k });
      // embers drifting up for a while after
      for (let e = 0; e < (quiet ? 2 : 6); e++) this.at(0.2 + e * 0.2, () => { for (let i = 0; i < 14 * k; i++) this.particles.glow.spawn({ x: pos.x + rand(-1.8, 1.8), y: pos.y + rand(-0.3, 0.6), z: pos.z + rand(-1.8, 1.8), vx: rand(-0.3, 0.3), vy: rand(0.8, 2), vz: rand(-0.3, 0.3), color: new THREE.Color(Math.random() < 0.5 ? '#ffb13b' : '#ff6a1a'), size: rand(0.08, 0.16), life: rand(0.8, 1.6), gravity: -0.4, drag: 0.6, twinkle: 0.8 }); });
    });
  }

  // Fire: the die flares. A gout of flame roars up off it, a ring of fire races out across the table and burns down,
  // leaving a scorched, ember-flecked circle.
  _inferno(pos, c) {
    const k = c.intensity ?? 1, quiet = !!c.quiet;
    const [hot, mid, deep] = (c.colors?.length >= 3 ? c.colors : ['#fff3c4', '#ffb02e', '#ff4a0e']);
    if (!quiet) this._dim(0.35, 2.4, 0.7);
    this.shake((quiet ? 0.18 : 0.5) * k, 0.35);
    this.flash(pos, mid, 70 * k, 0.4);
    const life = quiet ? 1.6 : 2.6, R = 3.6 * k;
    const ring = this._floorDisc(pos, R, `uniform vec3 uH; uniform vec3 uM; uniform vec3 uD; uniform float uLife;
      void main(){
        float r = length(vU); float ang = atan(vU.y, vU.x);
        float t = uAge * uLife;
        float front = min(1.0, t / 0.55) * (0.85 + 0.15 * fbm(vec3(cos(ang) * 3.0, sin(ang) * 3.0, uSeed)));
        float burn = 1.0 - smoothstep(0.0, 0.5, uAge);                     // the flames die down
        float flame = fbm(vec3(ang * 4.0, r * 6.0 - uTime * 4.0, uSeed));
        float band = smoothstep(0.16, 0.0, abs(r - front + 0.05)) * (0.6 + 0.8 * flame);
        float inner = (1.0 - smoothstep(front - 0.1, front, r));
        vec2 ep = vU * 22.0; vec2 ei = floor(ep); vec2 ef = fract(ep) - 0.5 - (vec2(h1(ei + uSeed), h1(ei + 3.1)) - 0.5) * 0.6;
        float embers = smoothstep(0.16, 0.0, length(ef)) * step(0.82, h1(ei + 7.7)) * inner * (0.5 + 0.5 * sin(uTime * 9.0 + h1(ei) * 30.0));
        float char = inner * (0.55 + 0.3 * fbm(vec3(vU * 6.0, uSeed))) * (1.0 - smoothstep(0.7, 1.0, uAge));
        vec3 fire = mix(uD, mix(uM, uH, flame), clamp(band, 0.0, 1.0));
        vec3 c = mix(vec3(0.02, 0.01, 0.0), fire * 1.8, clamp(band * burn, 0.0, 1.0)) + uM * embers * 1.5 * (1.0 - uAge);
        gl_FragColor = vec4(c, clamp(max(char, band * burn) + embers, 0.0, 1.0));
      }`, { uH: { value: new THREE.Color(hot) }, uM: { value: new THREE.Color(mid) }, uD: { value: new THREE.Color(deep) }, uLife: { value: life } });
    this.task(0, life, (p, dt) => { ring.material.uniforms.uAge.value = p; ring.material.uniforms.uTime.value += dt; }, () => this.remove(ring));
    // the gout of flame: a column of fire roaring up off the die
    const gout = quiet ? 0.45 : 0.8;
    let owed = 0;
    this.task(0, gout, (p, dt) => {
      // a rate per second, not per frame (per frame, a faster machine drew more and so ran slower)
      owed += (quiet ? 260 : 600) * k * (1 - p * 0.6) * (dt || 1 / 60);
      const n = Math.floor(owed); owed -= n;
      for (let i = 0; i < n; i++) {
        const a = rand(0, Math.PI * 2), r = rand(0, 0.8) * k;
        const col = new THREE.Color(Math.random() < 0.35 ? hot : Math.random() < 0.6 ? mid : deep);
        this.particles.glow.spawn({ x: pos.x + Math.cos(a) * r, y: pos.y + rand(-0.2, 0.4), z: pos.z + Math.sin(a) * r, vx: Math.cos(a) * rand(0.3, 1.2), vy: rand(3, 7) * k, vz: Math.sin(a) * rand(0.3, 1.2), color: col, size: rand(0.18, 0.36) * k, life: rand(0.3, 0.55), gravity: -2, drag: 1.5, grow: -0.6 });
      }
    });
    // flames along the racing ring
    for (let e = 0; e < (quiet ? 4 : 8); e++) this.at(e * 0.08, () => {
      const r = R * Math.min(1, (e * 0.08 + 0.05) / 0.55) * 0.9;
      for (let i = 0; i < 10 * k; i++) {
        const a = rand(0, Math.PI * 2);
        this.particles.glow.spawn({ x: pos.x + Math.cos(a) * r, y: 0.15, z: pos.z + Math.sin(a) * r, vx: Math.cos(a) * 1.2, vy: rand(1, 2.5), vz: Math.sin(a) * 1.2, color: new THREE.Color(Math.random() < 0.5 ? mid : deep), size: rand(0.18, 0.32) * k, life: rand(0.3, 0.5), gravity: -1, drag: 1.2 });
      }
    });
    // smoke and drifting embers after
    for (let e = 0; e < (quiet ? 2 : 5); e++) this.at(0.3 + e * 0.2, () => {
      for (let i = 0; i < 4; i++) { const a = rand(0, Math.PI * 2), r = rand(1.4, 2.6) * k; this.particles.smoke.spawn({ x: pos.x + Math.cos(a) * r, y: rand(0.2, 0.6), z: pos.z + Math.sin(a) * r, vx: Math.cos(a) * 0.3, vy: rand(0.8, 1.4), vz: Math.sin(a) * 0.3, color: new THREE.Color('#3a2a22'), size: rand(0.8, 1.4), life: rand(1, 1.6), gravity: -0.3, drag: 0.6, grow: 1.3 }); }
      for (let i = 0; i < 8 * k; i++) this.particles.glow.spawn({ x: pos.x + rand(-2, 2), y: rand(0.2, 1.2), z: pos.z + rand(-2, 2), vx: rand(-0.3, 0.3), vy: rand(0.6, 1.6), vz: rand(-0.3, 0.3), color: new THREE.Color(mid), size: rand(0.05, 0.1), life: rand(0.8, 1.4), gravity: -0.4, drag: 0.6, twinkle: 0.8 });
    });
  }
}
