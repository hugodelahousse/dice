// The first set pieces: hammer (marxim-oath), aura (yashid-pearl, yashid-illumination), flurry (elandar-wind),
// eclipse (legoless-moonstone, legoless-night-veil) and coins. SetPieces methods, mixed in by fx3d.js.
import * as THREE from '../vendor/three.module.js';
import { lightBlend } from './particles.js';
import { rand, ease, clamp01, buildWarhammer, buildRapier, buildFist, setGroupOpacity, artTexture, streakTexture, BEAM_VERT, BEAM_FRAG } from './fx3d.js';

export class FxClassic {
  // Aodhán starts with one wire. Further bindings can be earned on his journey.
  _binding(pos, c) {
    const [gold, ember] = c.colors || ['#ffca62', '#de6324'];
    const bands = Math.max(1, Math.min(9, Math.floor(c.bands || 1)));
    const wind = bands === 1 ? 0.46 : 0.15;
    for (let i = 0; i < bands; i++) {
      this.at(i * wind, () => {
        const radius = 1.32 + i * 0.145;
        const band = new THREE.Mesh(new THREE.RingGeometry(radius - 0.042, radius, 96),
          lightBlend(new THREE.MeshBasicMaterial({ color: gold, transparent: true, depthWrite: false })));
        band.rotation.x = -Math.PI / 2;
        band.rotation.z = i * 2.4;
        band.position.set(pos.x, 0.07, pos.z);
        this.scene.add(band);
        const hold = (bands - i) * wind + 0.18 + (bands - 1 - i) * 0.05;
        this.task(0, hold + 0.36, p => {
          const t = p * (hold + 0.36);
          const snap = clamp01((t - hold) / 0.36);
          // Wind the wire shut, then let it unspool from a different seam on each band.
          const turns = Math.min(t / wind, 1) * (c.unravel ? 1 - snap : 1);
          band.geometry.setDrawRange(0, 6 * Math.round(96 * turns));
          band.scale.setScalar(1 + 0.22 * (1 - Math.min(t / wind, 1)) ** 2 + (c.unravel ? 0.45 : -0.16) * snap * snap);
          band.material.opacity = (1 - snap) * (i === 8 ? 1 : 0.72);
          band.material.color.set(t > hold ? ember : gold);
        }, () => this.remove(band));
      });
    }
  }

