import { streets as stops, type Encounter } from '../../../modules/simulation/lantern.ts';
import type { Game, SessionSave } from '../state.ts';
import type { Point, Position, Vehicle, Moving, Obstacle } from '../../../modules/simulation/sim.ts';

type Near = (x: number, z: number, r: number) => Obstacle[];
interface Actor extends Position {
  foot: boolean;
  parked: boolean;
  vx: number;
  vz: number;
  braking?: boolean;
  path?: number[];
  gesture?: string | null;
}
interface Visitor extends Point {
  speed?: number;
  yaw?: number;
  foot?: boolean;
  pose?: { action: string } | null;
  turnRate?: number;
  yawRate?: number;
  braking?: boolean;
  car?: (Point & { yaw?: number }) | null;
}
interface TrafficBody extends Position {
  body: ReturnType<typeof makeCar>;
  id: number;
  along: boolean;
  v: number;
  mode: string;
  incident: number;
  braking?: boolean;
  target?: number;
  pullOver?: number;
}
interface ActiveDriver extends TrafficBody {
  sign: 1 | -1;
  blocked: number;
  passing: boolean;
  road: number;
  lane: number;
  lateral: number;
  target: number;
  cruise: number;
  plan: number;
  pullOver: number;
  hazard?: boolean;
}
// Parked vehicles can receive an impact but never participate in route planning.
interface ParkedCar extends TrafficBody {
  sign: 0;
  mode: 'parked';
  road?: never;
  lane?: never;
  passing?: never;
  plan?: never;
}
export type Driver = ActiveDriver | ParkedCar;
interface Officer extends Moving {
  v?: number;
  body: ReturnType<typeof makeCar>;
  id: number;
  stuck: number;
  age: number;
  plan: number;
  goal?: Point;
}
export interface Resident extends Position {
  body: ReturnType<typeof makePerson>;
  id: number;
  buddy: number;
  look: number;
  v: number;
  across: boolean;
  center: number;
  road: number;
  home: number;
  pace: number;
  sign: number;
  time: number;
  activity: string | null;
  breakTime: number;
  alert: number;
  crossing: number;
  witness: number;
  talkUntil: number;
  asked: number;
  local: number;
  canCross: boolean;
  mode: string;
  neighborhood?: string;
  vx?: number;
  vz?: number;
  poseAction?: string;
  poseStart?: number;
  poseUntil?: number;
  flee?: number;
  greetAfter?: number;
  pose?: { action: string; t: number } | null | undefined;
  reply?: (Point & { action: string; start: number; end: number; seen?: number }) | null;
}
import * as T from 'three';
import { makeCar } from '../render/cars.ts';
import { makePerson } from '../render/people.ts';
import { compassName, residentSpeech } from './social.ts';
import { t } from '../ui/locale.ts';
import {
  tapes,
  district,
  clamp,
  dist,
  wrap,
  angle,
  route,
  resolve,
  carContact,
  respondToContact,
  projectRoad,
  cityBounds,
  landmarks,
} from '../../../modules/simulation/sim.ts';
import { parcel } from '../render/expansion.ts';
import { rng } from '../render/world.ts';

const PI = Math.PI;
const { west, east, north, south } = cityBounds;
// Seed the original 12×12 blocks separately. An additional district must
// never renumber a friendly face in an existing social save.
const oldWest = -1080,
  oldNorth = -540,
  oldSouth = 540;
// Offset adjacent junctions to create green waves along the main boulevards.
// Both axes see a one-second clearance phase after amber.
export function signal(time: number, x: number, z: number, across = false) {
  const tick = time + Math.round(x / 90) * 3 + Math.round(z / 90) * 2.5 + (across ? 12 : 0);
  const phase = ((tick % 24) + 24) % 24;
  return phase < 8.8 ? 1 : phase < 11 ? 0 : -1;
}
const paint = ['#fad16b', '#dae3e9', '#3b6aab', '#d53525', '#3ab1a6', '#303243', '#f6e3db', '#bc6996'];
export function level(x: number, z: number) {
  const dx = Math.abs(Math.round(x / 90) * 90 - x),
    dz = Math.abs(Math.round(z / 90) * 90 - z);
  if (x >= 14) return 0;
  return x > east + 9 || x < west - 9 || z < north - 9 || z > south + 9
    ? 0.12
    : clamp(Math.min(dx, dz) - 8.97, 0, 0.45) * 0.267;
}
// Lane coordinates use signed forward distance for both directions of travel.
const lanePos = (c: Driver, p: Point) => (c.along ? p.z : p.x);
const laneSide = (c: Driver, p: Point) => (c.along ? p.x : p.z);
const stopLine = 17.35;
// A single read-only snapshot keeps relative velocities consistent across all
// residents. A person and their parked car are two separate obstacles.
function observe(players: Actor[], p: Visitor, foot: boolean, parked?: (Point & { yaw?: number }) | null) {
  if (!Number.isFinite(p?.x) || !Number.isFinite(p?.z)) return;
  const speed = Number.isFinite(p.speed) ? clamp(p.speed!, -70, 70) : 0;
  const yaw = Number.isFinite(p.yaw) ? p.yaw! : 0;
  const turn = p.turnRate ?? p.yawRate ?? 0;
  const rotation = foot || !Number.isFinite(turn) ? 0 : clamp(turn, -2.45, 2.45);
  const actor: Actor = {
    x: p.x,
    z: p.z,
    vx: Math.sin(yaw) * speed,
    vz: -Math.cos(yaw) * speed,
    yaw,
    foot,
    parked: false,
    braking: !foot && !!p.braking,
    gesture: foot && ['wave', 'dance'].includes(p.pose?.action ?? '') ? p.pose!.action : null,
  };
  // Integrate the player's curved path just once per frame. Each segment
  // is then shared by all drivers, pedestrians and crossing decisions.
  if (!foot && (Math.abs(rotation) > 0.055 || actor.braking) && Math.abs(speed) > 1) {
    actor.path = [];
    let x = p.x,
      z = p.z;
    for (let i = 0; i < 6; i++) {
      const mid = 0.15 + 0.3 * i;
      const distance =
        0.3 * Math.sign(speed) * Math.max(0, Math.abs(speed) - (actor.braking ? 7.8 * mid : 0));
      const heading = yaw + rotation * Math.min(mid, 1.25);
      x += Math.sin(heading) * distance;
      z -= Math.cos(heading) * distance;
      actor.path.push(x, z);
    }
  }
  players.push(actor);
  if (foot && parked && Number.isFinite(parked.x) && Number.isFinite(parked?.z))
    players.push({
      x: parked.x,
      z: parked.z,
      vx: 0,
      vz: 0,
      foot: false,
      parked: true,
      yaw: Number.isFinite(parked.yaw) ? parked.yaw! : 0,
    });
}

