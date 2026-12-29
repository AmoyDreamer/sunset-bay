import type { Game, Toast, AudioEngine } from '../state.ts';

import type { Resident } from './life.ts';
type Memory = 'met' | 'duets' | 'delivered';
type Duet = { npc: Resident; sequence: string[]; step: number; misses: number; remaining: number };
type Delivery = { from: Resident; to: Resident; item: string };
import * as T from 'three';
import { angle, dist } from '../../../modules/simulation/sim.ts';
import { jumpHeight } from '../render/people.ts';
import { t } from '../ui/locale.ts';

// Stable pedestrian IDs remember introductions and prevent repeated cash payouts.
const locals: [string, string, string][] = [
  ['阿岚', '冲浪板脚绳', '今天浪小，沿着沙滩散散步正好。'],
  ['老吴', '旧相机', '看海要趁太阳落山前，那会儿水面像撒了金粉。'],
  ['菲菲', '排练的曲谱', '排练刚结束。来，跟我踩几个拍子！'],
  ['简', '一包咖啡豆', '下次带杯咖啡给你，记得少放糖。'],
  ['阿纪', '手绘明信片', '今天画了三张海景，都舍不得送人。'],
  ['小罗', '单车铃铛', '修车铺后面那段路，傍晚骑车很舒服。'],
  ['南希', '乐队的海报', '乐队还缺个伴舞。你要不要试试？'],
  ['阿鹏', '一副耳机', '把耳机摘了才发现，海浪也有节奏。'],
];
// Residents keep their local stories even when crossing a district boundary.
const neighbors: Record<string, typeof locals> = {
  云港机场: [
    ['晴姐', '机组胸牌', '今天落地时，整座海湾都在机翼下面。'],
    ['小邵', '航模螺旋桨', '我爸教我做的第一架飞机，到现在还能飞。'],
    ['文叔', '行李牌', '这么多箱子，还是绑条彩带最好认。'],
  ],
  滨河新城: [
    ['小苗', '水彩画册', '河边那排房子，倒影比真楼还漂亮。'],
    ['佩姨', '桂花茶', '早上泡的茶，走到河边还烫嘴呢。'],
    ['阿哲', '一卷底片', '我在等对岸的灯一盏一盏亮起来。'],
  ],
  赤岩峡谷: [
    ['小谷', '登山扣', '回来时鞋子全红了，我还舍不得洗。'],
    ['石头', '岩层速写', '你看那一层层的红，都是时间留下的。'],
    ['林遥', '野鸟图鉴', '先别出声，听听那只鸟在哪儿。'],
  ],
  海角工业区: [
    ['大周', '一副手套', '下班了，今天轮到我给女儿做饭。'],
    ['程姐', '零件图纸', '干这行十年了，听声音就知道是哪台机子。'],
    ['小唐', '搪瓷杯', '我跟师父的杯子一样，杯底刻了名字。'],
  ],
  南湾度假区: [
    ['可可', '贝壳手链', '这条手链是我妹妹编的，花样是她自己想的。'],
    ['钟叔', '风筝线轮', '海风一起，风筝都不用跑着放。'],
    ['小满', '潜水镜', '刚刚有一群银色的小鱼从我脚边游过去。'],
  ],
};
export function residentProfile(c: Resident) {
  const profiles = neighbors[c.neighborhood ?? ''] || locals;
  return profiles[c.local % profiles.length]!;
}
const profile = residentProfile;
const displayName = (c: Resident) => t(profile(c)[0]);

// Keep the original profile for identity comparisons and pending deliveries.
// Rebuild the displayed name and line in the active language on every read.
export function residentSpeech(c: Resident, message: string) {
  return t('{name}　{message}', { name: displayName(c), message });
}

const duration: Record<string, number> = { jump: 1.035, wave: 1.94, dance: 12, cheer: 2.22, point: 1.62 };
const moves = ['wave', 'jump', 'crouch'];
const labels: Record<string, string> = { wave: '招手', jump: '跳跃', crouch: '蹲下' };
const keys: Record<string, string> = { wave: 'T', jump: '空格', crouch: 'Z' };
const directions = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
export function compassName(bearing: number) {
  return t(directions[(8 + Math.round((bearing * 4) / Math.PI)) % 8]!);
}
const duelBonus = 180,
  deliveryBonus = 280;
const validId = (x: unknown) => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < 4096;

export function socialState(raw: unknown) {
  if (!raw || typeof raw !== 'object')
    return { met: [] as number[], duets: [] as number[], delivered: [] as number[] };
  const clean = (value: unknown): number[] =>
    Array.isArray(value) ? [...new Set(value.filter(validId))] : [];
  return {
    met: clean('met' in raw ? raw.met : null),
    duets: clean('duets' in raw ? raw.duets : null),
    delivered: clean('delivered' in raw ? raw.delivered : null),
  };
}

