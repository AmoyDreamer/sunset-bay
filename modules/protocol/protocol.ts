import type { Position, Point } from '../simulation/sim.ts';
export type PlayerState = NonNullable<ReturnType<typeof cleanState>>;
export interface RaceRow {
  id: string;
  cp: number;
  ms: number | null;
  dnf: boolean;
  x?: number;
  name?: string;
}
export interface Race {
  id?: string;
  start: number;
  end: number;
  ended?: boolean;
  rows: RaceRow[];
}
export interface Credit extends Point {
  time: number;
  stamp?: number;
  credit: number;
}
export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
const integer = (n: unknown): n is number => Number.isInteger(n);

import { cars, paints, wrap } from '../simulation/sim.ts';
const capacity = 6;
const lanes = [4, 1, -2, -5, 7, -7.8];
const gates = [-90, -180, -270, -345];
const raceMs = 45000,
  countdownMs = 3000,
  graceMs = 15000;
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomId = (n: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (v) => alphabet[v % 32]).join('');
const isCode = (code: unknown): code is string =>
  typeof code === 'string' && /^[A-HJ-NP-Z2-9]{6}$/.test(code);
const goodName = (name: unknown) =>
  typeof name === 'string' && /^[\p{L}\p{N}_ -]{1,14}$/u.test(name) && name.trim();
const number = (x: unknown, lo: number, hi: number): x is number =>
  typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;
const locationOK = (p: unknown): p is Position =>
  record(p) && number(p.x, -1636, 48) && number(p.z, -736, 736) && number(p.yaw, -1000, 1000);
function cleanState(p: unknown) {
  if (!record(p)) return null;

  if (
    !locationOK(p) ||
    !locationOK(p.car) ||
    !number(p.speed, -80, 80) ||
    !(p.inside === null || (integer(p.inside) && p.inside >= 0 && p.inside < 9)) ||
    typeof p.foot !== 'boolean' ||
    (!p.foot && p.inside !== null) ||
    !integer(p.model) ||
    !cars[p.model] ||
    !integer(p.paint) ||
    !paints[p.paint]
  )
    return null;
  return {
    stamp: number(p.stamp, 0, 1e13) ? p.stamp : 0,
    turnRate: number(p.turnRate, -6, 6) ? p.turnRate : 0,
    cue: integer(p.cue) && p.cue >= 1 && p.cue <= 4 ? p.cue : 0,
    x: p.x,
    z: p.z,
    yaw: wrap(p.yaw),
    speed: p.speed,
    foot: p.foot,
    chapter: integer(p.chapter) && p.chapter >= 0 && p.chapter < 6 ? p.chapter : -1,
    line: integer(p.line) && p.line >= 0 && p.line < 18 ? p.line : -1,
    hunt: p.hunt === true,
    steer: number(p.steer, -1, 1) ? p.steer : 0,
    pose:
      p.foot &&
      record(p.pose) &&
      typeof p.pose.action === 'string' &&
      ['crouch', 'wave', 'jump', 'dance', 'rest', 'point', 'cheer'].includes(p.pose?.action) &&
      number(p.pose?.t, 0, 100000)
        ? { action: p.pose.action, t: p.pose.t }
        : { action: 'idle', t: 0 },
    inside: p.inside === null ? null : (p.inside as number),
    model: p.model,
    paint: p.paint,
    braking: p.braking === true,
    boost: p.boost === true,
    car: { x: p.car.x, z: p.car.z, yaw: wrap(p.car.yaw) },
  };
}

function raceSample(
  room: { race?: Race | null },
  player: { id: string; sample?: Credit },
  state: Point & { foot: boolean; inside: number | null; stamp: number },
  time: number,
) {
  const race = room.race;
  if (!race || race.ended || time < race.start || time >= race.end) return;
  const row = race.rows.find((r) => r.id === player.id);
  if (!player.sample || !row || row.dnf || row.ms != null) return;
  const prev = player.sample;
  const distance = Math.hypot(state.x - prev.x, state.z - prev.z);
  // Bytes for two valid updates can reach the server in the same millisecond.
  // The server alone accrues distance credit. A source timestamp can constrain
  // the use of the reserve, never grant credit or set the finishing time.
  const stamped = (prev.stamp ?? 0) > 0 && state.stamp > prev.stamp!;
  const elapsed = Math.max(0, time - prev.time);
  const balance = prev.credit + elapsed * 0.078;
  const allowance = stamped
    ? Math.max(10 + elapsed * 0.078, 4 + (state.stamp - prev.stamp!) * 0.078)
    : 10 + elapsed * 0.078;
  const available = Math.min(82, balance, allowance);
  if (state.foot || state.inside !== null || distance > available || Math.abs(state.x) > 13) {
    row.dnf = true;
    return;
  }
  while (row.cp < gates.length && prev.z > gates[row.cp]! && state.z <= gates[row.cp]!) {
    const gate = gates[row.cp]!;
    const f = (prev.z - gate) / (prev.z - state.z);
    if (Math.abs(prev.x + (state.x - prev.x) * f) > 9.25) {
      row.dnf = true;
      return;
    } else if (++row.cp === gates.length) {
      row.ms = Math.round(prev.time + (time - prev.time) * f - race.start);
    }
  }
  player.sample = {
    x: state.x,
    z: state.z,
    time,
    stamp: state.stamp || 0,
    credit: Math.min(38, balance - distance),
  };
}

export {
  goodName,
  isCode,
  randomId,
  lanes,
  capacity,
  gates,
  cleanState,
  raceSample,
  countdownMs,
  raceMs,
  graceMs,
};