// Minimum separation over a short future interval. Solve within each
// segment, so high-speed approaches cannot skip the space between samples.
function conflict(actor: Actor, c: Point, vx: number, vz: number, radius: number, horizon: number) {
  let x = actor.x - c.x,
    z = actor.z - c.z;
  const path = actor.path;
  const extent = (Math.abs(actor.vx) + Math.abs(actor.vz) + Math.abs(vx) + Math.abs(vz)) * horizon + radius;
  if (Math.abs(x) > extent || Math.abs(z) > extent) return Infinity;
  const step = path ? 0.3 : horizon;
  const segments = path ? path.length / 2 : 1;
  for (let i = 0; i < segments && i * step < horizon; i++) {
    const dt = Math.min(step, horizon - step * i);
    const rx = path ? (path[2 * i]! - (i ? path[2 * i - 2]! : actor.x)) / step - vx : actor.vx - vx;
    const rz = path ? (path[2 * i + 1]! - (i ? path[2 * i - 1]! : actor.z)) / step - vz : actor.vz - vz;
    const t = clamp(-(x * rx + z * rz) / (rx * rx + rz * rz + 0.001), 0, dt);
    const dx = x + t * rx,
      dz = z + t * rz;
    if (dx * dx + dz * dz < radius * radius) return i * step + t;
    x += rx * dt;
    z += rz * dt;
  }
  return Infinity;
}

function clearLane(c: Driver, lane: number, obstruction: number, traffic: Driver[], players: Actor[]) {
  const u = lanePos(c, c);
  const occupied = (other: Driver | Actor) => {
    if (other === c) return false;
    const gap = (lanePos(c, other) - u) * c.sign;
    if (gap < -92 || gap > Math.max(12, obstruction + 6)) return false;
    const velocity = !('v' in other)
      ? c.sign * (c.along ? other.vz : other.vx)
      : other.along === c.along
        ? other.v * other.sign * c.sign
        : 0;
    if (gap < -6 - Math.max(0, velocity - c.v) * 1.25) return false;
    if (Math.abs(laneSide(c, other) - lane) < 2.42) return true;
    // A driver already indicating a move into this lane has priority.
    if (
      'passing' in other &&
      other.passing &&
      other.along === c.along &&
      Math.abs(other.lateral - lane) < 2.42
    )
      return true;
    if ('path' in other && other.path) {
      for (let k = c.along ? 0 : 1; k < other.path.length; k += 2)
        if (Math.abs(other.path[k]! - lane) < 2.4) return true;
    }
    return false;
  };
  return !traffic.some(occupied) && !players.some(occupied);
}

function planDriver(c: ActiveDriver, time: number, traffic: Driver[], crowd: Resident[], players: Actor[]) {
  let target = c.cruise;
  let mode = 'cruise';
  const u = lanePos(c, c),
    s = laneSide(c, c);
  const junction = c.sign * Math.ceil((c.sign * u - 0.01) / 90) * 90;
  const remaining = c.sign * (junction - u) - stopLine;
  const phase = signal(time, c.along ? c.road : junction, c.along ? junction : c.road, !c.along);
  const stop = (gap: number, speed: number, status: string) => {
    // Safe following distance with a speed-dependent reaction margin.
    const limit = Math.sqrt(speed * speed + 10.2 * Math.max(0, gap - c.v * 0.31));
    if (limit < target) {
      target = limit;
      mode = status;
    }
  };
  if (remaining >= -0.2 && remaining < 40 && phase !== 1) {
    // Drivers already committed to the crossing continue on yellow.
    if (phase < 0 || remaining > (c.v * c.v) / 13 + 0.12 * c.v || c.v < 0.3) {
      stop(remaining, 0, 'queued');
    }
  }
  let lateral = c.lane;
  let obstruction = Infinity;
  // Match the rear bumper of a decelerating lead car and reserve extra
  // space for an adjacent vehicle already changing lanes.
  const driveX = c.along ? 0 : c.v * c.sign,
    driveZ = c.along ? c.v * c.sign : 0;
  c.hazard = false;
  for (const other of traffic) {
    if (other === c) continue;
    const gap = (lanePos(c, other) - u) * c.sign;
    if (gap < -9 || gap > 45) continue;
    const side = Math.abs(laneSide(c, other) - s);
    if (!other.sign) {
      if (Math.abs(laneSide(c, other) - c.lane) < 2.25 && gap < 27 && gap > -5) {
        obstruction = Math.min(obstruction, gap);
        if (gap > 0 && side < 2.25) stop(gap - 9.6, c.passing && gap > 4.7 ? 2.2 : 0, 'yielding');
      }
    } else if (c.along === other.along && c.sign === other.sign && gap > 0) {
      const merging = other.passing && Math.abs(other.lateral - s) < 2.22;
      if (side < 2.15 || merging) {
        const leadSpeed = other.braking ? Math.max(other.target, other.v - 3) : other.v;
        stop(gap - (merging ? 7.4 : 6), leadSpeed, 'following');
        if (gap < 5.2 + Math.max(0, c.v - other.v) * 0.68) c.hazard = true;
      }
    } else if (c.along !== other.along && gap > 0 && gap < 24 && side < 24) {
      // Compare arrival times at the *same* point, not just current
      // distance. A vehicle already committed to the crossing goes first.
      const sideGap = (s - laneSide(c, other)) * other.sign;
      const arrival = gap / Math.max(1, c.v);
      const otherArrival = sideGap / Math.max(1, other.v);
      const simultaneous = Math.abs(otherArrival - arrival) < 0.76;
      const committed =
        sideGap > -3 &&
        (side < 3.4 ||
          (other.v > 1 &&
            otherArrival < 1.85 &&
            simultaneous &&
            (otherArrival < arrival - 0.04 ||
              (Math.abs(otherArrival - arrival) <= 0.04 && other.id < c.id))));
      if (committed) stop(gap - 5.65, 0, 'yielding');
    }
  }
  for (const walker of crowd) {
    if (!walker.crossing) continue;
    const gap = (lanePos(c, walker) - u) * c.sign;
    if (gap <= 0 || gap > 32) continue;
    const lateralGap = laneSide(c, walker) - s;
    const pace = (c.along ? walker.vx : walker.vz) || walker.crossing * 3.06;
    const future = lateralGap + pace * clamp(gap / Math.max(c.v, 2), 0, 1.75);
    if (Math.abs(lateralGap) < 3.1 || Math.abs(future) < 2.34 || lateralGap * future < 0) {
      stop(gap - 4.5, 0, 'yielding');
      if (gap < 4 + c.v * 0.62) c.hazard = true;
    }
  }
  // Evaluate closest approach in the driver's frame, including players
  // running or reversing across the lane. Stationary cars can be passed.
  for (const p of players) {
    const gap = (lanePos(c, p) - u) * c.sign;
    if (gap < -5 || gap > 40) continue;
    const cross = laneSide(c, p) - s;
    const ahead = c.sign * (c.along ? p.vz : p.vx);
    const across = c.along ? p.vx : p.vz;
    const radius = p.foot ? 1.56 : 2.24;
    const closing = c.v - ahead;
    const approach = clamp(
      (gap * closing - cross * across) / (closing * closing + across * across + 0.01),
      0,
      1.75,
    );
    const projected = conflict(p, c, driveX, driveZ, p.foot ? 2.1 : 2.74, 1.75);
    const crossing =
      projected < Infinity ||
      (!p.path &&
        Math.abs(cross + approach * across) < radius &&
        Math.abs(gap - approach * closing) < (p.foot ? 4.2 : 5.9));
    const stationary =
      !p.foot && Math.abs(ahead) + Math.abs(across) < 0.5 && Math.abs(laneSide(c, p) - c.lane) < 2.24;
    if (stationary && (p.parked || c.blocked > 1 || c.passing)) {
      obstruction = Math.min(obstruction, gap);
    }
    if (gap > 0 && (crossing || Math.abs(cross) < radius)) {
      if (ahead < -2 && gap < 24) {
        const shoulder = c.road + Math.sign(c.lane - c.road) * 7.2;
        if (clearLane(c, shoulder, gap, traffic, players)) lateral = shoulder;
      }
      if (projected < 0.87 && c.v > 3.1) c.hazard = true;
      const nextSpeed = p.braking ? Math.max(0, ahead - 6.2) : Math.max(0, ahead);
      if (projected < Infinity && Math.abs(cross) >= radius && Math.abs(ahead) >= c.v * 0.88) {
        // A car turning across the bonnet can start faster than us.
        stop(c.v * projected - 5.4, 0, 'yielding');
      }
      if (stationary && c.passing && gap > 4.7) {
        // Keep rolling gently as we steer, never translating sideways at rest.
        stop(gap - 11, 2.2, 'passing');
      } else stop(gap - (p.foot ? 4.1 : stationary ? 9.6 : 6), nextSpeed, 'yielding');
    }
  }
  // Look over the shoulder before swinging out. Do not cut across the
  // adjacent lane if a following vehicle is closing from behind.
  if (obstruction < 26) {
    const alternate = c.road + Math.sign(c.lane - c.road) * (Math.abs(c.lane - c.road) > 4.4 ? 2.2 : 6.6);
    if (c.passing || clearLane(c, alternate, obstruction, traffic, players)) {
      // The longer approach distance above reserves room to steer out.
      c.passing = true;
      lateral = alternate;
      if (mode === 'cruise') mode = 'passing';
    }
  } else c.passing = false;
  if (c.pullOver > 0) {
    lateral = c.road + Math.sign(c.lane - c.road) * 7.11;
    if (mode === 'cruise') target = Math.min(target, 7);
  }
  c.mode = c.incident > 0 || c.pullOver > 0 ? 'incident' : mode;
  c.target = c.incident > 0 ? 0 : target;
  c.lateral = lateral;
}

