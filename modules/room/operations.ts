import type { Team, Actor, Command, Decision } from './team.ts';
import { dist } from '../simulation/sim.ts';

// A relay requires different drivers on consecutive gates. Grid recovery
// accepts the two switches in either order, then asks two cars to rendezvous.
export const operations = {
  relay: {
    title: '空港接力',
    subtitle: '5 棒 · 90 秒',
    reward: 1500,
    limit: 90,
    description: '沿机场大道向南穿过五道门。同一个人不能连续过门。上一棒继续开，下一棒交给队友。起步后计时。',
    start: { x: -1350, z: -496, yaw: Math.PI },
    path: [-450, -270, -45, 225, 495].map((z) => ({ x: -1350, z })),
  },
  grid: {
    title: '风暴复电',
    subtitle: '两路抢修 · 120 秒',
    reward: 1750,
    limit: 120,
    description: '分头停车接通西站和东站，随后两辆车到风场汇合。进入金圈后刹停一秒即可，起步后计时。',
    start: { x: -630, z: -555, yaw: 0 },
    path: [
      { x: -720, z: -630 },
      { x: -540, z: -630 },
      { x: -630, z: -675 },
    ],
  },
};
export const getOperation = (team: { kind?: unknown } | null | undefined) =>
  team?.kind === 'relay' || team?.kind === 'grid' ? operations[team.kind] : null;
export function laneStart(t: Team, seat: number) {
  const op = getOperation(t)!;
  const start = op === operations.relay && t.gate ? { ...op.path[t.gate - 1]!, yaw: Math.PI } : op.start;
  const side = [-3.5, 3.5, 0, -3.5, 3.5, 0][seat] || 0;
  return { ...start, x: start.x + side, z: start.z + (seat >= 3 ? 8 : 0) * Math.cos(start.yaw) };
}
export function assigned(t: Team, id: string, seat: number) {
  if (t.kind === 'relay') return t.gate;
  if (t.gate === 1 || t.pads!.includes(id)) return 2;
  if (t.pads![0]) return 1;
  if (t.pads![1]) return 0;
  return seat % 2;
}
export function judgeOperation(
  t: Team,
  actor: Actor,
  cmd: Command,
  now: number,
  host: boolean,
  online: string[],
): Decision {
  const op = getOperation(t)!,
    p = actor.state;
  const fail = (error: string) => ({ error });
  if ((cmd.op === 'retry' && host) || (t.start != null && now - t.start >= op.limit * 1000)) {
    Object.assign(t, { gate: 0, start: null, last: null, pads: [], fail: t.fail + 1 });
    return { team: t };
  }
  if (!p || p.foot || p.inside != null || !online.includes(actor.id)) return fail('请先上车。');
  if (online.length < 2) return fail('还需要一位队友。');
  if (cmd.op === 'roll' && t.start == null && Math.abs(p.speed) > 0.5) {
    t.start = now;
    return { team: t };
  }
  const i = typeof cmd.index === 'number' ? cmd.index : NaN,
    point = op.path[i];
  if (!Number.isInteger(i) || !point || cmd.op !== 'gate' || dist(p, point) > (t.kind === 'relay' ? 16 : 12))
    return fail('请驶入当前任务区。');
  t.start ??= now;
  if (t.kind === 'relay') {
    if (i !== t.gate || (actor.id === t.last && online.includes(t.last))) return fail('下一棒请交给队友。');
    t.last = actor.id;
    if (++t.gate === op.path.length) t.chapter = 6;
  } else {
    if (Math.abs(p.speed) > 1.5) return fail('请停稳车辆。');
    if (t.gate === 0 ? i > 1 : i !== 2) return fail('请查看当前任务区。');
    const pads = [...t.pads!];
    if (pads.includes(actor.id)) return fail('请等另一位队友到位。');
    const index = t.gate === 0 ? i : pads.length;
    if (pads[index]) return fail('该站点已经恢复供电。');
    pads[index] = actor.id;
    t.pads = pads;
    if (pads[0] && pads[1]) {
      if (t.gate === 0) {
        t.gate = 1;
        t.pads = [];
      } else t.chapter = 6;
    }
  }
  if (t.chapter === 6) t.elapsed = Math.max(1, now - t.start);
  return { team: t };
}
