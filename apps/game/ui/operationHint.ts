import type { Team } from '../../../modules/room/team.ts';
import { t } from './locale.ts';
import { assigned } from '../../../modules/room/operations.ts';
// The referee keeps sending the original errors for older clients.
// Each driver reads instructions in their own language.
export function operationHint(
  team: Team,
  id: string,
  seat: number,
  holding: number,
  online: readonly string[],
) {
  if (team.kind === 'relay') {
    if (team.last === id && online.includes(id)) return t('本棒已完成 · 等待队友接棒');
    const gate = team.gate + 1;
    return team.last
      ? t('驶过第 {gate} 道门 · 轮到你了', { gate })
      : t('驶过第 {gate} 道门 · 任选一人领跑', { gate });
  }
  if (team.pads!.includes(id)) return t(team.gate ? '已到风场 · 等待队友' : '已送电 · 先去风场等候');
  if (holding > 0) return t('保持停车　{percent}%', { percent: Math.min(100, Math.floor(100 * holding)) });
  return t(
    ['前往西站 · 圈内停稳 1 秒', '前往东站 · 圈内停稳 1 秒', '前往风场 · 圈内停稳 1 秒'][
      assigned(team, id, seat)
    ]!,
  );
}
