import type { Game } from '../state.ts';
import type { Point } from '../../../modules/simulation/sim.ts';
type Commands = Record<
  | 'audio'
  | 'board'
  | 'cam'
  | 'car'
  | 'clear'
  | 'leaveRoom'
  | 'night'
  | 'photo'
  | 'quality'
  | 'radio'
  | 'recover'
  | 'resumeStory'
  | 'roam'
  | 'wake'
  | 'weather',
  () => void
> & {
  landmark: (point: Point & { name: string }) => void;
  pin: (point: Point) => void;
  restart: (id: number) => void;
  travel: (id: number) => void;
};
function $(s: '#menu'): HTMLDialogElement;
function $(s: '#chart'): HTMLCanvasElement;
function $(s: '#night' | '#weather' | '#reset' | '#find' | '#cancel'): HTMLButtonElement;
function $(s: string): HTMLElement;
function $(s: string) {
  return document.querySelector<HTMLElement>(s)!;
}
import { locale, onLocaleChange, t } from './locale.ts';
import { episodes, finales } from '../../../modules/simulation/plot.ts';
import { venues } from '../gameplay/interiors.ts';
import {
  destinations,
  cars,
  paints,
  missions,
  dist,
  tapes,
  projectRoad,
} from '../../../modules/simulation/sim.ts';
import { mapDraw, mapTarget } from './map.ts';
import { updateSettings } from './updates.ts';

