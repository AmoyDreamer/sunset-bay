import type { Moving, Position } from '../simulation/sim.ts';
type PoseSample = Moving & {
  stamp: number;
  foot?: boolean;
  inside?: number | null;
  turnRate?: number;
  braking?: boolean;
};
type TimedSample = { p: PoseSample; stamp: number; arrival: number };

import { clamp, wrap } from '../simulation/sim.ts';

// RTT and deviation are measured independently. A single slow response
// influences the playback buffer without moving every remote car backwards.
export function probe() {
  let rtt = 0,
    spread = 0,
    previous = 0,
    minimum = Infinity;
  return {
    add(ms: number) {
      if (!Number.isFinite(ms) || ms < 0 || ms > 12000) return;
      if (previous) spread += (Math.abs(ms - previous) - spread) * 0.16;
      minimum = Math.min(ms, minimum + 1.5);
      previous = ms;
      rtt = rtt ? rtt + 0.18 * (Math.min(ms, Math.max(rtt * 1.8, rtt + 65)) - rtt) : ms;
    },
    get values() {
      return {
        ms: Math.round(rtt),
        jitter: Math.round(spread),
        floor: Math.round(minimum === Infinity ? 0 : minimum),
      };
    },
  };
}

// Source timestamps are monotonic within one player session. Estimate the
// clock offset at the lowest transit time and slew the playhead through jitter.
// Use velocity tangents only over short intervals and cap extrapolation.
function tangent(p: Moving, key: keyof Pick<Moving, 'x' | 'z'>) {
  return p.speed * (key === 'x' ? Math.sin(p.yaw) : -Math.cos(p.yaw));
}
export function movement() {
  const samples: TimedSample[] = [];
  let head = -Infinity,
    offset = 0,
    interval = 0.055,
    jitter = 0,
    previousClock = 0,
    epoch = false;
  function push(p: PoseSample, arrival: number, lag = 0) {
    const stamp = p.stamp > 0 ? p.stamp * 0.001 : arrival;
    let last = samples.at(-1);
    if (last && stamp <= last.stamp) return false;
    const gap = last ? stamp - last.stamp : 0;
    const warped =
      last &&
      (p.foot !== last.p.foot ||
        p.inside !== last.p.inside ||
        gap > 1.4 ||
        Math.hypot(p.x - last.p.x, p.z - last.p.z) >
          Math.max(10, Math.max(Math.abs(p.speed), Math.abs(last.p.speed)) * gap * 1.75 + 5));
    if (warped) {
      samples.length = 0;
      last = undefined;
    }
    const raw = arrival - stamp - clamp(lag, 0, 0.55);
    if (!last) {
      offset = raw;
      epoch = true;
      head = stamp;
      interval = 0.055;
      jitter = 0;
      previousClock = arrival;
    } else {
      const spacing = Math.max(0.001, arrival - last.arrival);
      const noise = Math.abs(spacing - gap);
      jitter += (Math.min(noise, 0.36) - jitter) * 0.13;
      interval += (clamp(gap, 0.02, 0.38) - interval) * 0.19;
      // Keep a slowly rising floor and converge faster after a transport upgrade.
      offset += clamp(raw - offset, -0.075, 0.0035);
      if (arrival - stamp - offset < -0.1) offset = raw;
    }
    samples.push({ p, stamp, arrival });
    if (samples.length > 20) samples.shift();
    return true;
  }
  function read(clock: number) {
    const last = samples.at(-1);
    if (!last) return;
    const dt = clamp(clock - previousClock, 0, 0.15);
    previousClock = clock;
    const delay = clamp(interval * 0.78 + jitter * 0.72, 0.025, 0.165);
    const ideal = clock - offset - delay;
    const error = ideal - (head + dt);
    const step = dt + clamp(error, -dt * 0.15, dt * 0.23);
    head = error > 0.65 ? ideal : head + step;
    while (samples.length > 1 && samples[1]!.stamp <= head) samples.shift();
    const a = samples[0]!,
      b = samples[1];
    const reset = epoch;
    epoch = false;
    if (!b) {
      const p = a.p;
      const limit = p.foot ? 0.18 : 0.53;
      const age = clamp(head - a.stamp, 0, limit);
      const ramp = p.foot ? 0.055 : 0.12;
      const fade = clamp((age - limit + ramp) / ramp, 0, 1);
      const travelTime = age - 0.5 * ramp * fade * fade;
      const wind = p.foot ? 0 : clamp(p.turnRate || 0, -1.9, 1.9) * Math.min(age, 0.26);
      const yaw = p.yaw + wind * 0.5;
      const travel = travelTime * p.speed * (p.braking ? 1 - 0.36 * age : 1);
      return {
        x: p.x + Math.sin(yaw) * travel,
        z: p.z - Math.cos(yaw) * travel,
        yaw: wrap(p.yaw + wind),
        speed: p.speed * (1 - fade),
        reset,
        delay,
        age,
      };
    }
    const d = b.stamp - a.stamp,
      t = clamp((head - a.stamp) / d, 0, 1);
    function curve(k: 'x' | 'z') {
      const l = a.p[k],
        r = b!.p[k],
        span = r - l;
      // Limit derivatives so that interpolation cannot overshoot a stopped car.
      if (Math.abs(span) < 0.001 || d > 0.42) return l + span * t;
      const u = clamp((tangent(a.p, k) * d) / span, 0, 2.2);
      const v = clamp((tangent(b!.p, k) * d) / span, 0, 2.2);
      return l + span * t * (t * (3 - 2 * t) + (1 - t) * ((1 - t) * u - t * v));
    }
    return {
      x: curve('x'),
      z: curve('z'),
      yaw: wrap(a.p.yaw + wrap(b.p.yaw - a.p.yaw) * t),
      speed: a.p.speed + (b.p.speed - a.p.speed) * t,
      reset,
      delay,
      age: 0,
    };
  }
  return { push, read };
}

// Integrate the visible pose independently of delivery frequency.
export function advancePose(
  peer: Position,
  view: Moving & { reset?: boolean; age?: number },
  dt: number,
  discontinuity = view.reset ?? false,
) {
  if (discontinuity || Math.hypot(view.x - peer.x, view.z - peer.z) > 22) {
    peer.x = view.x;
    peer.z = view.z;
    peer.yaw = view.yaw;
  } else if (dt > 0) {
    const step = Math.min(dt, 0.08);
    const forward = step * view.speed;
    peer.x += Math.sin(peer.yaw) * forward;
    peer.z -= Math.cos(peer.yaw) * forward;
    const error = Math.hypot(view.x - peer.x, view.z - peer.z);
    const blend = 1 - Math.exp(-step * ((view.age ?? 0) > 0.12 ? 7 : error > 3 ? 12 : 22));
    peer.x += (view.x - peer.x) * blend;
    peer.z += (view.z - peer.z) * blend;
    peer.yaw = wrap(peer.yaw + wrap(view.yaw - peer.yaw) * (1 - Math.exp(-step * 19)));
  }
}
