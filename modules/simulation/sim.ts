export interface Point {
  x: number;
  z: number;
}
export interface Position extends Point {
  yaw: number;
}
export interface Moving extends Position {
  speed: number;
}
export type Car = (typeof cars)[number];
export type Vehicle = ReturnType<typeof initialVehicle> & { contact?: { side: number; lead: number } | null };
export interface Obstacle extends Point {
  post?: boolean;
  w: number;
  d: number;
  h?: number;
}
type Body = Moving & Partial<Pick<Vehicle, 'steeringOffset' | 'slide' | 'yawRate' | 'pitch' | 'contact'>>;
type Handling = typeof handling.sport;
export interface Controls {
  steer?: number;
  gas?: number;
  brake?: number;
  handbrake?: boolean;
  boost?: boolean;
}
export type Run = ReturnType<typeof startRun>;
export interface Save {
  cash: number;
  owned: boolean[];
  selected: number;
  colors: number[];
  records: Record<string, number>;
  tapes: number[];
  quality: number;
  audio: boolean;
  radio: number;
  night: boolean;
  weather?: number;
  story?: unknown;
  social?: unknown;
  stamps?: unknown;
}

export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
export const angle = (a: Point, b: Point) => Math.atan2(b.x - a.x, a.z - b.z);
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const damp = (a: number, b: number, k: number, dt: number) => b + (a - b) * Math.exp(-dt * k);
export const cityBounds = Object.freeze({
  west: -1620,
  east: 0,
  north: -720,
  south: 720,
  verge: 13,
  beach: 45,
});
// World map points double as directions for residents in the expanded districts.
export const destinations = [
  { name: '云港机场', x: -1395, z: -495, approach: { x: -1350, z: -495 } },
  { name: '滨河双塔', x: -1305, z: -45, approach: { x: -1260, z: -45 } },
  { name: '赤岩拱门', x: -1395, z: 495, approach: { x: -1350, z: 495 } },
  { name: '海角风电场', x: -675, z: -675, approach: { x: -630, z: -675 } },
  { name: '南湾度假村', x: -405, z: 675, approach: { x: -360, z: 675 } },
];
export const landmarks = [
  { name: '北岬货港', x: -1035, z: -495, approach: { x: -990, z: -495 } },
  { name: '灯塔海岸', x: -45, z: -495, approach: { x: 0, z: -495 } },
  { name: '西桥球场', x: -765, z: -135, approach: { x: -720, z: -135 } },
  { name: '长风公园', x: -1035, z: -45, approach: { x: -990, z: -45 } },
  { name: '南湾泳场', x: -45, z: 495, approach: { x: 0, z: 495 } },
  ...destinations,
];
export const cars = [
  { name: 'Veloce 88', type: 'sport', price: 0, v: 49, acc: 12, turn: 1.75, desc: '中置跑车 · 收放自如' },
  { name: 'Ridge GT', type: 'suv', price: 1800, v: 43, acc: 11, turn: 1.9, desc: '全地形车 · 沙滩疾驰' },
  { name: 'Comet S', type: 'coupe', price: 3200, v: 56, acc: 14, turn: 1.69, desc: '双门轿跑 · 强劲加速' },
];
export const paints = ['#ef3524', '#ffb31a', '#04aead', '#2664e9', '#ca3676', '#efede3', '#232331'];
export const missions = [
  {
    name: '海岸试跑',
    mode: '街头赛',
    hint: '沿海岸大道驶向金色路标，依次穿过 5 个检查点。不限时，熟悉车子再提速。',
    reward: 900,
    path: [
      [0, -90],
      [0, -180],
      [-180, -180],
      [-180, 0],
      [0, 0],
    ],
  },
  {
    name: '午夜快递',
    mode: '限时送达',
    hint: '计时从发车开始。90 秒内送达老城，在直道上使用氮气冲刺。',
    limit: 90,
    reward: 1600,
    path: [
      [0, 0],
      [-90, 0],
      [-90, 180],
      [-360, 180],
      [-360, -90],
      [-450, -90],
      [-450, -270],
    ],
  },
  {
    name: '红线脱逃',
    mode: '警车追逐',
    hint: '穿过 7 个路口逃离封锁。低速时警车贴近会累积截停进度，提速或拉开距离可消退。',
    chase: true,
    reward: 2400,
    path: [
      [0, -90],
      [-180, -90],
      [-180, -270],
      [-450, -270],
      [-450, 90],
      [-270, 90],
      [-270, 270],
    ],
  },
  {
    name: '环湾耐力赛',
    mode: '限时环线',
    hint: '沿城区外环跑一圈，限时 135 秒。留意急弯与来往车流。',
    reward: 2800,
    limit: 135,
    path: [
      [0, -180],
      [0, -360],
      [-270, -360],
      [-540, -360],
      [-540, 0],
      [-540, 360],
      [-270, 360],
      [0, 360],
      [0, 90],
    ],
  },
].map((m) => ({ ...m, path: m.path.map(([x, z]) => ({ x: x!, z: z! })) }));
export const tapes = [
  [12, -118],
  [31, 141],
  [-132, 6],
  [-276, -142],
  [-314, 263],
  [-490, -263],
  [-529, 181],
  [-86, 329],
  [-360, -323],
  [28, -283],
  [-191, 46],
  [-405, 97],
].map(([x, z]) => ({ x: x!, z: z! }));
export const fresh = (): Save => ({
  cash: 1250,
  owned: [true, false, false],
  selected: 0,
  colors: [0, 2, 1],
  records: {},
  tapes: [],
  quality: 1,
  audio: true,
  radio: 0,
  night: false,
});
export function loadGame(storage: { getItem(key: string): string | null }): Save {
  try {
    const raw: unknown = JSON.parse(storage.getItem('sunset-bay-v1') ?? 'null');
    if (!raw || typeof raw !== 'object') return fresh();
    const d = raw as Partial<Save>;
    if (
      typeof d.cash !== 'number' ||
      typeof d.selected !== 'number' ||
      typeof d.quality !== 'number' ||
      typeof d.radio !== 'number' ||
      !Number.isInteger(d.cash) ||
      d.cash < 0 ||
      !Array.isArray(d.owned) ||
      !d.owned[0] ||
      !cars[d.selected] ||
      !d.owned[d.selected] ||
      !Array.isArray(d.colors) ||
      cars.some((_, i) => !paints[d.colors![i]!]) ||
      !Array.isArray(d.tapes) ||
      !d.records
    )
      return fresh();
    if (
      !Number.isInteger(d.selected) ||
      !d.owned.every((x) => typeof x === 'boolean') ||
      d.owned.length !== 3 ||
      !d.colors.every(Number.isInteger) ||
      new Set(d.tapes).size !== d.tapes.length ||
      d.tapes.some((i) => !Number.isInteger(i) || !tapes[i]) ||
      typeof d.records !== 'object' ||
      Array.isArray(d.records) ||
      Object.entries(d.records).some(
        ([i, t]) => String(+i) !== i || !missions[+i] || !Number.isFinite(t) || t <= 0,
      ) ||
      ![0, 1, 2].includes(d.quality) ||
      ![0, 1, 2].includes(d.radio) ||
      typeof d.audio !== 'boolean' ||
      (d.night !== undefined && typeof d.night !== 'boolean')
    )
      return fresh();
    return { ...fresh(), ...d };
  } catch {
    return fresh();
  }
}
export function district(p: Point) {
  if (p.x > 14) return '金砂海滩';
  if (p.x < -1080) return p.z < -180 ? '云港机场' : p.z > 180 ? '赤岩峡谷' : '滨河新城';
  if (p.z < -540) return '海角工业区';
  if (p.z > 540) return '南湾度假区';
  if (p.z < -360 && p.x > -270) return '灯塔海岸';
  if (p.z > 360 && p.x > -180) return '白帆南湾';
  if (p.z < -360 || (p.x < -540 && p.z < -270)) return '北岬货港';
  if (p.z > 360 || (p.x < -540 && p.z > 180)) return '松岭花园';
  if (p.x < -900) return '长风公园';
  if (p.x < -540) return '西桥广场';
  if (p.x > -41) return '海岸大道';
  if (p.z > 213) return '棕榈南区';
  if (p.z < -224) return '北港新区';
  return p.x < -337 ? '老城西街' : '日耀中心';
}
export function projectRoad(p: Point) {
  let x = clamp(p.x, cityBounds.west, cityBounds.east),
    z = clamp(p.z, cityBounds.north, cityBounds.south),
    a = Math.round(x / 90) * 90,
    b = Math.round(z / 90) * 90;
  return Math.abs(x - a) < Math.abs(z - b) ? { x: a, z } : { x, z: b };
}
const multiple = (x: number) => Math.abs(Math.round(x / 90) * 90 - x) < 0.001;
function ends(p: Point) {
  const low = (x: number) => Math.floor(x / 90) * 90,
    high = (x: number) => Math.ceil(x / 90) * 90;
  return [
    { x: low(p.x), z: low(p.z) },
    { x: high(p.x), z: high(p.z) },
  ];
}
export function route(p: Point, q: Point | null | undefined) {
  if (!q) return [];
  const a = projectRoad(p),
    b = projectRoad(q);
  let best: Point[] = [],
    len = Infinity;
  if ((multiple(a.x) && a.x === b.x) || (multiple(a.z) && a.z === b.z)) best = [p, a, b, q];
  else
    for (const u of ends(a))
      for (const v of ends(b)) {
        let length = dist(a, u) + Math.abs(u.x - v.x) + Math.abs(u.z - v.z) + dist(b, v);
        if (length >= len) continue;
        len = length;
        best = [p, a, u, a.x === u.x ? { x: u.x, z: v.z } : { x: v.x, z: u.z }, v, b, q];
      }
  return best.filter((pt, i) => !i || dist(pt, best[i - 1]!) > 0.01);
}
export function span(path: Point[]) {
  let d = 0;
  for (let i = 1; i < path.length; i++) d += dist(path[i - 1]!, path[i]!);
  return d;
}
// Distances are metres. Grip and brake are effective accelerations, tuned
// for the short city blocks. The tire model resolves each axle separately.
const handling = {
  sport: {
    front: 0.48,
    driveFront: 0.08,
    grip: 30.5,
    inertia: 1.87,
    height: 0.45,
    brake: 23.8,
    rpm: 7520,
    shift: 0.116,
    rollHz: 2.7,
    damping: 0.74,
    wheelLock: 0.644,
    response: 1,
  },
  suv: {
    front: 0.55,
    driveFront: 0.43,
    grip: 26.8,
    inertia: 2.26,
    height: 0.68,
    brake: 21.4,
    rpm: 6390,
    shift: 0.181,
    rollHz: 1.93,
    damping: 0.69,
    wheelLock: 0.638,
    response: 0.89,
  },
  coupe: {
    front: 0.52,
    driveFront: 0.03,
    grip: 32,
    inertia: 1.98,
    height: 0.49,
    brake: 24.6,
    rpm: 7740,
    shift: 0.093,
    rollHz: 2.49,
    damping: 0.77,
    wheelLock: 0.63,
    response: 1.045,
  },
};
const ratios = [0, 0.251, 0.408, 0.58, 0.756, 0.931, 1.175];
const ramp = (x: number, low: number, high: number) => {
  const a = clamp((x - low) / (high - low), 0, 1);
  return a * a * (3 - 2 * a);
};

