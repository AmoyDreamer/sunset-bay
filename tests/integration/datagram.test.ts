import { test } from 'vitest';
import assert from 'node:assert/strict';
import { packMotion, unpackMotion } from '../../modules/protocol/datagram.ts';
import { cleanState } from '../../modules/protocol/protocol.ts';
import { cars, paints, wrap } from '../../modules/simulation/sim.ts';

const driving = {
  x: -1582.1234567,
  z: 629.4360426,
  yaw: 3.081284491,
  speed: 37.35281498,
  stamp: 181858516.7,
  turnRate: -1.817654,
  cue: 3,
  foot: false,
  chapter: 4,
  line: 11,
  hunt: true,
  steer: -0.446586,
  pose: null,
  inside: null,
  model: 2,
  paint: 6,
  braking: false,
  boost: true,
  car: { x: -1582.1234567, z: 629.4360426, yaw: 3.081284491 },
};
const walking = {
  ...driving,
  x: -0.363512,
  z: 1.539813,
  yaw: -2.2512386,
  foot: true,
  speed: 3.52,
  inside: 8,
  pose: { action: 'point', t: 1.233287 },
  braking: true,
  boost: false,
  hunt: false,
  line: 17,
  chapter: 5,
  cue: 4,
};

function check(n: number, source: unknown, input: unknown = packMotion(n, source)) {
  const expected = cleanState(source);
  const packet = unpackMotion(input);
  assert(packet);
  assert.equal(packet.n, n);
  const actual = packet.p;
  assert(expected);
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort());
  for (const key of [
    'cue',
    'foot',
    'chapter',
    'line',
    'hunt',
    'inside',
    'model',
    'paint',
    'braking',
    'boost',
  ] as const)
    assert.equal(actual[key], expected[key], key);
  assert.equal(actual.pose.action, expected.pose.action);
  assert.equal(actual.stamp, Math.round(expected.stamp * 10) / 10);
  assert(Math.abs(actual.pose.t - expected.pose.t) <= 0.00005001);
  assert(Math.abs(actual.speed - expected.speed) <= 0.000000051);
  assert(Math.abs(actual.turnRate - expected.turnRate) <= 0.00010001);
  assert(Math.abs(actual.steer - expected.steer) <= 0.00001667);
  for (const [a, b] of [
    [actual, expected],
    [actual.car, expected.car],
  ] as const) {
    assert(Math.abs(a.x - b.x) <= 0.000000501 && Math.abs(a.z - b.z) <= 0.000000501);
    assert(Math.abs(wrap(a.yaw - b.yaw)) <= 0.00000000501);
  }
}

test('player packets decode independently and full driving and indoor samples each take 56 bytes', () => {
  for (const p of [driving, walking]) {
    const n = 9942321;
    const packed = packMotion(n, p);
    const jsonBytes = Buffer.byteLength(JSON.stringify({ n, p: cleanState(p) }));
    assert(packed instanceof ArrayBuffer);
    assert.equal(packed.byteLength, 56);
    assert(packed.byteLength * 6 < jsonBytes);
    console.info(
      (p.foot ? 'indoor action' : 'driving') + ' JSON ' + jsonBytes + ' B → ' + packed.byteLength + ' B',
    );
    check(n, p, packed);
    check(n, p, new Uint8Array(packed));
    const pooled = Buffer.alloc(101, 0xff);
    pooled.set(new Uint8Array(packed), 9);
    check(n, p, pooled.subarray(9, 65));
    check(n, p, new Uint8Array(pooled.buffer, pooled.byteOffset + 9, 56));
  }
});

test('packets preserve vehicle, paint, venue, seven actions and outdoor walking', () => {
  for (let model = 0; model < cars.length; model++)
    for (let paint = 0; paint < paints.length; paint++)
      check(100 + paint, { ...driving, model, paint, speed: -18.463, braking: true, boost: false });
  const actions = ['idle', 'wave', 'dance', 'crouch', 'rest', 'point', 'cheer', 'jump'];
  for (let i = -1; i < 9; i++) {
    for (const [j, action] of actions.entries()) {
      check(j, {
        ...walking,
        inside: i < 0 ? null : i,
        cue: j % 5,
        chapter: ((i + 1) % 7) - 1,
        pose: { action, t: j === 7 ? 100000 : j * 0.375693 },
      });
    }
  }
});

test('timestamps keep 0.1 ms precision across wraparound and world and sequence limits hold', () => {
  for (const stamp of [0, 0.1, 429496729.5, 429496729.6, 429496729.7, 1e13 - 0.1, 1e13])
    for (const n of [0, 2 ** 32 - 1, 2 ** 32, Number.MAX_SAFE_INTEGER])
      check(n, {
        ...driving,
        stamp,
        x: -1636,
        z: 736,
        yaw: Math.PI,
        speed: -80,
        turnRate: 6,
        steer: -1,
        car: { x: 48, z: -736, yaw: -Math.PI },
      });
  check(1, { ...driving, speed: 80, yaw: 999.75, steer: 1, turnRate: -6, stamp: 1.389 });
});

test('short drives and omitted animations use defaults and invalid coordinates fail encoding', () => {
  const step = { x: 0, z: -93, yaw: 0 };
  const full = { ...step, car: step, model: 0, paint: 0, inside: null, speed: 0, foot: false };
  assert.deepEqual(unpackMotion(packMotion(9, step)), { n: 9, p: cleanState(full) });
  check(12, { ...full, pose: { action: 'wave', t: 4 }, line: 92, cue: 8, steer: NaN });
  for (const n of [-1, 1.5, Infinity, 2 ** 53]) assert.equal(packMotion(n, full), null);
  for (const p of [
    null,
    {},
    { ...full, x: 58 },
    { ...full, z: NaN },
    { ...full, paint: 99 },
    { ...full, speed: -81 },
    { ...full, inside: 8 },
    { ...walking, car: undefined },
  ])
    assert.equal(packMotion(1, p), null);
});

test('malformed, truncated and out-of-range packets leave the next frame decodable', () => {
  const buf = packMotion(37, walking);
  for (const invalid of [
    null,
    {},
    '',
    0,
    new DataView(buf!),
    new Int8Array(buf!),
    new Uint8Array(57),
    new ArrayBuffer(56),
  ])
    assert.equal(unpackMotion(invalid), null);
  for (let n = 0; n < 56; n++) assert.equal(unpackMotion(buf!.slice(0, n)), null);
  const detached = buf!.slice();
  structuredClone(detached, { transfer: [detached] });
  assert.equal(unpackMotion(detached), null);
  for (const [offset, setter, value] of [
    [0, 'Uint16', 0xb502],
    [2, 'Uint8', 0xa1],
    [2, 'Uint8', 0x90],
    [3, 'Uint8', 3],
    [3, 'Uint8', 28],
    [3, 'Uint8', 160],
    [4, 'Uint8', 7],
    [4, 'Uint8', 152],
    [5, 'Uint8', 8],
    [5, 'Uint8', 0],
    [6, 'Uint16', 65535],
    [12, 'Float64', NaN],
    [12, 'Float64', -42],
    [12, 'Float64', 0.5],
    [20, 'Int32', 48000001],
    [28, 'Int32', 314159266],
    [36, 'Int32', -736000001],
    [44, 'Int32', 800000001],
    [48, 'Int16', 30001],
    [50, 'Int16', -30001],
    [52, 'Uint32', 1000000001],
  ] as const) {
    const broken = buf!.slice();
    new DataView(broken)[`set${setter}`](offset, value);
    assert.equal(unpackMotion(broken), null, 'offset ' + offset);
  }
  check(38, driving);
});
