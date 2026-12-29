import { batchGeometry } from '../fixtures/graphics.ts';
type Feedback = { weakMagnitude: number; strongMagnitude: number; duration: number };
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { vehicle, resolve } from '../../modules/simulation/sim.ts';
import { makeEffects } from '../../apps/game/render/effects.ts';
import * as pad from '../../apps/game/input/pad.ts';

test('sparks come from the contact side when sliding and from the rear when reversing into a wall', () => {
  for (const side of [-1, 0, 1]) {
    const scene = new Scene();
    const fx = makeEffects(scene);
    const p = { ...vehicle(), speed: side ? 25 : -9, slide: -side * 0.35 };
    const obstacle = side
      ? { x: p.x + side * 1.9, z: p.z, w: 2, d: 12 }
      : { x: p.x, z: p.z + 3.1, w: 12, d: 2 };
    const hit = resolve(p, [obstacle]);
    assert.ok(hit > 4);
    fx.impact(p, hit);
    fx.update(0, p, { smoke: 0, spray: 0, water: 0, roll: 0, tracks: false }, () => 0);
    const batch = batchGeometry(scene);
    assert.ok(batch.instanceCount > 0);
    const pos = batch.attributes.centerPos;
    for (let i = 0; i < batch.instanceCount; i++) {
      if (side) {
        assert.ok((pos!.getX(i) - p.x) * side > 0.75);
        assert.ok(Math.abs(pos!.getZ(i) - p.z) < 1);
      } else assert.ok(pos!.getZ(i) - p.z > 1.8);
    }
  }
});

test('rumble scales with impact and driving continues if feedback fails or is unavailable', async () => {
  const calls: (Feedback & { type: string })[] = [];
  const actuator = { playEffect: (type: string, options: Feedback) => calls.push({ type, ...options }) };
  for (const strength of [0.2, 1]) pad.rumble(actuator, strength);
  const [light, hard] = calls;
  assert.equal(light!.type, 'dual-rumble');
  assert.ok(light!.duration < hard!.duration && hard!.duration <= 200);
  assert.ok(light!.strongMagnitude < hard!.strongMagnitude && hard!.strongMagnitude <= 1);
  assert.ok(light!.weakMagnitude < hard!.weakMagnitude && hard!.weakMagnitude <= 1);
  pad.rumble(undefined!, 1);
  pad.rumble({}, 1);
  pad.rumble(
    {
      playEffect() {
        throw new Error('disconnected');
      },
    },
    1,
  );
  pad.rumble({ playEffect: () => Promise.reject(new Error('unsupported')) }, 1);
  await new Promise((done) => setImmediate(done));
});
