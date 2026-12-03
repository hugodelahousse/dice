// =====================================================================================================
// AJA: crit / fumble set pieces. Methods here are mixed into SetPieces (fx3d.js): a theme's
// `effects.crit.preset: "foo"` calls `_foo(pos, c)`, with `this` the SetPieces instance (this.task, this.at, this.shake,
// this._dim, this.shockwave, this._floorDisc, this.particles, this.sprite, this.remove, this._dieFrame…).
// Shared helpers come from fx3d.js as `fxKit`. fx3d.js imports this file and we import it back (a cycle): only touch
// fxKit inside the methods, never at the top level.
// =====================================================================================================
// eslint-disable-next-line no-unused-vars
import { fxKit } from './fx3d.js';

export const fxAja = {
  _ajaAscendant(pos, c) {
    // The shared monk flurry is followed by a lingering crown of cloud and gold.
    this._flurry(pos, { ...c, fistColor: '#d5b66e', count: 10 });
    this.at(1.3, () => {
      this.particles.play('fizzle', pos, { colors: ['#eee7dd', '#a28ab9'], count: 24, size: 0.65, life: 1.7, speed: 1.4 });
      this.particles.play('motes', pos, { colors: ['#e6c27a', '#7948b8'], count: 45, size: 0.08, life: 1.8, speed: 2.1 });
    });
  },
  _ajaBrokenStaff(pos, c) {
    const { THREE, setGroupOpacity } = fxKit;
    const staff = new THREE.Group(), halves = [];
    // Two lengths with splintered ends: hover, snap apart, settle into mist.
    for (const side of [-1, 1]) {
      const half = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({ color: '#79614e', roughness: 0.6, transparent: true });
      const gold = new THREE.MeshStandardMaterial({ color: '#b89652', metalness: 0.7, roughness: 0.3, transparent: true });
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.45, 10), wood);
      rod.rotation.z = Math.PI / 2; rod.position.x = side * 0.76; half.add(rod);
      for (const x of [0.35, 1.2]) {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.076, 0.075, 10), gold);
        band.rotation.z = Math.PI / 2; band.position.x = side * x; half.add(band);
      }
      for (let i = 0; i < 3; i++) {
        const splinter = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.22 + i * 0.04, 4), wood);
        splinter.rotation.z = side * Math.PI / 2;
        splinter.position.set(side * 0.025, (i - 1) * 0.035, 0); half.add(splinter);
      }
      halves.push({ half, side }); staff.add(half);
    }
    staff.position.copy(pos); staff.position.y += 1.1;
    staff.rotation.y = 0.6; this.scene.add(staff);
    this.task(0, 2.8, (p) => {
      const snap = Math.max(0, Math.min(1, (p - 0.25) * 5));
      for (const { half, side } of halves) {
        half.position.x = side * snap * 0.6;
        half.position.y = -snap * snap * 0.7;
        half.rotation.z = side * snap * 0.35;
      }
      setGroupOpacity(staff, Math.min(1, p * 8) * Math.min(1, (1 - p) * 4));
    }, () => this._disposeGroup(staff));
    this.at(0.72, () => {
      this.shake(0.08, 0.12);
      this.particles.play('fizzle', pos, { colors: c.colors, count: 22, size: 0.5, life: 1.6, speed: 0.8 });
    });
  }
};
