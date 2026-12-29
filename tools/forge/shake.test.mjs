import { expect, test } from 'bun:test';
import { ShakeDetector, trayStroke } from '../../docs/js/shake.js';

function replay(signal, { gravity = false, interval = 16, follow = false } = {}) {
  const detector = new ShakeDetector();
  const hits = [];
  for (let t = 0; t < 3200; t += interval) {
    const [x, y = 0, z = 0, ready = true] = signal(t);
    const motion = gravity ? { accelerationIncludingGravity: { x, y, z: z + 9.81 } } : { acceleration: { x, y, z } };
    const stroke = detector.sample({ ...motion, timeStamp: t }, ready);
    if (stroke && (follow || stroke.start)) hits.push(stroke);
  }
  return hits;
}

const shake = t => 24*Math.sin(2*Math.PI*t/250);

test('one roll for sustained shaking in different orientations and sampling rates', () => {
  for (const interval of [8, 16, 33, 50, 80]) {
    for (const gravity of [false, true]) {
      expect(replay(t => [0, shake(t)*.8, shake(t)*.6], { interval, gravity })).toHaveLength(1);
    }
  }
});

test('ordinary motion, one jolt, isolated taps and slow or short reversals do not roll', () => {
  expect(replay(t => [3*Math.sin(t/120), 6*Math.cos(t/80)])).toEqual([]);
  expect(replay(t => [9.81*Math.sin(t/220), 0, 9.81*Math.cos(t/220)-9.81], { gravity: true })).toEqual([]);
  expect(replay(t => [t === 160 ? 45 : t === 192 ? -44 : 0])).toEqual([]);
  expect(replay(t => [t%128 ? 0 : t%256 ? 32 : -32])).toEqual([]);
  expect(replay(t => [25*Math.sin(t/135)])).toEqual([]);
  expect(replay(t => [t < 280 ? shake(t) : 0])).toEqual([]);
});

test('quiet rearms a second shake and motion during a roll cannot queue another', () => {
  expect(replay(t => [t < 900 || t > 2000 ? shake(t) : 0])).toHaveLength(2);
  expect(replay(t => [shake(t), 0, 0, t > 900])).toEqual([]);
});

test('reversals keep moving the same roll and use the previous stroke’s peak', () => {
  const strokes = replay(t => [shake(t)], { follow: true });
  expect(strokes.length).toBeGreaterThan(10);
  expect(strokes.filter(s => s.start)).toHaveLength(1);
  for (const [i, s] of strokes.entries()) {
    expect(s.x).toBe(i % 2 ? 1 : -1);
    expect(s.strength).toBeGreaterThan(.3);
    expect(s.strength).toBeLessThan(.4);
  }
  expect(replay(t => [shake(t)*3])[0].strength).toBe(1);
  expect(replay(t => [shake(t)*.7])[0].strength).toBeLessThan(.15);
});

test('rotation maps device axes to the screen, with depth reserved for bounce', () => {
  const [s] = replay(t => [shake(t)]);
  expect(trayStroke(s, 0).right).toBeCloseTo(1);
  expect(trayStroke(s, 90).up).toBeCloseTo(1);
  expect(trayStroke(s, 180).right).toBeCloseTo(-1);
  expect(trayStroke(s, 270).up).toBeCloseTo(-1);
  const [vertical] = replay(t => [0, 0, shake(t)]);
  expect(trayStroke(vertical, 90).lift).toBe(1);
});

test('a confirmed shake can change axis mid-roll without a second launch', () => {
  const strokes = replay(t => t < 520 ? [shake(t)] : [0, shake(t)], { follow: true });
  expect(strokes.filter(s => s.start)).toHaveLength(1);
  expect(Math.abs(strokes[0].x)).toBe(1);
  expect(Math.abs(strokes.at(-1).y)).toBe(1);
});