function gearbox(p: Vehicle, v: number, spec: Handling, car: Car, dt: number) {
  const previous = p.gear;
  const speed = v / car.v;
  p.shifting = Math.max(0, p.shifting - dt);
  p.shiftGuard = Math.max(0, p.shiftGuard - dt);
  if (p.speed < -0.18) p.gear = -1;
  // A light trigger squeeze must still take up first gear for parking.
  // Neutral is selected only as the throttle falls back below rolling drag.
  else if (v < 0.18 && p.throttle < 0.018) p.gear = 0;
  else if (previous < 1) p.gear = 1;
  else if (!p.shifting) {
    // Lift early on part throttle, kick down when the accelerator is opened.
    // A small dead band and dwell timer prevent hunting around a shift point.
    const demand = ramp(p.throttle, 0.13, 0.83);
    const up = ratios[previous]! * (0.69 + 0.274 * demand);
    const down = ratios[previous - 1]! * (0.5 + 0.272 * demand);
    const hold = p.drift > 0.21 || p.lock > 0.24;
    if (previous < 6 && !hold && speed > up && (!p.shiftGuard || speed > ratios[previous]!)) p.gear++;
    else if (previous > 1 && speed < down && (!p.shiftGuard || speed < down * 0.74)) p.gear--;
  }
  if (p.gear !== previous) {
    p.shiftDirection = 0;
    p.shifting = p.shiftGuard = 0;
    if (previous > 0 && p.gear > 0) {
      p.shiftDirection = Math.sign(p.gear - previous);
      p.shifting = spec.shift;
      p.shiftGuard = spec.shift + 0.17;
    }
  }
  if (!p.shifting) p.shiftDirection = 0;
  const phase = 1 - p.shifting / spec.shift;
  const shiftPulse = p.shifting ? Math.sin(Math.PI * phase) ** 2 : 0;
  p.clutch = p.gear === 0 ? 0 : 1 - shiftPulse * (p.shiftDirection < 0 ? 0.48 : 0.64);
  const ratio = p.gear === 0 ? 0 : p.gear < 0 ? v / 14.5 : speed / ratios[p.gear]!;
  const blip = p.shiftDirection < 0 ? shiftPulse * 385 : 0;
  const revs = 850 + (spec.rpm - 850) * ratio * (1 + 0.36 * p.rearSpin) + blip;
  const launch = 850 + 1230 * p.throttle + 620 * p.rearSpin;
  const target = Math.max(revs, launch) + p.slip * p.throttle * 410;
  p.rpm = damp(p.rpm, clamp(target, 850, spec.rpm), p.shiftDirection < 0 ? 25 : 20, dt);
}

