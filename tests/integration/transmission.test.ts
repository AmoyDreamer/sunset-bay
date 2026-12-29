import { namedMesh, compile } from '../fixtures/graphics.ts';
import * as T from 'three';
import type { Vehicle, Car, Controls } from '../../modules/simulation/sim.ts';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { cars, drive, vehicle, dist } from '../../modules/simulation/sim.ts';
import { makeCar } from '../../apps/game/render/cars.ts';

const keys = new Set<string>();
const dt = 1 / 60;
const start = () => vehicle(-180, 0);
const moving = () => ({ ...start(), speed: 29, gear: 4 });
const near = (x: number, y: number, tolerance = 1e-6) => assert(Math.abs(x - y) < tolerance, x + ' ≠ ' + y);
function hold(p: Vehicle, pad: Controls | null, frames: number, wet = 0, car = cars[0]!) {
  for (let i = 0; i < frames; i++) drive(p, keys, dt, car, wet, pad);
  return p;
}

test('light throttle shifts up early with smooth clutch disengagement and reengagement', () => {
  function shift(gas: number, car: Car) {
    const p = start();
    for (let i = 0; i < 400 && p.gear < 2; i++) hold(p, { gas }, 1, 0, car);
    assert.equal(p.gear, 2);
    assert.equal(p.shiftDirection, 1);
    const { speed, rpm } = p;
    const values = [];
    for (let i = 0; i < 15; i++) {
      hold(p, { gas }, 1, 0, car);
      values.push(p.clutch);
      assert.equal(p.gear, 2);
    }
    assert(Math.min(...values) > 0.3 && Math.min(...values) < 0.5);
    assert.equal(p.clutch, 1);
    assert.equal(p.shiftDirection, 0);
    assert(p.rpm < rpm - 300);
    return speed;
  }
  for (const c of cars) assert(shift(1, c) > shift(0.3, c) + 1.6);
});

test('heavy throttle rev-matches downshifts and small changes avoid gear hunting', () => {
  for (const car of cars) {
    const p = { ...start(), speed: car.v * 0.273, gear: 3, throttle: 0.44 };
    hold(p, { gas: 0.2 }, 6, 0, car);
    const before = p.rpm;
    assert.equal(p.gear, 3);
    hold(p, { gas: 1 }, 4, 0, car);
    assert.equal(p.gear, 2);
    assert.equal(p.shiftDirection, -1);
    assert(p.clutch < 1 && p.rpm > before + 500);
    for (let i = 0; i < 10; i++) {
      hold(p, { gas: i % 2 ? 0.31 : 0.94 }, 1, 0, car);
      assert.equal(p.gear, 2);
    }
  }
});

test('light throttle creeps, higher input adds power and release at rest selects neutral', () => {
  for (const car of cars) {
    const run = (gas: number) => hold(start(), { gas }, 60, 0, car);
    const gentle = run(0.05),
      medium = run(0.09),
      high = run(0.13);
    assert.equal(gentle.gear, 1);
    assert(gentle.speed > 0.1 && gentle.speed < medium.speed && medium.speed < high.speed);
    assert(high.speed < 2);
    hold(gentle, {}, 30, 0, car);
    assert.equal(gentle.speed, 0);
    assert.equal(gentle.gear, 0);
  }
});

test('opposing pedals prevent a launch and coasting cannot reverse direction', () => {
  const p = start();
  drive(p, new Set(['KeyW', 'KeyS']), 1, cars[0]!);
  assert.equal(p.speed, 0);
  assert.equal(p.gear, 0);
  for (const direction of [1, -1]) {
    const q = { ...start(), throttle: 1, speed: direction * 0.28 };
    for (let i = 0; i < 18; i++) {
      hold(q, {}, 1);
      assert(direction * q.speed >= 0);
    }
    assert.equal(q.speed, 0);
    assert.equal(q.gear, 0);
  }
  const original = { ...p };
  drive(p, keys, Infinity, cars[0]!);
  assert.deepEqual(p, original);
  hold(p, { gas: 1 }, 2, NaN);
  assert.equal(p.wet, 0);
  assert(Number.isFinite(p.speed));
});

test('corners load the outside wheels, conserve total load and let the suspension settle', () => {
  const curves = cars.map((car) => {
    const right = hold(moving(), { steer: 0.8 }, 24, 0, car);
    const left = hold(moving(), { steer: -0.8 }, 24, 0, car);
    assert(right.leftLoad > 0.58 && right.roll > 0);
    near(right.leftLoad, left.rightLoad);
    near(right.leftLoad + right.rightLoad, 1);
    near(left.rollRate, -right.rollRate);
    const angle = right.roll;
    let rebound = false;
    for (let i = 0; i < 100; i++) {
      hold(right, {}, 1, 0, car);
      near(right.leftLoad + right.rightLoad, 1);
      if (right.roll < 0) rebound = true;
    }
    assert(rebound);
    assert(Math.abs(right.roll) < 0.0001 && Math.abs(right.rollRate) < 0.001);
    return angle;
  });
  assert(curves[1]! > curves[0]! * 1.15);
});

