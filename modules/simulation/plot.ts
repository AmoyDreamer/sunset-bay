import type { Point } from './sim.ts';
export type Chapter = (typeof episodes)[number];
export type Progress = ReturnType<typeof stateOf>;

import { dist, canArrest } from './sim.ts';

export const evidence = { x: 21, z: -269 };
const road = (points: [number, number][]) => points.map(([x, z]) => ({ x, z }));
export const episodes = [
  {
    title: '寄给明天',
    venue: 0,
    description:
      '七年前，渡轮「白鹭」在台风夜搁浅。所有人都说，船长宁海丢下乘客，独自开走了救生艇。今晚，鹈鹕酒店给你打来电话，说父亲留了件东西。',
    reward: 400,
    lines: [
      ['潘姨', '小舟？我一听那台车的声音，就知道是你。你爸以前每个星期五都来这儿接你。'],
      ['宁舟', '您说前台有个包裹。谁寄来的？'],
      ['潘姨', '出事那天，你爸把船票寄在前台，说「明天给小舟」。第二天，北港就封了。'],
      ['宁舟', '两张早班船票……这盘打了结的带子也是他留下的？'],
      [
        '潘姨',
        '带子是我录的。前台那台收音机能同时收电台和岸台。今晚电台停播，我才翻出它。快去霓虹车坊，阿野会修。',
      ],
    ],
  },
  {
    title: '九十八点六',
    venue: 1,
    description: '找到霓虹车坊的检修台。阿野能接好断带，试着从录音里分离出当晚的船岸通话。',
    reward: 600,
    lines: [
      ['阿野', '磁带我接上了。左声道全是电台的点歌节目，右边像是有人在说话。'],
      ['宁舟', '我爸教过我，电台跟岸台会同时报时。找到整点那一声，就能对上了。'],
      ['阿野', '机背上刻着 FM 98.6。转到这个频率，我把杂音滤掉。'],
      ['调谐器', '把指针对准海风电台，锁定 98.6 MHz。', 'tune'],
      ['白鹭号 · 船长', '岸台，我去接灯塔那三个人。撤离名单放在北港二号柜。小舟要是来找我，跟他说……'],
      ['阿野', '后面被录掉了。旧码头封了七年，今晚就要拆了。上车，我帮你盯着清场时间。'],
    ],
  },
  {
    title: '封港倒计时',
    path: road([
      [-90, -90],
      [-90, -180],
      [0, -180],
      [0, -270],
    ]),
    limit: 65,
    reward: 850,
    description: '驾驶车辆穿过四处路标，赶在封港前抵达北港。上车起步后开始 65 秒倒计时。',
    start: { x: -86.4, z: -62, yaw: 0 },
  },
  {
    title: '名单上的人',
    point: evidence,
    reward: 500,
    description: '在北港沙滩寻找二号寄存柜。停车后步行靠近，按 F 打开柜门。',
    lines: [
      [
        '二号寄存柜',
        '铁门被海盐咬得发涩。柜里有一部应急发报机，一本船员日志，还有一张孩子画的白鹭。画的背面用铅笔抄着海风电台的热线。',
      ],
      ['宁舟', '十七名乘客全部上岸。灯塔接回三人。名单上最后一个人是……林汐？那个电台主持人？'],
      ['热线接通', '你照着画背面的号码拨过去。响了两声，有人接起了电话。'],
      ['林汐 · 海风电台', '我是林汐。那年我才十岁。你爸把救生衣套在我身上，自己留在了艇外。'],
      ['宁舟', '为什么这么多年，谁都没听过你们的证词？'],
      [
        '林汐',
        '我们说过。他们嫌孩子的记忆靠不住。电台只播了求救录音的前半段。带原件来，我把最后六分钟留给你。',
      ],
      ['北港调度', '二号柜的发报机离线了。各巡逻车，拦截携带发报机离港的车辆。'],
    ],
  },
  {
    title: '静默区',
    path: road([
      [0, -180],
      [0, -90],
      [-180, -90],
      [-270, -90],
      [-270, 90],
    ]),
    chase: true,
    reward: 1250,
    description: '把日志送到电台街区。穿过五处路口，保持距离。截停进度满时可从本章重试。',
    start: { x: -3.6, z: -270, yaw: Math.PI },
  },
  {
    title: '最后一班船',
    venue: 2,
    description: '走进海风电台，在调音台旁决定最后一段节目的播出方式。选择会改变结局。',
    reward: 2000,
    lines: [
      ['林汐', '救援站收回了发报机，警报解除了。还有六分钟，这个频率明天就交给别的台了。'],
      ['宁舟', '我有整卷录音。最后有你们的名字，如果抹掉，可能还会有人说我剪过带子。'],
      [
        '林汐',
        '我可以用自己的名字作证，另外两个人还没有回信。原件交给调查员，或者让我们在话筒前把那一夜说完。',
      ],
      ['宁舟', '推子在我手边。红灯亮了。', 'choice'],
    ],
  },
];
export const finales = [
  {
    name: '仍在收听',
    choice: '请林汐现场作证',
    lines: [
      ['林汐 · 直播', '我是白鹭号最后一名获救的乘客。我记得宁船长把我推上了艇。我也记得，他没能回来。'],
      ['宁舟', '爸，我是小舟。那两张船票我带着呢。今天，我们一起坐到终点。'],
      [
        '三个月后',
        '听众寄来两箱照片，拼出了那夜的航线。纪念碑上补刻了宁海的名字。每个星期五，你和林汐都去码头，替渡轮上的乘客拍一张合影。',
      ],
    ],
  },
  {
    name: '留白的十一秒',
    choice: '隐去姓名，送交原件',
    lines: [
      [
        '宁舟 · 直播',
        '接下来的十一秒没有声音。那是三个家庭的名字。未剪辑的磁带和签字日志，已经交给海事调查员。',
      ],
      ['海风电台', '只有磁带转轴的轻响。然后传来船长换班时常吹的那段口哨。'],
      [
        '三个月后',
        '调查报告认定宁海在最后一次救援中殉职。两位匿名乘客寄来一张白鹭画。你把它夹在船票里，搭上了复航后的第一班渡轮。',
      ],
    ],
  },
];
export function stateOf(input?: unknown) {
  const v = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};

  const chapter =
    typeof v.chapter === 'number' && Number.isInteger(v.chapter) && v.chapter >= 0 && v.chapter <= 6
      ? v.chapter
      : 0;
  const badges = [
    ...new Set(
      (Array.isArray(v?.badges) ? v.badges : []).filter((i: unknown): i is number => i === 0 || i === 1),
    ),
  ];
  return {
    chapter,
    active: chapter < 6 && v?.active !== false,
    badges,
    ending: v?.ending === 1 ? 1 : 0,
    paid: Math.max(chapter, Math.min(6, typeof v.paid === 'number' && Number.isInteger(v.paid) ? v.paid : 0)),
  };
}
export function beat(s: Progress, ending = 0) {
  if (s.chapter >= 6) return 0;
  const id = s.chapter++,
    gain = s.paid > id ? 0 : episodes[id]!.reward;
  s.paid = Math.max(s.paid, s.chapter);
  if (s.chapter === 6) {
    s.ending = ending;
    s.active = false;
    if (!s.badges.includes(ending)) s.badges.push(ending);
  }
  return gain;
}
export const trip = () => ({ index: 0, clock: 0, pressure: 0, moving: false, done: false });
export function routeTick(
  e: Chapter | undefined,
  r: ReturnType<typeof trip>,
  p: Point & { speed: number },
  dt: number,
  driving: boolean,
  copDistance: number,
) {
  if (!e?.path || r.done) return;
  if (driving && Math.abs(p.speed) > 0.65) r.moving = true;
  if (!r.moving) return;
  r.clock += dt;
  if (e.chase)
    r.pressure = Math.min(7, Math.max(0, r.pressure + dt * (canArrest(copDistance, p) ? 1 : -0.7)));
  if (r.clock > (e.limit ?? Infinity) || r.pressure >= 7) {
    r.done = true;
    return 'fail';
  }
  if (driving && dist(p, e.path[r.index]!) < 14.5) {
    if (++r.index === e.path.length) {
      r.done = true;
      return 'done';
    }
    return 'point';
  }
}