// The contact patch does not develop its full cornering force immediately.
// Relaxation length varies by axle, and a sliding tire retains less adhesion.
function tireForce(angle: number, stiffness: number, falloff: number) {
  return Math.tanh(angle * stiffness) * (1 - falloff * ramp(Math.abs(angle), 0.21, 0.61));
}
function suspension(p: Vehicle, spec: Handling, lateral: number, dt: number) {
  // Two damped rotational springs allow chassis rebound as the input comes
  // off. Only the sprung body moves. Wheel contact remains at road level.
  const w = spec.rollHz * 2 * Math.PI;
  const rollTarget = clamp(lateral / 26, -1, 1) * 0.086 * spec.height;
  const pitchTarget = clamp(p.accel / 22, -1, 1) * 0.05 * spec.height;
  p.rollRate += ((rollTarget - p.roll) * w * w - 2 * spec.damping * w * p.rollRate) * dt;
  p.pitchRate += ((pitchTarget - p.pitch) * w * w * 1.32 - 2.34 * spec.damping * w * p.pitchRate) * dt;
  p.roll += p.rollRate * dt;
  p.pitch += p.pitchRate * dt;
}

const maxSlide = 0.73;
// Allow a small transient deflection from contact even at full drift.
// The next tire step returns to its regular limit.
const contactLimit = maxSlide + 0.06;
function integrate(
  p: Vehicle,
  car: Car,
  dt: number,
  input: number,
  gas: number,
  back: number,
  handbrake: boolean,
  nitro: boolean,
) {
  const spec = handling[car.type as keyof typeof handling] || handling.sport;
  const old = p.speed,
    v = Math.abs(old),
    direction = Math.sign(old);
  const sand = p.x > 14 && car.type !== 'suv';
  const mu = (sand ? 0.64 : 1) * (1 - 0.285 * p.wet);
  // The opposing pedal brakes proportionally. At rest, overlapping pedals
  // hold the car until the driver releases one to choose a direction.
  const pressure = old > 0 ? back : old < 0 ? gas : Math.min(gas, back);
  const service = pressure > 0;
  p.brakePressure = damp(p.brakePressure, pressure, pressure ? 25 : 39, dt);
  const pedal = pressure * 0.41 + Math.min(pressure, p.brakePressure) * 0.59;
  p.braking = service || handbrake;
  p.handbrake = handbrake;
  p.lock = damp(p.lock, handbrake ? 1 : 0, handbrake ? 34 : 15, dt);
  const counter = input * p.slide < -0.052;
  const roadSpeed = ramp(v, 8, 46);
  // Fade in quicker reversals with speed and stick travel. Keep the original
  // parking response and normal turn-in once the wheels cross centre.
  const turnRate = (13 - 5 * roadSpeed) * spec.response;
  const returnRate = 16 + 3 * roadSpeed;
  const reversal = input * p.steer < 0 ? ramp(v, 30, 45) * Math.abs(input) : 0;
  const response = !input ? returnRate : counter ? 21 : turnRate + (returnRate - turnRate) * reversal;
  // Reduce sensitivity near the centre on a stick, without sacrificing lock.
  const rackInput = input * (0.73 + 0.27 * input * input);
  p.steer = damp(p.steer, rackInput, response, dt);
  p.throttle = damp(p.throttle, service ? 0 : gas || back, gas ? 19 : 26, dt);
  p.boost = nitro && gas > 0 && !back && !handbrake && old >= 0 && p.nitro > 0.00001;
  if (p.boost) {
    p.nitro = Math.max(0, p.nitro - dt * 0.25);
    p.cool = 1.3;
  } else {
    p.cool = Math.max(0, p.cool - dt);
    if (!p.cool) p.nitro = Math.min(1, p.nitro + dt * 0.1);
  }
  gearbox(p, v, spec, car, dt);
  const traction = Math.min(1, mu * (1.16 + 0.22 * ramp(v, 4, 21)));
  const transfer = 1 - 0.12 * ramp(p.slip, 0.18, 0.76) * (1 - p.lock);
  const rev = p.rpm / spec.rpm;
  const torqueCurve = 0.98 + 0.068 * ramp(rev, 0.16, 0.55) - 0.069 * ramp(rev, 0.68, 1);
  const torque = car.acc * (1 - (0.35 * v) / car.v) * torqueCurve * p.clutch;
  // Lift-off drag spends longitudinal grip on the driven axle.
  const engineDrag = direction * Math.min(v / dt, 6.55 * p.throttle * traction);
  let driveForce = service
    ? 0
    : gas
      ? torque * p.throttle * traction * transfer
      : back
        ? -6.55 * p.throttle * traction
        : -engineDrag;
  if (p.boost) driveForce += 15;
  driveForce *= 1 - 0.57 * p.lock;
  const rolling = (gas || back ? 0.21 : 3.18) + 0.00236 * v * v + (sand ? 0.61 * v : 0);
  const cornering = clamp((Math.abs(p.lateralG) * 9.81) / (spec.grip * mu), 0, 0.96);
  const absLimit = Math.sqrt(1 - 0.36 * cornering ** 2);
  const footBrake = service ? 2.97 * (1 - pedal) + spec.brake * (0.22 + 0.78 * mu) * pedal * absLimit : 0;
  // A rolling rear axle progressively locks instead of snapping the vehicle
  // sideways in one step. Limit deceleration when the tires are already sliding.
  const parkingBrake = handbrake
    ? (6.9 + 9.7 * p.lock) * mu * (1 - 0.21 * p.drift) + (service ? 2.97 : 0)
    : 0;
  const braking = Math.max(footBrake, parkingBrake);
  const scrub = Math.min(v * 0.45, 3.8) * p.slip;
  const loss = rolling + braking + scrub;
  const speedCap = car.v + (p.boost ? 13 : Math.max(0, v - car.v - 7 * dt));
  const driven = old + driveForce * dt;
  p.speed = clamp(Math.sign(driven) * Math.max(0, Math.abs(driven) - loss * dt), -11, speedCap) || 0;
  p.accel = damp(p.accel, (p.speed - old) / dt, 11, dt);

  const L = 2.72,
    frontArm = L * (1 - spec.front),
    rearArm = L * spec.front;
  const load = clamp(spec.front - (p.accel * spec.height) / (L * 34), 0.31, 0.728);
  p.frontLoad = load;
  // Resolve the outside/inside load separately. As a tire loads up, its
  // grip grows sublinearly. The pair produces less grip than at equal load.
  const transferSide = clamp((p.lateralG * 9.81 * spec.height) / (1.68 * 33), -0.32, 0.32);
  p.leftLoad = 0.5 + transferSide;
  p.rightLoad = 0.5 - transferSide;
  const loadFactor = (Math.sqrt(2 * p.leftLoad) + Math.sqrt(2 * p.rightLoad)) * 0.5;
  const grip = spec.grip * mu * loadFactor;
  const speedTurn = (car.turn * Math.tanh(v / 5.2)) / (1 + 0.00053 * v * v);
  const lockLimit = Math.min(spec.wheelLock, Math.atan((L * speedTurn) / Math.max(0.01, v)));
  p.rack = p.steer * (v < 0.25 ? spec.wheelLock : lockLimit);
  const fwd = Math.max(3, v);
  const lateral = -Math.sin(p.slide) * old;
  const dynamic = ramp(v, 3.4, 9);
  const frontSlip = direction * p.rack - Math.atan2(lateral + frontArm * p.yawRate, fwd);
  const rearSlip = -Math.atan2(lateral - rearArm * p.yawRate, fwd);
  p.frontSlip = damp(p.frontSlip, frontSlip * dynamic, Math.max(36, v / 0.325), dt);
  p.rearSlip = damp(p.rearSlip, rearSlip * dynamic, Math.max(32, v / 0.395), dt);
  const drive = Math.abs(driveForce);
  const bias = clamp(0.56 + 0.54 * (load - spec.front), 0.5, 0.72);
  const frontRequest = footBrake * bias + spec.driveFront * drive;
  const rearRequest = Math.max(footBrake * (1 - bias), parkingBrake) + (1 - spec.driveFront) * drive;
  const frontUse = clamp(frontRequest / (grip * load), 0, 0.933);
  const rearUse = clamp(rearRequest / (grip * (1 - load)), 0, 0.953);
  p.frontUse = frontUse;
  p.rearUse = rearUse;
  const excess = ramp(rearUse, 0.69, 0.95);
  const spinDemand = gas && !service ? (1 - spec.driveFront) * p.throttle * excess * (1 - p.lock) : 0;
  p.rearSpin = damp(p.rearSpin, spinDemand, spinDemand > p.rearSpin ? 14 : 10, dt);
  const frontPeak = grip * load * Math.sqrt(1 - frontUse ** 2);
  const rearPeak = grip * (1 - load) * Math.sqrt(1 - rearUse ** 2) * (1 - 0.62 * p.lock);
  const front = frontPeak * tireForce(p.frontSlip, 9.8, 0.13);
  const rear = rearPeak * tireForce(p.rearSlip, 10.65, 0.18);
  const requested = p.steer * speedTurn * direction;
  const parking = (old * Math.tan(p.rack)) / L;
  const yawMoment = (frontArm * front * Math.cos(p.rack) - rearArm * rear) / spec.inertia;
  const yawTarget = (1 - dynamic) * parking + dynamic * requested * (1 + 0.53 * p.lock) * (0.72 + 0.28 * mu);
  const assist = counter ? 11 : 7.35 - 1.95 * p.lock;
  const turnAccel = dynamic * yawMoment + (yawTarget - p.yawRate) * (assist + (1 - dynamic) * 13);
  p.yawRate = clamp(p.yawRate + turnAccel * dt, -2.85, 2.85) * ramp(v, 0, 0.32);
  const sideForce = front + rear;
  const lateralAccel = dynamic * sideForce + (1 - dynamic) * old * p.yawRate;
  p.lateralG = damp(p.lateralG, lateralAccel / 9.81, 24, dt);
  const rotate = p.yawRate - (sideForce * direction) / fwd;
  const sustain = p.drift * p.throttle * (1 - spec.driveFront);
  const restore = counter ? 8.1 : (input ? 3.2 : 6.9) * (1 - 0.6 * p.lock) * (1 - 0.37 * sustain);
  p.slide = clamp(p.slide + (dynamic * rotate - restore * p.slide) * dt, -maxSlide, maxSlide) * ramp(v, 0, 1);
  p.drift = damp(p.drift, ramp(Math.abs(p.slide), 0.105, 0.42) * ramp(v, 5, 14), 14, dt);
  p.slip = damp(
    p.slip,
    ramp(v, 3, 10) *
      Math.max(
        0.82 * p.lock,
        0.47 * p.rearSpin,
        ramp(Math.abs(p.rearSlip), 0.085, 0.41),
        0.58 * ramp(Math.abs(p.frontSlip), 0.14, 0.44),
      ),
    16,
    dt,
  );
  suspension(p, spec, lateralAccel, dt);
  p.yaw = wrap(p.yaw + p.yawRate * dt);
  p.steeringOffset = (1 - dynamic) * Math.atan((rearArm * Math.tan(p.rack)) / L);
  const heading = p.yaw + travelAngle(p);
  p.x += Math.sin(heading) * p.speed * dt;
  p.z -= Math.cos(heading) * p.speed * dt;
}

