import { t } from '../ui/locale.ts';

// Side activities are independent of the six story chapters. They never spend
// player cash. A successful visit earns one stamp, even if the player replays.
export const outings = [
  { name: '潮汐咖啡', x: -13, z: 211, action: '咖啡机', game: '记住配方', reward: 350, accent: 0xffc066 },
  { name: '幻光街机厅', x: -193, z: -213, action: '街机', game: '光标挑战', reward: 450, accent: 0xff69ca },
  { name: '星港天文馆', x: -463, z: 149, action: '星盘', game: '行星对齐', reward: 500, accent: 0x9ca9ff },
  { name: '潜蓝水族馆', x: -823, z: -423, action: '观测台', game: '水母救援', reward: 450, accent: 0x54f4fd },
  { name: '环湾美术馆', x: -643, z: 64, action: '展台', game: '修复画卷', reward: 400, accent: 0xffa28a },
  { name: '云岭花房', x: -373, z: 425, action: '育苗台', game: '培育花苗', reward: 400, accent: 0xb5fd87 },
];
export const completeBonus = 750;
export function stampsOf(ids: unknown): number[] {
  return [...new Set((Array.isArray(ids) ? ids : []).filter((i) => Number.isInteger(i) && !!outings[i - 3]))];
}

export function awardStamp(
  save: { venueStamps?: unknown; cash: number },
  round: { id: number; won: boolean },
) {
  const stamps = (save.venueStamps = stampsOf(save.venueStamps));
  const place = outings[round.id - 3];
  if (!place || !round.won || stamps.includes(round.id)) return 0;
  stamps.push(round.id);
  const credit = place.reward + (stamps.length === outings.length ? completeBonus : 0);
  save.cash += credit;
  return credit;
}

const crops = [
  { name: '蓝雪花', water: 4, sun: 7 },
  { name: '朱槿', water: 7, sun: 4 },
  { name: '绣球', water: 5, sun: 5 },
  { name: '向日葵', water: 3, sun: 9 },
];
export const ingredients = ['浓缩', '牛奶', '焦糖'];
export const planets = ['内环', '中环', '外环'];
export const controls = ['↑ 上移', '↓ 下移', '← 左移', '→ 右移'];
export const flowers = ['浇水 +3', '补光 +3', '喷雾 各 +1'];

// The first three indices remain reserved for story venues.
interface BaseRound {
  won: boolean;
  message: string;
  moves: number;
}
export type Round = BaseRound &
  (
    | { id: 3; orders: number[][]; index: number; served: number[]; reading: boolean }
    | { id: 4; target: number[]; hits: number; start: number | null; slow: boolean }
    | { id: 5; steps: number[] }
    | { id: 6; reefs: number[]; diver: number; lost: number[]; original: number[] }
    | { id: 7; tiles: number[] }
    | { id: 8; crops: (typeof crops)[number][]; index: number; water: number; sun: number }
  );
export function newRound<I extends Round['id']>(id: I, random?: () => number): Extract<Round, { id: I }>;
export function newRound(id: number, random?: () => number): Round;
export function newRound(id: number, random = Math.random): Round {
  const base = { won: false, message: '', moves: 0 };
  const pick = (n: number) => Math.floor(random() * n);
  switch (id) {
    case 3: {
      const orders = [3, 4, 5].map((n) => {
        const order = Array.from({ length: n }, () => pick(3));
        if (!order.includes(0)) order[pick(n)] = 0;
        if (!order.some((k) => k !== 0)) order[n - 1] = 1;
        return order;
      });
      const index = 0;
      const served: number[] = [];
      const reading = true;
      return { ...base, id, orders, index, served, reading };
    }
    case 4: {
      const target = [0.36 + pick(5) * 0.12, 0.23 + pick(4) * 0.14, 0.37 + pick(5) * 0.11];
      const hits = 0;
      const start = null;
      const slow = false;
      return { ...base, id, target, hits, start, slow };
    }
    case 5: {
      const steps = [1 + pick(3), pick(4), pick(4)];
      return { ...base, id, steps };
    }
    case 6: {
      const reefs = [8, 11];
      const diver = 7;
      const lost = pick(2) ? [0, 17, 6] : [14, 3, 20];
      const original = lost.slice();
      return { ...base, id, reefs, diver, lost, original };
    }
    case 7: {
      const tiles = [0, 1, 2, 3];
      for (let i = 3; i > 0; i--) {
        const j = pick(i + 1);
        [tiles[i], tiles[j]] = [tiles[j]!, tiles[i]!];
      }
      if (tiles.every((v, i) => v === i)) tiles.reverse();
      return { ...base, id, tiles };
    }
    case 8: {
      const plants = [crops[pick(2)]!, crops[2 + pick(2)]!];
      const index = 0;
      const water = 0;
      const sun = 0;
      return { ...base, id, crops: plants, index, water, sun };
    }
    default:
      throw new RangeError(t('未知场馆'));
  }
}

