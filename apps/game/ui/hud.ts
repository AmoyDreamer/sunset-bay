import type { Game } from '../state.ts';

import { element as $ } from './elements.ts';
import { t, locale } from './locale.ts';
import { venues } from '../gameplay/interiors.ts';
import * as T from 'three';
import { mapDraw } from './map.ts';
import { guidance, clamp, dist, district, missions, angle, wrap } from '../../../modules/simulation/sim.ts';
import { money } from './menu.ts';

const svg = '<svg viewBox="0 0 24 24"><use href="#';
function set(id: string, s: string) {
  const node: HTMLElement & { _html?: string } = $(id);
  if (node._html !== s) {
    node.innerHTML = s;
    node._html = s;
  }
}
// Keep the dial tied to the latest physics step without laying out labels,
// repainting the map or requesting another WebGL frame.
export function instruments(g: Game) {
  const { car, foot } = g;
  const v = Math.abs(car.speed),
    kph = Math.round(v * 3.6),
    gear = car.gear < 0 ? 'R' : !car.gear ? 'N' : String(car.gear);
  set('speed', '<span>' + '00'.slice(0, 3 - String(kph).length) + '</span>' + kph);
  set('gear', gear);
  $('rpm').setAttribute('stroke-dasharray', Math.min(100, car.rpm / 78) + ' 101');
  $('charge').style.transform = 'scaleX(' + car.nitro + ')';
  $('dial').hidden = foot;
  $('foot').hidden = !foot;
  $('hud').classList.toggle('onRide', !!g.ride);
  $('hud').classList.toggle('indoors', g.inside !== null);
}

