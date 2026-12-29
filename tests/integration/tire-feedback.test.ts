import type { TestContext } from 'vitest';
import { fresh } from '../../modules/simulation/sim.ts';
import { batchGeometry } from '../fixtures/graphics.ts';
import type { Vehicle } from '../../modules/simulation/sim.ts';
import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { makeEffects } from '../../apps/game/render/effects.ts';
import { sound } from '../../apps/game/audio.ts';
import { cars, drive, vehicle } from '../../modules/simulation/sim.ts';
import { tireFeedback } from '../../apps/game/tireFeedback.ts';

const flat = () => 0;
const moving = () => ({ ...vehicle(), speed: 25, gear: 3 });

// Inspect the real instanced particle buffer without a GPU or browser.
function particles() {
  const scene = new Scene();
  const fx = makeEffects(scene);
  const batch = batchGeometry(scene);
  const frame = (car: Vehicle, tires: ReturnType<typeof tireFeedback>, dt = 0.1) => {
    fx.update(dt, car, tires, flat);
    let smoke = 0,
      spray = 0;
    for (let i = 0; i < batch.instanceCount; i++) {
      const type = batch.attributes.params!.getZ(i);
      if (type === 0) smoke++;
      if (type === 3) spray++;
    }
    return { smoke, spray };
  };
  frame.attributes = batch.attributes;
  return frame;
}

test('the opening hardware pass prepares an empty batch once without emitting particles', () => {
  for (const prime of [true, false]) {
    const scene = new Scene();
    const fx = makeEffects(scene, prime);
    const car = vehicle();
    const batch = batchGeometry(scene);
    fx.update(0.1, car, tireFeedback(car), flat);
    assert.equal(batch.instanceCount, 0);
    assert.equal(fx.particles.visible, prime);
    fx.update(0.1, car, tireFeedback(car), flat);
    assert.equal(fx.particles.visible, false);
    const wet = { ...moving(), wet: 1 };
    fx.update(0.1, wet, tireFeedback(wet), flat);
    assert.ok(fx.particles.visible && batch.instanceCount > 0);
  }
});

test('steering under braking produces no smoke while tires grip', () => {
  const car = { ...moving(), braking: true, steer: 0.8 };
  const frame = particles();
  assert.deepEqual(frame(car, tireFeedback(car)), { smoke: 0, spray: 0 });
});

test('a wet slide produces spray instead of dry smoke', () => {
  const car = { ...moving(), handbrake: true, slip: 1, wet: 1 };
  const frame = particles();
  const { smoke, spray } = frame(car, tireFeedback(car));
  assert.equal(smoke, 0);
  assert(spray > 0);
});

test('tire smoke and skid marks follow actual slip after handbrake release', () => {
  const car = moving();
  const brake = new Set(['Space']);
  const coast = new Set<string>();
  for (let i = 0; i < 20; i++) drive(car, brake, 1 / 90, cars[0]!);
  drive(car, coast, 1 / 90, cars[0]!);
  const release = tireFeedback(car);
  assert(!car.handbrake && !car.braking && car.slip > 0.5);
  assert(release.tracks && release.smoke > 0);
  const frame = particles();
  const first = frame(car, release, 1 / 120);
  assert.equal(first.smoke, 2);
  for (let i = 0; i < 9; i++) drive(car, coast, 1 / 90, cars[0]!);
  assert(tireFeedback(car).smoke > 0 && tireFeedback(car).smoke < release.smoke);
  for (let i = 0; i < 60; i++) drive(car, coast, 1 / 90, cars[0]!);
  const grip = tireFeedback(car);
  assert(car.speed > 10 && !grip.tracks && !grip.smoke);
  for (let i = 0; i < 10; i++) frame(car, grip);
  assert.deepEqual(frame(car, grip), { smoke: 0, spray: 0 });
});

test('weather transitions blend smoke into spray and normal wet driving makes lighter mist', () => {
  const car = { ...moving(), slip: 0.75 };
  const [dry, mix, damp, rain] = [0, 0.4, 0.68, 1].map((wet) => tireFeedback(car, wet));
  assert(dry!.smoke > mix!.smoke && mix!.smoke > 0 && dry!.spray === 0);
  assert(mix!.spray > 0 && mix!.spray < damp!.spray);
  for (const wet of [damp, rain]) {
    assert(!wet!.smoke && !wet!.tracks && wet!.spray > 0 && wet!.spray <= 1);
  }
  const rolling = tireFeedback(moving(), 1);
  assert(rolling.spray > 0 && rolling.spray < rain!.spray && !rolling.smoke);
});

