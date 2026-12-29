import type { Position } from '../simulation/sim.ts';
import { record } from './protocol.ts';

import { cleanState } from './protocol.ts';

// One independent, network-order movement sample. An unordered channel may
// drop any predecessor. No field refers to a previously delivered packet.
const bytes = 56;
const format = 0xb501;
const actions = ['idle', 'crouch', 'wave', 'jump', 'dance', 'rest', 'point', 'cheer'];
const word = 4294967296;
const sequence = (n: number) => Number.isSafeInteger(n) && n >= 0;

function writeLocation(v: DataView, i: number, pos: Position) {
  v.setInt32(i, Math.round(pos.x * 1e6));
  v.setInt32(i + 4, Math.round(pos.z * 1e6));
  v.setInt32(i + 8, Math.round(pos.yaw * 1e8));
}

function readLocation(v: DataView, i: number) {
  return {
    x: v.getInt32(i) / 1e6,
    z: v.getInt32(i + 4) / 1e6,
    yaw: v.getInt32(i + 8) / 1e8,
  };
}

export function packMotion(n: number, sample: unknown) {
  if (!sequence(n) || !record(sample)) return null;
  // A bare driving step may omit the separate parked car and UI fields.
  // A pedestrian still needs an independent, valid parked-car position.
  const p = cleanState({
    speed: 0,
    foot: false,
    inside: null,
    model: 0,
    paint: 0,
    car: sample.foot ? undefined : sample,
    ...sample,
  });
  if (!p) return null;
  const v = new DataView(new ArrayBuffer(bytes));
  v.setUint16(0, format);
  const flags = +p.foot | (+p.braking << 1) | (+p.boost << 2) | (+p.hunt << 3);
  v.setUint8(2, flags | (((p.inside ?? -1) + 1) << 4));
  v.setUint8(3, p.model | (p.paint << 2) | (p.cue << 5));
  v.setUint8(4, (p.chapter + 1) | ((p.line + 1) << 3));
  v.setUint8(5, actions.indexOf(p.pose.action));

  // A 48-bit counter retains tenths of a millisecond over the full stamp
  // range accepted by cleanState. The sequence number need not wrap at 2^32.
  const ticks = Math.round(p.stamp * 10);
  v.setUint16(6, Math.floor(ticks / word));
  v.setUint32(8, ticks % word);
  v.setFloat64(12, n);
  writeLocation(v, 20, p);
  writeLocation(v, 32, p.car);
  v.setInt32(44, Math.round(p.speed * 1e7));
  v.setInt16(48, Math.round(p.steer * 30000));
  v.setInt16(50, Math.round(p.turnRate * 5000));
  v.setUint32(52, Math.round(p.pose.t * 10000));
  return v.buffer;
}

export function unpackMotion(input: unknown) {
  try {
    if (!(input instanceof Uint8Array || input instanceof ArrayBuffer) || input.byteLength !== bytes)
      return null;
    // Node Buffers often share a larger backing store. Respect both limits
    // even when the packet starts at an unaligned byte offset.
    const v =
      input instanceof Uint8Array
        ? new DataView(input.buffer, input.byteOffset, bytes)
        : input instanceof ArrayBuffer
          ? new DataView(input)
          : null;
    if (!v || v.getUint16(0) !== format) return null;
    const n = v.getFloat64(12);
    if (!sequence(n)) return null;
    const flags = v.getUint8(2);
    const venue = flags >> 4;
    const style = v.getUint8(3);
    const cue = style >> 5;
    const scene = v.getUint8(4);
    const chapter = (scene & 7) - 1;
    const line = (scene >> 3) - 1;
    const action = actions[v.getUint8(5)];
    const t = v.getUint32(52) / 10000;
    const foot = !!(flags & 1);
    const stamp = (v.getUint16(6) * word + v.getUint32(8)) / 10;
    const steer = v.getInt16(48) / 30000;
    const turnRate = v.getInt16(50) / 5000;
    const pos = readLocation(v, 20);
    const car = readLocation(v, 32);
    // Reject noncanonical fields before cleanState can silently turn them
    // into defaults. A rejected packet must never advance the sequence.
    if (
      !action ||
      (!foot && action !== 'idle') ||
      (action === 'idle' && t !== 0) ||
      t > 100000 ||
      stamp > 1e13 ||
      cue > 4 ||
      chapter > 5 ||
      line > 17 ||
      Math.abs(steer) > 1 ||
      Math.abs(turnRate) > 6 ||
      Math.abs(pos.yaw) > Math.PI ||
      Math.abs(car.yaw) > Math.PI
    )
      return null;
    const p = cleanState({
      ...pos,
      car,
      stamp,
      turnRate,
      cue,
      foot,
      chapter,
      line,
      steer,
      inside: venue === 0 ? null : venue - 1,
      model: style & 3,
      paint: (style >> 2) & 7,
      braking: !!(flags & 2),
      boost: !!(flags & 4),
      hunt: !!(flags & 8),
      pose: { action, t },
      speed: v.getInt32(44) / 1e7,
    });
    return p ? { n, p } : null;
  } catch {
    // Detached or resized buffers may fail during DataView construction.
    return null;
  }
}
