import { namedMesh } from '../fixtures/graphics.ts';
import type { Vehicle, Controls } from '../../modules/simulation/sim.ts';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import * as T from 'three';
import { vehicle, drive, cars } from '../../modules/simulation/sim.ts';
import { makeCar } from '../../apps/game/render/cars.ts';

// Drive through the public input API at fixed intervals so that steering,
// torque delivery, shift interruptions and the tire model all participate.
const dt = 1 / 60;
const keys = new Set<string>();
function hold(p: Vehicle, pad: Controls | null, frames: number, wet = 0, car = cars[0]!) {
  for (let i = 0; i < frames; i++) drive(p, keys, dt, car, wet, pad);
  return p;
}
const moving = () => ({ ...vehicle(-180, 0), speed: 28, gear: 4 });

test('cars turn symmetrically in motion according to wheelbase and steering angle but not at rest', () => {
  const parked = hold(vehicle(), { steer: 1 }, 30);
  assert.equal(parked.yaw, 0);
  assert.equal(parked.lateralG, 0);
  assert(parked.rack > 0.62);
  for (const direction of [1, -1]) {
    const p = { ...parked, speed: direction * 2 };
    const pedal = direction === 1 ? { gas: 0.025 } : { brake: 0.04 };
    hold(p, { ...pedal, steer: 1 }, 60);
    assert(Math.abs(p.yawRate - (p.speed * Math.tan(p.rack)) / 2.72) < 0.015);
    assert(p.yaw * direction > 0.4 && p.slip === 0 && p.frontSlip === 0 && p.rearSlip === 0);
    const q = hold(
      { ...parked, speed: direction * 2, rack: -parked.rack, steer: -1 },
      { ...pedal, steer: -1 },
      60,
    );
    assert(Math.abs(q.yaw + p.yaw) < 0.0001 && Math.abs(p.x + q.x - 8) < 0.001);
  }
});

test('brake pressure builds and releases as braking loads the front and acceleration loads the rear', () => {
  const p = moving();
  hold(p, { brake: 1 }, 1);
  assert(p.brakePressure > 0 && p.brakePressure < 0.6);
  hold(p, { brake: 1 }, 14);
  assert(p.brakePressure > 0.99 && p.frontLoad > 0.54 && p.pitch < 0);
  hold(p, { gas: 1 }, 30);
  assert(p.brakePressure < 0.001 && p.frontLoad < 0.48 && p.pitch > 0);
  const suv = hold(moving(), { brake: 1 }, 15, 0, cars[1]);
  assert(suv.frontLoad > 0.64 && suv.frontLoad < 0.75);
});

test('wet turns reduce lateral force and increase slip angles with mirrored feedback', () => {
  const dry = hold(moving(), { steer: 1 }, 30);
  const wet = hold(moving(), { steer: 1 }, 30, 1);
  const other = hold(moving(), { steer: -1 }, 30);
  assert(wet.lateralG < dry.lateralG && wet.lateralG > 0);
  assert(wet.frontSlip > dry.frontSlip && wet.rearSlip > dry.rearSlip);
  for (const k of ['frontSlip', 'rearSlip', 'lateralG', 'yawRate', 'roll'] as const)
    assert(Math.abs(dry[k] + other[k]) < 0.0001, k);
  hold(dry, {}, 105);
  assert(Math.abs(dry.lateralG) < 0.001 && Math.abs(dry.frontSlip) < 0.001);
});

test('braking in a turn reserves grip for steering and slows less than straight-line braking', () => {
  const bent = hold(moving(), { steer: 1 }, 30);
  const straight = { ...moving(), speed: bent.speed };
  hold(bent, { steer: 1, brake: 1 }, 12);
  hold(straight, { brake: 1 }, 12);
  assert(straight.speed < bent.speed - 0.1);
  assert(bent.yawRate > 0.6 && bent.lateralG > 1);
});

