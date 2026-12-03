// The DM's Gryphon's Gold set pieces (baptiste-gryphons-gold): ledger, gryphonEye, debt, bell. SetPieces methods,
// mixed in by fx3d.js.
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';
import { rand, ease, clamp01, tintedTexture, waxSealTexture } from './fx3d.js';

export class FxGryphon {
  // DM: The Ledger. A ghostly gold ledger page unrolls over the table, the party's debts write themselves in,
  // one name is struck through and sealed with the gryphon, then the page burns away in embers.
  _ledger(pos, c) {
    const gold = c.color || '#f3c95a';
    const names = c.names || ['Fenwick', 'Legoless', 'Yashid', 'Marxim', 'Elandar', 'Leo'];
    const victim = Math.floor(Math.random() * names.length);
    const W = 1.45, H = 1.85; // page size in units (a d20 is ~2.2 across)
    const cw = 512, ch = Math.round(512 * H / W);
    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    const g = canvas.getContext('2d');
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sums = names.map(() => `${(Math.floor(Math.random() * 90) + 10) * 10} pp`); // 100–990 platinum
    const draw = (write, strike) => {
      g.clearRect(0, 0, cw, ch);
      g.fillStyle = 'rgba(40, 26, 8, 0.78)';
      g.fillRect(0, 0, cw, ch);
      g.strokeStyle = gold; g.lineWidth = 6; g.strokeRect(14, 14, cw - 28, ch - 28);
      g.lineWidth = 2; g.strokeRect(26, 26, cw - 52, ch - 52);
      g.fillStyle = gold; g.textAlign = 'center';
      g.font = 'bold 46px Georgia, "Times New Roman", serif';
      g.fillText('LEDGER', cw / 2, 92);
      g.font = 'italic 26px Georgia, serif';
      g.fillText("Gryphon's Credit — accounts due", cw / 2, 130);
      g.beginPath(); g.moveTo(60, 150); g.lineTo(cw - 60, 150); g.stroke();
      const top = 210, step = (ch - top - 200) / names.length;
      g.font = 'italic 40px Georgia, serif';
      names.forEach((n, i) => {
        const y = top + i * step;
        const f = Math.max(0, Math.min(1, write * names.length - i)); // write line by line
        if (f <= 0) return;
        g.save();
        g.beginPath(); g.rect(0, y - 46, 60 + f * (cw - 120), 64); g.clip();
        g.textAlign = 'left'; g.fillStyle = gold; g.fillText(n, 70, y);
        g.textAlign = 'right'; g.fillText(sums[i], cw - 70, y);
        g.globalAlpha = 0.35; g.setLineDash([4, 10]); g.beginPath(); g.moveTo(70 + g.measureText(n).width + 20, y - 8); g.lineTo(cw - 190, y - 8); g.stroke();
        g.restore();
        if (i === victim && strike > 0) {
          g.save(); g.strokeStyle = '#ff3b2f'; g.lineWidth = 7; g.lineCap = 'round';
          g.beginPath(); g.moveTo(58, y - 12); g.lineTo(58 + strike * (cw - 116), y - 16); g.stroke(); g.restore();
        }
      });
      tex.needsUpdate = true;
    };
    draw(0, 0);
    // page: burns away with a glowing edge (noise threshold in the shader)
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, uBurn: { value: 0 }, uRoll: { value: 0 }, uEdge: { value: new THREE.Color('#ffb347') } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform sampler2D map; uniform float uBurn; uniform float uRoll; uniform vec3 uEdge; varying vec2 vUv;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){
          if (abs(vUv.y - 0.5) * 2.0 > uRoll) discard; // unrolling from the middle
          vec4 c = texture2D(map, vUv);
          float k = 0.55 * n(vUv * 6.0) + 0.3 * n(vUv * 14.0) + 0.15 * (1.0 - vUv.y);
          if (k < uBurn) discard;
          float edge = 1.0 - smoothstep(uBurn, uBurn + 0.07, k);
          gl_FragColor = vec4(mix(c.rgb, uEdge * 1.6, edge * step(0.001, uBurn)), max(c.a, edge * step(0.001, uBurn)));
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    const page = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
    // lie flat over the die, text upright for the overhead camera
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion).setY(0);
    if (up.lengthSq() < 1e-6) up.set(0, 0, -1);
    up.normalize();
    page.position.set(pos.x, pos.y + 1.8, pos.z);
    page.rotation.order = 'YXZ';
    page.rotation.set(-Math.PI / 2, Math.atan2(-up.x, -up.z), 0);
    page.renderOrder = 8;
    this.scene.add(page);
    // gold rollers at the page's top and bottom edges while it unrolls
    const rollers = [1, -1].map((sg) => {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, W * 1.04, 16), lightBlend(new THREE.MeshBasicMaterial({ color: gold, transparent: true, depthWrite: false })));
      r.rotation.z = Math.PI / 2;
      page.add(r);
      r.userData.sg = sg;
      return r;
    });
    // a real wax seal: irregular blob of glossy red wax, raised rim, the gryphon pressed in; drawn above the page
    const sealTex = waxSealTexture(c.emblem);
    const seal = new THREE.Object3D(); // not a Group: a Group would reset its children's draw-order bucket, putting the seal under the page
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.22, 40), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
    shadow.position.set(0.025, -0.03, 0.01);
    const wax = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), new THREE.MeshBasicMaterial({ map: sealTex, transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
    wax.position.z = 0.03;
    shadow.renderOrder = 9;
    wax.renderOrder = 10;
    seal.add(shadow, wax);
    seal.material = { set opacity(v) { wax.material.opacity = v; shadow.material.opacity = v * 0.35; } };
    page.add(seal);
    const top = 210, step = (ch - top - 200) / names.length;
    seal.position.set(W * 0.2, -H * 0.5 + 0.3, 0.02); // bottom of the page, like a signed writ
    const T = { unroll: 0.45, write: 1.1, strike: 0.35, burn: 1.1 };
    const t1 = T.unroll, t2 = t1 + T.write, t3 = t2 + T.strike, t4 = t3 + 1.0; // hold on the sealed page
    this.flash(pos, gold, 30, 0.4);
    this.task(0, T.unroll, (p) => {
      const r = ease.out(p);
      mat.uniforms.uRoll.value = r;
      for (const ro of rollers) ro.position.y = ro.userData.sg * r * H * 0.5;
    }, () => rollers.forEach((ro) => { page.remove(ro); ro.geometry.dispose(); ro.material.dispose(); }));
    this.task(t1, T.write, (p) => draw(p, 0));
    this.task(t2, T.strike, (p) => draw(1, ease.out(p)));
    // the seal slams down on the struck name
    this.task(t3, 0.25, (p) => {
      seal.material.opacity = Math.min(1, p * 3);
      const sc = 1.8 - 0.8 * ease.in(p);
      seal.scale.setScalar(sc);
    }, () => {
      this.shake(0.4, 0.4);
      const wp = this.local(seal);
      this.particles.play('burst', wp, { colors: ['#ff5a3a', gold, '#fff1c1'], count: 30, speed: 5, life: 0.5 }, { strength: 1.2 });
    });
    // burn away, shedding embers
    this.task(t4, T.burn, (p) => {
      mat.uniforms.uBurn.value = ease.inOut(p) * 1.05;
      seal.material.opacity = 1 - clamp01((p - 0.45) / 0.3); // the seal goes as the fire reaches the foot of the page
      for (let i = 0; i < 10; i++) {
        const x = rand(-W / 2, W / 2), z = rand(-H / 2, H / 2);
        const wp = this.local(page, new THREE.Vector3(x, z, 0));
        this.particles.glow.spawn({ x: wp.x, y: wp.y, z: wp.z, vx: rand(-0.3, 0.3), vy: rand(0.4, 1.2), vz: rand(-0.3, 0.3),
          color: new THREE.Color(Math.random() < 0.5 ? '#ffb347' : gold), size: rand(0.08, 0.16), life: rand(0.4, 0.9), gravity: 0.6, drag: 0.8, twinkle: 0.8 });
      }
    }, () => { this.scene.remove(page); page.geometry.dispose(); mat.dispose(); tex.dispose(); seal.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); });
  }

  // DM idea 1 — The Gryphon wakes: a huge ghostly eye opens above the table, searches, then glares.
  _gryphonEye(pos, c) {
    const gold = c.color || '#f3c95a';
    const eye = new THREE.Group();
    // almond outline: two arcs (upper/lower lid) as tubes
    const lid = (up) => {
      const pts = [];
      for (let i = 0; i <= 40; i++) { const t = i / 40; pts.push(new THREE.Vector3((t - 0.5) * 7, (up ? 1 : -1) * Math.sin(Math.PI * t) * 1.9, 0)); }
      return this._ghost(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.13, 8), gold);
    };
    const upper = lid(true), lower = lid(false);
    const iris = this._ghost(new THREE.RingGeometry(0.75, 1.7, 64), gold, 0.75);
    const ringLines = new THREE.Mesh(new THREE.RingGeometry(1.7, 1.82, 64), lightBlend(new THREE.MeshBasicMaterial({ color: gold, transparent: true, depthWrite: false })));
    const pupil = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: '#120a02', transparent: true, opacity: 0.85, depthWrite: false }));
    const irisGroup = new THREE.Group();
    irisGroup.add(iris, ringLines, pupil);
    pupil.position.z = 0.02;
    pupil.scale.set(0.3, 1.4, 1);
    // rays in the iris
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const ray = this._ghost(new THREE.BoxGeometry(0.06, 0.7, 0.02), gold, 0.6);
      ray.position.set(Math.cos(a) * 1.22, Math.sin(a) * 1.22, 0.01);
      ray.rotation.z = a - Math.PI / 2;
      irisGroup.add(ray);
    }
    // the iris is clipped to the almond by scaling with the lids' opening
    eye.add(upper, lower, irisGroup);
    eye.position.set(pos.x, pos.y + 4.2, pos.z - 0.5);
    eye.quaternion.copy(this.camera.quaternion); // face the camera
    this.scene.add(eye);
    const glow = this.sprite('glow', gold, { additive: true, size: 1, order: 5, depthTest: false });
    glow.position.copy(eye.position);
    this._dim(0.55, 3.2, 0.75);
    this.shake(0.08, 0.5);
    this.task(0, 3.2, (p) => {
      const open = ease.out(Math.min(1, p / 0.18)) * (p > 0.85 ? 1 - (p - 0.85) / 0.15 : 1);
      upper.scale.y = lower.scale.y = Math.max(0.02, open);
      irisGroup.scale.set(1, Math.max(0.02, Math.min(1, open * 1.05)), 1);
      // search left, right, then lock on and narrow
      const look = p < 0.25 ? 0 : p < 0.55 ? Math.sin((p - 0.25) / 0.3 * Math.PI * 2) * 1.6 : 0;
      irisGroup.position.x = look;
      const narrow = p > 0.55 ? Math.max(0.1, 0.3 - (p - 0.55) * 0.8) : 0.3;
      pupil.scale.set(narrow, 1.4, 1);
      const gs = 14 * open;
      glow.scale.set(gs, gs * 0.6, 1);
      glow.material.opacity = 0.35 * open;
    }, () => { this._disposeGroup(eye); this.remove(glow); });
    this.at(1.9, () => { this.shake(0.25, 0.4); this.flash(pos, gold, 60, 0.5); });
    this.at(0.2, () => this.particles.play('motes', pos, { colors: [gold, '#fff1c1'], count: 50, speed: 0.6, life: 3 }));
  }

  // DM idea 2 — The Debt Comes Due: a gryphon-stamped gold coin flips up, slams down, chains lash out.
  _debt(pos, c) {
    const gold = c.color || '#f3c95a';
    const coin = new THREE.Group();
    const R = 1.0; // coin radius (units; a d20 is ~2.2 across)
    const body = this._ghost(new THREE.CylinderGeometry(R, R, 0.22, 64), gold);
    const rim = this._ghost(new THREE.TorusGeometry(R, 0.09, 12, 64), '#fff1c1');
    rim.rotation.x = Math.PI / 2;
    coin.add(body, rim);
    if (c.emblem) {
      for (const side of [1, -1]) {
        const face = new THREE.Mesh(new THREE.CircleGeometry(R * 0.83, 48), lightBlend(new THREE.MeshBasicMaterial({ map: tintedTexture(c.emblem, '#fff2c8'), transparent: true, depthWrite: false })));
        face.rotation.x = -side * Math.PI / 2;
        face.position.y = side * 0.12;
        coin.add(face);
      }
    }
    const top = new THREE.Vector3(pos.x, pos.y + 3, pos.z);
    const hit = new THREE.Vector3(pos.x, pos.y + 1.15, pos.z);
    coin.position.copy(hit);
    this.scene.add(coin);
    const up = 0.55, hang = 0.35, down = 0.18, impact = up + hang + down;
    this.task(0, up, (p) => {
      coin.position.lerpVectors(hit, top, ease.out(p));
      coin.rotation.x = p * Math.PI * 4;
    });
    this.task(up, hang, (p) => {
      coin.position.copy(top).add(new THREE.Vector3(0, Math.sin(p * Math.PI) * 0.2, 0));
      coin.rotation.x = Math.PI * 4 + p * Math.PI * 2 * (1 - p * 0.5);
    });
    this.task(up + hang, down, (p) => {
      coin.position.lerpVectors(top, hit, ease.in(p));
      coin.rotation.x = Math.PI * 5.5 + p * Math.PI * 0.5; // lands flat, face up
    });
    this.at(impact, () => {
      this.shake(0.55, 0.55);
      this.flash(pos, gold, 90, 0.6);
      this.shockwave(pos, gold, { to: 6, dur: 0.7, width: 0.05 });
      this.particles.play('burst', { x: pos.x, y: 0.3, z: pos.z }, { colors: [gold, '#fff1c1'], count: 40, speed: 8, life: 0.6 }, { strength: 1.5 });
      this.particles.play('dust', pos, { colors: ['#9c8f7a', '#6f6555'], count: 10 }, { strength: 1.2 });
      // chains lash out across the table, link by link, then yank taut
      const links = [];
      const linkGeo = new THREE.TorusGeometry(0.26, 0.08, 10, 24);
      for (let k = 0; k < 4; k++) {
        const ang = (k / 4) * Math.PI * 2 + 0.4 + rand(-0.15, 0.15);
        const dir = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang));
        const n = 10 + (k % 2) * 2;
        for (let i = 0; i < n; i++) {
          this.at(0.02 + i * 0.035, () => {
            const link = this._ghost(linkGeo, gold);
            link.scale.set(1, 0.6, 1);
            const base = new THREE.Vector3().copy(pos).setY(0.22).addScaledVector(dir, 1.3 + i * 0.4);
            link.position.copy(base);
            link.lookAt(base.clone().add(dir));
            if (i % 2) link.rotateZ(Math.PI / 2); // interlocking: every other link turned 90°
            link.userData = { base, dir, i };
            this.scene.add(link);
            links.push(link);
            // whip: overshoot outward then settle
            this.task(0, 0.16, (p) => link.position.copy(base).addScaledVector(dir, 0.35 * Math.sin(p * Math.PI)));
          });
        }
      }
      // the chains yank taut toward the coin (and rattle) before fading
      this.at(0.62, () => {
        this.shake(0.3, 0.3);
        this.particles.play('burst', { x: pos.x, y: 0.3, z: pos.z }, { colors: [gold], count: 18, speed: 5, life: 0.4 }, { strength: 1 });
        for (const l of links) {
          const { base, dir, i } = l.userData;
          this.task(0, 0.22, (p) => l.position.copy(base).addScaledVector(dir, -0.4 * ease.out(p) + Math.sin(p * Math.PI * 6) * 0.04 * (1 - p)));
          this.task(0.35 + i * 0.01, 0.45, (p) => (l.material.uniforms.uOpacity.value = 1 - p), () => { this.scene.remove(l); l.material.dispose(); });
        }
        this.at(1.0, () => linkGeo.dispose());
      });
    });
    this.task(impact + 0.9, 0.5, (p) => coin.traverse((o) => { if (o.material?.uniforms) o.material.uniforms.uOpacity.value = 1 - p; else if (o.material) o.material.opacity = 1 - p; }),
      () => this._disposeGroup(coin));
  }

  // DM idea 3 — The Bell Tolls: the light drains, a ghostly bell swings and tolls three times, gold ash falls.
  _bell(pos, c) {
    const gold = c.color || '#f3c95a';
    const prof = [];
    const pts = [[0.0, 2.6], [0.35, 2.55], [0.55, 2.3], [0.7, 1.8], [0.85, 1.1], [1.1, 0.5], [1.55, 0.1], [1.7, 0.0], [1.62, 0.05]];
    for (const [x, y] of pts) prof.push(new THREE.Vector2(x, y));
    const bell = new THREE.Group();
    const shell = this._ghost(new THREE.LatheGeometry(prof, 48), gold);
    shell.material.side = THREE.DoubleSide;
    const lip = this._ghost(new THREE.TorusGeometry(1.66, 0.07, 8, 48), gold);
    lip.rotation.x = Math.PI / 2;
    const crown = this._ghost(new THREE.TorusGeometry(0.28, 0.08, 8, 24), gold);
    crown.position.y = 2.8;
    const clapper = this._ghost(new THREE.SphereGeometry(0.25, 16, 12), gold);
    clapper.position.y = 0.25;
    bell.add(shell, lip, crown, clapper);
    const pivot = new THREE.Group();
    pivot.position.set(pos.x, pos.y + 6.5, pos.z - 0.3);
    bell.position.y = -2.9;
    pivot.add(bell);
    this.scene.add(pivot);
    this._dim(0.6, 3.6, 0.8);
    this.task(0, 3.6, (p) => {
      const appear = Math.min(1, p / 0.12), vanish = p > 0.85 ? 1 - (p - 0.85) / 0.15 : 1;
      pivot.scale.setScalar(0.9 + 0.1 * appear);
      pivot.rotation.z = Math.sin(p * Math.PI * 6) * 0.35 * (1 - p * 0.5);
      bell.traverse((o) => { if (o.material?.uniforms) o.material.uniforms.uOpacity.value = appear * vanish; });
    }, () => this._disposeGroup(pivot));
    for (let i = 0; i < 3; i++) {
      this.at(0.35 + i * 0.95, () => {
        this.shake(0.18 + i * 0.08, 0.4);
        this.flash({ x: pos.x, y: pos.y + 3, z: pos.z }, gold, 50 + i * 15, 0.5);
        this.shockwave(pos, gold, { to: 6 + i * 1.5, dur: 1, width: 0.04 });
      });
    }
    for (let k = 0; k < 8; k++) {
      this.at(0.2 + k * 0.35, () => {
        for (let i = 0; i < 16; i++) {
          this.particles.glow.spawn({
            x: pos.x + rand(-6, 6), y: rand(6, 9), z: pos.z + rand(-4, 3),
            vx: rand(-0.3, 0.3), vy: rand(-2, -1.2), vz: rand(-0.3, 0.3),
            color: new THREE.Color(Math.random() < 0.6 ? gold : '#8a7a5c'), size: rand(0.1, 0.22),
            life: rand(2, 3), gravity: -0.2, drag: 0.3, twinkle: 0.5,
          });
        }
      });
    }
  }
}
