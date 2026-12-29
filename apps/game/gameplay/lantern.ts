import type { Game, AudioEngine, Toast } from '../state.ts';
import { dist, type Point, type Position } from '../../../modules/simulation/sim.ts';
import {
  Assist,
  booth,
  encounters,
  eligible,
  opportunity,
  offers,
  lanternSave,
  leads,
  record,
  restart,
  streets,
  type Encounter,
  type Stop,
} from '../../../modules/simulation/lantern.ts';
import { investigate, title } from '../ui/investigation.ts';
import { t } from '../ui/locale.ts';
import { venues } from './interiors.ts';

const venue = (id: Stop) => (id === 'desk' || id === 'answer' ? 0 : id === 'gallery' ? 7 : null);
const destination = (id: Stop): Point => {
  if (id in streets) return streets[id as keyof typeof streets];
  const door = venues[venue(id)!]!;
  return { x: door.x + 1.45, z: door.z };
};
const isEvent = (id: Stop): id is Encounter => id === 'wind' || id === 'echo';
const actions: Record<string, string> = {
  drive: '{key} 沿金线去酒店',
  brake: '{key} 在酒店前减速',
  park: '{key} 下车',
  walk: '{key} 走到酒店门口',
  enter: '{key} 进门',
  counter: '{key} 靠近前台',
  talk: '{key} 和潘姨交谈',
};
const rumor = {
  wind: '海角风电场 · 月夜或阵雨，留意岔路的三角牌。',
  echo: '赤岩拱门 · 晴朗或雨后的日落，停稳听岩壁。',
};
type Services = {
  persist: () => void;
  clear: () => void;
  halt: () => void;
  place: (p: Position) => void;
  toast: Toast;
  audio: Pick<AudioEngine, 'cue' | 'stopSignal'>;
  show?: (id: Encounter | null) => void;
};