test('wet handbraking, acceleration, reversals and countersteering keep loads finite and bounded', () => {
  for (const car of cars) {
    const p = vehicle(-360, 90);
    for (let i = 0; i < 720; i++) {
      const boost = i % 300 < 84;
      const reverse = i % 360 > 247;
      const pad = {
        gas: reverse ? 0 : 1,
        brake: reverse ? 1 : 0,
        steer: Math.sin(i * 0.081),
        handbrake: i % 240 > 209,
        boost,
      };
      hold(p, pad, 1, 0.5 + 0.5 * Math.sin(i * 0.05), car);
      assert(Object.values(p).every((v) => typeof v !== 'number' || Number.isFinite(v)));
      assert(p.frontLoad >= 0.31 && p.frontLoad <= 0.728);
      assert(p.brakePressure >= 0 && p.brakePressure <= 1);
      assert(Math.abs(p.rack) <= 0.644 && Math.abs(p.slide) <= 0.73);
    }
  }
});

const ctx = new Proxy(
  { createRadialGradient: () => ({ addColorStop() {} }) },
  { get: (o, k) => Reflect.get(o, k) || (() => {}) },
);
Object.defineProperty(globalThis, 'document', {
  value: { createElement: () => ({ getContext: () => ctx }) },
  writable: true,
  configurable: true,
});

test('paint and brake lights stay independent and calipers steer without spinning', () => {
  const a = makeCar(),
    b = makeCar();
  const paint = namedMesh(a, 'bodywork'),
    base = namedMesh(b, 'bodywork');
  assert.equal(paint.geometry, base.geometry);
  assert.notEqual(paint.material, base.material);
  const clamps = namedMesh(a, 'calipers');
  assert(clamps instanceof T.InstancedMesh);
  const front0 = new T.Matrix4(),
    front1 = new T.Matrix4(),
    front2 = new T.Matrix4();
  clamps.getMatrixAt(0, front0);
  const p = hold(moving(), { brake: 1, steer: 1 }, 16, 1);
  a.userData.update(dt, p.speed, p.steer, true, 1, false, p);
  assert(paint.material.clearcoatRoughness < base.material.clearcoatRoughness);
  assert(namedMesh(a, 'brake lamps').material.color.r > namedMesh(b, 'brake lamps').material.color.r);
  clamps.getMatrixAt(0, front1);
  assert(!front0.equals(front1));
  a.userData.update(dt, p.speed, p.steer, true, 1 + dt, false, p);
  clamps.getMatrixAt(0, front2);
  assert(front1.equals(front2));
});

test('all vehicles have valid geometry and regular traffic stays within four draw batches', () => {
  for (const type of ['suv', 'coupe', 'sport', 'police'])
    for (const high of [true, false]) {
      const car = makeCar('#de3830', type, high);
      let draws = 0,
        triangles = 0;
      car.traverseVisible((mesh) => {
        if (!(mesh instanceof T.Mesh)) return;
        draws++;
        const g = mesh.geometry;
        assert(g.attributes.position!.array.every(Number.isFinite));
        assert(g.attributes.normal.array.every(Number.isFinite));
        triangles += ((g.index?.count || g.attributes.position!.count) / 3) * (mesh.count || 1);
      });
      if (!high) {
        assert(draws <= (type === 'police' ? 6 : 4) && triangles < 2200);
        const second = makeCar('#9988cc', type, false);
        assert.equal(namedMesh(car, 'bodywork').geometry, namedMesh(second, 'bodywork').geometry);
      } else assert(draws <= 22 && triangles < 45000);
    }
});

test('software chase view culls only inward alloy faces and follows steering and camera changes', () => {
  const car = makeCar();
  const alloys: T.Object3D[] = [];
  const tires: T.Object3D[] = [];
  car.traverse((m) => {
    if (m.name === 'alloy wheel') alloys.push(m);
    if (m.name.endsWith(' tire')) tires.push(m);
  });
  assert.equal(alloys.length, 4);
  assert.equal(tires.length, 4);
  car.position.set(93, 0, -16);
  car.rotation.y = 1.27;
  const eye = new T.Vector3();
  function visible(x: number) {
    car.userData.wheelView(car.localToWorld(eye.set(x, 2, 9)));
    assert.ok(tires.every((m) => m.visible));
    return alloys.filter((m) => m.visible);
  }
  assert.equal(visible(0).length, 0);
  for (const x of [-5, 5]) {
    const faces = visible(x);
    assert.equal(faces.length, 2);
    assert.ok(faces.every((m) => m.parent!.parent!.position.x * x > 0));
  }
  car.userData.update(0.1, 12, 1);
  assert.equal(visible(0).length, 1);
  car.userData.wheelView();
  assert.ok(alloys.every((m) => m.visible));
});