const amounts = { en: new Intl.NumberFormat('en-US'), 'zh-CN': new Intl.NumberFormat('zh-CN') };
export const money = (n: number) => '$ ' + amounts[locale()].format(n);
export const radio = ['关闭', '98.6 · 海风合成器', '106.2 · 慢拍夜航'];
export function menu(g: Game, actions: Commands) {
  const showUpdates = updateSettings();
  const dialog = $('#menu'),
    panel = $('#panel');
  const close = () => {
    dialog.close();
    g.paused = false;
    if (g.result && g.run.ended) actions.roam();
    g.result = null;
    actions.clear();
    actions.wake();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };
  function open(page = 'jobs') {
    if (g.team && page === 'jobs') page = 'online';
    if (g.network.racing && page !== 'settings') page = 'online';
    g.paused = true;
    actions.clear();
    const same = dialog.open && dialog.dataset.page === page;
    const scroll = same ? dialog.scrollTop : 0;
    const focused = same ? document.activeElement?.id : null;
    if (!dialog.open) dialog.showModal();
    dialog.dataset.page = page;
    dialog.scrollTop = 0;
    dialog.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((btn) => {
      btn.disabled = g.network.racing && !['online', 'settings'].includes(btn.dataset.open!);
      btn.classList.toggle('active', btn.dataset.open === page);
      btn.setAttribute('aria-pressed', String(btn.dataset.open === page));
    });
    $('#menuTitle').textContent = t(g.result ? g.result.title : '已暂停');
    const { run, save } = g;
    const events = missions
      .map((j, i) => {
        const active = run.id === i && !run.ended;
        return `<button class="job ${active ? 'active' : ''}" data-task="${i}"><span class="num">0${i + 1}</span>
      <span class="desc"><strong>${t(j.name)}</strong> <span class="sub" style="display:inline"> · ${t(j.mode)}</span><small>${t(j.hint)}</small>
      ${save.records[i] ? '<small class="gold">' + t('个人最佳 {time} 秒', { time: Number(save.records[i]).toFixed(1) }) + '</small>' : ''}</span>
      <span class="reward">${money(j.reward)}</span><span class="soft">${t(active ? '重跑' : '出发')}</span></button>`;
      })
      .join('');

    if (page === 'jobs') {
      const book = save.story,
        part = episodes[book.chapter],
        final = finales[book.ending];
      const storyPanel = `<article class="storyCard"><div class="eyebrow">${t('主线　/　最后一班船')}　${part ? '0' + (book.chapter + 1) + ' · 06' : t('终章')}</div>
      <h2>${t(part?.title || final!.name)}</h2>
      <p>${t(part?.description || final!.lines[2]![1]!)}</p>
      <div class="row"><div class="storyProgress">${episodes.map((_, i) => '<i class="' + (i < book.chapter ? 'past' : i === book.chapter ? 'now' : '') + '"></i>').join('')}</div>
      <button id="follow" class="primary">${!part ? t('重温主线') : part.venue !== undefined ? t('前往{place}', { place: t(venues[part.venue]!.name) }) : t(part.path ? '从本章起点发车' : '前往北港')}</button></div>
      ${book.badges.length ? '<small>' + t('已解锁结局') + '　' + book.badges.map((i) => t(finales[i]!.name)).join('　·　') + '</small>' : ''}</article>`;

      panel.innerHTML =
        (g.result
          ? `<div class="result"><div><b>${t(g.result.name)}</b><p>${g.result.status}</p></div><button class="primary" data-task="${run.id}">${t('再跑一次')}</button></div>`
          : '') +
        storyPanel +
        `<div class="row"><p>${t('街头挑战 · 磁带')} ${save.tapes.length} / ${tapes.length}</p><button id="roam" class="soft">${t('自由探索')}</button></div>${events}
        <button class="job" id="ride" ${g.heat > 0 ? 'disabled' : ''}><span class="num">✳</span><span class="desc"><strong>${t('海湾摩天轮')}</strong><small>${t(g.heat > 0 ? '先甩开警车再登舱。' : '直接前往金砂海滩，坐一圈看全城。将结束当前任务。')}</small></span><span class="soft">${t('登舱')}</span></button>`;
      g.guide?.menu(panel, close, false);
      $('#follow').onclick = () => {
        actions.resumeStory();
        close();
      };
      panel.querySelectorAll<HTMLButtonElement>('[data-task]').forEach(
        (b) =>
          (b.onclick = () => {
            actions.restart(+b.dataset.task!);
            close();
          }),
      );
      $('#ride').onclick = () => {
        actions.board();
        close();
      };
      $('#roam').onclick = () => {
        actions.roam();
        close();
      };
    } else if (page === 'social') {
      const m = g.social.menu();
      $('#menuTitle').textContent = m.title;
      panel.innerHTML =
        '<p class="gold">' +
        (g.foot && !g.ride ? m.subtitle : t('下车后可使用街头动作，靠近行人会解锁更多互动。')) +
        '</p><div class="gestureGrid">' +
        m.items
          .map(
            (item) =>
              '<button class="soft" data-action="' +
              item.id +
              '" ' +
              (item.disabled ? 'disabled' : '') +
              '>' +
              item.label +
              '<small>' +
              item.hint +
              '</small></button>',
          )
          .join('') +
        '</div>';
      panel.querySelectorAll<HTMLButtonElement>('[data-action]').forEach(
        (b) =>
          (b.onclick = () => {
            close();
            g.social.act(b.dataset.action!);
          }),
      );
    } else if (page === 'online') {
      g.network.panel(panel);
    } else if (page === 'map') {
      const stamps = save.venueStamps || [];
      $('#menuTitle').textContent = t('城市地图');
      panel.innerHTML = `<div class="atlas"><div><canvas id="chart" tabindex="0" width="936" height="936" aria-label="${t('城市地图，点击设置目的地，也可使用下方地点按钮')}"></canvas>
        <div class="key"><span class="gold">● ${t('导航')}</span><span style="color:#ff81e9">◆ ${t('磁带')} ${save.tapes.length}/12</span><span>▲ ${t('你的位置')}</span>${g.foot ? '<span style="color:#7effe4">● ' + t('车辆') + '</span>' : ''}</div>
        </div><div><div class="row"><h2>${t('快速前往')}</h2><span class="gold">${t('城市印章')}　${stamps.length} / 6</span></div>
        <div class="waypoints">${venues.map((v, i) => '<button class="soft" data-travel="' + i + '"><b>' + (i + 1) + '</b><span>' + t(v.name) + '<small>' + t(v.game || v.action) + ' ' + (stamps.includes(i) ? '✓' : v.reward ? '· $' + v.reward : '· ' + t('主线')) + '</small></span></button>').join('')}</div>
        <p>${t('选择场馆直达门口，{action}入内。集齐六枚印章另得 $750。改道会暂停主线或退出街头挑战。', { action: t(g.touch ? '触摸互动' : '按 F') })}</p></div></div><div class="row mapTools"><button class="soft" id="coast">${t('摩天轮')}</button>
        <button class="soft" id="town">${t('老城')}</button><button class="soft" id="find">${t('最近磁带')}</button><button class="soft" id="cancel">${t('取消导航')}</button></div>
        <div class="newCoast"><div class="row"><h2>${t('探索新城区')}</h2><span>${t('选择地标直接抵达')}</span></div><div class="tourStops">${destinations.map((d, i) => '<button class="soft" data-landmark="' + i + '">' + t(d.name) + '</button>').join('')}</div></div>`;
      panel.querySelectorAll<HTMLButtonElement>('[data-landmark]').forEach(
        (b) =>
          (b.onclick = () => {
            const d = destinations[+b.dataset.landmark!]!;
            actions.landmark({ ...d.approach, name: d.name });
            close();
          }),
      );
      if (g.team) {
        panel.querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.disabled = true));
        $('.atlas p').textContent = t('合作中可在联机页前往全队目标。结束合作后可自由选择目的地。');
      }
      g.guide?.menu(panel, close, true);
      const chart = $('#chart');
      mapDraw(chart, g.inside !== null ? { ...g, p: venues[g.inside]!, goal: null } : g, true);
      panel.querySelectorAll<HTMLButtonElement>('[data-travel]').forEach(
        (b) =>
          (b.onclick = () => {
            actions.travel(+b.dataset.travel!);
            close();
          }),
      );
      const pin = (pt: Point) => {
        actions.pin(pt);
        close();
      };
      chart.onclick = (e) => {
        if (g.team) return;
        let r = chart.getBoundingClientRect();
        const chosen = mapTarget((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
        pin(chosen.x > 14 ? chosen : projectRoad(chosen));
      };
      $('#coast').onclick = () => pin({ x: 37, z: -40 });
      $('#town').onclick = () => pin({ x: -450, z: 0 });
      const options = tapes
        .filter((_, i) => !save.tapes.includes(i))
        .sort((a, b) => dist(a, g.p) - dist(b, g.p));
      $('#find').disabled = !!g.team || !options.length;
      $('#find').onclick = () => pin(options[0]!);
      $('#cancel').disabled = !!g.team || !g.goal;
      $('#cancel').onclick = () => {
        actions.roam();
        close();
      };
    } else if (page === 'garage') {
      panel.innerHTML = `<div class="row"><h2>${t('我的车库')}</h2><span class="reward">${money(save.cash)}</span></div>
        ${cars
          .map(
            (
              c,
              i,
            ) => `<button class="job ${i === save.selected ? 'active' : ''}" data-car="${i}" ${(save.cash < c.price && !save.owned[i]) || i === save.selected ? 'disabled' : ''}>
          <svg style="color:${paints[save.colors[i]!]}"><use href="#car"/></svg><span class="desc"><strong>${c.name}</strong><small>${t(c.desc)} · ${Math.round(c.v * 3.6)} km/h</small></span>
          <span class="${save.owned[i] ? 'gold' : 'reward'}">${save.owned[i] ? t(i === save.selected ? '驾驶中' : '换车') : money(c.price)}</span></button>`,
          )
          .join('')}
        <div class="row"><h2>${t('车漆')}</h2><div class="colors">${paints.map((c, i) => `<button aria-label="${t(['朱红', '琥珀', '碧绿', '蓝色', '品红', '珍珠白', '石墨'][i]!)}" data-swatch="${i}" class="${save.colors[save.selected] === i ? 'active' : ''}" style="background:${c}"></button>`).join('')}</div></div>
        <p>${t('选择标价车辆即可购买并切换。每收集一盘磁带可得 $ 250。')}</p>`;
      panel.querySelectorAll<HTMLButtonElement>('[data-car]').forEach(
        (b) =>
          (b.onclick = () => {
            const i = +b.dataset.car!;
            if (!save.owned[i]) {
              if (save.cash < cars[i]!.price) return;
              save.cash -= cars[i]!.price;
              save.owned[i] = true;
            }
            save.selected = i;
            actions.car();
            open(page);
          }),
      );
      panel.querySelectorAll<HTMLButtonElement>('[data-swatch]').forEach(
        (b) =>
          (b.onclick = () => {
            save.colors[save.selected] = +b.dataset.swatch!;
            actions.car();
            open(page);
          }),
      );
    } else {
      const controls = [
        ['W A S D / 方向键', '驾驶或步行'],
        ['空格', '手刹漂移或跳跃'],
        ['K', '动作与街头委托'],
        ['T / Z', '挥手 / 蹲下'],
        ['Shift', '氮气或奔跑'],
        ['F', '上下车、进门、交谈、问路'],
        ['拖动 / Q E', '环顾四周'],
        ['X', '按住回望'],
        ['N', '切换昼夜'],
        ['H', '拍照模式'],
        ['C', '切换视角'],
        ['R', '回到公路'],
        ['M', '地图'],
        ['G', '车库'],
        ['J', '任务'],
        ['Y', '切换天气'],
        ['L', '联机房间'],
        ['V / B', '声音 / 电台'],
        ['Esc', '暂停或继续'],
      ];
      panel.innerHTML = `<div class="row"><h2>${t('画面质量')}</h2><button id="quality" class="soft">${t(['流畅', '均衡', '精细'][save.quality]!)} ›</button></div>
        <div class="row"><h2>${t('时段')}</h2><button id="night" class="soft">${t(save.night ? '月夜' : '日落')} ›</button></div>
        <div class="row"><h2>${t('天气与抓地力')}</h2><button id="weather" class="soft">${t(['晴朗', '雨后', '阵雨'][save.weather]!)} ›</button></div>
        <div class="row"><h2>${t('拍照模式')}</h2><button id="shoot" class="soft">${t('进入取景')} ›</button></div>
        <div class="row"><h2>${t('声音')}</h2><button id="volume" class="soft">${t(save.audio ? '开启' : '关闭')} ›</button></div>
        <div class="row"><h2>${t('车载电台')}</h2><button id="station" class="soft">${t(radio[save.radio]!)} ›</button></div>
        <div class="row"><h2>${t('视角')}</h2><button id="view" class="soft">${t(['追尾', '高位', '近景'][g.cameraMode]!)} ›</button></div>
        <div class="controls">${controls.map(([k, action]) => '<label><kbd>' + t(k!) + '</kbd>' + t(action!) + '</label>').join('')}</div>
        <p style="margin-top:14px">${t('标准手柄支持左右摇杆移动及环顾，RT 油门，LT 刹车，A 氮气或奔跑，B 手刹或跳跃，X 互动，Y 视角，Start 暂停。菜单也可用鼠标或触摸操作。')}</p>
        <p>${t('停车后靠近自己的车即可上车。')} ${t(g.saveError ? '主线章节、成绩、余额、收藏和偏好当前仅在本局有效。' : '主线章节、成绩、余额、收藏和偏好保存在此浏览器。')}</p>
        <details class="licenses"><summary>${t('素材来源与许可')}</summary><pre lang="en"></pre></details>`;
      $('.licenses pre').textContent = $('#third-party-licenses').textContent;
      showUpdates?.(panel);
      $('#weather').onclick = () => {
        actions.weather();
        open(page);
      };
      if (g.city.linked && !g.city.leader)
        for (const el of [$('#night'), $('#weather')]) {
          el.disabled = true;
          el.textContent += ' ' + t('房主控制');
        }
      $('#night').onclick = () => {
        actions.night();
        open(page);
      };
      $('#shoot').onclick = () => {
        close();
        actions.photo();
      };
      $('#quality').onclick = () => {
        save.quality = (save.quality + 1) % 3;
        actions.quality();
        open(page);
      };
      $('#station').onclick = () => {
        actions.radio();
        open(page);
      };
      $('#view').onclick = () => {
        actions.cam();
        open(page);
      };
      $('#volume').onclick = () => {
        actions.audio();
        open(page);
      };
    }
    $('#reset').disabled = g.network.racing;
    $('#reset').textContent = t(
      g.team && g.inside === null ? '前往全队目标' : g.inside !== null ? '离开建筑' : '回到公路',
    );
    if (same && focused) document.getElementById(focused)?.focus({ preventScroll: true });
    dialog.scrollTop = scroll;
  }
  onLocaleChange(() => {
    if (dialog.open) open(dialog.dataset.page);
  });
  document
    .querySelectorAll<HTMLButtonElement>('[data-open]')
    .forEach((b) => (b.onclick = () => open(b.dataset.open)));
  $('#resume').onclick = $('#play').onclick = close;
  $('#reset').onclick = () => {
    if (g.inside !== null) actions.leaveRoom();
    else actions.recover();
    close();
  };
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });
  return {
    open,
    close,
    refreshLock() {
      const locked = g.network.racing;
      if (dialog.open && $('#reset').disabled !== locked) {
        $('#reset').disabled = locked;
        dialog
          .querySelectorAll<HTMLButtonElement>('[data-open]')
          .forEach((btn) => (btn.disabled = locked && !['online', 'settings'].includes(btn.dataset.open!)));
      }
    },
  };
}
