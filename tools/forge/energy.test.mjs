import { expect, test } from 'bun:test';
import { BoxGeometry, Mesh, Vector3 } from '../../docs/vendor/three.module.js';
import { DiceSystem } from '../../docs/js/dsn/api.js';
import { bindEnergy, energyProfile } from '../../docs/js/energy.js';

function fixture() {
  const system = new DiceSystem('test', 'Test');
  const dice = new Mesh(new BoxGeometry());
  dice.die = { rolling: false, appearance: { systemSettings: {} } };
  const profile = energyProfile({
    role: 'fire', foreground: '#ff7733',
    effects: { crit: { dice: ['d6'] }, fumble: { dice: ['d6'] } },
  });
  bindEnergy(system, DiceSystem.DICE_EVENT_TYPE, profile);
  const fire = (name, extra) => system.fire(name, { dice, type: 'd6', role: 'fire', ...extra });
  return { dice, fire, frame: delta => fire('frame', { delta }), skin: () => dice.getObjectByName('forge-energy') };
}

test('retention respects role, visible result and die type', () => {
  const { fire, skin, frame } = fixture();
  for (const event of [{ result: 6, role: 'basic' }, { result: null }, { result: 20, type: 'd20' }, { result: 4 }]) {
    fire('result', event);
    expect(skin()).toBeUndefined();
  }
  fire('result', { result: 1 });
  frame(.1);
  expect(skin().material.uniforms.charge.value).toBeLessThan(0);
  frame(2.91);
  expect(skin()).toBeUndefined();
});

test('a tap follows the face and leaves the critical timer alone', () => {
  const { dice, fire, frame, skin } = fixture();
  dice.position.set(2, 3, 4);
  fire('result', { result: 6 });
  frame(5);
  const layer = skin();
  fire('click', { position: new Vector3(2, 3, 4.5) });
  expect(skin()).toBe(layer);
  expect(layer.material.uniforms.origin.value.toArray()).toEqual([0, 0, 1]);
  frame(2);
  expect(skin()).toBeUndefined();
});

test('rolling and changing settings release the layer without disposing the die', () => {
  const { dice, fire, frame, skin } = fixture();
  let disposed = 0;
  dice.geometry.addEventListener('dispose', () => { throw Error('shared geometry disposed'); });
  fire('click');
  skin().material.addEventListener('dispose', () => disposed++);
  dice.die.rolling = true;
  frame(.01);
  fire('click');
  expect(skin()).toBeUndefined();
  expect(disposed).toBe(1);
  dice.die.rolling = false;
  fire('result', { result: 6 });
  dice.die.appearance.systemSettings.forge_energy = 0;
  frame(.01);
  expect(skin()).toBeUndefined();
});