test('rear-wheel drive slips more on wet starts while all-wheel drive sends power forward', () => {
  const launch = (car: Car, wet: number) => hold(start(), { gas: 1 }, 65, wet, car);
  const dry = launch(cars[2]!, 0);
  const rain = launch(cars[2]!, 1);
  const awd = launch(cars[1]!, 1);
  assert(rain.rearSpin > dry.rearSpin + 0.2 && rain.rearSpin > awd.rearSpin + 0.2);
  assert(awd.frontUse > rain.frontUse + 0.15 && awd.rearUse < rain.rearUse);
  assert(rain.speed < dry.speed);
  hold(rain, {}, 42, 1, cars[2]);
  assert(rain.rearSpin < 0.002);
});

test('the handbrake locks progressively, countersteering restores grip and throttle sustains drift', () => {
  for (const wet of [0, 1]) {
    const p = moving(),
      pad = { gas: 1, handbrake: true, steer: 1 };
    hold(p, pad, 1, wet);
    assert(p.lock > 0.2 && p.lock < 0.8);
    hold(p, pad, 27, wet);
    assert(p.lock > 0.98 && p.drift > 0.5 && p.slide > 0.32);
    const recovery = hold({ ...p }, { gas: 1, steer: -1 }, 12, wet);
    const coast = hold({ ...p }, {}, 12, wet);
    const sustain = hold({ ...p }, { gas: 1, steer: 1 }, 12, wet);
    assert(recovery.lock < 0.06 && recovery.lock > 0);
    assert(Math.abs(recovery.slide) < Math.abs(coast.slide));
    assert(recovery.drift < coast.drift && coast.drift < sustain.drift);
    hold(recovery, {}, 120, wet);
    assert(recovery.drift < 0.001 && Math.abs(recovery.yawRate) < 0.001);
  }
});

test('wet shifts, handbraking and countersteering finish within 0.2 m across 30 to 144 Hz', () => {
  const run = (hz: number) => {
    const p = start();
    for (const [seconds, pad] of [
      [2, { gas: 1 }],
      [0.5, { gas: 1, steer: 1, handbrake: true }],
      [0.5, { steer: -0.35 }],
      [1, {}],
    ] as const) {
      for (let i = 0; i < seconds * hz; i++) drive(p, keys, 1 / hz, cars[0]!, 0.55, pad);
    }
    return p;
  };
  const reference = run(144);
  for (const hz of [30, 60, 90, 120]) {
    const result = run(hz);
    assert(dist(result, reference) < 0.2);
    near(result.speed, reference.speed, 0.1);
    near(result.yaw, reference.yaw, 0.005);
  }
});

// Use actual geometry and material callbacks. Canvas drawing is the only stub.
const ctx = new Proxy(
  { createRadialGradient: () => ({ addColorStop() {} }) },
  { get: (o, k) => Reflect.get(o, k) || (() => {}) },
);
Object.defineProperty(globalThis, 'document', {
  value: { createElement: () => ({ getContext: () => ctx }) },
  writable: true,
  configurable: true,
});
function uniform(mesh: ReturnType<typeof namedMesh>, name: string) {
  return compile(mesh.material).uniforms[name]!;
}
test('windows and paint track wetness independently and brake glow appears only under braking', () => {
  const a = makeCar(),
    b = makeCar();
  for (const name of ['glazing', 'bodywork']) {
    const x = namedMesh(a, name),
      y = namedMesh(b, name);
    assert(x.material.isMeshPhysicalMaterial);
    assert.notEqual(x.material, y.material);
    assert.equal(x.geometry, y.geometry);
    const aw = uniform(x, 'rainFilm'),
      bw = uniform(y, 'rainFilm');
    a.userData.update(dt, 14, 0.2, true, 1, false, { wet: 0.94, brakePressure: 0.95 });
    near(aw.value, 0.94);
    assert.equal(bw.value, 0);
  }
  const spill = namedMesh(a, 'brake reflection');
  assert(spill.visible);
  const rain = spill.material.opacity;
  a.userData.update(dt, 14, 0.2, true, 1.2, false, { wet: 0, brakePressure: 0.95 });
  assert(spill.material.opacity < rain);
  a.userData.update(dt, 14, 0.2, false, 1.4);
  assert(!spill.visible);
  assert(Number.isFinite(a.children[0]!.rotation.x));
});