// Separating axes of the two oriented body rectangles give a minimum contact
// normal even at a shallow side scrape. Opposing speed sets the impulse.
type CollisionTarget = { sign: number } & Pick<Driver, 'along' | 'v' | 'incident' | 'x' | 'z'> &
  Partial<Pick<Driver, 'pullOver' | 'target' | 'yaw'>>;
function collide(p: Vehicle, c: CollisionTarget, vx?: number, vz?: number) {
  const dx = p.x - c.x,
    dz = p.z - c.z;
  const h = Math.sin(p.yaw),
    k = -Math.cos(p.yaw);
  const a = c.along ? 0 : c.sign,
    b = c.along ? c.sign || 1 : 0;
  let depth = Infinity,
    nx = 0,
    nz = 0;
  function overlap(x: number, z: number) {
    const support =
      2.18 * (Math.abs(h * x + k * z) + Math.abs(a * x + b * z)) +
      0.958 * (Math.abs(k * x - h * z) + Math.abs(b * x - a * z));
    const separation = dx * x + dz * z;
    const d = support - Math.abs(separation);
    if (d <= 0) return false;
    if (d < depth) {
      depth = d;
      nx = separation > 0 ? x : -x;
      nz = separation > 0 ? z : -z;
    }
    return true;
  }
  if (!overlap(a, b) || !overlap(-b, a) || !overlap(h, k) || !overlap(-k, h)) return 0;
  p.x += nx * depth;
  p.z += nz * depth;
  const projection = h * nx + k * nz;
  const tangent = -k * nx + h * nz;
  // The driver on the host has exact lane-change velocities. Replicas
  // receive yaw and speed, while simple parked cars only have a lane.
  vx ??= (Number.isFinite(c.yaw) ? Math.sin(c.yaw!) : a) * c.v;
  vz ??= (Number.isFinite(c.yaw) ? -Math.cos(c.yaw!) : b) * c.v;
  const offset = clamp(-(dx * h + dz * k) / 2, -1.24, 1.24);
  const contact = carContact(p, projection, tangent, offset, vx * nx + vz * nz);
  const hit = respondToContact(p, contact, true);
  if (!hit) return 0;
  if (c.sign && a * nx + b * nz < -0.5) {
    // Rear impacts transfer momentum. Pull toward the shoulder instead of
    // trapping the following vehicle in a persistent zero-speed contact.
    c.v = Math.min(19, c.v + 0.37 * hit);
    if (hit > 2) c.pullOver = 3.4;
  } else if (hit > 2) {
    c.incident = Math.max(c.incident, clamp(0.45 + hit * 0.065, 0.6, 2.7));
    c.target = 0;
    c.v *= 0.29;
  }
  return hit;
}