export function drive(
  p: Vehicle,
  keys: ReadonlySet<string>,
  dt: number,
  car: Car,
  wet = 0,
  pad: Controls | null = null,
) {
  if (!(dt > 0) || !Number.isFinite(dt)) return;
  const up = keys.has('KeyW') || keys.has('ArrowUp');
  const down = keys.has('KeyS') || keys.has('ArrowDown');
  const left = keys.has('KeyA') || keys.has('ArrowLeft');
  const right = keys.has('KeyD') || keys.has('ArrowRight');
  const reading = (value: number | undefined, low = 0) =>
    typeof value === 'number' && Number.isFinite(value) ? clamp(value, low, 1) : 0;
  const turn = left || right ? +right - +left : reading(pad?.steer, -1);
  const back = up || down ? +down : reading(pad?.brake);
  const gas = up || down ? +up : reading(pad?.gas);
  const handbrake = keys.has('Space') || !!pad?.handbrake;
  const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') || !!pad?.boost;
  p.wet = reading(wet);
  const n = Math.max(1, Math.ceil(dt * 360 - 1e-8));
  for (let i = 0; i < n; i++) integrate(p, car, dt / n, turn, gas, back, handbrake, boost);
}
export function vehicle(x = 4, z = 45, yaw = 0): Vehicle {
  return initialVehicle(x, z, yaw);
}
function initialVehicle(x: number, z: number, yaw: number) {
  return {
    x,
    z,
    yaw,
    speed: 0,
    steer: 0,
    slide: 0,
    steeringOffset: 0,
    boost: false,
    nitro: 1,
    cool: 0,
    braking: false,
    rack: 0,
    yawRate: 0,
    slip: 0,
    throttle: 0,
    accel: 0,
    handbrake: false,
    wet: 0,
    gear: 0,
    rpm: 850,
    shifting: 0,
    roll: 0,
    pitch: 0,
    brakePressure: 0,
    lateralG: 0,
    frontLoad: 0.48,
    frontSlip: 0,
    rearSlip: 0,
    clutch: 0,
    shiftGuard: 0,
    shiftDirection: 0,
    rearSpin: 0,
    lock: 0,
    drift: 0,
    leftLoad: 0.5,
    rightLoad: 0.5,
    frontUse: 0,
    rearUse: 0,
    rollRate: 0,
    pitchRate: 0,
  };
}

