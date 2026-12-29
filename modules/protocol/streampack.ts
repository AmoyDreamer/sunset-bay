import type { Point, Position } from '../simulation/sim.ts';
interface CityActors {
  traffic: (Position & { v: number; braking?: boolean; incident?: number })[];
  crowd: (Position & {
    v?: number;
    alert?: number | boolean;
    crossing?: number | boolean;
    pose?: { action: string } | null | undefined;
  })[];
  police: (Position & { speed: number; body: { visible: boolean } })[];
}
type CityUnit = Position & { v: number; flag: number };

// Every actor has an immutable index in the seeded city. Coordinates quantize
// to 2 cm (17 bits per coordinate). Pack a moving city into one bounded record with no asset data.
import { clamp, wrap } from '../simulation/sim.ts';
export const gestures = ['', 'wave', 'dance', 'crouch', 'rest', 'point', 'cheer', 'jump'];
const tau = 2 * Math.PI;
export function packCity(
  life: CityActors,
  save: { weather: number; night: boolean },
  time: number,
  serial: number,
) {
  const cars = life.traffic,
    people = life.crowd,
    police = life.police;
  const a = new Uint8Array(14 + 7 * (cars.length + people.length + police.length)),
    v = new DataView(a.buffer);
  a[0] = 5;
  a[1] = save.weather + (save.night ? 4 : 0);
  v.setUint16(2, cars.length);
  v.setUint16(4, people.length);
  v.setUint32(6, Math.round(time * 1000));
  v.setUint32(10, serial);
  let i = 14;
  const write = (p: Position, speed: number, flags: number) => {
    // The upper two flag bits carry the high coordinate bits. Enlarging
    // the map costs no extra bytes and preserves 2 cm precision.
    const x = Math.round((p.x + 1696) * 50),
      z = Math.round((p.z + 768) * 50);
    v.setUint16(i, x);
    v.setUint16(i + 2, z);
    flags |= ((x >>> 16) << 7) | ((z >>> 16) << 6);
    a[i + 4] = Math.round((p.yaw / tau) * 256) & 255;
    a[i + 5] = clamp(Math.round(speed * 5), 0, 255);
    a[i + 6] = flags;
    i += 7;
  };
  for (const c of cars) write(c, c.v, c.braking || (c.incident ?? 0) > 0 ? 1 : 0);
  for (const p of people)
    write(
      p,
      p.v || 0,
      (p.alert ? 1 : 0) | (p.crossing ? 2 : 0) | (Math.max(0, gestures.indexOf(p.pose?.action ?? '')) << 2),
    );
  for (const p of police) write(p, p.speed, p.body.visible ? 1 : 0);
  return btoa(String.fromCharCode(...a));
}
export function cleanCity(value: unknown) {
  return typeof value === 'string' &&
    value.length >= 40 &&
    value.length <= 6200 &&
    value.length % 4 === 0 &&
    /^[a-zA-Z0-9+/]+={0,2}$/.test(value)
    ? value
    : null;
}
// Independent interest frames use two bytes per index. No dependency on
// earlier frames, so losing a packet cannot invalidate the next one.
function decode(value: unknown) {
  if (typeof value !== 'string' || !cleanCity(value)) return;
  try {
    const s = atob(value),
      a = new Uint8Array(s.length);
    for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i);
    return a;
  } catch {
    return;
  }
}
function locate(a: Uint8Array, v: DataView, i: number) {
  const f = a[i + 6]!;
  const x = (v.getUint16(i) + ((f >> 7) << 16)) * 0.02 - 1696;
  const z = (v.getUint16(i + 2) + (((f >> 6) & 1) << 16)) * 0.02 - 768;
  return { x, z };
}
export function vicinity(value: string, center: Point | null | undefined) {
  if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.z)) return value;
  const a = decode(value);
  if (!a || a[0] !== 5) return value;
  const view = new DataView(a.buffer),
    nc = view.getUint16(2),
    np = view.getUint16(4);
  const out = new Uint8Array(a.length + 9),
    v = new DataView(out.buffer);
  out.set(a.subarray(0, 14));
  out[0] = 6;
  let j = 14;
  for (let i = 14, id = 0; i + 6 < a.length; i += 7, id++) {
    const { x, z } = locate(a, view, i);
    const r = id < nc ? 317 : 158;
    if (id < nc + np && (x - center.x) ** 2 + (z - center.z) ** 2 > r * r) continue;
    if (j + 9 >= a.length) return value;
    v.setUint16(j, id);
    out.set(a.subarray(i, i + 7), j + 2);
    j += 9;
  }
  return j < 30 ? value : btoa(String.fromCharCode(...out.subarray(0, j)));
}
export function unpackCity(value: unknown, life: { [K in keyof CityActors]: { length: number } }) {
  const a = decode(value);
  if (!a || (a[0] !== 5 && a[0] !== 6) || a[1]! > 6 || (a[1]! & 3) > 2) return null;
  const view = new DataView(a.buffer),
    nc = view.getUint16(2),
    np = view.getUint16(4);
  const count = nc + np + life.police.length;
  const partial = a[0] === 6;
  if (
    nc !== life.traffic.length ||
    np !== life.crowd.length ||
    (partial ? (a.length - 14) % 9 !== 0 : a.length !== 14 + 7 * count)
  )
    return null;
  const units = Array<CityUnit | undefined>(count);
  for (let i = 14, j = 0; i < a.length; i += 7, j++) {
    const id = partial ? view.getUint16(i) : j;
    if (partial) i += 2;
    if (id >= count || units[id]) return null;
    const { x, z } = locate(a, view, i);
    if (x > 100 || z > 764 || x < -1688 || z < -764) return null;
    units[id] = { x, z, yaw: wrap((a[i + 4]! * tau) / 256), v: a[i + 5]! * 0.2, flag: a[i + 6]! & 63 };
  }
  return {
    units,
    partial,
    weather: a[1]! & 3,
    night: !!(a[1]! & 4),
    time: view.getUint32(6) / 1000,
    seq: view.getUint32(10),
  };
}
