import type { Game } from '../state.ts';
import { unpackCity, packCity, gestures } from '../../../modules/protocol/streampack.ts';
import { level, collide } from '../gameplay/life.ts';
import { wrap, clamp, dist } from '../../../modules/simulation/sim.ts';

// Position, speed, facing and activity share a single sequence number. Guests
// run short dead reckoning between packets, without planning an independent
// city. Reuse actor objects so that ongoing social encounters retain identity.
export function cityLink(g: Game) {
  const life = g.life,
    actors = [...life.traffic, ...life.crowd, ...life.police];
  let source: string | null,
    leader = false,
    frame: ReturnType<typeof unpackCity> = null,
    at = 0,
    prev: string | null = null,
    cache: { packet: string; night: boolean; weather: number } | null,
    cacheAt = -1,
    serial = 0,
    collision = 0,
    original: { night: boolean; weather: number } | null = null;
  function role(id: string | null, isLeader: boolean) {
    if (!original) original = { night: g.save.night, weather: g.save.weather };
    if (id !== source || leader !== isLeader) {
      frame = null;
      prev = null;
      cache = null;
      source = id;
      leader = isLeader;
    }
  }
  function restore() {
    if (original) Object.assign(g.save, original);
    original = null;
    frame = null;
    leader = false;
    source = null;
    cache = null;
  }
  function accept(text: string, lag: number) {
    if (leader || !text || prev === text) return;
    const next = unpackCity(text, life);
    if (!next || (frame && next.seq <= frame.seq)) return;
    // A server queue spike must not throw the traffic clock backwards.
    const now = performance.now(),
      estimate = clamp(lag || 0, 0, 0.55);
    const delta = frame ? next.time - frame.time : Infinity;
    const projected = frame ? at + delta * 1000 : now;
    const target = now - estimate * 1000;
    const filtered =
      Math.abs(projected - target) < 450 ? projected + clamp((target - projected) * 0.19, -24, 24) : target;
    at = clamp(filtered, now - 680, now);
    frame = next;
    prev = text;

    g.save.night = next.night;
    g.save.weather = next.weather;
  }
  function sample() {
    if (!leader) return;
    const t = performance.now();
    if (!cache || t - cacheAt > 116 || g.save.weather !== cache.weather || g.save.night !== cache.night) {
      cache = {
        weather: g.save.weather,
        night: g.save.night,
        packet: packCity(life, g.save, g.time, ++serial),
      };
      cacheAt = t;
    }
    return cache.packet;
  }
  const age = () => Math.max(0, (performance.now() - at) * 0.001);
  const time = () => (frame ? frame.time + Math.min(1.5, age()) : g.time);
  function follow(dt: number, crash: (force: number) => void) {
    const lead = Math.min(age(), 0.85),
      mix = 1 - Math.exp(-11 * dt);
    const t = time(),
      nc = life.traffic.length,
      off = nc + life.crowd.length;
    let range = Infinity;
    collision -= dt;
    for (let i = 0; i < actors.length; i++) {
      const c = actors[i]!,
        u = frame!.units[i],
        b = c.body;
      if (!u) {
        b.visible = false;
        continue;
      }
      const x = u.x + Math.sin(u.yaw) * lead * u.v,
        z = u.z - Math.cos(u.yaw) * lead * u.v;
      const d = Math.hypot(x - c.x, z - c.z);
      const f = d > 12 || !b.visible ? 1 : mix;
      c.x += (x - c.x) * f;
      c.z += (z - c.z) * f;
      c.yaw = wrap(c.yaw + wrap(u.yaw - c.yaw) * f);
      c.v = u.v;
      const distance = dist(c, g.p);
      if (i < nc && 'along' in c) {
        c.braking = !!u.flag;
        b.visible = distance < 245 && !g.network.racing;
        if (!b.visible) continue;
        if (!g.foot && distance < 4.95) {
          const hit = collide(g.car, c);
          if (hit > 4 && collision <= 0) {
            crash(hit);
            collision = 0.62;
          }
        }
        b.userData.update(dt, c.v, 0, c.braking, t);
      } else if (i < off && 'across' in c) {
        c.alert = u.flag & 1;
        c.crossing = (u.flag >> 1) & 1;
        b.visible = distance < 94;
        if (!b.visible) continue;
        const a = gestures[u.flag >> 2];
        const pose =
          g.time < (c.poseUntil ?? 0)
            ? { action: c.poseAction, t: g.time - c.poseStart! }
            : a
              ? { action: a, t: t % 2.4 }
              : undefined;
        b.userData.alarmed = !!c.alert;
        b.userData.update(dt, c.v, t + c.time, pose);
      } else {
        b.visible = !!u.flag && distance < 245;
        if ('speed' in c) c.speed = c.v;
        if (!b.visible) continue;
        range = Math.min(range, distance);
        b.userData.update(dt, c.v, 0, false, t);
      }
      b.position.set(c.x, i < nc ? 0 : level(c.x, c.z), c.z);
      b.rotation.y = -c.yaw;
    }
    return range;
  }
  return {
    role,
    restore,
    accept,
    sample,
    follow,
    time,
    get saved() {
      return original;
    },
    get leader() {
      return leader;
    },
    get linked() {
      return !!source;
    },
    get following() {
      return !!frame && !leader && age() < 3;
    },
    get version() {
      return leader ? serial : frame?.seq || 0;
    },
  };
}