// The walking grid is rebuilt from immutable cell membership each step.
// Adjacent cells cover personal space and a few strides of look-ahead.
const cell = (x: number, z: number) => Math.floor(x / 6) + Math.floor(z / 6) * 512;
function walkCrowd(
  c: Resident,
  p: Point,
  dt: number,
  time: number,
  driving: boolean,
  traffic: Driver[],
  incident: Point | null,
  players: Actor[],
  grid: Map<number, number>,
  crowd: Resident[],
  nextInCell: Int32Array,
) {
  const dx = p.x - c.x,
    dz = p.z - c.z;
  let danger = null,
    nearest = Infinity,
    focus = null,
    range = 26,
    sidestep = 0,
    slow = 1;
  const across = c.across,
    u = across ? c.x : c.z,
    side = across ? c.z : c.x;
  const personalSpace = (q: Point & { vx?: number; vz?: number }, pedestrian: boolean) => {
    const diff = (across ? q.z : q.x) - side,
      gap = ((across ? q.x : q.z) - u) * c.sign;
    const d = diff * diff + gap * gap;
    if (d < range) {
      focus = q;
      range = d;
    }
    const space = pedestrian ? 0.99 : 1.26;
    // Start a gentle sidestep before a jogger reaches arm's length.
    if (gap > space + 1.12 && gap < 8) {
      const approach = c.pace - ((across ? q.vx : q.vz) || 0) * c.sign;
      const eta = gap / Math.max(0.01, approach);
      if (eta < 1.5) {
        const future = diff + eta * ((across ? q.vz : q.vx) || 0);
        if (Math.abs(future) < space) {
          const away = Math.abs(future) > 0.04 ? -Math.sign(future) : (across ? 1 : -1) * c.sign;
          sidestep += away * (1.5 - eta) * (1 - Math.abs(future) / space);
        }
      }
      return;
    }
    if (gap < -0.39 || gap > space + 1.12 || Math.abs(diff) > space) return;
    const amount = clamp((space + 1.12 - gap) * 0.85, 0, 1) * (1 - Math.abs(diff) / space);
    // Opposing walkers pass on their own right if they're exactly aligned.
    const away = Math.abs(diff) > 0.04 ? -Math.sign(diff) : (across ? 1 : -1) * c.sign;
    sidestep += away * amount * 1.38;
    slow = Math.min(slow, clamp(gap * 0.69 + Math.abs(diff), 0.06, 1));
  };
  // Compare the closest point on the next second of a car's path with
  // the pedestrian's own predicted position. Keep the most urgent threat.
  const watchCar = (q: Actor | Driver, vx: number, vz: number) => {
    if ('path' in q && q.path) {
      const eta = conflict(q, c, c.vx || 0, c.vz || 0, 2.5, 1.05);
      if (eta < nearest) {
        danger = q;
        nearest = eta;
      }
      return;
    }
    const x = q.x - c.x,
      z = q.z - c.z;
    if (Math.abs(x) > Math.abs(vx) + 6 || Math.abs(z) > Math.abs(vz) + 6) return;
    const rx = vx - (c.vx || 0),
      rz = vz - (c.vz || 0);
    const ahead = clamp(-(x * rx + z * rz) / (rx * rx + rz * rz + 0.1), 0, 1.05);
    const a = x + rx * ahead,
      b = z + rz * ahead;
    if (a * a + b * b < 6.25 && ahead < nearest) {
      danger = q;
      nearest = ahead;
    }
  };
  for (const q of players) {
    if (q.foot) personalSpace(q, false);
    else if (!q.parked) watchCar(q, q.vx, q.vz);
    else if (Math.abs(q.x - c.x) < 1.62 && Math.abs(q.z - c.z) < 2.3) personalSpace(q, false);
  }
  if (c.crossing)
    for (const q of traffic) {
      if (q.v > 1.4) watchCar(q, q.along ? 0 : q.v * q.sign, q.along ? q.v * q.sign : 0);
    }
  const key = cell(c.x, c.z);
  for (let row = -512; row <= 512; row += 512)
    for (let col = -1; col <= 1; col++) {
      for (let j = grid.get(key + row + col) ?? -1; j >= 0; j = nextInCell[j]!) {
        if (crowd[j] !== c) personalSpace(crowd[j]!, true);
      }
    }
  const buddy = c.buddy >= 0 ? crowd[c.buddy] : null;
  const together =
    buddy && buddy.buddy === c.local && !buddy.alert && !buddy.crossing && !c.crossing && dist(c, buddy) < 6;
  const nearHit = incident && dist(c, incident) < 11;
  if (danger || nearHit) {
    c.alert = 0.94;
    c.witness = time;
    const source = danger || incident;
    c.flee = Math.sign(u - (across ? source!.x : source!.z)) || c.sign;
    c.poseUntil = 0;
    c.talkUntil = 0;
  }
  if (driving || dx * dx + dz * dz > 25) c.talkUntil = c.poseUntil = 0;
  const listening = c.talkUntil > time && !c.alert && !c.crossing;
  if (c.reply && (c.alert || c.crossing || listening || time > c.reply.end || time - c.reply.seen! > 0.45))
    c.reply = null;
  const replying = !!c.reply;
  c.alert = Math.max(0, c.alert - dt);
  // Walking partners occasionally pause to exchange greetings, yielding
  // immediately to conversations, signal crossings and emergencies.
  const chatCycle = together ? (time + Math.min(c.local, buddy.local) * 1.41) % 29 : 29;
  const chatting =
    chatCycle < 3.25 &&
    !replying &&
    !buddy!.reply &&
    !c.alert &&
    !listening &&
    buddy!.talkUntil <= time &&
    Math.abs(u - c.center) < 29;
  const limit = c.center + 33 * c.sign;
  const beat = (time + c.time * 1.7) % 23;
  const pausing = c.activity && beat < c.breakTime && Math.abs(u - c.center) < 29 && !c.alert && !c.crossing;
  let lateral = 0,
    forward = 0;
  if (c.crossing) {
    lateral = c.crossing * (c.alert ? 5.1 : 3.06);
    if ((side - c.road) * c.crossing >= 11.56) {
      c.home = c.road + c.crossing * 11.65;
      c.sign *= -1;
      c.crossing = 0;
    }
  } else if (c.alert) {
    const retreat = Math.sign(side - c.road);
    const goal = c.road + retreat * (Math.abs(side - c.road) < 11 ? 12.7 : 13.17);
    lateral = clamp((goal - side) * 6, -4, 4);
    forward = (c.flee || c.sign) * 3.7;
    if (Math.abs(u + forward * dt - c.center) > 32.9) {
      c.flee = Math.sign(c.center - u);
      forward = c.flee * 3.7;
    }
  } else if (replying || listening || pausing || chatting) {
    const facing = replying
      ? angle(c, c.reply!)
      : chatting
        ? angle(c, buddy!)
        : listening
          ? Math.atan2(dx, -dz)
          : across
            ? side > c.road
              ? PI
              : 0
            : (Math.sign(side - c.road) * PI) / 2;
    c.yaw = wrap(c.yaw + wrap(facing - c.yaw) * (1 - Math.exp(-dt * 8)));
  } else if (c.sign * (limit - u) <= 0.04) {
    if (!c.canCross) c.sign *= -1;
    else {
      const next = c.center + c.sign * 45;
      const x = across ? next : c.road,
        z = across ? c.road : next;
      const crossSpeed = -Math.sign(side - c.road) * 3.06;
      const green = signal(time, x, z, !across) === 1 && signal(time + 7.8, x, z, !across) === 1;
      if (
        green &&
        !players.some(
          (q: Actor) =>
            !q.foot && conflict(q, c, across ? 0 : crossSpeed, across ? crossSpeed : 0, 3.2, 1.8) < Infinity,
        ) &&
        !traffic.some(
          (v: Driver) =>
            v.along !== across &&
            Math.abs(v.x - c.x) < (across ? 5.1 : 21) &&
            Math.abs(v.z - c.z) < (across ? 21 : 5.1) &&
            v.v > 1,
        )
      )
        c.crossing = -Math.sign(side - c.road);
    }
  } else {
    lateral = clamp((c.home - side) * 2, -1.2, 1.2);
    const lead = together && buddy.sign === c.sign ? ((across ? buddy.x : buddy.z) - u) * c.sign : 0;
    forward = c.sign * clamp(c.pace + lead * 0.66, 0.15, c.pace * 1.4) * slow;
    const clear = Math.abs(sidestep) > 0.04 ? 0.37 : 1;
    lateral = lateral * clear + clamp(sidestep, -1.8, 1.8);
  }
  if (!c.crossing) {
    const edge = Math.sign(side - c.road) || 1;
    const distance = Math.abs(side - c.road);
    if (distance >= 10.1 && distance <= 13.25 && dt > 0)
      lateral = edge * clamp(lateral * edge, (10.1 - distance) / dt, (13.25 - distance) / dt);
  }
  const vx = across ? forward : lateral,
    vz = across ? lateral : forward;
  c.vx = vx;
  c.vz = vz;
  c.x += vx * dt;
  c.z += vz * dt;
  c.v = Math.hypot(vx, vz);
  c.mode = replying
    ? 'greet'
    : listening
      ? 'talk'
      : c.alert
        ? 'evade'
        : c.crossing
          ? 'cross'
          : chatting
            ? 'chat'
            : c.v < 0.08
              ? 'wait'
              : 'walk';
  if (c.v > 0.08) c.yaw = wrap(c.yaw + wrap(Math.atan2(vx, -vz) - c.yaw) * (1 - Math.exp(-dt * 11)));
  const gaze = replying ? c.reply : listening ? p : chatting ? buddy : focus;
  const delta = gaze ? wrap(c.yaw - angle(c, gaze)) : 0;
  c.look = T.MathUtils.damp(c.look, Math.abs(delta) < 1.85 ? clamp(delta, -0.78, 0.78) : 0, 6, dt);
  let pose;
  if (time < (c.poseUntil ?? 0) && !c.alert && !c.crossing)
    pose = { action: c.poseAction!, t: time - c.poseStart! };
  else if (replying) pose = { action: c.reply!.action, t: time - c.reply!.start };
  else if (chatting && (c.local < buddy!.local || chatCycle > 1.23))
    pose = {
      action: c.local < buddy!.local ? 'wave' : 'point',
      t: chatCycle - (c.local < buddy!.local ? 0 : 1.23),
    };
  else if (pausing && !listening && c.v < 0.08) pose = { action: c.activity!, t: beat };
  c.pose = pose;
  const body = c.body;
  body.visible = dx * dx + dz * dz < 94 * 94;
  if (body.visible) {
    body.position.set(c.x, level(c.x, c.z), c.z);
    body.rotation.y = -c.yaw;
    body.userData.look = c.look;
    body.userData.alarmed = !!c.alert;
    body.userData.update(dt, c.v, time + c.time, pose);
  }
}