export function grid(colliders: Obstacle[]) {
  const buckets = new Map<number, Obstacle[]>();
  for (const ob of colliders) {
    const { x, z, w, d } = ob;
    for (let i = Math.floor((x - w / 2) / 30); i <= Math.floor((x + w / 2) / 30); i++)
      for (let j = Math.floor((z - d / 2) / 30); j <= Math.floor((z + d / 2) / 30); j++) {
        const key = i * 100 + j;
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key)!.push(ob);
      }
  }
  return (x: number, z: number, r = 3) => {
    const out = [];
    for (let i = Math.floor((x - r) / 30); i <= Math.floor((x + r) / 30); i++)
      for (let j = Math.floor((z - r) / 30); j <= Math.floor((z + r) / 30); j++) {
        const found = buckets.get(i * 100 + j);
        if (found) out.push(...found);
      }
    return out;
  };
}
// Signed angle from the body to the direction used by integration. Police
// cars have neither slip nor a low-speed steering offset.
function travelAngle(p: Body) {
  return (p.steeringOffset ?? 0) - (p.slide ?? 0);
}

// In body coordinates the outward normal is (forward, right). At a contact
// displaced along the chassis, rotation also contributes to closing speed.
export function carContact(p: Body, forward: number, right: number, offset: number, otherSpeed = 0) {
  const angle = travelAngle(p);
  const along = p.speed * Math.cos(angle);
  const across = p.speed * Math.sin(angle);
  const arm = offset * right;
  const normal = along * forward + across * right;
  const hit = otherSpeed - normal - (p.yawRate ?? 0) * arm;
  if (hit <= 1e-6) return null;
  return { hit, forward, right, offset, arm, normal, along, across };
}