test('tires share textures and handbraking reduces only rear wheel rotation and blur', () => {
  const car = makeCar(),
    front = namedMesh(car, 'front tire'),
    rear = namedMesh(car, 'rear tire');
  assert.equal(uniform(front, 'tread').value, uniform(rear, 'tread').value);
  const f = uniform(front, 'tireBlur'),
    r = uniform(rear, 'tireBlur');
  car.userData.update(dt, 21, 0, true, 1, false, { lock: 1 });
  assert(f.value > 0.95 && r.value < 0.01);
  assert(Math.abs(rear.parent!.rotation.x) < Math.abs(front.parent!.rotation.x) * 0.1);
  const a = front.parent!.rotation.x,
    b = rear.parent!.rotation.x;
  car.userData.update(dt, 21, 0, false, 1.1, false, { lock: 0, rearSpin: 0.8 });
  near(f.value, r.value);
  assert(Math.abs(rear.parent!.rotation.x - b) > Math.abs(front.parent!.rotation.x - a));
});

test('traffic wheels rotate independently, stop with the car and share indexed geometry and textures', () => {
  const a = makeCar('#ac3221', 'coupe', false),
    b = makeCar('#23357b', 'coupe', false);
  const x = namedMesh(a, 'trim'),
    y = namedMesh(b, 'trim');
  assert.equal(x.geometry, y.geometry);
  const mask = x.geometry.attributes.wheelFace!;
  assert.equal(mask.count, x.geometry.attributes.position!.count);
  assert(mask.array.some(Boolean) && mask.array.some((v: number) => !v));
  const phase = uniform(x, 'wheelPhase'),
    parked = uniform(y, 'wheelPhase');
  a.userData.update(dt, 9, 0, false, 1);
  b.userData.update(dt, 0, 0, false, 1);
  assert(phase.value.y < 0 && phase.value.z > 0);
  assert.deepEqual(parked.value.toArray(), [1, 0, 0]);
  const stopped = phase.value.clone();
  a.userData.update(dt, 0, 0, true, 1.1);
  near(phase.value.y, stopped.y);
  assert.equal(phase.value.z, 0);
});

test('body, wheel and glass indices are valid and vertex reuse keeps draws within budget', () => {
  for (const { type } of cars) {
    const car = makeCar('#ac271c', type);
    let vertices = 0,
      indices = 0,
      draws = 0;
    car.traverseVisible((m) => {
      if (!(m instanceof T.Mesh)) return;
      const g = m.geometry;
      assert(g.index);
      assert(g.index.array.every((i: number) => i < g.attributes.position!.count));
      vertices += g.attributes.position!.count;
      indices += g.index.count;
      draws++;
    });
    assert(vertices < 60000 && vertices < indices * 0.6);
    assert(draws <= 20);
  }
});

test('the first remote brake reuses the running light shader and keeps the other cars dim', () => {
  const first = makeCar('#ac3221', 'coupe', false);
  const second = makeCar('#23357b', 'coupe', false);
  function lamp(car: typeof first) {
    let found: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial> | undefined;
    car.traverse((object) => {
      if (
        object instanceof T.Mesh &&
        object.material instanceof T.MeshBasicMaterial &&
        object.material.vertexColors
      )
        found = object;
    });
    assert.ok(found);
    return found;
  }
  const rear = lamp(first);
  const idle = rear.material;
  first.userData.update(dt, 9, 0, true, 1);
  assert.notEqual(rear.material, idle);
  assert.equal(rear.material.customProgramCacheKey(), idle.customProgramCacheKey());
  const dim = compile(idle);
  const bright = compile(rear.material);
  assert.equal(bright.vertexShader, dim.vertexShader);
  assert.match(bright.vertexShader, /position\.z\s*>\s*2\.22/);
  assert.equal(bright.uniforms.rearGain!.value, 4.44);
  assert.equal(dim.uniforms.rearGain!.value, 1);
  assert.equal(lamp(second).material, idle);
  first.userData.update(dt, 9, 0, false, 1.1);
  assert.equal(rear.material, idle);
});

test('wet road highlights follow the actual lamp positions and brake intensity', () => {
  for (const model of cars) {
    const car = makeCar('#ef4331', model.type);
    const pair = [new T.Vector4(), new T.Vector4()] as const;
    const sample = (heading: number, braking: boolean) => {
      car.rotation.y = heading;
      car.position.set(2, 0, -19);
      car.userData.update(dt, 0, 0, braking, 1, false, { wet: 1, brakePressure: 0.75 });
      car.updateMatrixWorld();
      car.readTailLights(pair);
    };
    sample(0, false);
    const [left, right] = pair;
    assert.ok(left.x < 2 && right.x > 2 && left.y > 0.4 && left.y < 1);
    near(left.z, right.z);
    const depth = left.z + 19,
      intensity = left.w;
    assert.ok(depth > 2 && intensity > 0);
    sample(Math.PI / 2, true);
    near(left.x, 2 + depth);
    assert.ok(left.z > -19 && right.z < -19 && left.w > intensity && right.w === left.w);
    sample(Math.PI, false);
    near(left.z, -19 - depth);
    near(left.w, intensity);
  }
});