function pursue(
  c: Officer,
  i: number,
  dt: number,
  time: number,
  p: Visitor & Moving,
  near: Near,
  police: Officer[],
  traffic: Driver[],
  spawn: (c: Officer, i: number, p: Position) => void,
) {
  c.age += dt;
  const d = dist(c, p),
    lead = i ? 1.32 : 0.46;
  if (c.plan <= 0 || d < 21) {
    // Car 1 tails the player. Car 2 aims down the next block to intersect the
    // projected escape route, shortening the look-ahead when the player slows.
    const horizon = Math.min(d * 0.51, Math.abs(p.speed) * lead) * Math.sign(p.speed);
    const heading = p.yaw + clamp(p.yawRate || 0, -0.88, 0.88) * lead * 0.38;
    const predicted = { x: p.x + Math.sin(heading) * horizon, z: p.z - Math.cos(heading) * horizon };
    if (d > 31) {
      const points = route(c, predicted);
      c.goal = points.find((q) => dist(c, q) > Math.max(9, c.speed * 0.33)) || predicted;
    } else c.goal = predicted;
    c.plan = 0.11;
  }
  c.plan -= dt;
  const teammate = police[1 - i]!;
  let target = angle(c, c.goal!);
  let avoid = 0;
  const s = Math.sin(c.yaw),
    k = Math.cos(c.yaw);
  for (const other of traffic) {
    const dx = other.x - c.x,
      dz = other.z - c.z,
      forward = dx * s - dz * k;
    if (forward > 1 && forward < 16) {
      const right = dx * k + dz * s;
      if (Math.abs(right) < 2.75) avoid += (right > 0 ? -1 : 1) * (1 - forward / 16) * 0.45;
    }
  }
  if (dist(c, teammate) < 6.8) avoid += i ? -0.36 : 0.36;
  const gap = wrap(target + clamp(avoid, -0.61, 0.61) - c.yaw);
  const speed =
    d > 60
      ? clamp(Math.abs(p.speed) + 8, 27, 48)
      : clamp((d - 4) * 0.74 + Math.abs(p.speed) * 0.93, 0, i ? 34 : 37);
  const desired = speed / (1 + 2.4 * gap * gap);
  c.speed += clamp(desired - c.speed, -23 * dt, 14.3 * dt);
  c.yaw = wrap(c.yaw + clamp(gap, -2.85 * dt, 2.85 * dt));
  const x = c.x,
    z = c.z;
  c.x += Math.sin(c.yaw) * c.speed * dt;
  c.z -= Math.cos(c.yaw) * c.speed * dt;
  resolve(c, near(c.x, c.z, 4));
  c.stuck = d > 12 && Math.hypot(c.x - x, c.z - z) < 1.35 * dt ? c.stuck + dt : 0;
  if (d > 165 || c.stuck > 2.75) spawn(c, i, p);
  for (const other of [p, teammate]) {
    const separation = dist(c, other);
    if (separation < 4.26) {
      const scale = 4.26 / Math.max(0.01, separation);
      c.x = other.x + (c.x - other.x) * scale;
      c.z = other.z + (c.z - other.z) * scale;
      c.speed *= 0.61;
    }
  }
  c.body.position.set(c.x, level(c.x, c.z), c.z);
  c.body.rotation.y = -c.yaw;
  c.body.userData.update(dt, c.speed, clamp(gap, -1, 1), desired < c.speed - 1, time);
  return dist(c, p);
}