  // Marxim: a gold warhammer swings overhead like a spiritual weapon and slams the die.
  _hammer(pos, c) {
    const color = c.hammerColor || '#d9a942';
    const glow = c.colors?.[0] || '#fff1c1';
    const spectral = c.spectral !== false;
    const built = buildWarhammer({ gold: color, leather: c.leatherColor || '#7a1616', spectral });
    const group = built.group, k = c.hammerScale || 0.5, L = built.length * k;
    group.scale.setScalar(k);
    this.scene.add(group);
    const setOpacity = (v) => setGroupOpacity(group, v);
    // after-images left behind during the strike
    const echo = () => {
      const e = group.clone();
      const pre = [];
      e.traverse((o) => { if (o.material?.userData?.prepass) pre.push(o); else if (o.material) o.material = o.material.clone(); });
      pre.forEach((o) => o.parent.remove(o)); // faint after-images don't need the depth pre-pass
      this.scene.add(e);
      this.task(0, 0.28, (p) => setGroupOpacity(e, 0.45 * (1 - p)), () => { this.scene.remove(e); e.traverse((o) => o.material?.dispose?.()); });
    };
    // final pose: haft horizontal, head resting on the die, grip floating to the camera's right
    const target = new THREE.Vector3(pos.x, pos.y + 1.15, pos.z);
    const h = new THREE.Vector3(1, 0, 0.35).normalize();
    const pivot = target.clone().addScaledVector(h, L);
    const dirFinal = h.clone().negate();
    const axis = new THREE.Vector3().crossVectors(dirFinal, new THREE.Vector3(0, 1, 0)).normalize();
    // basis: local Y -> haft direction, local X -> swing axis, local Z -> striking axis
    const basis = new THREE.Matrix4().makeBasis(axis, dirFinal, new THREE.Vector3().crossVectors(axis, dirFinal));
    const qFinal = new THREE.Quaternion().setFromRotationMatrix(basis);
    // which way round lifts the head?
    const test = new THREE.Vector3(0, L, 0).applyQuaternion(new THREE.Quaternion().setFromAxisAngle(axis, 1).multiply(qFinal));
    const sign = test.y > 0 ? 1 : -1;
    const pose = (theta) => {
      group.position.copy(pivot);
      group.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(axis, sign * theta).multiply(qFinal));
    };
    const raised = 2.2, windup = 0.28, swing = 0.22, impact = windup + swing;
    pose(raised * 0.7);
    setOpacity(0);
    // wind-up: rise from behind, gathering
    this.task(0, windup, (p) => { pose(raised * (0.7 + 0.3 * ease.out(p))); setOpacity(Math.min(1, p * 3)); });
    // strike: accelerate down, leave a trail of radiant sparks from the head
    const headPos = new THREE.Vector3();
    let lastEcho = -1;
    this.task(windup, swing, (p) => {
      pose(raised * (1 - ease.in(p)));
      if (spectral && p - lastEcho > 0.18) { lastEcho = p; echo(); }
      headPos.set(0, L, 0).applyQuaternion(group.quaternion).add(group.position);
      this.particles.play('sparks', headPos, { colors: [glow, '#ffffff'], rate: 900, size: 0.16, life: 0.25, speed: 0.6, gravity: 0 }, { dt: 1 / 60, speed: 20, radius: 0.5 });
    });
    this.at(impact, () => {
      this.shake(0.6, 0.5);
      this.flash(pos, glow, 70, 0.5);
      this.shockwave(pos, color, { to: 6, dur: 0.7, width: 0.05 });
      this.shockwave(pos, color, { to: 3.5, dur: 0.45, width: 0.09 });
      this.particles.play('smite', pos, { colors: c.colors || ['#fff1c1', '#ffd36b', '#ffffff'], count: 90, speed: 11, size: 0.18 });
      this.particles.play('burst', { x: pos.x, y: 0.2, z: pos.z }, { colors: [glow, '#ffffff'], count: 40, speed: 9, life: 0.6 }, { strength: 1.6 });
    });
    // rebound a little, hold, then fade away
    this.task(impact, 0.9, (p) => {
      pose(0.18 * Math.sin(Math.min(1, p * 2.2) * Math.PI) * (1 - p));
      setOpacity(p < 0.55 ? 1 : 1 - ease.in((p - 0.55) / 0.45));
    }, () => {
      this.scene.remove(group);
      group.traverse((o) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose?.(); });
    });
  }

  // Yashid: a towering aura of holy light.
  _aura(pos, c) {
    const color = new THREE.Color(c.auraColor || '#ffd98a');
    const mk = (geo, streaks) => {
      const m = new THREE.Mesh(geo, lightBlend(new THREE.ShaderMaterial({
        uniforms: { uColor: { value: color }, uAlpha: { value: 0 }, uTime: { value: 0 }, uStreaks: { value: streaks } },
        vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, transparent: true, depthWrite: false,
        blending: THREE.NormalBlending, side: THREE.DoubleSide,
      })));
      m.renderOrder = 5;
      this.scene.add(m);
      return m;
    };
    // pillar of light
    const pillarGeo = new THREE.CylinderGeometry(0.8, 1.0, 6, 64, 1, true);
    pillarGeo.translate(0, 3, 0);
    const pillar = mk(pillarGeo, 1);
    // Seen from above, an upright pillar beside the screen centre leans outward and looks off-centre. Aim the pillar
    // and dome along the viewer's line of sight through the die instead, so the aura always reads as centred on it.
    const cam = this.local(this.camera);
    const sight = cam.clone().sub(pos).normalize();
    const foot = sight.y > 0.2 ? new THREE.Vector3().copy(pos).addScaledVector(sight, -pos.y / sight.y) : new THREE.Vector3(pos.x, 0, pos.z); // where that line meets the table
    const aim = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), sight.y > 0.2 ? sight : new THREE.Vector3(0, 1, 0));
    pillar.position.copy(foot);
    pillar.quaternion.copy(aim);
    // dome
    const dome = mk(new THREE.SphereGeometry(1, 64, 24, 0, Math.PI * 2, 0, Math.PI / 2), 0);
    dome.position.copy(foot);
    dome.quaternion.copy(aim);
    // floor sigil
    const sigilMat = lightBlend(new THREE.MeshBasicMaterial({ map: artTexture('sigil', c.sigilColor || '#ffe7a6'), transparent: true,
      depthWrite: false, blending: THREE.NormalBlending, opacity: 0 }));
    const sigil = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sigilMat);
    sigil.rotation.x = -Math.PI / 2;
    sigil.position.set(foot.x, 0.05, foot.z);
    sigil.renderOrder = 4;
    this.scene.add(sigil);
    // big soft glow behind the die
    const halo = this.sprite('glow', c.auraColor || '#ffd98a', { additive: true, size: 1, order: 3 });
    halo.position.copy(pos).addScaledVector(sight, 1);

    const total = 2.8;
    this.flash(pos, color, 30, 1.6);
    this.shake(0.12, 0.4);
    this.task(0, total, (p, dt) => {
      const rise = ease.out(clamp01(p / 0.18));
      const fade = 1 - ease.in(clamp01((p - 0.62) / 0.38));
      pillar.scale.set(rise, rise, rise);
      pillar.material.uniforms.uAlpha.value = 0.9 * fade;
      pillar.material.uniforms.uTime.value += dt;
      const d = 0.3 + 1.6 * ease.out(clamp01(p / 0.35));
      dome.scale.set(d, d * 0.9, d);
      dome.material.uniforms.uAlpha.value = 0.75 * fade;
      const s = 3.2 * ease.out(clamp01(p / 0.3));
      sigil.scale.set(s, s, s);
      sigil.rotation.z += dt * 0.5;
      sigilMat.opacity = 0.95 * fade;
      const hs = 3 * ease.out(clamp01(p / 0.25));
      halo.scale.set(hs, hs, 1);
      halo.material.opacity = 0.35 * fade;
    }, () => [pillar, dome, sigil, halo].forEach((o) => this.remove(o)));
    this.particles.play('halo', pos, { colors: c.colors || ['#ffd98a', '#fff6dc', '#ffffff'], rings: 4, count: 60, speed: 2.2, life: 1.6, size: 0.13 });
    for (let k = 0; k < 4; k++) this.at(0.15 + k * 0.35, () => this.particles.play('motes', pos, { colors: ['#ffe7a6', '#ffffff'], count: 35, speed: 1.6, life: 1.8 }));
  }

  // Elandar: a flurry of spectral 3D fists from every direction, then a final blow.
  _flurry(pos, c) {
    const color = c.fistColor || '#f1e6cc';
    const hits = c.count || 14;
    const X = new THREE.Vector3(1, 0, 0);
    const spawnFist = (size) => {
      const f = buildFist(color);
      f.scale.setScalar(size);
      f.traverse((o) => (o.renderOrder = 7));
      this.scene.add(f);
      return f;
    };
    const dispose = (f) => { this.scene.remove(f); f.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); };
    // Every punch flies out of the die straight at the viewer: knuckles first, swelling as it comes, each one landing
    // somewhere else on the "glass". The last is one huge fist dead centre.
    const cam = this.local(this.camera);
    const sight = cam.clone().sub(pos).normalize();
    const sx = new THREE.Vector3().crossVectors(sight, Math.abs(sight.y) > 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0)).normalize();
    const sy = new THREE.Vector3().crossVectors(sight, sx);
    const dist = cam.distanceTo(pos);
    const colors = c.colors || ['#d9822b', '#e8c070', '#f1e6cc'];
    for (let i = 0; i < hits; i++) {
      const last = i === hits - 1;
      const delay = i * 0.085 + (last ? 0.25 : 0);
      const a = i * 2.4 + rand(-0.4, 0.4), r = last ? 0 : rand(0.9, 2.6); // golden-angle scatter around the die
      const start = pos.clone().addScaledVector(sight, 0.6);
      const end = pos.clone().addScaledVector(sight, dist * (last ? 0.8 : rand(0.4, 0.55))).addScaledVector(sx, Math.cos(a) * r * 0.45).addScaledVector(sy, Math.sin(a) * r * 0.45);
      const dir = end.clone().sub(start).normalize();
      const size = last ? 1.5 : rand(1.0, 1.25);
      const q = new THREE.Quaternion().setFromUnitVectors(X, dir).multiply(new THREE.Quaternion().setFromAxisAngle(X, rand(-0.7, 0.7)));
      let f = null;
      this.at(delay, () => this.particles.play('burst', pos, { colors, count: last ? 40 : 8, speed: last ? 8 : 4, life: 0.35 }, { strength: last ? 1.4 : 0.7 }));
      this.task(delay, last ? 0.32 : 0.2, (p) => {
        if (!f) { f = spawnFist(size); f.quaternion.copy(q); }
        f.position.lerpVectors(start, end, p * p);
        setGroupOpacity(f, Math.min(1, p * 5));
      }, () => {
        this.shake(last ? 0.5 : 0.12, last ? 0.5 : 0.1);
        if (last) {
          this.flash(pos, '#fff3d6', 90, 0.5);
          this.shockwave(pos, color, { to: 7, dur: 0.6, width: 0.06 });
          this.particles.play('swirl', pos, { colors: c.colors || ['#d9822b', '#b5541c', '#e8c070', '#f1e6cc'], count: 160 });
        }
        // it stops dead against the glass, then fades
        this.task(0, last ? 0.45 : 0.16, (p) => setGroupOpacity(f, 1 - p), () => dispose(f));
      });
    }
  }

  // Legoless: night falls (her patron is the Man Who Dresses in Night), and her starlit pact rapier Misty-Steps in from
  // three sides, each lunge leaving a line of starlight across the die. The three cuts make a six-pointed star, which
  // bursts and rains stars.
  _eclipse(pos, c) {
    const star = c.moonColor || '#e2ddff', violet = c.glowColor || '#9b8cff';
    const colors = c.colors || ['#e8e4ff', '#b9a6ff', '#ffffff'];
    const base = this.renderer.toneMappingExposure;
    const total = 3.0;
    this.task(0, total, (p) => {
      const dim = p < 0.12 ? p / 0.12 : p > 0.75 ? 1 - (p - 0.75) / 0.25 : 1;
      this.renderer.toneMappingExposure = base * (1 - 0.5 * dim);
    }, () => { this.renderer.toneMappingExposure = base; });
    const X = new THREE.Vector3(1, 0, 0);
    const rapier = buildRapier(star); // tip at +X, hilt at the origin
    setGroupOpacity(rapier, 0);
    this.scene.add(rapier);
    const centre = new THREE.Vector3(pos.x, pos.y + 1.35, pos.z); // just over the die
    const a0 = rand(0, Math.PI), cuts = [], REACH = 2.5, BLADE = 2.9;
    const lunge = 0.11, gap = 0.4, first = 0.3;
    for (let k = 0; k < 3; k++) {
      const a = a0 + (k * Math.PI) / 3 + (k === 1 ? Math.PI : 0); // alternate sides so she seems to blink around the die
      const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const t0 = first + k * gap;
      const from = centre.clone().addScaledVector(dir, -REACH - BLADE - 1.2), to = centre.clone().addScaledVector(dir, REACH - BLADE);
      // Misty Step: a puff of silver mist where she appears
      this.at(t0 - 0.05, () => this.particles.play('burst', from.clone().addScaledVector(dir, 0.4), { colors: [violet, star, '#ffffff'], count: 16, speed: 2.2, life: 0.45, size: 0.14 }, { strength: 0.8 }));
      // the cut itself: a hard line of starlight with a soft violet edge, drawn as the blade passes
      const mk = (w, col, order) => {
        const g = new THREE.PlaneGeometry(REACH * 2, w); g.rotateX(-Math.PI / 2);
        const m = new THREE.Mesh(g, lightBlend(new THREE.MeshBasicMaterial({ color: col, map: streakTexture(), transparent: true, depthWrite: false, depthTest: false, opacity: 0 })));
        m.quaternion.setFromUnitVectors(X, dir); m.position.copy(centre); m.renderOrder = order; m.scale.x = 0.001;
        this.scene.add(m);
        return m;
      };
      const glow = mk(1.1, violet, 8), line = mk(0.22, '#ffffff', 9); // soft streaks: bright core, tapering to points
      cuts.push({ glow, line });
      this.task(t0, lunge, (p) => {
        rapier.quaternion.setFromUnitVectors(X, dir);
        rapier.position.lerpVectors(from, to, ease.out(p));
        setGroupOpacity(rapier, Math.min(1, p * 5));
        const sx = Math.max(0.001, ease.out(p));
        for (const m of [glow, line]) { m.scale.x = sx; m.position.copy(centre).addScaledVector(dir, -REACH * (1 - sx)); }
        line.material.opacity = 1; glow.material.opacity = 0.7;
      }, () => {
        this.shake(0.14, 0.12);
        this.particles.play('burst', centre, { colors, count: 12, speed: 4.5, life: 0.35, size: 0.12 }, { strength: 0.8 });
        // she steps away again
        this.task(0, 0.2, (p) => { rapier.position.copy(to).addScaledVector(dir, 0.5 * p); setGroupOpacity(rapier, 1 - p); });
      });
    }
    // the star holds, flares, and bursts
    const burst = first + 3 * gap + 0.12;
    this.task(first, burst - first + 0.9, (p, dt) => {
      const t = p * (burst - first + 0.9) + first;
      const k = t < burst ? 1 : Math.max(0, 1 - (t - burst) / 0.9);
      const flare = t > burst - 0.12 && t < burst + 0.15 ? 1.6 : 1;
      for (const { glow, line } of cuts) {
        if (line.scale.x < 0.5) continue; // not cut yet
        line.material.opacity = Math.min(1, k * flare); glow.material.opacity = Math.min(1, 0.7 * k * flare);
        if (t > burst) { const grow = 1 + 0.7 * ease.out(clamp01((t - burst) / 0.5)); line.scale.x = glow.scale.x = grow; } // the rays shoot outward as it bursts
      }
    }, () => { for (const { glow, line } of cuts) { this.remove(glow); this.remove(line); } this._disposeGroup(rapier); });
    this.at(burst, () => {
      this.shake(0.4, 0.4);
      this.flash(pos, violet, 35, 0.7);
      this.particles.play('nova', pos, { colors, count: 160, speed: 3, size: 0.2 });
      // starfall
      for (let k = 0; k < 5; k++) {
        this.at(k * 0.2, () => {
          for (let i = 0; i < 14; i++) {
            this.particles.glow.spawn({
              x: pos.x + rand(-4.5, 4.5), y: rand(2, 3.5), z: pos.z + rand(-3, 3),
              vx: rand(-0.6, 0.6), vy: rand(-5, -3), vz: rand(-0.3, 0.3),
              color: new THREE.Color(Math.random() < 0.5 ? '#ffffff' : star), size: rand(0.18, 0.32),
              life: rand(1.2, 1.8), gravity: -1, drag: 0.2, twinkle: 0.8,
            });
          }
        });
      }
    });
  }

  // DM: a fountain of spinning gold coins.
  _coins(pos, c) {
    const color = c.coinColor || '#f3c95a';
    const n = c.count || 28;
    this.flash(pos, '#ffe39a', 70, 0.7);
    this.shake(0.15, 0.3);
    this.particles.play('burst', pos, { colors: ['#ffe39a', '#fff6d6'], count: 50, speed: 8, life: 0.7 }, { strength: 1.4 });
    for (let i = 0; i < n; i++) {
      const coin = this.sprite('coin', color, { size: rand(0.5, 0.8), order: 6 });
      const v = new THREE.Vector3(rand(-3.5, 3.5), rand(8, 13), rand(-3, 2));
      const p0 = new THREE.Vector3(pos.x, pos.y + 0.8, pos.z);
      const phase = rand(0, 6), spin = rand(10, 18), s0 = coin.scale.x;
      let bounced = false;
      coin.position.copy(p0);
      this.task(i * 0.02, 2.2, (p, dt) => {
        v.y -= 22 * dt;
        coin.position.addScaledVector(v, dt);
        if (coin.position.y < 0.3 && v.y < 0) {
          coin.position.y = 0.3;
          v.y *= bounced ? 0 : -0.35;
          v.x *= 0.5; v.z *= 0.5;
          bounced = true;
        }
        const flip = Math.abs(Math.cos(phase + p * spin)) * (bounced && v.y === 0 ? 0.2 : 1);
        coin.scale.set(s0 * Math.max(0.12, flip), s0, 1);
        coin.material.opacity = 1 - ease.in(clamp01((p - 0.75) / 0.25));
      }, () => this.remove(coin));
    }
  }
}