export function respondToContact(
  p: Body,
  contact: ReturnType<typeof carContact> | null | undefined,
  traffic = false,
) {
  if (!contact) return 0;
  const { hit, forward, right, offset, arm, normal, along, across } = contact;
  // Remove inward velocity, preserving momentum along the wall. Rotation
  // alone should never launch a stationary car. Traffic yields on impact.
  const impulse = traffic ? hit * 0.84 : Math.max(0, -normal);
  const longitudinal = along + impulse * forward;
  const lateral = across + impulse * right;
  if (p.yawRate !== undefined && Number.isFinite(p.yawRate)) {
    if (impulse > 0) {
      const sign = Math.sign(traffic ? longitudinal : p.speed) || 1;
      const angle = Math.atan2(lateral * sign, longitudinal * sign);
      const slide = (p.steeringOffset ?? 0) - angle;
      const tangentSpeed = Math.hypot(longitudinal, lateral);
      const bend = tangentSpeed < 1e-6 ? Math.PI / 2 : Math.abs(slide);
      if (traffic) {
        // A lateral nudge from a passing car can't produce forward drive.
        p.slide = clamp(slide, -maxSlide, maxSlide);
        p.speed = longitudinal / Math.cos(travelAngle(p));
      } else if (bend < contactLimit) {
        // Fade to rest as the wall tangent leaves the slip envelope.
        // Clipping the angle alone sends the car straight back into the wall.
        // A car already sliding parallel to the wall needs little correction.
        const existing = clamp(Math.sign(slide) * (p.slide ?? 0), 0, maxSlide);
        const fadeFrom = contactLimit - 0.37 * (contactLimit - existing);
        p.speed = sign * tangentSpeed * (1 - ramp(bend, fadeFrom, contactLimit));
        p.slide = slide;
      } else {
        p.speed *= -0.16 * ramp(bend, contactLimit, 1.14);
      }
    }
    p.yawRate = clamp(p.yawRate * 0.67 + arm * hit * 0.046, -1.8, 1.8);
    p.pitch = clamp(forward * hit * 0.0015, -0.025, 0.025);
    p.contact = { side: -right, lead: offset - forward };
  } else p.speed *= Math.abs(forward) > 0.75 ? -0.16 : 1 - forward * forward;
  return hit;
}