export function meter(r: Extract<Round, { id: 4 }>, now: number) {
  const period = [2600, 2220, 1910][Math.min(r.hits, 2)]! * (r.slow ? 2 : 1);
  const progress = r.start === null ? 0 : Math.max(0, now - r.start) / period;
  const pos = 1 - Math.abs((progress % 1) * 2 - 1);
  const goal = r.target[Math.min(r.hits, 2)]!;
  const half = [0.152, 0.128, 0.107][Math.min(r.hits, 2)]!;
  return { pos, goal, half, inside: Math.abs(pos - goal) <= half };
}

// Only the view is localized. Ingredient and move indices, plant names and
// the last feedback key stay valid when the player switches mid-round.
export function instructions(r: Round) {
  const prompt = (text: string, options: string[], params?: Record<string, unknown>) => ({
    text: t(text, params),
    options: options.map((option) => t(option)),
  });
  if (r.won) return prompt('挑战完成', []);
  switch (r.id) {
    case 3:
      return r.reading
        ? prompt('第 {cup} / 3 杯　记住从左到右的加料顺序。', ['记好了，开始调制'], { cup: r.index + 1 })
        : prompt('按记忆依次加入配料，随时可重看本杯配方。', [...ingredients, '重看配方']);
    case 4:
      return r.start === null
        ? prompt('光标进入金色区域时按下锁定。命中三次即可通关。', ['开始', '慢速练习'])
        : prompt(
            '命中 {count} / 3　光标与金色区域重合时锁定。',
            ['锁定光标', r.slow ? '切回正常' : '切换慢速'],
            { count: r.hits },
          );
    case 5:
      return prompt('将三颗行星转到正上方。每次顺时针转 90°，相邻的下一外环也会跟转。', planets);
    case 6:
      return prompt('还剩 {moves} 步。接回全部粉色水母，绕过珊瑚礁。', controls, { moves: 14 - r.moves });
    case 7:
      return prompt('交换相邻两幅，让日落海湾的岸线、飞鸟和帆船连成一幅画。', ['1 ↔ 2', '2 ↔ 3', '3 ↔ 4']);
    case 8:
      return prompt('{plant} · 还剩 {moves} 次。让水分和光照都恰好达到目标。', flowers, {
        plant: t(r.crops[r.index]!.name),
        moves: 4 - r.moves,
      });
  }
}

export function play(r: Round, button: number, now = 0) {
  if (r.won || !Number.isInteger(button) || !instructions(r).options[button]) return;
  r.message = '';
  switch (r.id) {
    case 3: {
      if (r.reading || button === 3) {
        r.reading = !r.reading;
        r.served = [];
        break;
      }
      const order = r.orders[r.index]!;
      if (button !== order[r.served.length]) {
        r.reading = true;
        r.served = [];
        r.message = '顺序不对，再看一遍。';
      } else if (r.served.push(button) === order.length) {
        r.won = ++r.index === r.orders.length;
        r.reading = true;
        r.served = [];
        r.message = '客人收到饮品！';
      }
      break;
    }
    case 4: {
      if (button === 1) r.slow = !r.slow;
      else if (r.start !== null) {
        if (meter(r, now).inside) {
          r.won = ++r.hits === 3;
          r.message = '命中！';
        } else r.message = '偏了一点，继续。';
      }
      r.start = now;
      break;
    }
    case 5: {
      for (let i = button; i <= Math.min(2, button + 1); i++) r.steps[i] = (r.steps[i]! + 1) % 4;
      r.moves++;
      r.won = r.steps.every((x) => x === 0);
      break;
    }
    case 6: {
      const next = r.diver + [-7, 7, -1, 1][button]!;
      if (next < 0 || next >= 21 || Math.abs((next % 7) - (r.diver % 7)) > 1 || r.reefs.includes(next)) {
        r.message = '此路不通。';
        break;
      }
      r.diver = next;
      r.moves++;
      r.lost = r.lost.filter((x) => x !== next);
      if (!r.lost.length) r.won = true;
      else if (r.moves === 14) {
        r.lost = r.original.slice();
        r.moves = 0;
        r.diver = 7;
        r.message = '氧气耗尽，重新出发。';
      }
      break;
    }
    case 7: {
      const a = r.tiles;
      [a[button], a[button + 1]] = [a[button + 1]!, a[button]!];
      r.moves++;
      r.won = a.every((v, i) => v === i);
      break;
    }
    case 8: {
      r.water += [3, 0, 1][button]!;
      r.sun += [0, 3, 1][button]!;
      r.moves++;
      const goal = r.crops[r.index]!;
      if (r.moves === 4) {
        if (r.water === goal.water && r.sun === goal.sun) {
          r.won = ++r.index === 2;
          r.message = '开花了！';
        } else r.message = '比例不对，重新培育。';
        r.moves = 0;
        r.water = 0;
        r.sun = 0;
      }
      break;
    }
  }
}
