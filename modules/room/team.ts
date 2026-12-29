import type { Moving } from '../simulation/sim.ts';
export type Kind = 'grid' | 'relay';
export interface Team {
  id: string;
  rev: number;
  chapter: number;
  gate: number;
  changed: number;
  driver: string;
  start: number | null;
  fail: number;
  ending: number | null;
  kind?: Kind;
  pads?: string[];
  last?: string | null;
  elapsed?: number;
}
export interface Member {
  id: string;
  online: boolean;
  ready: boolean;
}
export interface Actor {
  id: string;
  name: string;
  state: (Moving & { foot: boolean; inside: number | null }) | null;
}
export interface Command {
  op?: unknown;
  kind?: unknown;
  run?: unknown;
  rev?: unknown;
  index?: unknown;
  choice?: unknown;
}
export type Decision =
  { error: string; team?: never; stale?: never } | { team: Team | null; error?: never; stale?: boolean };

// The same room referee runs in D1, the standalone WebSocket server and
// BroadcastChannel. Only one revision can claim a particular objective.
import { getOperation, judgeOperation } from './operations.ts';
import { episodes, evidence } from '../simulation/plot.ts';
import { dist } from '../simulation/sim.ts';
import { randomId } from '../protocol/protocol.ts';

export const running = (team: Team | null | undefined): team is Team & { chapter: 0 | 1 | 2 | 3 | 4 | 5 } =>
  !!team && team.chapter < episodes.length;
export function decideTeam(
  room: { host: string | null; team?: Team | null; players: Member[]; race?: { ended?: boolean } | null },
  actor: Actor,
  cmd: Command,
  now: number,
): Decision {
  const host = room.host === actor.id,
    current = room.team;
  const members = room.players.filter((p) => p.online);
  const error = (error: string) => ({ error });
  if (cmd.op === 'start') {
    if (cmd.kind != null && !getOperation(cmd)) return error('未知合作任务。');
    if (!host || running(current) || (room.race && !room.race.ended))
      return error('只有空闲房间的房主能发起合作。');
    if (members.length < 2 || members.some((p) => p.id !== actor.id && !p.ready))
      return error('至少需要两人，请等队友准备。');
    return {
      team: {
        id: randomId(12),
        ...(cmd.kind ? { kind: cmd.kind as Kind, last: null, pads: [] } : {}),
        rev: 1,
        chapter: 0,
        gate: 0,
        changed: now,
        driver: actor.name,
        start: null,
        fail: 0,
        ending: null,
      },
    };
  }
  if (!running(current) || cmd.run !== current.id) return error('合作已结束。');
  if (cmd.op === 'stop') return host ? { team: null } : error('只有房主可以结束合作。');
  if (cmd.rev !== current.rev) return { team: current, stale: true };
  const t = { ...current, rev: current.rev + 1, changed: now, driver: actor.name };
  if (getOperation(t))
    return judgeOperation(
      t,
      actor,
      cmd,
      now,
      host,
      members.map((p) => p.id),
    );
  const e = episodes[t.chapter]!,
    p = actor.state;
  if (!p) return error('等待玩家位置。');
  if (e.path) {
    const expired = e.limit && t.start !== null && now - t.start > e.limit * 1000;
    if (expired || (cmd.op === 'retry' && host)) {
      t.gate = 0;
      t.start = null;
      t.fail++;
      return { team: t };
    }
    if (p.foot || p.inside != null) return error('请先上车。');
    if (cmd.op === 'roll' && t.start === null) {
      t.start = now;
      return { team: t };
    }
    if (cmd.op !== 'gate' || cmd.index !== t.gate || dist(e.path[t.gate]!, p) > 17)
      return error('驶过金色检查点再试。');
    t.start ??= now;
    if (++t.gate < e.path.length) return { team: t };
  } else {
    if (cmd.op !== 'scene' || !p.foot) return error('请步行前往互动点。');
    if (
      e.point
        ? p.inside !== null || dist(p, evidence) > 4
        : p.inside !== e.venue || Math.hypot(p.x, p.z) > 2.95
    )
      return error('请在当前章节的互动点完成对话。');
    if (t.chapter === 5) {
      if (cmd.choice !== 0 && cmd.choice !== 1) return error('请选择播出方式。');
      t.ending = cmd.choice;
    }
  }
  t.chapter++;
  t.gate = 0;
  t.start = null;
  t.fail = 0;
  return { team: t };
}