export function streetLife(scene: T.Scene) {
  const random = rng(16),
    traffic: Driver[] = [],
    crowd: Resident[] = [],
    police: Officer[] = [];
  function addDriver(along: boolean, road: number, sign: 1 | -1, lane: number, pos: number) {
    const i = traffic.length,
      v = 7 + random() * 5;
    const body = makeCar(paint[i % 8], i % 3 === 1 ? 'suv' : 'coupe', false);
    const side = road + (along ? -sign : sign) * lane;
    body.visible = false;
    scene.add(body);
    traffic.push({
      body,
      id: i,
      blocked: 0,
      passing: false,
      x: along ? side : pos,
      z: along ? pos : side,
      yaw: along ? (sign === 1 ? PI : 0) : (sign * PI) / 2,
      v,
      sign,
      along,
      road,
      lane: side,
      lateral: side,
      target: v,
      cruise: v,
      mode: 'cruise',
      plan: random() * 0.094,
      incident: 0,
      pullOver: 0,
    });
  }
  function park(x: number, z: number) {
    const i = traffic.length;
    const body = makeCar(paint[(i + 3) % 8], i % 2 ? 'coupe' : 'suv', false);
    body.visible = false;
    scene.add(body);
    traffic.push({
      id: i,
      body,
      x,
      z,
      yaw: PI,
      v: 0,
      sign: 0,
      along: true,
      incident: 0,
      mode: 'parked',
    });
  }
  function addResident(
    across: boolean,
    side: number,
    center: number,
    pos: number,
    sign: number,
    canCross: boolean,
    kind?: string | null,
  ) {
    const local = crowd.length;
    const body = makePerson(((local + Math.floor(local / 8) * 3) % 8) + 1);
    body.visible = false;
    scene.add(body);
    const jogger = ['park', 'forest', 'tennis', 'reservoir', 'pool'].includes(kind ?? '') && local % 3;
    const activity =
      kind === 'stadium'
        ? 'cheer'
        : ['plaza', 'mall', 'market', 'resort'].includes(kind ?? '')
          ? local % 2
            ? 'dance'
            : 'wave'
          : ['lighthouse', 'museum', 'glasshouse', 'aquarium', 'garden'].includes(kind ?? '')
            ? 'point'
            : !jogger && kind && local % 5 === 2
              ? 'rest'
              : null;
    crowd.push({
      body,
      id: local,
      buddy: -1,
      look: 0,
      v: 0,
      across,
      center,
      x: across ? pos : side,
      z: across ? side : pos,
      road: Math.round(side / 90) * 90,
      home: side,
      pace: jogger ? 3.65 + random() : 0.84 + 0.6 * random(),
      sign,
      yaw: across ? (sign * PI) / 2 : sign < 0 ? 0 : PI,
      time: random() * 15,
      activity,
      breakTime: activity === 'dance' || activity === 'rest' ? 6.5 : 2.1,
      alert: 0,
      crossing: 0,
      witness: -Infinity,
      talkUntil: 0,
      asked: -Infinity,
      local,
      canCross,
      mode: 'walk',
    });
  }
  // Keep the original seeded downtown cohort and resident IDs stable in old saves.
  for (let i = 0; i < 56; i++) {
    const along = i < 28,
      n = i % 28;
    const road = along ? -90 * Math.floor(n / 4) : 90 * ((n % 9) - 4);
    let pos = along ? random() * 702 - 351 : random() * 522 - 531;
    if (i < 4) pos = [-66, 0, -260, -215][i]!;
    addDriver(along, road, n % 2 ? 1 : -1, 2.2 + 4.4 * Number(n % 4 > 1), pos);
  }
  for (let i = 0; i < 8; i++) park(-7.22 - 90 * (i % 4), i < 4 ? -52 : 150);
  for (let i = 0; i < 58; i++) {
    let x = -90 * Math.floor(i / 10) + (i % 2 ? -11.95 : 11.95),
      center = 45 + 90 * ((i % 8) - 4),
      direction = random() > 0.5 ? 1 : -1;
    if (i < 10) {
      x = i % 2 ? -12.23 : 11.46;
      center = i < 5 ? 45 : -45;
    }
    let z = center - 29 + random() * 55;
    if (i === 1) z = 31;
    if (i === 0) z = 24;
    addResident(false, x, center, z, direction, i % 4 === 1 && i > 4);
  }
  // Distribute each direction and lane independently. Stagger starting
  // distances so consecutive cars do not all reach an intersection together.
  for (let x = oldWest; x <= east; x += 90) {
    const count = x < -540 ? 6 : 2;
    for (let j = 0; j < count; j++) {
      const origin = count === 6 ? -405 + 180 * j : j ? 495 : -495;
      addDriver(true, x, j % 2 ? 1 : -1, j % 4 < 2 ? 2.2 : 6.6, origin + random() * 42 - 21);
    }
  }
  for (let z = oldNorth; z <= oldSouth; z += 90) {
    const count = Math.abs(z) > 360 ? 6 : 3;
    for (let j = 0; j < count; j++)
      addDriver(false, z, j % 2 ? 1 : -1, j % 4 < 2 ? 2.2 : 6.6, -1035 + j * 180 + random() * 42 - 21);
  }
  for (let x = oldWest + 45; x < east; x += 90)
    for (let z = oldNorth + 45; z < oldSouth; z += 90) {
      const kind = parcel(x, z);
      if (kind === 'core') continue;
      if (random() < 0.2) park(x + 45 - 7.2, z - 22);
      const busy = [
        'plaza',
        'market',
        'stadium',
        'lighthouse',
        'museum',
        'aquarium',
        'glasshouse',
        'pool',
      ].includes(kind ?? '');
      const count = busy ? 3 : random() < 0.34 ? 2 : 1;
      for (let k = 0; k < count; k++) {
        const across = busy ? k === 1 : k === 1 || (k === 0 && count === 1 && random() < 0.42);
        const center = across ? x : z;
        const side = (across ? z : x) + (k === 2 ? -1 : 1) * (32.94 + random() * 0.92);
        const pos = center + random() * 57 - 28.5;
        addResident(across, side, center, pos, random() < 0.5 ? -1 : 1, random() < 0.23, kind);
      }
    }
  // Six vehicles on each new road. Stretch the old east–west routes out
  // past the former boundary with one moving and one parked car per row.
  for (let x = west; x < oldWest; x += 90) {
    for (let j = 0; j < 6; j++) {
      const slot = (j + 2 * Math.abs(x / 90)) % 6;
      addDriver(
        true,
        x,
        j % 2 ? 1 : -1,
        j % 4 < 2 ? 2.2 : 6.6,
        north + 115 + slot * 240 + random() * 45 - 22.5,
      );
    }
  }
  for (let z = north; z <= south; z += 90) {
    if (z < oldNorth || z > oldSouth) {
      for (let j = 0; j < 6; j++)
        addDriver(false, z, j % 2 ? 1 : -1, j % 4 < 2 ? 2.2 : 6.6, west + 135 + j * 270 + random() * 46 - 23);
    } else {
      const row = (z - oldNorth) / 90;
      addDriver(false, z, row % 2 ? 1 : -1, row % 4 < 2 ? 6.6 : 2.2, west + 125 + ((row * 137) % 350));
      const x = west + 90 * (1 + ((row * 5) % 6)) - 7.22;
      let pos = z + 34;
      // Keep the start clear if a moving car spawned beside this bay.
      if (traffic.some((v) => Math.abs(v.x - x) < 2.2 && Math.abs(v.z - pos) < 12)) pos = z - 34;
      park(x, pos);
    }
  }
  // Each district has its own density and a different mix of activity.
  // Traversing the plots with a coprime stride spreads foot traffic over
  // the district before adding a second walker to selected pavements.
  function districtWalkers(
    x0: number,
    z0: number,
    cols: number,
    rows: number,
    count: number,
    activity: string | null,
  ) {
    let slot = 0;
    for (let n = 0; n < count; n++) {
      const i = (slot * 11 + 3) % (cols * rows);
      const x = x0 + 45 + (i % cols) * 90,
        z = z0 + 45 + Math.floor(i / cols) * 90;
      const across = slot % 3 === 1;
      const center = across ? x : z;
      const side = (across ? z : x) + (slot % 2 === 1 ? 1 : -1) * (32.98 + random() * 0.79);
      const pos = center + random() * 49 - 24.5;
      const dir = random() < 0.5 ? 1 : -1;
      const pair = n % 7 === 0 && n + 1 < count;
      const kind = pair ? null : slot % 3 === 0 ? activity : parcel(x, z);
      addResident(across, side, center, pos, dir, !pair && random() < 0.27, kind);
      crowd.at(-1)!.neighborhood = district({ x, z });
      if (pair) {
        addResident(across, side, center, pos + 1.28, dir, false, null);
        crowd.at(-1)!.neighborhood = district({ x, z });
        n++;
      }
      slot++;
    }
  }
  districtWalkers(west, north, 6, 6, 27, 'plaza');
  districtWalkers(west, -180, 6, 4, 23, 'market');
  districtWalkers(west, 180, 6, 6, 20, 'forest');
  districtWalkers(oldWest, north, 12, 2, 18, 'depot');
  districtWalkers(oldWest, oldSouth, 12, 2, 27, 'resort');
  // Match residents on the same promenade without adding or reordering
  // actors. Their independent animation clocks keep steps out of lockstep.
  for (const a of crowd) {
    if (a.buddy >= 0 || a.canCross || a.activity || a.pace > 2) continue;
    const b = crowd.find(
      (b) =>
        b.local > a.local &&
        !b.canCross &&
        !b.activity &&
        b.pace < 2 &&
        b.buddy < 0 &&
        b.across === a.across &&
        a.center === b.center &&
        Math.abs(a.home - b.home) < 1.2 &&
        dist(a, b) < 20,
    );
    if (!b) continue;
    a.buddy = b.local;
    b.buddy = a.local;
    b.sign = a.sign;
    b.pace = a.pace;
    const edge = Math.sign(a.home - a.road);
    a.home = a.road + edge * 11.14;
    b.home = a.road + edge * 12.32;
    if (a.across) {
      a.z = a.home;
      b.x = a.x + 0.41;
      b.z = b.home;
    } else {
      a.x = a.home;
      b.z = a.z + 0.41;
      b.x = b.home;
    }
  }
  const grid = new Map<number, number>(),
    next = new Int32Array(crowd.length);
  for (let i = 0; i < 2; i++) {
    const body = makeCar('#e0e6ee', 'police', false);
    body.visible = false;
    scene.add(body);
    police.push({ id: i, body, x: i * 4, z: 90, yaw: 0, speed: 0, stuck: 0, age: 0, plan: 0 });
  }
  let active = false,
    hitDelay = 0;
  function spawn(c: Officer, i: number, p: Position) {
    let off = Math.abs(Math.cos(p.yaw)) > 0.707,
      dir = Math.sign(off ? -Math.cos(p.yaw) : Math.sin(p.yaw)) || 1;
    let q = projectRoad(p),
      back = (i ? 70 : 46) * dir;
    if (off) {
      q.z = clamp(q.z - back, north + 5, south - 5);
      q.x = Math.round(q.x / 90) * 90 + (i ? -3 : 3);
    } else {
      q.x = clamp(q.x - back, west + 5, east - 5);
      q.z = Math.round(q.z / 90) * 90 + (i ? -3 : 3);
    }
    if (dist(p, q) < 23) {
      if (off) q.x += q.x < west + 90 ? 51 : -51;
      else q.z += q.z < 0 ? 51 : -51;
      q = projectRoad(q);
    }
    Object.assign(c, q, { yaw: angle(q, p), speed: 8, stuck: 0, age: 0, plan: 0 });
    c.body.visible = true;
  }
  const players: Actor[] = [],
    crossings: Resident[] = [];
  function update(
    dt: number,
    time: number,
    p: Vehicle,
    driving: boolean,
    hunt: boolean,
    near: Near,
    crash: (speed: number) => void,
    parked: Position | null = null,
    others: readonly Visitor[] = [],
    pursuit: Visitor & Moving = p,
  ) {
    if (active !== hunt) {
      active = hunt;
      police.forEach((c, i) => {
        if (hunt) spawn(c, i, pursuit);
        else c.body.visible = false;
      });
    }
    players.length = 0;
    observe(players, p, !driving, parked);
    for (const other of others) observe(players, other, !!other?.foot, other?.car);
    // A visitor can greet the nearest free resident. Local dialogue and
    // emergency avoidance always take precedence. No remote rewards are issued.
    for (const q of players)
      if (q.gesture) {
        const c = neighbor(q);
        if (!c || c.talkUntil > time) continue;
        if (!c.reply && !((c.greetAfter ?? 0) > time)) {
          const duration = q.gesture === 'dance' ? 5.5 : 1.9;
          c.reply = { x: q.x, z: q.z, action: q.gesture, start: time, end: time + duration };
          c.greetAfter = time + duration + 1.8;
        }
        if (c.reply && c.reply.action === q.gesture && c.reply.seen !== time) {
          c.reply.seen = time;
          c.reply.x = q.x;
          c.reply.z = q.z;
        }
      }
    if (active) for (const cop of police) observe(players, cop, false);
    crossings.length = 0;
    for (const c of crowd) if (c.crossing) crossings.push(c);
    hitDelay -= dt;
    let incident = null;
    for (const c of traffic) {
      const body = c.body;
      c.incident = Math.max(0, c.incident - dt);
      let braking = false,
        vx = 0,
        vz = 0;
      if (c.sign) {
        c.pullOver = Math.max(0, c.pullOver - dt);
        c.blocked = c.mode === 'yielding' && c.v < 0.8 ? c.blocked + dt : 0;
        c.plan -= dt;
        if (c.plan <= 0) {
          planDriver(c, time, traffic, crossings, players);
          c.plan = 0.09;
        }
        braking = c.v > c.target + 0.28 || (c.v < 0.4 && c.target === 0);
        c.v += clamp(c.target - c.v, -(c.hazard ? 13.8 : 8.6) * dt, 3.35 * dt);
        if (c.mode === 'queued') {
          // A vehicle initialized close to a stop line, or on a long frame,
          // must still come to rest before its front bumper crosses the line.
          const u = lanePos(c, c);
          const gap = Math.ceil((c.sign * u) / 90) * 90 - c.sign * u - stopLine;
          if (gap > -0.2 && gap < 0.03 + c.v * dt) c.v = 0;
        }
        const across =
          clamp((c.lateral - laneSide(c, c)) * 1.35, -1.86, 1.86) * Math.min(1, c.v / (c.passing ? 2.98 : 4));
        vx = c.along ? across : c.sign * c.v;
        vz = c.along ? c.sign * c.v : across;
        if (c.v > 0.1) c.yaw = Math.atan2(vx, -vz);
        c.z += vz * dt;
        c.x += vx * dt;
        if (c.along && c.z > south + 6) c.z = north - 5.99;
        if (c.along && c.z < north - 6) c.z = south + 5.99;
        if (!c.along && c.x > east + 5) c.x = west - 4.99;
        if (!c.along && c.x < west - 5) c.x = east + 4.99;
      }
      const d = dist(p, c);
      c.braking = braking || c.incident > 0;
      body.visible = d < 245;
      if (!body.visible) continue;
      if (driving && d < 4.95) {
        const impact = collide(p, c, vx, vz);
        if (impact > 4 && hitDelay <= 0) {
          crash(impact);
          hitDelay = 0.62;
          incident = c;
        }
      }
      body.position.set(c.x, 0, c.z);
      body.rotation.y = -c.yaw;
      body.userData.update(dt, c.v, 0, c.braking, time);
    }
    grid.clear();
    for (let i = 0; i < crowd.length; i++) {
      const c = crowd[i]!,
        key = cell(c.x, c.z);
      next[i] = grid.get(key) ?? -1;
      grid.set(key, i);
    }
    for (const c of crowd) walkCrowd(c, p, dt, time, driving, traffic, incident, players, grid, crowd, next);
    let range = Infinity;
    if (active) {
      for (let i = 0; i < police.length; i++) {
        const d = pursue(police[i]!, i, dt, time, pursuit, near, police, traffic, spawn);
        range = Math.min(d, range);
      }
    }
    return range;
  }
  function neighbor(p: Point) {
    let who = null,
      d = 2.55;
    for (const c of crowd)
      if (!c.crossing && !c.alert && Math.abs((c.across ? c.z : c.x) - c.road) > 9.35) {
        const r = dist(c, p);
        if (r < d) {
          d = r;
          who = c;
        }
      }
    return who;
  }
  // Remember the individual witness for the visit, without saving a city snapshot.
  function ask(g: Game) {
    const c = neighbor(g.p);
    if (!c) return;
    const again = g.time - c.asked < 24;
    c.asked = g.time;
    c.talkUntil = g.time + 4.2;
    let text;
    if (g.time - c.witness < 32) text = t('刚才吓我一跳。过路口可得慢点！');
    else if (again && c.local >= 58 && !g.goal) {
      const q = landmarks.reduce((best, o) => (dist(c, o) < dist(c, best) ? o : best));
      text =
        dist(c, q) < 60
          ? t('这儿就是{place}，拍照记得往后退几步。', { place: t(q.name) })
          : t('去{place}看看吧，离这儿约 {distance} 米。', {
              place: t(q.name),
              distance: Math.round(dist(c, q)),
            });
    } else if (again)
      text = t(
        g.save.weather === 2
          ? '躲躲雨吧，路口转弯先松油门。'
          : g.save.night
            ? '今晚的摩天轮亮得很，去海边看看吧。'
            : '听见潮声了吗？顺着声音往东走就到海滩。',
      );
    else if (g.goal) {
      const nearby = dist(c, g.goal);
      text =
        nearby < 8
          ? t('就在旁边，找找门前的光圈。')
          : t('朝{dir}走，离这里还有大约 {distance} 米。', {
              dir: compassName(angle(c, g.goal)),
              distance: Math.round(nearby),
            });
    } else {
      const tape = tapes
        .filter((_, i) => !g.save.tapes.includes(i))
        .sort((a, b) => dist(c, a) - dist(c, b))[0];
      if (tape) {
        text = t('我见过一盘粉色磁带，给你标在地图上了。');
        g.goal = tape;
      } else text = t('十二盘都集齐了？今晚去海风电台点首歌吧。');
    }
    return residentSpeech(c, text);
  }
  return {
    update,
    neighbor,
    ask,
    traffic,
    crowd,
    police,
    reset: () => {
      active = false;
      police.forEach((c) => (c.body.visible = false));
    },
  };
}
export function markers(scene: T.Scene, save: SessionSave) {
  const group = new T.Group(),
    ring = new T.Group();
  group.add(ring);
  scene.add(group);
  const outline = new T.MeshBasicMaterial({
    color: 0xffdd48,
    transparent: true,
    opacity: 0.95,
    side: T.DoubleSide,
    depthWrite: false,
  });
  const circle = new T.Mesh(new T.RingGeometry(10.95, 11.35, 60), outline);
  circle.rotation.x = -PI / 2;
  circle.position.y = 0.06;
  ring.add(circle);
  const veil = new T.Mesh(
    new T.CylinderGeometry(11.17, 11.17, 3.3, 60, 1, true),
    new T.ShaderMaterial({
      transparent: true,
      side: T.DoubleSide,
      depthWrite: false,
      vertexShader:
        'varying float v; void main(){v=uv.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'varying float v;void main(){gl_FragColor=vec4(1.,.78,.17,.36*(1.-v)*(1.-v));}',
    }),
  );
  veil.position.y = 1.68;
  ring.add(veil);
  const objects = tapes.map((pt) => {
    const g = new T.Group();
    const neon = new T.MeshBasicMaterial({ color: '#ff5bdd' }),
      dark = new T.MeshBasicMaterial({ color: '#210d31' }),
      mint = new T.MeshBasicMaterial({ color: '#b8fff4' });
    function box(w: number, h: number, d: number, y: number, mat: T.Material, x = 0) {
      const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, 0);
      g.add(m);
    }
    box(1.13, 0.76, 0.19, 0, neon);
    box(0.93, 0.4, 0.2, 0.065, dark);
    box(0.38, 0.033, 0.212, 0.06, neon);
    box(0.63, 0.08, 0.21, -0.245, dark);
    for (let x of [-0.253, 0.253]) {
      let m = new T.Mesh(new T.CylinderGeometry(0.106, 0.106, 0.21, 12), mint);
      m.position.set(x, 0.06, 0);
      m.rotation.x = PI / 2;
      g.add(m);
    }
    g.position.set(pt.x, 1.42, pt.z);
    group.add(g);
    return g;
  });
  const update = (p: Point, q: Point | null, time: number, collect: (i: number) => void) => {
    ring.visible = !!q;
    if (q) ring.position.set(q.x, level(q.x, q.z), q.z);
    objects.forEach((g, i) => {
      const d = dist(p, tapes[i]!);
      g.visible = d < 110 && !save.tapes.includes(i);
      if (!g.visible) return;
      g.rotation.y = time * 1.66;
      g.position.y = 1.55 + 0.24 * Math.sin(time * 3 + i);
      if (d < 3.8) {
        collect(i);
        g.visible = false;
      }
    });
  };
  // Both local encounters share one sign. Paint it on discovery and on a
  // change in the saved outcome. No canvas allocation during ordinary driving.
  let sign: T.Sprite | undefined;
  let previous = '';
  update.encounter = (id: Encounter | null) => {
    if (!id) {
      if (sign) sign.visible = false;
      return;
    }
    const done = save.lantern?.seen.includes(id) ?? false;
    if (!sign) {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 128;
      const map = new T.CanvasTexture(canvas);
      map.colorSpace = T.SRGBColorSpace;
      sign = new T.Sprite(new T.SpriteMaterial({ map, depthWrite: false }));
      sign.scale.set(2.35, 1.175, 1);
      group.add(sign);
    }
    sign.visible = true;
    const key = id + Number(done);
    if (previous === key) return;
    previous = key;
    const { x, z } = stops[id];
    sign.position.set(x - 5.4, 2.1, z);
    const map = sign.material.map!;
    const c = (map.image as HTMLCanvasElement).getContext('2d')!;
    c.fillStyle = '#152733';
    c.fillRect(0, 0, 256, 128);
    c.strokeStyle = c.fillStyle = done ? '#92ffdc' : '#ffd887';
    c.lineWidth = 6;
    c.strokeRect(7, 7, 242, 114);
    c.font = 'bold 62px sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(id === 'wind' ? (done ? '→  →' : '△  ◇') : done ? '←  ✓' : '‹  ◉  ›', 128, 64);
    map.needsUpdate = true;
  };
  update.veil = veil;
  update.show = (visible: boolean) => (group.visible = visible);
  return update;
}
export function trails(scene: T.Scene) {
  const m = new T.MeshBasicMaterial({ color: 0x241725, transparent: true, opacity: 0.48, depthWrite: false });
  const geo = new T.PlaneGeometry(0.23, 1);
  const mesh = new T.InstancedMesh(geo, m, 256);
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  const dummy = new T.Object3D();
  let last: Point[] = [],
    i = 0;
  return (p: Position, draw: boolean) => {
    if (!draw) {
      last = [];
      return;
    }
    for (const side of [0, 1]) {
      const dx = Math.sin(p.yaw),
        dz = -Math.cos(p.yaw),
        k = side ? 0.85 : -0.85;
      const pt = { x: p.x - dx * 1.49 - dz * k, z: p.z - dz * 1.49 + dx * k };
      if (last[side]) {
        const length = dist(pt, last[side]);
        dummy.position.set((pt.x + last[side].x) / 2, level(pt.x, pt.z) + 0.027, (pt.z + last[side].z) / 2);
        dummy.rotation.set(-PI / 2, -angle(last[side], pt), 0, 'YXZ');
        dummy.scale.set(1, length + 0.08, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i++ % 256, dummy.matrix);
        mesh.count = Math.min(i, 256);
        mesh.instanceMatrix.needsUpdate = true;
      }
      last[side] = pt;
    }
  };
}

export { collide };
