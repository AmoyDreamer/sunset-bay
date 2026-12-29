import type { Game, AudioEngine } from '../state.ts';
import { element as $ } from './elements.ts';
import { onLocaleChange, t } from './locale.ts';
import { contactSheet } from './contactSheet.ts';
import {
  aligned,
  berths,
  firstExposure,
  tags,
  type Journal,
  type Reply,
  type Stop,
} from '../../../modules/simulation/lantern.ts';

export const title: Record<Stop, string> = {
  desk: '鹈鹕酒店 · 留言机',
  port: '北岬货港 · 值班亭',
  airport: '云港机场 · 行李牌',
  towers: '滨河双塔 · 河岸',
  gallery: '环湾美术馆 · 叠片台',
  answer: '鹈鹕酒店 · 回音',
  wind: '归班灯',
  echo: '岩谷回声',
};
const names = { message: '给下一班留一段回信', porch: '让门廊灯回应' };
const intent = {
  message: '把你想说的话录在那两段留言后面，留给来接班的人。',
  porch: '用门廊灯回一个暗号。让还在路上的人远远就能看见。',
};
export const replyText = {
  message: '咔哒。潘姨在磁带上写下 03。前两段留言后，传出你的声音。“灯亮着。今晚，换我等你们。”',
  porch: '门廊灯闪了两短一长。潘姨把灯牌朝向街口。“末班车过了，他们走回来。拐过弯就能看见。”',
};
const returnText = {
  message: '磁带旁多了张换班条。“第 03 段，听见了。今晚别等，给自己也留碗热汤。”落款是三种不同的笔迹。',
  porch: '潘姨在柜台上敲了两短一长。“他们说好了，最后一个回来的人就这么敲门。我一听就知道，人齐了。”',
};
const windEnd = '程姐把牌子转向东边。“沿箭头走，第一扇亮着的窗就是食堂。给你留了碗热汤。”';
const echoEnd = '林遥的观察簿 · 赤岩拱门西壁。雨燕藏在裂隙里。先听见翅膀擦过石头，才听见山谷回答。';
interface Visit {
  g: Game;
  log: Journal;
  id: Stop;
  audio: Pick<AudioEngine, 'cue' | 'stopSignal'>;
  clear: () => void;
  halt: () => void;
  mode: 'play' | 'offer' | 'revisit';
  accept: () => void;
  decline: () => void;
  confirm: (reply?: Reply) => boolean;
  next: (id: Stop) => void;
}
export function investigate({ g, log, id, audio, clear, halt, mode, accept, decline, confirm, next }: Visit) {
  const box = $('talk'),
    buttons = $('answers'),
    art = document.createElement('div');
  art.className = 'negative';
  $('sentence').before(art);
  $('tuner').hidden = true;
  box.classList.add('casebook');
  box.dataset.stop = id;
  g.dialogue = g.paused = true;
  g.line = -1;
  g.messageUntil = 0;
  clear();
  halt();
  $('hud').hidden = true;
  const revisit = mode === 'revisit';
  let view = draw,
    step = 0,
    x = 0,
    y = 0,
    selected: Reply | null = null,
    replayed = false,
    error = '',
    hint = false,
    chart = false,
    recording = 1,
    misses = 0,
    closed = false;
  if (id === 'towers') {
    x = -5;
    y = 4;
    step = firstExposure(log);
  }
  if (id === 'gallery') x = -3;
  if (id === 'echo') x = 1;
  const unsubscribe = onLocaleChange(() => {
    audio.stopSignal();
    render(true);
  });
  function close() {
    if (closed) return;
    closed = true;
    audio.stopSignal();
    unsubscribe();
    art.remove();
    buttons.replaceChildren();
    box.classList.remove('casebook');
    delete box.dataset.stop;
    box.oncancel = box.onkeydown = $('talkClose').onclick = null;
    box.close();
    g.paused = g.dialogue = false;
    $('hud').hidden = false;
    clear();
    halt();
  }
  box.oncancel = (e) => {
    e.preventDefault();
    close();
  };
  $('talkClose').onclick = close;
  function render(keep = false) {
    const focus = keep ? document.activeElement?.id : '';
    buttons.replaceChildren();
    $('talkTitle').textContent =
      (id === 'wind' || id === 'echo' ? t('街头见闻') : t('留灯')) + '   /   ' + t(title[id]);
    view();
    const focused = focus && document.getElementById(focus);
    (
      focused ||
      buttons.querySelector<HTMLElement>('.primary') ||
      (buttons.firstElementChild as HTMLElement)
    )?.focus({ preventScroll: true });
    if (!keep) box.scrollTop = 0;
  }
  function put(key: string, label: string, click: () => void, primary = false) {
    const button = document.createElement('button');
    button.id = 'case-' + key;
    button.textContent = t(label);
    button.className = primary ? 'primary' : 'soft';
    button.onclick = () => {
      if (!closed) click();
    };
    buttons.append(button);
  }
  function tell(who: string, text: string, caption = '', help = '') {
    $('speakerName').textContent = t(who);
    $('sentence').textContent = t(text);
    art.innerHTML =
      id === 'port' && !chart && view !== receipt
        ? ''
        : contactSheet(
            id,
            step,
            id === 'desk' ? recording : x,
            y,
            id === 'answer' && (view === receipt || revisit) ? log.reply : null,
          );
    const note = document.createElement('div');
    note.className = 'caption';
    note.textContent = [t(caption), t(error), hint ? t(help) : ''].filter(Boolean).join('   ·   ');
    note.setAttribute('role', 'status');
    art.append(note);
    if (help)
      put('hint', hint ? '收起提示' : '看提示', () => {
        hint = !hint;
        render(true);
      });
  }
  function change() {
    error = '';
    render(true);
  }
  function slide() {
    step++;
    error = '';
    hint = false;
    misses = 0;
    render();
  }
  function miss(why: string) {
    error = why;
    if (++misses >= 2 && log.assist && id !== 'port') hint = true;
    render(true);
  }
  function play() {
    audio.cue(id === 'desk' ? (recording === 1 ? 'rain' : 'hoist') : id === 'echo' ? 'bird' : 'pulse');
  }
  function hear() {
    put('hear', '再听一次', play);
  }
  function playReply() {
    audio.cue(log.reply === 'porch' ? 'pulse' : 'recorder');
  }
  function done() {
    if (view === receipt) return;
    if (!confirm(selected ?? undefined)) return close();
    audio.stopSignal();
    if (id === 'answer') {
      // Refresh the paused desk once so it agrees with the receipt during a replacement.
      halt();
      playReply();
    } else audio.cue('passed');
    view = receipt;
    error = '';
    hint = false;
    render();
  }
  function receipt() {
    const notes = {
      desk: '潘姨抬起头。廊灯也闪了两短一长。“他总说，听见这三声，就知道有人等他。底片是北岬货港寄来的。”',
      port: '两张交接单夹在玻璃背面。一张有机场的行李戳，另一张浸过水，印着两栋楼。先查哪一张？',
      airport: '文叔说，零点十三分，他在机场接班。每次下夜班经过那盏灯，他都记得给下一班捎句话。',
      towers: '倒影里，B7 窗口有人举起手电。照片背面写着“慢三分钟”。袖口绣着渡口的白线。',
      gallery:
        '零点十三分，机场有人接班，河边有人闪灯。相隔几条街，怎么会是同一个人？底片边沿挤满了不同的笔迹。',
      answer: (revisit && !replayed ? returnText : replyText)[log.reply ?? 'message'],
      wind: windEnd,
      echo: echoEnd,
    };
    if (id === 'wind') step = 2;
    if (id === 'echo') x = -1;
    if (id === 'answer' || id === 'desk') step = 1;
    const caption =
      id !== 'answer'
        ? ''
        : log.reply === 'message'
          ? '留言机 · 第 03 段 · 给下一班'
          : '门廊灯 · 两短一长 · 等你回来';
    const heading = g.saveError ? '未保存' : revisit ? '回访' : '已记入手记';
    tell(heading, notes[id], g.saveError ? '存储不可用，进度仅本次有效' : caption);
    if (id === 'answer')
      put('again', log.reply === 'porch' ? '重看灯号' : '重放回信', () => {
        replayed = true;
        playReply();
        render(true);
      });
    if (id === 'port')
      for (const lead of ['airport', 'towers'] as const)
        put(
          lead,
          title[lead],
          () => {
            close();
            next(lead);
          },
          lead === 'airport',
        );
    put('close', id === 'port' ? '稍后再选' : '收好手记', close, id !== 'port');
  }
  function draw() {
    if (revisit) return receipt();
    if (mode === 'offer' && id === 'desk') {
      tell(
        '潘姨',
        '走之前，愿意帮我认个声音吗？不是那盘磁带。是有人年年问我，门口那盏灯，还亮着吗？',
        '接下《留灯》会暂停主线，随时可以从任务页继续。',
      );
      put('later', '先去车坊', () => {
        close();
        decline();
      });
      put(
        'accept',
        '留下来听',
        () => {
          accept();
          play();
          view = puzzle;
          render();
        },
        true,
      );
      return;
    }
    if (mode === 'offer' && !step) {
      tell(
        id === 'wind' ? '程姐' : '林遥',
        id === 'wind'
          ? '检修车刚走，岔路的牌子全乱了。能帮我把夜班的人指回去吗？'
          : '我只听见回声。能帮我找到岩壁上最先响起来的那一声吗？',
      );
      put('decline', '这次不了', () => {
        close();
        decline();
      });
      put(
        'accept',
        '我来帮忙',
        () => {
          accept();
          view = puzzle;
          render();
        },
        true,
      );
      return;
    }
    puzzle();
  }
  function puzzle() {
    switch (id) {
      case 'desk':
        if (step === 0) {
          tell(
            '潘姨',
            '“门口那盏灯，还亮着吗？”每逢换班就有这句，谁也不留名。这是前台的旧留言，跟你爸那盘带子没关系。',
            '第一段 · 雨声　短　短　长',
          );
          put('rain', '重播 01 · 雨声', play);
          put(
            'compare',
            '听另一年同一天的留言',
            () => {
              recording = 2;
              play();
              slide();
            },
            true,
          );
          return;
        }
        tell(
          '宁舟',
          '一个人背后是雨，另一个人背后有起重机。两段留言结束前都响了什么？',
          recording === 1 ? '第一段 · 雨声　短　短　长' : '第二段 · 吊索　短　短　长',
          '比较两条波形，最后一格最宽。',
        );
        for (const n of [1, 2]) {
          put(n === 1 ? 'rain' : 'hear', n === 1 ? '重播 01 · 雨声' : '重播 02 · 吊索', () => {
            recording = n;
            play();
            render(true);
          });
        }
        put('long', '一长两短', () => miss('第一声很短，听听最后一声。'));
        put('match', '两短一长', () => {
          step = 1;
          done();
        });
        put('even', '三声一样长', () => miss('两段的末尾都拖长了。'));
        return;
      case 'port':
        tell(
          '北岬夜班',
          '看窗上的灯牌。哪一班用留言里的节奏呼叫？',
          chart ? '04　长短短　 /　07　短短长　 /　09　短长短' : '留言末尾　短　短　长',
          chart ? '找两短一长的灯牌，查看 07 号交接单。' : '',
        );
        hear();
        put('chart', chart ? '回看现场' : '核对手记', () => {
          chart = !chart;
          hint = false;
          render(true);
        });
        for (const { number: n, long } of berths)
          put('booth' + n, n, () =>
            long === 2 ? done() : miss(n === '04' ? '04 的长音在最前面。' : '09 的长音夹在中间。'),
          );
        return;
      case 'airport':
        tell(
          '文叔',
          '末班机十一月六日深夜到。我把行李牌挂上去，又过了十八分钟，才在七号柜台签了交接单。',
          log.trail.includes('towers')
            ? '窗号 B7 已排除 A 区。票面 11 月 6 日 23:55。'
            : '交接单 · 核对日期、班次与柜台号',
          '过了午夜，日期往后一天。找 7 日零点十三分的 B7。',
        );
        for (const i of tags(log))
          put(
            'tag' + i,
            ['A7 · 11/07 00:13', 'B7 · 11/06 00:13', 'A5 · 11/06 23:55', 'B7 · 11/07 00:13'][i]!,
            () =>
              i === 3 ? done() : miss(i === 1 ? '那是前一晚。交接时已经跨日。' : '吊牌右侧是 B 区七号柜台。'),
          );
        return;
      case 'towers': {
        const locked = aligned(x, y);
        const frames = ['23:57', '00:04', '00:10'];
        tell(
          '宁舟',
          '相机慢三分钟。找到交班时拍的那张，把楼顶和水面移进虚线，再看灯光。',
          (firstExposure(log) ? t('机场记录排除了午夜前的底片') : t('底片边注 · 换班前十三分钟是午夜')) +
            '  /  ' +
            frames[step] +
            '  /  ' +
            (locked ? (step === 2 ? 'B7' : t('窗灯未亮')) : t('横 {x}　纵 {y}', { x, y })),
          '选 00:10，向右、向上移到零附近。可以使用辅助对齐。',
        );
        put('frame', '换底片', () => {
          step = step === 2 ? firstExposure(log) : step + 1;
          change();
        });
        for (const [k, dx, dy] of [
          ['←', -1, 0],
          ['→', 1, 0],
          ['↑', 0, -1],
          ['↓', 0, 1],
        ] as const)
          put(k, k, () => {
            x = Math.max(-6, Math.min(6, x + dx));
            y = Math.max(-5, Math.min(5, y + dy));
            change();
          });
        put('align', '辅助对齐', () => {
          x = y = 0;
          change();
        });
        put(
          'read',
          '读窗号',
          () =>
            !locked ? miss('倒影没有贴上虚线。') : step !== 2 ? miss('那时窗户还是暗的，换一张。') : done(),
          true,
        );
        return;
      }
      case 'gallery':
        tell(
          '环湾美术馆 · 展台',
          '把机场原件 AP 放在上面，再把 B7 的相机时间校准到现场时间。两张底片的脉冲重合了吗？',
          'AP 00:13　/　B7 00:10　·　相机慢三分钟',
          '先交换图层，让 AP 在上。把下方时间调到 00:13。',
        );
        put('swap', '交换图层', () => {
          step = 1 - step;
          change();
        });
        put('earlier', '− 1', () => {
          x = Math.max(-6, x - 1);
          change();
        });
        put('later', '+ 1', () => {
          x = Math.min(6, x + 1);
          change();
        });
        put(
          'overlap',
          '透光检查',
          () => (!step ? miss('原件在下，时间标尺反了。') : x !== 0 ? miss('两道信号还错开着。') : done()),
          true,
        );
        return;
      case 'answer':
        if (step === 0) {
          tell(
            '宁舟',
            '登记簿里有一行没写完。零点十三分，文叔在机场签字，B7 的窗灯也亮了。该在“来电人”一栏写下谁的名字？',
            '两地记录 · 同一天，同一分钟，不同的笔迹',
            '隔着几条街，一个人来得及吗？',
          );
          put('wen', '文叔', () => miss('文叔签字时，河边是谁在闪灯？'));
          put('crew', '值夜班的人们', slide);
          put('pan', '潘姨', () => miss('潘姨在酒店接电话。'));
          return;
        }
        tell(
          '潘姨',
          selected
            ? intent[selected]
            : '“我还当是老客人忘了自己的名字。”她翻开登记簿。每到换班，上一班的人都替下一班问一次。今晚怎么答？',
          selected ? '预览 · 确认后才会留下回应' : '两种回应都可以回来查看，不影响渡轮的故事。',
        );
        if (!selected)
          for (const choice of ['message', 'porch'] as const)
            put(choice, names[choice], () => {
              selected = choice;
              slide();
            });
        else {
          put('back', '重新选择', () => {
            selected = null;
            step = 1;
            change();
          });
          put('confirm', '确认留下回应', done, true);
        }
        return;
      case 'wind':
        tell(
          '程姐',
          '归班车先过三角路标，再过菱形路标。两块牌都要指向日出的方向。',
          step ? '△ →     ◇ ?' : '△ ?     ◇ ?',
          '先把三角牌拨向东，再把菱形牌拨向东。',
        );
        for (const [i, shape] of ['△', '◇'].entries()) {
          put('west' + i, shape + ' ←', () => miss('左边是回机房的路，向东才回家。'));
          put('east' + i, shape + ' →', () =>
            i !== step ? miss('按班车经过的顺序来。') : i ? done() : slide(),
          );
        }
        return;
      case 'echo':
        tell(
          '林遥',
          '面朝北。我把第一声描成实线，随后那声是岩壁反射。让取景圈对准鸟巢，别惊动它们。',
          ['西壁 · 先响', '拱门 · 风声', '东壁 · 后响'][x + 1]!,
          '朝左移两次，观察西壁的裂隙。',
        );
        hear();
        put('west', '←', () => {
          x = Math.max(-1, x - 1);
          change();
        });
        put('east', '→', () => {
          x = Math.min(1, x + 1);
          change();
        });
        put('focus', '记录栖息处', () => (x === -1 ? done() : miss('再往西找找，先响的是实线。')), true);
        return;
    }
  }
  box.onkeydown = (e) => {
    const k = ({ ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' } as Record<string, string>)[
      e.code
    ];
    if (k && id === 'towers' && view !== receipt) {
      e.preventDefault();
      document.getElementById('case-' + k)?.click();
    }
  };
  if (mode === 'play' && (id === 'desk' || id === 'echo')) play();
  if (revisit && id === 'answer') playReply();
  box.showModal();
  render();
}