export function resolve(p: Body, near: readonly Obstacle[], onFoot = false) {
  let strongest: ReturnType<typeof carContact> | null = null,
    deepest = 0;
  const radius = onFoot ? 0.32 : 1,
    dx = Math.sin(p.yaw),
    dz = -Math.cos(p.yaw);
  // A second obstacle can push a disc back into the first. Iterate position
  // constraints only while penetrating, with a hard cap for tight spaces.
  for (let pass = 0; pass < 16; pass++) {
    const startX = p.x,
      startZ = p.z;
    for (const t of onFoot ? [0] : [0, 1.24, -1.24]) {
      // Test all three discs at the original pose. Moving the nose out of a
      // wall must not hide a faster contact at the tail (or vice versa).
      const x = startX + t * dx,
        z = startZ + t * dz;
      function move(mx: number, mz: number) {
        const depth = Math.hypot(mx, mz);
        if (!depth) return;
        const nx = mx / depth,
          nz = mz / depth;
        const push = Math.max(0, depth - (p.x - startX) * nx - (p.z - startZ) * nz);
        p.x += push * nx;
        p.z += push * nz;
        if (!pass && !onFoot && depth > 0.00001) {
          const contact = carContact(p, nx * dx + nz * dz, nx * -dz + nz * dx, t);
          if (
            contact &&
            (!strongest ||
              contact.hit > strongest.hit + 1e-6 ||
              (Math.abs(contact.hit - strongest.hit) < 1e-6 && depth > deepest + 1e-6))
          ) {
            strongest = contact;
            deepest = depth;
          }
        }
      }
      const { west, beach, north, south, verge } = cityBounds;
      move(clamp(x, west - verge + radius, beach - radius) - x, 0);
      move(0, clamp(z, north - verge + radius, south + verge - radius) - z);
      for (const ob of near) {
        const w = ob.w * 0.5,
          d = ob.d * 0.5;
        let a = x - clamp(x, ob.x - w, ob.x + w),
          b = z - clamp(z, ob.z - d, ob.z + d);
        const h = Math.hypot(a, b);
        if (h < radius && h > 0) move(a * (radius / h - 1), b * (radius / h - 1));
        else if (h === 0) {
          const ax = w + radius - Math.abs(x - ob.x),
            az = d + radius - Math.abs(z - ob.z);
          if (ax < az) move(x < ob.x ? -ax : ax, 0);
          else move(0, z < ob.z ? -az : az);
        }
      }
    }
    if (Math.abs(p.x - startX) + Math.abs(p.z - startZ) < 1e-6) break;
  }
  return respondToContact(p, strongest);
}
export function startRun(id: number) {
  return { id, stage: 0, elapsed: 0, moving: false, ended: false, held: 0 };
}
export const canArrest = (range: number, p: { speed: number }) => range < 9.6 && Math.abs(p.speed) < 13;
export function advance(run: Run, p: Point & { speed: number }, dt: number, nearCop: boolean) {
  if (run.ended || run.id < 0) return;
  if (Math.abs(p.speed) > 0.3) run.moving = true;
  if (!run.moving) return;
  const m = missions[run.id]!;
  run.elapsed += dt;
  if (m.chase) run.held = clamp(run.held + (nearCop ? 1 : -0.65) * dt, 0, 7);
  if (run.elapsed > (m.limit || Infinity) || run.held >= 7) {
    run.ended = true;
    return 'failed';
  }
  if (dist(p, m.path[run.stage]!) < 14.5) {
    if (++run.stage === m.path.length) {
      run.ended = true;
      return 'won';
    }
    return 'passed';
  }
}