function gesture(c: Resident, time: number, action: string, seconds: number) {
  c.talkUntil = time + seconds;
  c.poseAction = action;
  c.poseStart = time;
  c.poseUntil = time + seconds;
  c.asked = time;
}

// Render the destination in the street without replacing navigation or a chapter waypoint.
function deliveryMarker() {
  const group = new T.Group();
  const material = new T.MeshBasicMaterial({ color: 0x76ffcf, toneMapped: false });
  const pin = new T.Mesh(new T.OctahedronGeometry(0.174), material);
  pin.scale.y = 1.44;
  const ring = new T.Mesh(new T.TorusGeometry(0.26, 0.019, 5, 26), material);
  ring.rotation.x = Math.PI / 2;
  group.add(ring, pin);
  return (c: Resident | null, t?: number, visible?: boolean) => {
    if (!c?.body) {
      group.removeFromParent();
      return;
    }
    if (group.parent !== c.body) c.body.add(group);
    group.visible = !!visible;
    group.position.y = 2.36 + 0.061 * Math.sin(t! * 4);
    pin.rotation.y = t! * 2;
  };
}

export function makeSocial(
  g: Game,
  {
    toast = () => {},
    persist = () => {},
    audio,
  }: { toast?: Toast; persist?: () => void; audio?: Pick<AudioEngine, 'cue'> } = {},
) {
  const saved = (g.save.social = socialState(g.save.social));
  const pose = { action: 'idle', t: 0 };
  let game: Duet | null = null,
    delivery: Delivery | null = null,
    mark: ReturnType<typeof deliveryMarker> | null = null,
    previousIndoor = g.inside;
  const available = () => g.foot && !g.ride && !g.dialogue && !g.network?.racing;
  const street = () =>
    available() && g.inside == null && !g.hunting && !(g.heat > 0) && !g.chapter?.path && !(g.run?.id >= 0);
  const safe = (c: Resident | null | undefined): c is Resident => !!c && !c.alert && !c.crossing;
  function neighbor() {
    if (!street()) return null;
    const person = g.life?.neighbor?.(g.p);
    return safe(person) ? person : null;
  }
  function canHandOver() {
    return delivery && street() && safe(delivery.to) && dist(g.p, delivery.to) < 3;
  }
  function start(action: string) {
    pose.action = action;
    pose.t = 0;
  }
  function face(c: Resident) {
    if (!c) return;
    g.p.yaw = angle(g.p, c);
    g.p.speed = 0;
  }
  function remember(c: Resident, field: Memory = 'met') {
    if (saved[field].includes(c.local)) return false;
    saved[field].push(c.local);
    return true;
  }
  function reward(c: Resident, field: Memory, amount: number) {
    const first = remember(c, field);
    remember(c);
    if (first) g.save.cash += amount;
    persist();
    audio?.cue?.(first ? 'won' : 'passed');
    return first ? '　+$' + amount : t('　再次完成');
  }
  function stopGame(message?: string) {
    if (!game) return;
    const { npc } = game;
    npc.talkUntil = npc.poseUntil = g.time;
    game = null;
    if (message) toast(t(message), 2.35);
  }
  function reset() {
    stopGame();
    start('idle');
  }
  function showMove() {
    const { npc, sequence, step } = game!;
    game!.remaining = 5;
    gesture(npc, g.time, sequence[step]!, 5.2);
  }
  function startGame(c: Resident | null) {
    if (!c) return false;
    face(c);
    start('idle');
    // Four beats, three movements, no adjacent repetitions.
    const i = c.local % 3,
      delta = (Math.floor(g.time) + c.local) % 2 ? 1 : 2;
    game = {
      npc: c,
      sequence: [i, (i + delta) % 3, (i + 2 * delta) % 3, i].map((k) => moves[k]!),
      step: 0,
      remaining: 0,
      misses: 0,
    };
    showMove();
    toast(residentSpeech(c, t('跟我做四个动作。看我先来！')), 2.1);
    audio?.cue?.('switch');
    return true;
  }
  function imitate(action: string) {
    const { npc, sequence, step } = game!;
    if (!moves.includes(action)) return false;
    face(npc);
    start(action);
    if (action !== sequence[step]) {
      if (++game!.misses >= 2) {
        stopGame('错了两拍。靠近路人可以再来一轮。');
        audio?.cue?.('failed');
      } else {
        showMove();
        toast(t('看清这一拍，再试一次。'), 1.45);
      }
      return true;
    }
    if (++game!.step === sequence.length) {
      stopGame();
      gesture(npc, g.time, 'cheer', 2.65);
      toast(residentSpeech(npc, t('四拍全对！') + reward(npc, 'duets', duelBonus)), 3.25);
    } else {
      showMove();
      audio?.cue?.('passed');
    }
    return true;
  }

  function recipient(c: Resident) {
    let best = null,
      bestScore = Infinity;
    for (const other of g.life?.crowd || []) {
      if (!safe(other) || other === c || !validId(other.local) || profile(c) === profile(other)) continue;
      const d = dist(c, other);
      if (d < 12 || d > 165) continue;
      // Prefer a contact a short walk away, on this side of the road.
      const score = Math.abs(d - 40) + Math.abs(c.x - other.x) * 0.76 + (other.canCross ? 12 : 0);
      if (score < bestScore) {
        best = other;
        bestScore = score;
      }
    }
    return best;
  }
  function favor(c?: Resident | null) {
    if (delivery) {
      if (!canHandOver()) return false;
      const { from, to, item } = delivery;
      face(to);
      start('point');
      gesture(to, g.time, 'cheer', 2.65);
      remember(to);
      toast(
        residentSpeech(
          to,
          t('收到{item}了，谢啦！', { item: t(item) }) + reward(from, 'delivered', deliveryBonus),
        ),
        3.4,
      );
      delivery = null;
      mark?.(null);
      return true;
    }
    if (!c || saved.delivered.includes(c.local)) return false;
    const to = recipient(c);
    if (!to) {
      toast(t('附近暂时没人需要帮忙。'));
      return false;
    }
    face(c);
    start('wave');
    gesture(c, g.time, 'point', 3);
    delivery = { from: c, to, item: profile(c)[1] };
    mark ??= deliveryMarker();
    mark(to, g.time, true);
    toast(
      residentSpeech(
        c,
        t('请把{item}带给{recipient}，谢谢！', { item: t(delivery.item), recipient: displayName(to) }),
      ),
      3.7,
    );
    if (remember(c)) persist();
    audio?.cue?.('switch');
    return true;
  }
  // A nearby walking companion can join a greeting or dance without
  // completing the introduction, challenge, or delivery for the player.
  function includeCompanion(c: Resident, action: string) {
    if (!(c.buddy >= 0)) return;
    const friend = g.life.crowd[c.buddy];
    if (
      !safe(friend) ||
      friend.buddy !== c.local ||
      friend.talkUntil > g.time ||
      dist(friend, c) > 2.6 ||
      dist(friend, g.p) > 4.6
    )
      return;
    gesture(friend, g.time, action, action === 'dance' ? 11.98 : 2.45);
  }
  function act(action: string) {
    if (action === 'cancel') {
      if (game) stopGame('已退出模仿挑战。');
      else if (delivery) {
        delivery = null;
        mark?.(null);
        toast(t('已取消送物委托。'));
      }
      start('idle');
      return true;
    }
    if (!available() || (pose.action === 'jump' && pose.t < 0.85)) return false;
    if (game) return imitate(action);
    if (action === 'wave' && canHandOver()) return favor();
    const c = neighbor();
    if (action === 'game') return !delivery && startGame(c);
    if (action === 'favor') return favor(c);
    if (!['crouch', 'jump', 'wave', 'dance', 'rest'].includes(action)) return false;
    if (['dance', 'rest', 'crouch'].includes(action) && pose.action === action) {
      start('idle');
      return true;
    }
    if (action === 'dance' || action === 'rest') g.p.speed = 0;
    start(action);
    if ((action === 'dance' || action === 'wave') && c) {
      const [, , line] = profile(c);
      const first = remember(c);
      face(c);
      if (first) persist();
      if (action === 'dance') {
        gesture(c, g.time, 'dance', 11.98);
        includeCompanion(c, 'dance');
        toast(residentSpeech(c, t('好，一起跳！')), 2.05);
      } else {
        const witnessed = g.time - c.witness < 32;
        gesture(c, g.time, witnessed ? 'point' : 'wave', 3.12);
        if (!witnessed) includeCompanion(c, 'wave');
        toast(
          residentSpeech(
            c,
            t(
              witnessed
                ? '刚才太险了。过马路慢一点。'
                : first
                  ? line
                  : saved.delivered.includes(c.local)
                    ? '又见面了！上次多亏你帮忙跑了一趟。'
                    : saved.duets.includes(c.local)
                      ? '又见面了！还记得咱们上次跳的那四拍吗？'
                      : '又见面了！来玩四拍模仿吗？',
            ),
          ),
          3,
        );
      }
    }
    return true;
  }
  function update(dt: number) {
    if (!(dt > 0) || g.paused) return;
    const indoor = g.inside;
    if (!available() || previousIndoor !== indoor) reset();
    previousIndoor = indoor;
    if (pose.action !== 'idle') {
      pose.t += dt;
      if (
        pose.t >= duration[pose.action]! ||
        (['dance', 'rest'].includes(pose.action) && Math.abs(g.p.speed) > 0.48)
      )
        start('idle');
    }
    if (game) {
      if (!street() || !safe(game.npc) || dist(g.p, game.npc) > 4.55) stopGame('离开了舞伴，挑战结束。');
      else if ((game.remaining -= dt) <= 0) {
        stopGame('错过节拍，靠近路人再试一次。');
        audio?.cue?.('failed');
      } else if (g.time - game.npc.poseStart! > 2.35) game.npc.poseStart = g.time;
    }
    if (delivery) {
      const c = delivery.to;
      if (street() && safe(c) && dist(g.p, c) < 4.7 && c.talkUntil < g.time + 0.12)
        gesture(c, g.time, 'wave', 3);
      mark!(c, g.time, indoor == null && !g.ride && !g.network?.racing);
    }
  }
  function hint() {
    if (!available()) return '';
    const actionMenu = g.touch || g.pad;
    if (game) {
      const action = game.sequence[game.step]!;
      return t('第 {beat} 拍　{control}{move} · {seconds} 秒', {
        beat: game.step + 1,
        control: actionMenu ? '' : t(keys[action]!) + ' ',
        move: t(labels[action]!),
        seconds: Math.ceil(game.remaining),
      });
    }
    if (delivery && street()) {
      const { to } = delivery;
      const name = displayName(to);
      return canHandOver()
        ? t('{key} 交给{name}', { key: actionMenu ? t('动作') : 'T', name })
        : t('送给{name} · {dir} {distance} 米', {
            name,
            dir: compassName(angle(g.p, to)),
            distance: Math.round(dist(g.p, to)),
          });
    }
    const c = neighbor();
    if (c)
      return t('{key} · {name}　模仿挑战 / 送物', {
        key: actionMenu ? t('动作') : 'K',
        name: displayName(c),
      });
    if (pose.action === 'crouch') return t('{key} · 站起', { key: actionMenu ? t('动作') : 'Z' });
    if (pose.action === 'rest' || pose.action === 'dance') return t('移动结束动作');
    return '';
  }
  function menu() {
    const c = neighbor(),
      can = available(),
      to = delivery?.to;
    const items: { id: string; label: string; hint: string; disabled: boolean }[] = [];
    const add = (id: string, label: string, hint: string, enabled = can) =>
      items.push({ id, label, hint, disabled: !enabled });
    const doing = pose.action;
    if (canHandOver()) add('wave', t('递交{item}', { item: t(delivery!.item) }), displayName(to!));
    else add('wave', t('挥手'), t('T · 和路人打招呼'));
    add('jump', t('跳跃'), t('空格 · 行进间也能起跳'));
    add('crouch', t(doing === 'crouch' && !game ? '站起' : '蹲下'), t('Z · 低姿慢行'));
    if (!game) {
      add('dance', t(doing === 'dance' ? '结束舞步' : '跳舞'), t('邀请附近路人加入'));
      add('rest', t(doing === 'rest' ? '起身' : '坐下休息'), t('移动即可起身'));
      if (!delivery) {
        add(
          'game',
          t('四拍模仿'),
          !c
            ? t('靠近人行道上的路人')
            : saved.duets.includes(c.local)
              ? t('已完成 · 再玩一次')
              : t('跟上四个动作 · +${bonus}', { bonus: duelBonus }),
          !!c,
        );
        const done = c && saved.delivered.includes(c.local);
        add(
          'favor',
          t('帮忙送物'),
          !c
            ? t('靠近路人接委托')
            : done
              ? t('已帮过这位街坊')
              : t('送达{item} · +${bonus}', { item: t(profile(c)[1]), bonus: deliveryBonus }),
          !!c && !done && !!recipient(c),
        );
      }
    }
    if (game || delivery)
      add('cancel', t(game ? '退出挑战' : '取消委托'), t(game ? '随时可以重新挑战' : '稍后可重新接取'), true);
    return {
      title: game
        ? t('四拍模仿')
        : delivery
          ? t('帮忙送物')
          : c
            ? t('遇见{name}', { name: displayName(c) })
            : t('街头动作'),
      subtitle:
        game || delivery
          ? hint()
          : t('认识 {met} 人 · 模仿 {duets} 次 · 送达 {delivered} 件', {
              met: saved.met.length,
              duets: saved.duets.length,
              delivered: saved.delivered.length,
            }),
      items,
    };
  }
  return {
    pose,
    update,
    act,
    menu,
    reset,
    get limit() {
      return pose.action === 'crouch' ? 1.26 : Infinity;
    },
    get air() {
      return pose.action === 'jump' ? jumpHeight(pose.t) : 0;
    },
    get target() {
      return delivery?.to || null;
    },
    get hint() {
      return hint();
    },
  };
}