export function fieldGuide(g: Game, services: Services) {
  const { persist, place, toast } = services;
  const log = (g.save.lantern = lanternSave(g.save.lantern));
  const help = new Assist(),
    gate = offers();
  let sign: Encounter | null = null;
  let focus: Stop | null = null,
    request: Encounter | null = null,
    point: Point | null = null;
  let approach = 'drive',
    action = '',
    expanded = false,
    slow = 0,
    activeTime = 0;
  const solo = () => !g.team && !g.network?.busy;
  const blocked = () =>
    !!(g.ride || g.heat > 0 || g.hunting || g.run.id >= 0 || g.social?.target || g.chapter?.path);
  const unlocked = () => g.save.story.chapter > 0 || g.save.story.paid > 0;
  const front = () => g.inside !== null && dist(g.p, g.story.room().spot) < 2.55;
  const ready = () => solo() && !blocked() && !g.dialogue;
  const interaction = () => t(g.pad ? '按 X' : g.touch ? '点互动' : '按 F');
  function suspend() {
    if (point && g.goal === point) g.goal = null;
    if (sign) services.show?.(null);
    focus = request = point = sign = null;
    action = '';
    expanded = false;
    slow = 0;
  }
  function choose(id: Stop, travel = false) {
    if (!ready()) return;
    if (isEvent(id) && log.accepted && log.accepted !== id && !log.seen.includes(id)) {
      toast('先完成已接下的街头见闻。');
      return;
    }
    suspend();
    g.story.deactivate();
    focus = id;
    point = destination(id);
    if (travel) {
      const i = venue(id);
      if (i !== null) g.story.go(i);
      else place({ ...point, x: point.x + 3.6, yaw: 0 });
    }
    route();
    if (!travel) toast(t(title[id]));
  }
  function route() {
    if (!focus) return;
    if (g.inside === null) g.goal = point;
    else g.goal = venue(focus) === g.inside ? g.story.room().spot : g.story.room().exit;
  }
  function visit(id: Stop, mode: 'play' | 'offer' | 'revisit') {
    investigate({
      g,
      log,
      id,
      mode,
      ...services,
      accept() {
        if (id === 'desk') g.story.deactivate();
        else if (readyForEvent(id)) {
          log.accepted = id;
          persist();
        } else return;
        focus = id;
        point = destination(id);
        request = null;
        route();
      },
      decline() {
        if (isEvent(id)) gate.decline(id, activeTime);
        suspend();
      },
      confirm(reply) {
        if (!solo() || focus !== id || !record(log, id, reply)) return false;
        persist();
        suspend();
        const next = leads(log);
        if (!isEvent(id) && next.length === 1) {
          focus = next[0]!;
          point = destination(focus);
          route();
        }
        return true;
      },
      next: choose,
    });
  }
  function readyForEvent(id: Stop): id is Encounter {
    return isEvent(id) && solo() && !blocked() && !g.chapter && request === id && !log.accepted;
  }
  function nearby(): Stop | null {
    if (!ready()) return null;
    if (g.inside !== null) {
      if (!front()) return null;
      if (focus && venue(focus) === g.inside) return focus;

      if (!focus && g.inside === 0 && unlocked() && (!g.chapter || g.save.story.chapter === 1)) {
        if (log.reply) return 'answer';
        if (!log.trail.length) return 'desk';
      }
      return null;
    }
    if (!g.foot) return null;
    // The front pavement is also accessible from either end of the block.
    if (
      focus === 'port' &&
      g.p.x >= booth.x + booth.w / 2 &&
      g.p.x <= streets.port.x - 4 &&
      Math.abs(g.p.z - booth.z) < booth.d / 2
    )
      return 'port';
    if (focus && point && dist(g.p, point) < 6.4 && venue(focus) === null) {
      if (!isEvent(focus) || log.accepted === focus) return focus;
    }
    if (
      request &&
      dist(g.p, streets[request]) < 6.4 &&
      (log.seen.includes(request) ||
        log.accepted === request ||
        eligible(request, g.save.night, g.save.weather))
    )
      return request;
    return null;
  }
  function interact() {
    const id = nearby();
    if (!id) return false;
    if (isEvent(id)) {
      visit(id, log.seen.includes(id) ? 'revisit' : log.accepted === id ? 'play' : 'offer');
    } else if (id === 'answer' && log.trail.length === 6) visit(id, 'revisit');
    else if (focus === id) visit(id, 'play');
    else if (id === 'answer') visit(id, 'revisit');
    else visit('desk', 'offer');
    return true;
  }
  function checkStreet() {
    request = sign = null;
    if (g.inside !== null) return;
    const available = !g.chapter && (focus ? isEvent(focus) : !g.goal) && !blocked();
    for (const id of encounters) {
      const distance = dist(g.p, streets[id]);
      if (distance > 90) {
        gate.leave(id);
        continue;
      }
      if (distance <= 64 && log.seen.includes(id)) sign = id;
      if (!available || (focus && focus !== id)) continue;
      if (distance > 64) continue;
      if (
        (log.seen.includes(id) && focus === id) ||
        log.accepted === id ||
        opportunity(gate, log, id, activeTime, eligible(id, g.save.night, g.save.weather))
      ) {
        request = sign = id;
        return;
      }
    }
  }
  function update(dt: number, active: boolean) {
    if (!solo()) return;
    if (active) activeTime += dt;
    if (focus && blocked()) suspend();
    if (focus) route();
    slow -= dt;
    if (slow <= 0) {
      slow = 0.24;
      const previous = sign;
      checkStreet();
      if (previous !== sign) services.show?.(sign);
    }
    if (focus || request || g.inside === 0) {
      const id = nearby();
      if (id)
        g.action = t(
          id === 'desk'
            ? '听留言'
            : id === 'answer' && (focus !== 'answer' || log.trail.length === 6)
              ? log.reply === 'message'
                ? '回访 · 第 03 段'
                : '回访 · 两短一长'
              : isEvent(id)
                ? title[id]
                : '调查',
        );
    }
    if (
      !g.chapter ||
      g.save.story.chapter ||
      (g.inside !== null && g.inside !== 0) ||
      !log.assist ||
      !g.goal
    ) {
      if (action) {
        action = '';
        help.tick('', 0);
      }
      return;
    }
    const d = dist(g.p, g.goal);
    action =
      g.inside === 0
        ? front()
          ? 'talk'
          : 'counter'
        : g.foot
          ? d < 2.9
            ? 'enter'
            : 'walk'
          : d > 17
            ? 'drive'
            : Math.abs(g.car.speed) > 3
              ? 'brake'
              : 'park';
    expanded = help.tick(action, active ? dt : 0);
  }
  function guidance() {
    if (!action || !solo() || !g.chapter || !log.assist) return '';
    const walk = t(g.pad ? '左摇杆' : g.touch ? '↑' : 'WASD');
    const use = interaction();
    const key =
      action === 'walk' || action === 'counter'
        ? walk
        : action === 'drive'
          ? g.pad
            ? 'RT'
            : g.touch
              ? '↑'
              : 'W'
          : action === 'brake'
            ? g.pad
              ? 'LT'
              : g.touch
                ? '↓'
                : 'S'
            : use;
    const step = t(actions[action]!, { key });
    if (!expanded) return step;
    return (
      step +
      ' · ' +
      t(
        action === 'drive' || action === 'walk'
          ? '任务页可直达酒店'
          : action === 'counter'
            ? '朝金色标记走'
            : '站稳后轻按一次',
      )
    );
  }
  function objective() {
    if (!solo() || blocked() || g.chapter) return null;
    const id = focus || request;
    if (!id) return null;
    if (
      isEvent(id) &&
      id === focus &&
      !request &&
      !log.seen.includes(id) &&
      !log.accepted &&
      point &&
      dist(g.p, point) < 50
    ) {
      return {
        name: t(title[id]),
        nearby: null,
        detail: t(
          !gate.available(id, activeTime)
            ? '离开这片街区，稍后再来'
            : id === 'wind'
              ? '月夜或阵雨时再来'
              : '晴朗或雨后，日落时再来',
        ),
      };
    }
    if (id === 'port' && point && g.inside === null && !g.foot && dist(g.p, point) < 85) {
      return {
        name: t(title.port),
        detail: t(dist(g.p, point) > 25 ? '找吊着红箱的双臂吊机' : '靠边停稳，下车看灯牌'),
        nearby: null,
      };
    }
    const detail =
      g.inside !== null && venue(id) !== g.inside
        ? t('先到出口')
        : isEvent(id) && log.seen.includes(id)
          ? t(id === 'wind' ? '归班向东 → 回看致谢' : '西壁雨燕 · 翻阅记录')
          : !g.foot && point && dist(g.p, point) > 25
            ? t('沿金线行驶')
            : !g.foot
              ? t('停稳后下车调查')
              : g.action
                ? interaction() + ' · ' + g.action
                : t('走近金色标记');
    return { name: t(title[id]), detail, nearby: request ? streets[request] : null };
  }
  function menu(panel: HTMLElement, close: () => void, map: boolean) {
    if (!solo()) return;
    const article = document.createElement('article');
    article.className = 'storyCard notebook';
    if (map) panel.append(article);
    else panel.querySelector('.storyCard')!.after(article);
    function text(tag: string, s: string) {
      const el = document.createElement(tag);
      el.textContent = s;
      article.append(el);
      return el;
    }
    function button(key: string, label: string, fn: () => void, primary = false, disabled = false) {
      const b = document.createElement('button');
      b.id = 'notes-' + key;
      b.className = primary ? 'primary' : 'soft';
      b.textContent = label;
      b.disabled = disabled;
      b.onclick = fn;
      article.append(b);
    }
    function row(id: Stop, info: string) {
      text('p', info);
      button(
        id,
        t(title[id]),
        () => {
          close();
          choose(id);
        },
        focus === id,
        blocked(),
      );
      button(
        'go-' + id,
        t('直达附近'),
        () => {
          close();
          choose(id, true);
        },
        false,
        blocked(),
      );
    }
    if (!map) {
      text('div', t('城市手记 · 单人')).className = 'eyebrow';
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = t('重看操作引导');
      const p = document.createElement('p');
      p.textContent = t(
        '{gas} 行驶，{stop} 刹车。停稳后{use}下车，{walk} 走近金色标记，再{use}进门或调查。任务页可直达，地图可改道。',
        {
          gas: g.pad ? 'RT' : g.touch ? '↑' : 'W',
          stop: g.pad ? 'LT' : g.touch ? '↓' : 'S',
          walk: g.pad ? t('左摇杆') : g.touch ? '↑ ↓ ‹ ›' : 'WASD',
          use: interaction(),
        },
      );
      details.append(summary, p);
      article.append(details);
      const label = () => t(log.assist ? '关闭分步提示' : '开启分步提示');
      button('assist', label(), () => {
        log.assist = !log.assist;
        persist();
        document.getElementById('notes-assist')!.textContent = label();
        help.tick('', 0);
      });
    }
    if (g.saveError) text('p', t('存储不可用，进度仅本次有效'));
    if (blocked()) text('p', t('先完成当前活动，或回到自由探索。'));
    else text('p', t('点地点开启导航，或直达附近。切换会暂停当前路线，保留已确认的线索。'));
    if (focus)
      button('pause', t('暂停手记路线'), () => {
        close();
        suspend();
        g.story.sync();
      });
    if (unlocked()) {
      text('h2', t('留灯') + '   ' + log.trail.length + ' / 6');
      if (log.trail.length) text('small', log.trail.map((s) => t(title[s]).split(' · ')[0]).join('  ›  '));
      const next = leads(log);
      if (!next.length) {
        row('answer', t('回酒店看你留下的回应。'));
        button(
          'replay',
          t('重查线索 · 保留上次回应'),
          () => {
            close();
            restart(log);
            persist();
            choose('desk', true);
          },
          false,
          blocked(),
        );
      } else
        for (const id of next) {
          row(
            id,
            t(
              id === 'desk'
                ? '“门口那盏灯，还亮着吗？”潘姨有一段匿名留言。'
                : id === 'airport'
                  ? '核对交接单上的班次。'
                  : id === 'towers'
                    ? '在河岸重现底片的视角。'
                    : id === 'port'
                      ? '循着两短一长去找值班亭。'
                      : id === 'gallery'
                        ? '借展台把两地记录叠在一起。'
                        : '告诉潘姨是谁在等。',
            ),
          );
        }
    } else if (!map) text('p', t('在酒店取到包裹后，回来听一段匿名留言。'));
    text('h2', t('当地传闻'));
    for (const id of encounters) {
      const status = log.seen.includes(id) ? '✓ ' : log.accepted === id ? t('继续调查') + ' · ' : '';
      row(id, status + t(rumor[id]));
    }
  }
  return {
    menu,
    update,
    suspend,
    interact,
    guidance,
    objective,
    miss: () => help.miss(),
    get focus() {
      return focus;
    },
    get sign() {
      return solo() && g.inside === null ? sign : null;
    },
    get reply() {
      return solo() ? log.reply : null;
    },
    arrival() {
      approach = 'travel';
    },
    drove() {
      approach = 'drive';
    },
    walked() {
      approach = 'walk';
    },
    greeting() {
      return !solo() || approach === 'drive'
        ? null
        : approach === 'travel'
          ? '小舟？一转眼你就到门口了。你爸以前每个星期五都来这儿接你。'
          : '小舟？这么多年，你走路还是两步并一步。你爸以前每个星期五都来这儿接你。';
    },
  };
}