// Warn before a junction. On missed turns, route back along the road grid.
export function guidance(run: Pick<Run, 'id' | 'stage'>, p: Moving, q: Point | null | undefined) {
  if (!q) return null;
  const m = missions[run.id]!;
  const start = projectRoad(p),
    end = projectRoad(q);
  let turn = 0;
  const path = route(start, end).filter((o) => dist(o, start) > 7);
  const upcoming = m?.path[run.stage + 1];
  if (!path.length) return null;
  const first = path[0]!;
  const toward = angle(start, first);
  const off = wrap(toward - p.yaw),
    range = dist(start, first);
  if (Math.abs(off) > 2.3 && range > 14) return { text: '掉头', dir: 2, range };
  if (Math.abs(off) > 0.75 && range > 14)
    return { text: off > 0 ? '向右转' : '向左转', dir: Math.sign(off), range: 0 };
  if (range > Math.max(77, p.speed * 2.6)) return null;
  if (path.length > 1) turn = wrap(angle(first, path[1]!) - toward);
  else if (upcoming) turn = wrap(angle(q, upcoming) - toward);
  if (Math.abs(turn) < 0.75) return null;
  return { text: turn > 0 ? '右转' : '左转', dir: Math.sign(turn), range };
}

export function recoveryPoint(p: Position) {
  const q = projectRoad(p);
  const vertical = multiple(q.x) && (!multiple(q.z) || Math.abs(Math.cos(p.yaw)) > 0.7);
  let yaw = vertical ? (Math.cos(p.yaw) > 0 ? 0 : Math.PI) : Math.sin(p.yaw) > 0 ? Math.PI / 2 : -Math.PI / 2;
  if (
    (q.z <= cityBounds.north + 3 && yaw === 0) ||
    (q.z >= cityBounds.south - 3 && yaw === Math.PI) ||
    (q.x >= -2 && yaw === Math.PI / 2) ||
    (q.x <= cityBounds.west + 2 && yaw === -Math.PI / 2)
  )
    yaw = wrap(yaw + Math.PI);
  return vehicle(q.x + Math.cos(yaw) * 3.7, q.z + Math.sin(yaw) * 3.7, yaw);
}
