// A minimal pack written the way real Dice So Nice packs are, used to test Dice Forge's compatibility layer.
import { Box3, Mesh, MeshBasicMaterial, TorusGeometry, Vector3, AdditiveBlending } from 'three';
import { DiceSystem, DiceSFX } from '../../dice-so-nice/api.js';

class PlayTestHalo extends DiceSFX {
  static id = 'PlayTestHalo';
  static specialEffectName = 'Test Halo';
  static async init() { return true; }
  async play() {
    // same positioning approach as Dice So Nice's built-in effects (meters, die root group)
    const parent = this.dicemesh.parent;
    const size = new Vector3();
    new Box3().setFromObject(parent).getSize(size);
    this.ring = new Mesh(new TorusGeometry(size.x * 0.9, size.x * 0.08, 16, 64),
      new MeshBasicMaterial({ color: 0x66ffcc, transparent: true, blending: AdditiveBlending }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.set(parent.position.x, parent.position.y + size.y / 2, parent.position.z);
    this.box.scene.add(this.ring);
    this.t0 = performance.now();
    this.renderReady = true;
  }
  render() {
    if (!this.renderReady) return;
    const t = (performance.now() - this.t0) / 1500;
    if (t >= 1) return this.destroy();
    this.ring.position.y += 0.0004;
    this.ring.scale.setScalar(1 + t * 2);
    this.ring.material.opacity = 1 - t;
  }
  destroy() {
    this.box.scene.remove(this.ring);
    this.destroyed = true;
  }
}

Hooks.once('diceSoNiceReady', (dice3d) => {
  const system = new DiceSystem('dsn-test', 'DSN Test Dice', 'default', 'Tests');
  system.registerProcessMaterialCallback((diceType, material) => {
    material.userData.testProcessed = true;
    if (material.emissive) material.emissive.setHex(0x102010);
  });
  dice3d.addSystem(system, 'default');
  dice3d.addTexture('dsn-test-tex', { name: 'Test texture', composite: 'multiply', source: 'modules/dsn-test-pack/img/tex.png' });
  dice3d.addColorset({ name: 'dsn-test', description: 'DSN Test', category: 'Tests', foreground: '#f2fff8', background: '#1f6b57',
    outline: '#06261d', edge: 'none', texture: 'dsn-test-tex', material: 'glass', font: 'Georgia' });
  const d20 = Array.from({ length: 20 }, (_, i) => String(i + 1));
  d20[19] = 'modules/dsn-test-pack/img/star.png';
  dice3d.addDicePreset({ type: 'd20', labels: d20, system: 'dsn-test', colorset: 'dsn-test' });
  dice3d.addDicePreset({ type: 'd6', labels: ['I', 'II', 'III', 'IV', 'V', 'VI'], system: 'dsn-test', colorset: 'dsn-test' });
  dice3d.addSFXMode(PlayTestHalo);
  dice3d.addSFXDefaults([{ diceType: 'd20', onResult: ['20'], specialEffect: 'PlayTestHalo' }]);
});
