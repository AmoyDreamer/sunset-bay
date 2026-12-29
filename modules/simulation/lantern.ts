import { destinations, landmarks } from './sim.ts';

// Only confirmed observations belong in the save. The current waypoint,
// camera controls and partially solved puzzles belong to a single session.
export const routes = [
  ['desk', 'port', 'airport', 'towers', 'gallery', 'answer'],
  ['desk', 'port', 'towers', 'airport', 'gallery', 'answer'],
] as const;
export type ChapterPoint = (typeof routes)[number][number];
export const encounters = ['wind', 'echo'] as const;
export type Encounter = (typeof encounters)[number];
export type Stop = ChapterPoint | Encounter;
export type Reply = 'message' | 'porch';
export interface Journal {
  trail: ChapterPoint[];
  reply: Reply | null;
  seen: Encounter[];
  accepted: Encounter | null;
  assist: boolean;
}
export const streets = {
  port: landmarks[0]!.approach,
  airport: destinations[0]!.approach,
  towers: destinations[1]!.approach,
  wind: destinations[3]!.approach,
  echo: destinations[2]!.approach,
};
// Keep the road waypoint for driving. The dispatch window faces east, across
// the pavement from the driver. Neither the crane nor the sign is a waypoint.
export const booth = { x: streets.port.x - 14.75, z: streets.port.z, w: 3, d: 7.6 };
export const berths = [
  { number: '04', long: 0 },
  { number: '07', long: 2 },
  { number: '09', long: 1 },
] as const;
export function lanternSave(raw?: unknown): Journal {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Partial<Journal>;
  const reply = d.reply === 'message' || d.reply === 'porch' ? d.reply : null;
  const trail = d.trail;
  const seen = encounters.filter((id) => Array.isArray(d.seen) && d.seen.includes(id));
  const accepted = encounters.find((id) => id === d.accepted && !seen.includes(id)) ?? null;
  const valid =
    Array.isArray(trail) &&
    trail.length <= 6 &&
    (trail.length !== 6 || reply) &&
    routes.some((route) => Array.from(trail).every((s, i) => s === route[i]));
  return { trail: valid ? [...trail] : [], reply, seen, accepted, assist: d.assist !== false };
}
export function leads({ trail }: Journal): ChapterPoint[] {
  const n = trail.length;
  if (n === 2) return ['airport', 'towers'];
  const next = routes[trail[2] === 'towers' ? 1 : 0][n];
  return next ? [next] : [];
}
export function record(log: Journal, point: Stop, answer?: Reply) {
  if (point === 'wind' || point === 'echo') {
    if (log.accepted !== point || log.seen.includes(point)) return false;
    log.seen.push(point);
    log.accepted = null;
  } else {
    if (!leads(log).includes(point)) return false;
    if (point === 'answer') {
      if (!answer) return false;
      log.reply = answer;
    }
    log.trail.push(point);
  }
  return true;
}
export function restart(log: Journal) {
  log.trail = [];
}
export const tags = (log: Journal) => (log.trail.includes('towers') ? [1, 3] : [0, 1, 2, 3]);
export const firstExposure = (log: Journal) => (log.trail.includes('airport') ? 1 : 0);
export const aligned = (horizontal: number, vertical: number) =>
  Math.abs(horizontal) <= 1 && Math.abs(vertical) <= 1;
export const eligible = (id: Encounter, night: boolean, weather: number) =>
  id === 'wind' ? night || weather === 2 : !night && weather !== 2;

export function offers() {
  const blocked = new Set<Encounter>(),
    until = { wind: 0, echo: 0 };
  return {
    decline(id: Encounter, now: number) {
      blocked.add(id);
      until[id] = now + 120;
    },
    leave(id: Encounter) {
      blocked.delete(id);
    },
    available(id: Encounter, now: number) {
      return !blocked.has(id) && now >= until[id];
    },
  };
}
export function opportunity(
  gate: ReturnType<typeof offers>,
  log: Journal,
  id: Encounter,
  now: number,
  conditions: boolean,
) {
  return conditions && !log.seen.includes(id) && !log.accepted && gate.available(id, now);
}

export class Assist {
  private step = '';
  private seconds = 0;
  private misses = 0;
  miss() {
    this.misses++;
  }
  tick(action: string, dt: number) {
    if (this.step !== action) {
      this.step = action;
      this.seconds = this.misses = 0;
    }
    this.seconds += dt;
    return !!action && (this.seconds >= 20 || this.misses >= 2);
  }
}