export function dashboard() {
  const polar = (a: number, r: number) => [
    112 + Math.cos((a * Math.PI) / 180) * r,
    112 + Math.sin((a * Math.PI) / 180) * r,
  ];
  let ticks = '';
  for (let i = 0; i <= 56; i++) {
    let a = 155 + (230 * i) / 56,
      b = i % 7 === 0;
    ticks +=
      '<line x1="' +
      polar(a, 105)[0] +
      '" y1="' +
      polar(a, 105)[1] +
      '" x2="' +
      polar(a, b ? 90 : 97)[0] +
      '" y2="' +
      polar(a, b ? 90 : 97)[1] +
      '" stroke-width="' +
      (b ? 3 : 2) +
      '" stroke="' +
      (i >= 46 ? '#ff6e63' : '#fff') +
      '" opacity="' +
      (b ? 1 : 0.62) +
      '"/>';
  }
  set(
    'gauge',
    ticks +
      '<path d="M' +
      polar(155, 111) +
      ' A111 111 0 1 1 ' +
      polar(385, 111) +
      '" stroke="#ffffff4a" stroke-width="3"/><path id="rpm" d="M' +
      polar(155, 111) +
      ' A111 111 0 1 1 ' +
      polar(385, 111) +
      '" stroke="#ffdb58" stroke-width="5" pathLength="100"/>',
  );
  let last = 0;
  const pos = new T.Vector3(),
    key = (k: string, s: string) => '<span><kbd>' + t(k) + '</kbd>' + t(s) + '</span>';
  return (g: Game, cam: T.Camera) => {
    const { p, save, run, goal, foot, car } = g,
      m = missions[run.id];
    instruments(g);
    $('online').classList.toggle('linked', !!g.network.code);
    $('mini').hidden = g.inside !== null;
    $('context').hidden = !g.action;
    set('context', (g.touch ? '' : '<kbd>' + (g.pad ? 'X' : 'F') + '</kbd> ') + (g.action || ''));
    set(
      'where',
      g.inside !== null
        ? g.chapter
          ? t(venues[g.inside]!.name)
          : venues[g.inside]!.game
            ? save.venueStamps.includes(g.inside)
              ? t('✓　城市印章已获得')
              : t('首通　+ $') + venues[g.inside]!.reward
            : ''
        : g.network.code
          ? t('联机 · {count} 位车友', { count: g.network.peers.size })
          : '',
    );
    if (foot)
      set(
        'foot',
        g.inside !== null || g.ride || g.action
          ? ''
          : g.canBoard
            ? t('F · 登上摩天轮')
            : dist(p, car) < 4.5
              ? t('F · 上车')
              : t('距座驾 {distance} m', { distance: Math.round(dist(p, car)) }),
      );
    const action = g.team?.kind
      ? t('联机')
      : g.action ||
        t(g.inside !== null ? '互动' : g.ride ? '下舱' : g.canBoard ? '登舱' : foot ? '上车' : '下车');
    const compact = g.action && !g.team?.kind && locale() === 'en' && action.length > 6;
    set('interact', compact ? t('互动') : action);
    if ($('interact').getAttribute('aria-label') !== action) $('interact').setAttribute('aria-label', action);
    set('hand', t(foot ? '跳跃' : '手刹'));
    $('hand').hidden = !!g.ride;
    $('gesture').hidden = !foot || !!g.ride;
    if (foot && !g.ride) set('gesture', g.social.hint || t(g.touch || g.pad ? '动作' : 'K　街头动作'));
    set('cash', money(save.cash).replace('$ ', '<b>$</b>'));
    set('district', t(district(p)));
    set('audio', svg + (save.audio ? 'speaker' : 'mute') + '"/></svg>');
    const danger = $('danger');
    danger.hidden = !g.hunting;
    if (g.hunting)
      set(
        'danger',
        (run.id === 2 || g.storyHunt ? t('追捕中') : t('甩开警车 · {time} s', { time: Math.ceil(g.heat) })) +
          ' &nbsp; ' +
          ((g.storyHunt ? g.attempt.pressure : run.held) > 0
            ? t('被截停 ') + Math.floor(((g.storyHunt ? g.attempt.pressure : run.held) / 7) * 100) + '%'
            : '◆ ◆'),
      );
    const notebook = g.team ? null : g.guide?.objective();
    if (g.network.racing) {
      set('name', t('海岸冲刺'));
      set('detail', t('多人竞速'));
      set('missionIcon', svg + 'flag"/></svg>');
    } else if (g.team?.kind) {
      set('name', t(g.chapter!.title));
      set('detail', '<b>' + t('{time} 秒', { time: g.operationTime }) + '</b>　' + g.storyText);
      set('missionIcon', svg + 'flag"/></svg>');
    } else if (notebook) {
      set('name', notebook.name);
      set('detail', notebook.detail);
      set('missionIcon', svg + 'pin"/></svg>');
    } else if (g.chapter) {
      set('name', t(g.chapter.title));
      const nearby = goal && dist(p, goal) < 27 && g.inside === null && !g.path;
      const cue =
        nearby && !foot
          ? ' · ' + (g.touch ? t('停车后下车') : t('停车后按 {key} 下车', { key: g.pad ? 'X' : 'F' }))
          : '';
      set(
        'detail',
        (!g.team && g.guide?.guidance()) ||
          '<b>0' + ((g.team?.chapter ?? g.save.story.chapter) + 1) + '</b>　' + g.storyText + cue,
      );
      set('missionIcon', svg + 'music"/></svg>');
    } else if (g.inside !== null) {
      set('missionIcon', svg + 'pin"/></svg>');
      set('name', t(venues[g.inside]!.name));
      set('detail', g.storyText || t('室内探索 · 靠近{place}交谈', { place: t(venues[g.inside]!.action) }));
    } else if (g.ride) {
      set('name', t('海湾摩天轮'));
      set('detail', t('距地面 ') + '<b>' + Math.round(cam.position.y) + ' m</b>');
      set('missionIcon', svg + 'pin"/></svg>');
    } else if (m && !run.ended) {
      set('name', t(m.name));
      set('missionIcon', svg + 'flag"/></svg>');
      set(
        'detail',
        t('检查点 ') +
          '<b>' +
          String(run.stage + 1).padStart(2, '0') +
          ' / 0' +
          m.path.length +
          '</b>' +
          (m.limit ? ' &nbsp;·&nbsp; ' + Math.ceil(Math.max(0, m.limit - run.elapsed)) + ' s' : ''),
      );
    } else {
      set('name', goal ? t('自选目的地') : t('自由探索'));
      set(
        'detail',
        goal ? t('跟随地图上的金色路线') : t('城市磁带 ') + '<b>' + save.tapes.length + ' / 12</b>',
      );
      set('missionIcon', svg + (goal ? 'pin' : 'music') + '"/></svg>');
    }
    let hint = foot ? null : guidance(run, p, goal);
    const next = g.team?.kind === 'grid' ? null : g.path?.[g.attempt.index + 1];
    if (!foot && next && goal && !hint && dist(p, goal) < 80) {
      const delta = wrap(angle(goal, next) - p.yaw);
      if (Math.abs(delta) > 0.8)
        hint = { dir: Math.sign(delta), text: delta > 0 ? '右转' : '左转', range: dist(p, goal) };
    }
    $('turn').hidden = !hint || foot;
    if (hint && !foot) {
      const sign =
        hint.dir === 2 ? 'M19 20V10a7 7 0 0 0-14 0v7m-4-5 4 5 5-5' : 'M5 21V12Q5 7 10 7H20M15 2L20 7L15 12';
      set(
        'turn',
        '<svg viewBox="0 0 24 24" style="transform:scaleX(' +
          (hint.dir < 0 ? -1 : 1) +
          ')"><path d="' +
          sign +
          '"/></svg>' +
          (hint.range > 0 && hint.dir !== 2 ? '<em>' + Math.round(hint.range) + ' m</em>' : '') +
          t(hint.text),
      );
    }
    const bearing = $('bearing');
    const marker = goal ?? notebook?.nearby;
    bearing.hidden = !marker || !!g.action || (g.inside !== null && g.dialogue);
    if (marker) {
      const d = dist(p, marker),
        delta = wrap(angle(p, marker) - g.cameraYaw);
      pos.set(marker.x, g.inside === null ? 2.7 : 0.95, marker.z).project(cam);
      const behind = pos.z >= 1 || pos.z < 0 || Math.abs(pos.x) > 0.9;
      let x = behind ? (delta > 0 ? 0.93 : 0.07) : clamp(0.5 + 0.5 * pos.x, 0.1, 0.9),
        y = behind ? 0.5 : clamp(0.5 - 0.5 * pos.y, 0.33, 0.61);
      if (innerHeight < 560) {
        if (x * innerWidth < 260 || x * innerWidth > innerWidth - 205) y = Math.max(y, 0.485);
        else y = Math.max(0.4, y);
      }
      bearing.style.left = x * 100 + '%';
      bearing.style.top = y * 100 + '%';
      bearing.querySelector('b')!.textContent = Math.round(d) + ' m';
      bearing.querySelector('i')!.style.transform =
        'rotate(' + (behind ? (delta > 0 ? -45 : 135) : 45) + 'deg)';
      bearing.querySelector('span')!.style.visibility = behind ? 'hidden' : 'visible';
    }
    if (g.inside === null && (g.time - last > 0.047 || !last)) {
      mapDraw($('minimap'), g);
      last = g.time;
    }
    $('tips').style.opacity = g.tipsUntil > g.time || Math.abs(p.speed) < 0.1 ? '1' : '0';
    set(
      'tips',
      g.pad && !g.ride
        ? foot
          ? key('左摇杆', '移动') + key('A', '奔跑') + key('X', g.action || '互动')
          : key('RT', '油门') +
            key('LT', '制动') +
            key('B', '手刹') +
            key('A', '氮气') +
            key('X', g.team?.kind ? '联机' : '下车')
        : g.ride
          ? key('拖动', '环顾') + key('N', '昼夜') + key('H', '拍照') + key('F', '下舱')
          : foot
            ? key('WASD', '移动') +
              key('空格', '跳跃') +
              key('F', g.action || (g.inside !== null ? '互动' : g.canBoard ? '登舱' : '上车')) +
              (g.inside !== null ? key('拖动', '环顾') : key('R', '找回车辆'))
            : g.team?.kind
              ? key('WASD', '驾驶') + key('1–4', '队内短讯') + key('R', '归队') + key('L', '联机')
              : key('WASD', '驾驶') +
                key('空格', '手刹') +
                key('Shift', '氮气') +
                key('F', '下车') +
                key('C', '视角'),
    );
    $('toast').style.opacity = g.time < g.messageUntil ? '1' : '0';
    $('flash').style.opacity = String(Math.min(0.88, g.shake * 4));
  };
}
