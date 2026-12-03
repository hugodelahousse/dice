// =====================================================================================================
// DEATHWARD (Clara): crit / fumble set pieces. Methods here are mixed into SetPieces (fx3d.js): a theme's
// `effects.crit.preset: "foo"` calls `_foo(pos, c)`, with `this` the SetPieces instance (this.task, this.at, this.shake,
// this._dim, this.shockwave, this._floorDisc, this.particles, this.sprite, this.remove, this._dieFrame…).
// Shared helpers come from fx3d.js as `fxKit`. fx3d.js imports this file and we import it back (a cycle): only touch
// fxKit inside the methods, never at the top level.
// =====================================================================================================
import * as THREE from '../vendor/three.module.js';
import { fxKit } from './fx3d.js';
import { wardRingTexture } from './matter-deathward.js';

/** Every deathward piece on the die: call its hook (wardFlare / wardOut). */
function wardHook(die, name, ...args) {
  die?.traverse?.((o) => { if (typeof o.userData?.[name] === 'function') o.userData[name](...args); });
}

export const fxDeathward = {
  /** A ward circle lying flat on the table under the die (additive, depth-tested so the dice stay on top). */
  _claraFloorWard(pos, size, color, seed = 3, glyphs = 24) {
    const { lightBlend } = fxKit;
    const mat = lightBlend(new THREE.MeshBasicMaterial({ map: wardRingTexture(seed, { glyphs, band: 0.1 }), color: new THREE.Color(color), transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), mat);
    m.position.set(pos.x, 0.03, pos.z); m.scale.setScalar(size); m.renderOrder = 3; m.frustumCulled = false;
    m.userData.fg = true;
    this.scene.add(m);
    return m;
  },

  /** A crown of light: an open circlet with five points, an orb on each. Radius 1, band 0.32 high, base at y = 0. */
  _claraCrown(color) {
    const { ghostMaterial, addDepthPrepass, mergeGeometries } = fxKit;
    const parts = [];
    const band = new THREE.CylinderGeometry(1, 1, 0.32, 64, 1, true).translate(0, 0.16, 0);
    parts.push(band, new THREE.TorusGeometry(1, 0.035, 8, 64).rotateX(Math.PI / 2), new THREE.TorusGeometry(1, 0.03, 8, 64).rotateX(Math.PI / 2).translate(0, 0.32, 0));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a), tall = 0.62;
      const tine = new THREE.ConeGeometry(0.17, tall, 4).translate(0, 0.32 + tall / 2, 0);
      tine.scale(1, 1, 0.35); tine.rotateY(-a + Math.PI / 2); tine.translate(x, 0, z);
      parts.push(tine, new THREE.SphereGeometry(0.075, 12, 8).translate(x, 0.32 + tall + 0.05, z));
      // a jewel on the band between points
      const b = a + Math.PI / 5;
      parts.push(new THREE.OctahedronGeometry(0.07).translate(Math.cos(b) * 1.02, 0.16, Math.sin(b) * 1.02));
    }
    const g = new THREE.Group();
    g.add(new THREE.Mesh(mergeGeometries(parts.map((p) => p.index ? p.toNonIndexed() : p).map((p) => { p.deleteAttribute('uv'); return p; })), ghostMaterial(color)));
    return addDepthPrepass(g);
  },

  /**
   * CLARA (nat 20): a killing blow turned aside, then a coronation. The table dims; a bolt of sickly green death
   * streaks in across the table; it meets her ward a hand from the die: a great ward circle snaps open on the table
   * under it and the bolt shatters into sparks that cool to violet. The die floods with light. Then a crown of light
   * comes down out of the sky toward it, settles over the die, and the ward rings out once more as she is crowned.
   */
  _claraDeathWard(pos, c) {
    const { rand, ease, clamp01, glowMat, polyTube, jagged, screenUp, setGroupOpacity } = fxKit;
    const k = c.intensity ?? 1;
    const [white, lilac, violet, plat] = c.colors?.length >= 4 ? c.colors : ['#ffffff', '#d9c6ff', '#9b6bff', '#e4e7ec'];
    const death = c.deathColor || '#9dffb4', deathDeep = c.deathDeep || '#2f7a4a';
    const up = screenUp(this.camera), right = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize().negate();
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale, s = R / 1.2;
    const total = 4.2;
    this._dim(0.4 * k, total, 0.75);

    // --- beat 1: the killing blow, streaking in from the top left of the table
    const tBolt = 0.35, travel = 0.32, tHit = tBolt + travel;
    const from = pos.clone().addScaledVector(right, -7.5 * s).addScaledVector(up, 4.2 * s).setY(pos.y + 0.6 * s);
    const stop = pos.clone().addScaledVector(from.clone().sub(pos).setY(0).normalize(), 1.55 * R).setY(pos.y + 0.35 * s);
    const path = jagged(from, stop, 5, 0.12);
    const core = polyTube(path, 0.035 * s, glowMat(death, 1)), glow = polyTube(path, 0.16 * s, glowMat(deathDeep, 0.55));
    [core, glow].forEach((m) => { m.renderOrder = 19; m.geometry.setDrawRange(0, 0); this.scene.add(m); });
    const nIdx = core.geometry.index.count, nIdxG = glow.geometry.index.count;
    this.task(tBolt, travel + 0.35, (p) => {
      const t = p * (travel + 0.35);
      const u = clamp01(t / travel);
      core.geometry.setDrawRange(0, Math.floor(ease.in(u) * nIdx / 6) * 6);
      glow.geometry.setDrawRange(0, Math.floor(ease.in(u) * nIdxG / 6) * 6);
      const fade = t < travel ? 1 : 1 - (t - travel) / 0.35;
      core.material.opacity = fade * (0.8 + 0.2 * Math.sin(t * 90));
      glow.material.opacity = 0.55 * fade;
    }, () => { this.remove(core); this.remove(glow); });
    // its head: a sickly star racing ahead of the trail
    const head = this.sprite('glow', death, { additive: true, size: 1.4 * s, order: 20, depthTest: false });
    head.material.opacity = 0;
    this.task(tBolt, travel, (p) => { head.position.lerpVectors(from, stop, ease.in(p)); head.material.opacity = Math.min(1, p * 4); }, () => this.remove(head));

    // --- beat 2: the ward. A great circle snaps open on the table and the bolt breaks on it
    const ward = this._claraFloorWard(pos, 3.4 * R * k, lilac, 5, 28);
    const ward2 = this._claraFloorWard(pos, 2.3 * R * k, violet, 9, 18);
    this.task(tHit - 0.05, total - tHit + 0.05, (p, dt) => {
      const t = tHit - 0.05 + p * (total - tHit + 0.05);
      const open = ease.out(clamp01((t - tHit + 0.05) / 0.22));
      const out = clamp01((t - (total - 0.7)) / 0.7);
      // it rings again when she is crowned (tCrown)
      const ring = Math.exp(-Math.pow((t - 2.55) / 0.18, 2));
      ward.scale.setScalar(3.4 * R * k * (0.35 + 0.65 * open) * (1 + 0.12 * ring));
      ward2.scale.setScalar(2.3 * R * k * (0.5 + 0.5 * open) * (1 + 0.2 * ring));
      ward.rotation.y += dt * (0.25 + 1.4 * ring);
      ward2.rotation.y -= dt * (0.4 + 2.0 * ring);
      ward.material.opacity = (0.75 * open + 0.6 * ring) * (1 - out) * (t < tHit + 0.3 ? 1.4 : 1);
      ward2.material.opacity = (0.55 * open + 0.6 * ring) * (1 - out);
    }, () => { this.remove(ward); this.remove(ward2); });
    this.at(tHit, () => {
      this.shake(0.3 * k * s, 0.3);
      wardHook(this.die, 'wardFlare', 0.8);
      this.shockwave(pos, new THREE.Color(lilac), { from: 1.2 * R, to: 4.4 * R, dur: 0.45, width: 0.03 });
      // the bolt shatters on the ward: sparks of death fanning along it, cooling to violet
      const dir = stop.clone().sub(from).setY(0).normalize(), side = new THREE.Vector3(-dir.z, 0, dir.x);
      const cd = new THREE.Color(death), cv = new THREE.Color(lilac), cw = new THREE.Color(white);
      for (let i = 0; i < Math.round(70 * k); i++) {
        const sd = Math.random() < 0.5 ? 1 : -1, sp = rand(1.5, 5.5) * s;
        const v = side.clone().multiplyScalar(sd * sp * rand(0.6, 1)).addScaledVector(dir, -rand(0.2, 1.4) * s);
        this.particles.glow.spawn({ x: stop.x, y: stop.y, z: stop.z, vx: v.x, vy: rand(0.2, 2.2) * s, vz: v.z, color: i % 3 === 0 ? cw : i % 3 === 1 ? cd : cv, size: rand(0.06, 0.14) * s, life: rand(0.4, 0.9), gravity: -5 * s, drag: 2.2, twinkle: 0.4 });
      }
      this.particles.play('burst', stop, { colors: [white, lilac, death], count: 24, speed: 3.2 * s, life: 0.45, size: 0.12 * s }, { strength: 0.8 });
    });
    // the ward's flash on impact, on the near side of the circle
    this.at(tHit, () => {
      const f = this.sprite('glow', lilac, { additive: true, size: 3.2 * s, order: 18, depthTest: false });
      f.position.copy(stop);
      this.task(0, 0.45, (p) => { f.material.opacity = 0.9 * Math.pow(1 - p, 2); f.scale.setScalar((2.4 + 2.4 * p) * s); }, () => this.remove(f));
    });

    // --- beat 3: the coronation. A crown of light comes down out of the sky and settles over the die
    const tDescend = 1.3, descend = 1.15, tCrown = tDescend + descend;
    const crown = this._claraCrown(plat);
    const CR = 1.18 * R;
    crown.scale.setScalar(CR); setGroupOpacity(crown, 0);
    this.scene.add(crown);
    const top = pos.y + 9 * s, rest = pos.y + 0.55 * R;
    const Y = new THREE.Vector3(0, 1, 0), spinQ = new THREE.Quaternion();
    this.task(tDescend, total - tDescend, (p) => {
      const t = tDescend + p * (total - tDescend);
      const d = ease.out(clamp01((t - tDescend) / descend));
      const settle = t > tCrown ? Math.exp(-(t - tCrown) * 5) * Math.sin((t - tCrown) * 22) * 0.06 * R : 0;
      const lift = t > total - 0.9 ? ease.in(clamp01((t - (total - 0.9)) / 0.9)) * 1.8 * s : 0;
      crown.position.set(pos.x, top + (rest - top) * d + settle + lift, pos.z);
      // tipped a little toward the bottom of the screen, so its points read in profile from the table camera
      crown.quaternion.setFromAxisAngle(right, 0.42).multiply(spinQ.setFromAxisAngle(Y, 0.6 + t * 0.35));
      const sc = CR * (1 + 0.5 * (1 - d));
      crown.scale.setScalar(sc);
      const a = clamp01((t - tDescend) / 0.4) * (t > total - 0.9 ? 1 - clamp01((t - (total - 0.9)) / 0.9) : 1);
      setGroupOpacity(crown, a * (t > tCrown && t < tCrown + 0.4 ? 1.35 : 1));
    }, () => this._disposeGroup(crown));
    this.at(tCrown, () => {
      this.shake(0.4 * k * s, 0.4);
      wardHook(this.die, 'wardFlare', 1.15);
      this.particles.play('nova', pos, { colors: [white, lilac, plat], count: Math.round(110 * k), speed: 2.8 * s, size: 0.13 * s, life: 1.4 });
      this.shockwave(pos, new THREE.Color(lilac), { from: 1.0 * R, to: 6.0 * R, dur: 0.55, width: 0.035 });
    });
    // motes of light rising off the crown as it lifts away
    this.task(tCrown + 0.2, total - tCrown - 0.2, () => {
      const cw = new THREE.Color(Math.random() < 0.5 ? plat : lilac);
      for (let i = 0; i < 2; i++) {
        const a = rand(0, Math.PI * 2);
        this.particles.glow.spawn({ x: pos.x + Math.cos(a) * CR, y: crown.position.y + rand(0, 0.8) * s, z: pos.z + Math.sin(a) * CR, vx: 0, vy: rand(0.6, 1.4) * s, vz: 0, color: cw, size: rand(0.05, 0.1) * s, life: rand(0.6, 1.1), gravity: 0, drag: 0.5, twinkle: 0.8 });
      }
    });
  },

  /**
   * CLARA (nat 1): the crown slips. A small crown of light comes down for her… lands crooked on the die, teeters,
   * slides off the side and falls flat on the table with a little puff of dust. The ward sulks.
   */
  _claraCrownSlip(pos, c) {
    const { rand, ease, clamp01, screenUp, setGroupOpacity } = fxKit;
    const [dull, deep] = c.colors?.length >= 2 ? c.colors : ['#9a8cb8', '#5c4f78'];
    const up = screenUp(this.camera), right = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0)).normalize().negate();
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale, s = R / 1.2;
    const crown = this._claraCrown(c.crownColor || '#d9d2ea');
    const CR = 0.62 * R;
    crown.scale.setScalar(CR); setGroupOpacity(crown, 0);
    this.scene.add(crown);
    const life = 2.7, tLand = 0.75, tSlide = 1.25, tFall = 1.6;
    const top = pos.y + 5 * s, perch = pos.y + 0.78 * R;
    const side = right.clone().multiplyScalar(0.7).addScaledVector(up, -0.7).normalize();   // it slides off toward the bottom right
    const floorAt = pos.clone().addScaledVector(side, 1.75 * R).setY(0.04 * s);
    const tiltAxis = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), side).normalize();
    const q = new THREE.Quaternion();
    this.task(0, life, (p) => {
      const t = p * life;
      let x = pos.x, z = pos.z, y, tilt = 0;
      if (t < tLand) y = top + (perch - top) * ease.in(t / tLand);
      else if (t < tSlide) {
        // lands crooked and teeters
        const u = (t - tLand) / (tSlide - tLand);
        y = perch; tilt = 0.32 + 0.12 * Math.sin(u * 14) * (1 - u);
      } else if (t < tFall) {
        // slides off the side
        const u = ease.in((t - tSlide) / (tFall - tSlide));
        const at = pos.clone().addScaledVector(side, u * 1.4 * R);
        x = at.x; z = at.z; y = perch - u * u * 0.4 * R; tilt = 0.32 + u * 0.7;
      } else {
        // drops and lies flat, ringing once like a dropped coin
        const u = clamp01((t - tFall) / 0.3);
        const at = pos.clone().addScaledVector(side, 1.4 * R).lerp(floorAt, ease.in(u));
        x = at.x; z = at.z; y = (perch - 0.4 * R) * (1 - ease.in(u)) + floorAt.y * ease.in(u);
        const wob = u >= 1 ? Math.exp(-(t - tFall - 0.3) * 4) * Math.sin((t - tFall - 0.3) * 26) * 0.12 : 0;
        tilt = 1.02 + (Math.PI / 2 - 1.02) * ease.in(u) + wob;
      }
      crown.position.set(x, y, z);
      crown.quaternion.setFromAxisAngle(tiltAxis, tilt).multiply(q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.4));
      const a = clamp01(t / 0.3) * (t > life - 0.6 ? 1 - (t - (life - 0.6)) / 0.6 : 1);
      setGroupOpacity(crown, a * (t > tFall + 0.3 ? 0.7 : 1));
    }, () => this._disposeGroup(crown));
    this.at(tLand, () => { this.shake(0.04 * s, 0.12); });
    this.at(tFall + 0.3, () => {
      wardHook(this.die, 'wardOut');
      this.shake(0.06 * s, 0.18);
      this.particles.play('fizzle', floorAt, { colors: [dull, deep], sparkColors: [deep], size: 0.5 * s, count: 8, life: 1.3 });
      for (let i = 0; i < 8; i++) {
        const a = rand(0, Math.PI * 2), sp = rand(0.3, 0.9) * s;
        this.particles.glow.spawn({ x: floorAt.x, y: 0.1 * s, z: floorAt.z, vx: Math.cos(a) * sp, vy: rand(0.2, 0.6) * s, vz: Math.sin(a) * sp, color: new THREE.Color('#cdbff0'), size: rand(0.04, 0.08) * s, life: rand(0.4, 0.8), gravity: -2 * s, drag: 2.5, twinkle: 0.5 });
      }
    });
  },

  /**
   * CLARA (nat 1): the ward fizzles. A ward circle starts to draw itself round the die, humming up like the crit…
   * one ring slips out of true, wobbles, and the whole circle gutters out into a thin ring of smoke.
   */
  _claraWardFizzle(pos, c) {
    const { rand, ease, clamp01 } = fxKit;
    const [dull, deep] = c.colors?.length >= 2 ? c.colors : ['#9a8cb8', '#5c4f78'];
    const frame = this._dieFrame(pos), R = frame.poly.R * frame.scale, s = R / 1.2;
    const a = this._claraFloorWard(pos, 2.6 * R, '#d9c6ff', 5, 24);
    const b = this._claraFloorWard(pos, 1.8 * R, '#9b6bff', 9, 16);
    const life = 2.8, tSlip = 1.05, tOut = 1.75;
    this.at(0.2, () => wardHook(this.die, 'wardFlare', 0.35));
    this.task(0, life, (p, dt) => {
      const t = p * life;
      const build = ease.out(clamp01(t / 0.9));
      const slip = clamp01((t - tSlip) / 0.6);
      const gone = clamp01((t - tOut) / 0.25);
      a.rotation.y += dt * (0.6 + 1.2 * build) * (1 - slip * 0.7);
      // the inner ring slips: drifts off centre, tips, wobbles
      b.rotation.y -= dt * (0.9 + 1.6 * build) * (1 - slip);
      b.position.set(pos.x + (0.45 * slip + Math.sin(t * 7) * 0.12 * slip) * R, 0.03 + 0.3 * R * slip * (1 - gone), pos.z + 0.35 * R * slip);
      b.rotation.x = 0.6 * slip * (0.6 + 0.4 * Math.sin(t * 9));
      const flick = slip > 0 ? 0.55 + 0.45 * Math.sin(t * 60) * Math.sin(t * 23) : 1;
      a.material.opacity = 0.7 * build * flick * (1 - gone);
      b.material.opacity = 0.6 * build * flick * (1 - gone);
      a.scale.setScalar(2.6 * R * (0.4 + 0.6 * build));
      b.scale.setScalar(1.8 * R * (0.4 + 0.6 * build));
    }, () => { this.remove(a); this.remove(b); });
    this.at(tOut, () => {
      wardHook(this.die, 'wardOut');
      this.shake(0.05 * s, 0.15);
      // a thin ring of smoke where the circle was
      for (let i = 0; i < 26; i++) {
        const ang = (i / 26) * Math.PI * 2 + rand(-0.1, 0.1), r = 2.4 * R;
        this.particles.smoke.spawn({ x: pos.x + Math.cos(ang) * r, y: 0.15 * s, z: pos.z + Math.sin(ang) * r, vx: Math.cos(ang) * 0.25 * s, vy: rand(0.25, 0.55) * s, vz: Math.sin(ang) * 0.25 * s, color: new THREE.Color(Math.random() < 0.5 ? dull : deep), size: rand(0.5, 0.8) * s, life: rand(1.2, 1.8), gravity: 0, drag: 1.2, twinkle: 0 });
      }
    });
  },
};