test('forward and reverse tire particles have stable counts across frame rates and bounded catch-up', () => {
  for (const sample of [
    { speed: 25, wet: 0.37, slip: 0.7 },
    { speed: -17, wet: 0.37, slip: 0.7 },
    // 40 pairs/s at 22 m/s places the last pair exactly on the frame boundary.
    { speed: 22, wet: 0, slip: 1 },
  ]) {
    const car = { ...moving(), ...sample };
    const tires = tireFeedback(car);
    function run(fps: number) {
      const frame = particles();
      let result;
      // 200 ms is shorter than the minimum lifetime of either particle.
      for (let i = 0; i < fps / 5; i++) result = frame(car, tires, 1 / fps);
      return result;
    }
    const base = run(30);
    assert(base!.smoke > 0 && base!.spray > 0 === sample.wet > 0);
    for (const fps of [10, 60, 120]) assert.deepEqual(run(fps), base);
    assert.deepEqual(particles()(car, tires, 5), particles()(car, tires, 0.1));
  }
});

test('the first spray particle follows the same path over equal time at different render rates', () => {
  function trajectory(fps: number) {
    const car = { ...moving(), wet: 1, slip: 1 };
    const tires = tireFeedback(car);
    const frame = particles();
    const elapsed = 0.2;
    for (let i = 0; i < fps * elapsed; i++) {
      car.z -= car.speed / fps;
      frame(car, tires, 1 / fps);
    }
    // Remove the randomized launch velocity to compare gravity and spawn position.
    const { centerPos, drift } = frame.attributes;
    return [centerPos!.getY(0) - elapsed * drift!.getY(0), centerPos!.getZ(0) - elapsed * drift!.getZ(0)];
  }
  const slow = trajectory(10);
  const fast = trajectory(120);
  for (let i = 0; i < 2; i++) assert(Math.abs(slow[i]! - fast[i]!) < 1e-5);
});

test('walking, pausing, stopping and driving on sand clear previous smoke and spray', () => {
  const car = { ...moving(), slip: 1 };
  const frame = particles();
  for (const wet of [0, 1]) {
    for (const tires of [
      tireFeedback(car, wet, false),
      tireFeedback({ ...car, speed: 0 }, wet),
      tireFeedback({ ...car, x: 20 }, wet),
    ]) {
      assert(!tires.tracks && !tires.smoke && !tires.spray);
      assert.deepEqual(frame(car, tires), { smoke: 0, spray: 0 });
    }
    assert.deepEqual(frame(car, tireFeedback(car, wet), 0), { smoke: 0, spray: 0 });
  }
});

// Keep Web Audio's actual node routing, recording only the final gain targets.
function audioLevels(t: TestContext) {
  const filters: { frequency: { value: number }; out?: undefined | { gain: { value: number } } }[] = [];
  const param = () => ({
    value: 0,
    setTargetAtTime(v: number) {
      this.value = v;
    },
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });
  const node = () => ({
    out: undefined as { gain: { value: number } } | undefined,
    connect(out: { gain: { value: number } }) {
      this.out = out;
    },
    start() {},
    setPeriodicWave() {},
  });
  class AudioContext {
    currentTime = 1;
    state = 'running';
    sampleRate = 100;
    async resume() {}
    createGain() {
      return { ...node(), gain: param() };
    }
    createOscillator() {
      return { ...node(), frequency: param() };
    }
    createBiquadFilter() {
      const filter = { ...node(), frequency: param(), Q: param() };
      filters.push(filter);
      return filter;
    }
    createPeriodicWave() {}
    createBuffer() {
      return { getChannelData: () => new Float32Array(1), duration: 2 };
    }
    createBufferSource() {
      return node();
    }
  }
  vi.stubGlobal('window', { AudioContext });
  t.onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const audio = sound({ ...fresh(), audio: true });
  audio.start();
  const gainAt = (hz: number) => filters.find((f) => f.frequency.value === hz)!.out!.gain;
  const squeal = gainAt(1160);
  const tread = gainAt(790);
  return (car: Vehicle, tires?: ReturnType<typeof tireFeedback>, walking = false, paused = false) => {
    audio.update(car, walking, Infinity, paused, tires);
    return { squeal: squeal.value, tread: tread.value };
  };
}

test('audio uses the same dry and wet weights, switches to water noise and stops on foot or pause', (t) => {
  const levels = audioLevels(t);
  const car = { ...moving(), slip: 0.8 };
  const dry = levels(car, tireFeedback(car));
  const mix = levels(car, tireFeedback(car, 0.4));
  const wet = levels(car, tireFeedback(car, 1));
  assert(dry.squeal > mix.squeal && mix.squeal > 0);
  assert.equal(wet.squeal, 0);
  assert(wet.tread > mix.tread && mix.tread > dry.tread);
  assert.equal(levels(moving(), tireFeedback(moving())).squeal, 0);
  const quiet = { squeal: 0, tread: 0 };
  assert.deepEqual(levels(car, tireFeedback(car), true), quiet);
  assert(levels(car).squeal > 0);
  assert.deepEqual(levels(car, undefined!, false, true), quiet);
});
