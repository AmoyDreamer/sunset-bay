import { capacity, gates, isCode, record, type PlayerState } from '../../../modules/protocol/protocol.ts';
import { episodes, finales } from '../../../modules/simulation/plot.ts';
import { operations } from '../../../modules/room/operations.ts';
import type { HubPacket } from '../../../modules/room/hub.ts';
import type { Command } from '../../../modules/room/team.ts';
export type Join = { t: 'join'; code: string; name: string; direct?: boolean; token?: string };
export type Ticket = { t: 'joined'; id: string; code: string; token?: string };
export type Session = { code: string; token: string };
export type State = Omit<PlayerState, 'pose'> & { pose: PlayerState['pose'] | null };
export type Control =
  { t: 'ready'; value: boolean } | { t: 'start' | 'leave' | 'forfeit' } | ({ t: 'team'; p: State } & Command);
export type Move = { t: 'move'; p: State; city?: string | undefined; follower: boolean };
export type Offer = { session: string; type: string; sdp: string };
export type Signal = { t: 'signal'; to: string; offer: Offer };
type BaseRoom = Extract<HubPacket, { t: 'room' }>;
export type Room = Omit<BaseRoom, 'players'> & {
  players: (BaseRoom['players'][number] & { direct?: boolean; sampledAt?: number | null })[];
  seeds?: Record<string, Offer>;
};
export type FastPacket = { t: 'fast'; id: string; ms: number; p?: unknown; city?: string };
export type Incoming =
  Room | FastPacket | Ticket | { t: 'error'; text: string; retry?: boolean; expired?: boolean };
// Local delivery hint only. A late HTTP read can advance co-op without a new roster.
export type Receive = (packet: Incoming, change?: 'team') => void;
export interface Transport {
  send(message: Move | Control): void;
  close(): void;
  stats?: { ms?: number; count?: number; tripMs: number; jitter: number };
}
function index(value: unknown, length: number) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < length;
}

// These values select paths and endings, and become part of the HUD text.
function validProgress(value: unknown) {
  if (!record(value)) return false;
  const { chapter, gate, kind, pads, start, elapsed } = value;
  if (typeof chapter !== 'number' || !index(chapter, episodes.length + 1)) return false;
  if (start != null && !Number.isFinite(start)) return false;
  const done = chapter === episodes.length;
  if (kind == null)
    return done ? index(value.ending, finales.length) : index(gate, episodes[chapter]?.path?.length ?? 1);
  if (kind !== 'relay' && kind !== 'grid') return false;
  if (!Array.isArray(pads) || pads.length > 2 || !pads.every((id) => id === null || typeof id === 'string'))
    return false;
  if (done) return typeof elapsed === 'number' && Number.isFinite(elapsed) && elapsed > 0;
  return chapter === 0 && index(gate, kind === 'grid' ? 2 : operations.relay.path.length);
}

export function isPacket(value: unknown): value is Exclude<Incoming, FastPacket> {
  if (!record(value)) return false;
  if (value.t === 'error') return typeof value.text === 'string';
  if (value.t === 'joined')
    return (
      isCode(value.code) &&
      typeof value.id === 'string' &&
      (value.token === undefined || typeof value.token === 'string')
    );
  if (
    value.t !== 'room' ||
    !Number.isFinite(value.time) ||
    !Array.isArray(value.players) ||
    value.players.length > capacity
  )
    return false;
  if (!value.players.every((p: unknown) => record(p) && typeof p.id === 'string')) return false;
  if (value.city != null && typeof value.city !== 'string') return false;
  if (value.team != null && !validProgress(value.team)) return false;
  if (value.race != null) {
    const race = value.race;
    if (!record(race) || !Array.isArray(race.rows) || race.rows.length > capacity) return false;
    if (
      !race.rows.every(
        (row: unknown) =>
          record(row) &&
          typeof row.id === 'string' &&
          index(row.cp, gates.length + 1) &&
          Number.isFinite(row.x) &&
          (row.ms == null || Number.isFinite(row.ms)),
      )
    )
      return false;
  }
  if (
    value.seeds != null &&
    (!record(value.seeds) ||
      !Object.values(value.seeds).every(
        (s) =>
          record(s) &&
          typeof s.session === 'string' &&
          typeof s.sdp === 'string' &&
          typeof s.type === 'string',
      ))
  )
    return false;
  return true;
}
type Reply = { error?: string; expired?: boolean; joined?: Ticket & Session; room?: Room };
export function cloudReply(value: unknown): Reply {
  if (!record(value)) throw new Error('Invalid reply');
  if (typeof value.error === 'string') return { error: value.error, expired: value.expired === true };
  const result: Reply = {};
  if (value.joined != null) {
    const j = value.joined;
    if (!isPacket(j) || j.t !== 'joined' || typeof j.token !== 'string')
      throw new Error('Invalid join reply');
    result.joined = { ...j, token: j.token };
  }
  if (value.room != null) {
    if (!isPacket(value.room) || value.room.t !== 'room') throw new Error('Invalid roster');
    result.room = value.room;
  }
  if (!result.joined && !result.room) throw new Error('Empty reply');
  return result;
}
