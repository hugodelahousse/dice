import { RollFX } from './roll-fx.js';
import { intensity } from './intensity.js';

// One short accent per distinct hit, even when a bouncing edge produces
// several contacts in a single step. Both hosts report strength in [0, 1].
const lastHit = new WeakMap();
export function startRollFX(box, mesh, cfg, kind, hit, level = intensity(mesh, kind)) {
  if (!cfg || !level) return null;
  if (kind === 'collision') {
    const now = performance.now();
    if (!hit || hit.strength < 0.4 || now - lastHit.get(mesh) < 225) return null;
    lastHit.set(mesh, now);
    cfg = { ...cfg, strength: hit.strength, position: hit.position?.clone() };
  }
  return new RollFX(box, mesh, cfg, kind, level);
}

export function rollMode(DiceSFX, id, group, kind, configs) {
  return class extends DiceSFX {
    static id = id;
    static group = group;
    static specialEffectName = group + (kind === 'trail' ? ' · Trails' : ' · Impacts');
    static moments = [kind === 'trail' ? 'throw' : 'collide'];
    static async init() { return true; }
    async play() {
      const cfg = configs.get(this.dicemesh.die.appearance.system);
      this.fx = startRollFX(this.box, this.dicemesh, cfg, kind, this.hit);
      if (!this.fx) return false;
      this.last = performance.now();
      this.renderReady = true;
    }
    render() {
      if (!this.fx) return;
      const now = performance.now();
      const dt = Math.min((now - this.last) / 1000, 1 / 15);
      this.last = now;
      const die = this.dicemesh.die;
      if (!die?.onBoard || this.fx.update(dt, die.rolling)) this.destroy();
    }
    destroy() {
      this.fx?.dispose();
      this.fx = null;
      this.destroyed = true;
    }
  };
}
