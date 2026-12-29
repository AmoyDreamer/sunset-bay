import type { Game, Toast, AudioEngine } from '../state.ts';
import type { Point, Position, Vehicle } from '../../../modules/simulation/sim.ts';
import type { Team, Command } from '../../../modules/room/team.ts';
import type { Chapter } from '../../../modules/simulation/plot.ts';
import { element as $ } from '../ui/elements.ts';
type Label = string | (() => string);
interface Services {
  scene: T.Scene;
  person: Vehicle;
  people: T.Object3D;
  car: Vehicle;
  persist: () => void;
  clear: () => void;
  toast: Toast;
  audio: Pick<AudioEngine, 'cue'> & Partial<Pick<AudioEngine, 'tune'>>;
  halt: () => void;
  place: (pt: Position) => void;
  resetPolice: () => void;
}
import { operationHint } from '../ui/operationHint.ts';
import * as T from 'three';
import { t, onLocaleChange } from '../ui/locale.ts';
import { assigned, getOperation, laneStart } from '../../../modules/room/operations.ts';
import { dist, vehicle, clamp } from '../../../modules/simulation/sim.ts';
import {
  episodes,
  finales,
  stateOf,
  beat,
  trip,
  routeTick,
  evidence,
} from '../../../modules/simulation/plot.ts';
import { makeInterior, venues } from './interiors.ts';
import { outings, newRound, awardStamp, completeBonus, stampsOf } from './outings.ts';
import { showBoard } from '../ui/venueBoard.ts';

const signs = [
  '鹈鹕酒店　PELICAN',
  '霓虹车坊　NEON',
  '海风电台　FM 98.6',
  '潮汐咖啡　TIDE',
  '幻光街机厅　PLAY',
  '星港天文馆　ORBIT',
  '潜蓝水族馆　REEF',
  '环湾美术馆　MUSE',
  '云岭花房　GROW',
];
const outside = (v: Point) => ({ x: v.x + 1.45, z: v.z });
const action = ['询问前台', '检查磁带', '推起话筒'];
const markColor = [0xffd478, 0x83ffd9, 0xff8bb6, ...outings.map((v) => v.accent)];

// Repaint only the lettering on a language change. All nine entrances keep
// their geometry, materials and the same shared glass texture.
function signMap(canvas: HTMLCanvasElement, draw: () => void, labels: Array<() => void>) {
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  const paint = () => {
    draw();
    map.needsUpdate = true;
  };
  paint();
  labels.push(paint);
  return map;
}

// All nine doors share one sheet of smoked glass. The sunset and palm
// reflections sit behind the bronze handles and the central mullion.
function glassDoors(labels: Array<() => void>) {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 576;
  const a = c.getContext('2d')!;
  const sky = a.createLinearGradient(0, 0, 0, 576);
  for (const [n, tone] of [
    [0, '#16253a'],
    [0.38, '#445673'],
    [0.6, '#aa7d80'],
    [1, '#181b2e'],
  ])
    sky.addColorStop(n as number, tone as string);
  a.fillStyle = sky;
  a.fillRect(0, 0, 768, 576);
  for (let i = 0; i < 21; i++) {
    const h = 27 + 76 * (1 + Math.sin(2.76 * i));
    a.fillStyle = '#23273994';
    a.fillRect(37 * i, 399 - h, 36, 182 + h);
    a.fillStyle = '#ffddad47';
    for (let j = 0; j < h / 15; j++) if ((j + i) % 3) a.fillRect(37 * i + 6, 408 - h + 14 * j, 22, 3);
  }
  for (const [x, y, tilt] of [
    [130, 116, 0.14],
    [669, 226, -0.17],
    [530, 256, 0.08],
  ]) {
    a.save();
    a.translate(x!, y!);
    a.rotate(tilt!);
    a.scale(1, y! < 150 ? 1 : 0.66);
    a.fillStyle = '#0e213578';
    a.beginPath();
    a.moveTo(-4, 0);
    a.lineTo(3, 0);
    a.quadraticCurveTo(38, 160, 28, 550);
    a.lineTo(7, 550);
    a.quadraticCurveTo(25, 196, -4, 0);
    a.fill();
    for (let i = 0; i < 10; i++) {
      a.save();
      a.rotate(i * 0.628);
      a.scale(0.74 + 0.26 * Math.sin(i * 5.8), 1);
      a.beginPath();
      a.moveTo(0, 0);
      a.quadraticCurveTo(89, -67, 148, 18);
      a.quadraticCurveTo(98, -21, 0, 0);
      a.fill();
      a.restore();
    }
    a.restore();
  }
  a.save();
  a.transform(1, 0, -0.4, 1, 0, 0);
  a.fillStyle = '#dcfaff10';
  for (const x of [184, 630]) {
    a.fillRect(x, 0, 91, 576);
    a.fillRect(x + 106, 0, 15, 576);
  }
  a.restore();
  a.fillStyle = '#ffe7b294';
  for (const y of [26, 34, 382, 396, 547]) a.fillRect(0, y, 768, 3);
  a.fillStyle = '#1e2132';
  a.fillRect(366, 0, 36, 576);
  const map = signMap(
    c,
    () => {
      a.fillStyle = '#1e2132';
      a.fillRect(489, 138, 178, 74);
      a.fillStyle = '#ffeab6';
      a.font = 'bold 34px PingFang SC, sans-serif';
      a.textAlign = 'center';
      a.fillText(t('营 业 中'), 578, 186, 162);
    },
    labels,
  );
  return new T.Mesh(new T.PlaneGeometry(3.02, 2.25), new T.MeshBasicMaterial({ map }));
}

function entrances(scene: T.Scene, labels: Array<() => void>) {
  const anchors: T.Group[] = [];
  const glass = glassDoors(labels);
  function box(
    p: T.Object3D,
    w: number,
    h: number,
    d: number,
    c: number,
    x: number,
    y: number,
    z: number,
    lit = false,
  ) {
    let m = new T.Mesh(
      new T.BoxGeometry(w, h, d),
      lit
        ? new T.MeshBasicMaterial({ color: c })
        : new T.MeshStandardMaterial({ color: c, roughness: 0.29, metalness: 0.34 }),
    );
    m.position.set(x, y, z);
    m.castShadow = !lit;
    p.add(m);
    return m;
  }
  function plaque(p: T.Object3D, name: string, x: number, y: number, w: number, h: number, color: string) {
    const c = document.createElement('canvas');
    c.width = 768;
    c.height = 120;
    const a = c.getContext('2d')!;
    const map = signMap(
      c,
      () => {
        a.fillStyle = '#111423';
        a.fillRect(0, 0, 768, 120);
        a.fillStyle = color;
        a.textAlign = 'center';
        a.font = '800 63px Arial, PingFang SC, sans-serif';
        a.fillText(t(name), 384, 83, 720);
      },
      labels,
    );
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ map }));
    m.rotation.y = Math.PI / 2;
    m.position.set(x, y, 0);
    p.add(m);
  }
  let porch!: T.Color;
  venues.forEach(({ x, z }, i) => {
    const p = new T.Group();
    p.position.set(x, 0.12, z);
    scene.add(p);
    box(p, 0.63, 3.42, 4.16, 0x16212f, -0.68, 1.71, 0);
    const panes = glass.clone();
    panes.rotation.y = Math.PI / 2;
    panes.position.set(-0.222, 1.63, 0);
    p.add(panes);
    for (let k of [-1, 1]) {
      box(p, 0.12, 2.9, 1.53, 0x343242, -0.33, 1.47, 0.81 * k);
      box(p, 0.08, 0.68, 0.052, 0xffdb8c, -0.16, 1.15, k * 0.19, true);
      box(p, 0.065, 2.95, 0.065, markColor[i]!, -0.14, 1.52, k * 1.66, true);
    }
    box(p, 1.57, 0.15, 4.65, 0x24243a, 0.1, 2.98, 0);
    const strip = box(p, 0.08, 0.061, 4.65, markColor[i]!, 0.86, 2.95, 0, true);
    if (i === 0) {
      strip.name = 'hotel-porch';
      porch = strip.material.color;
    }
    box(p, 0.12, 0.52, 4.62, 0x24243a, 0.821, 3.297, 0);
    plaque(p, signs[i]!, 0.894, 3.297, 4.62, 0.52, '#' + markColor[i]!.toString(16));
    anchors.push(p);
  });
  const p = new T.Group();
  p.position.set(evidence.x, 0, evidence.z);
  p.rotation.y = Math.PI;
  scene.add(p);
  box(p, 1, 2.2, 1.74, 0xa04726, -0.42, 1.1, 0);
  box(p, 0.14, 1.6, 1.49, 0x263140, 0.1, 0.87, 0);
  box(p, 0.07, 0.11, 0.38, 0xeac287, 0.18, 0.87, 0.37, true);
  plaque(p, 'BAY   /   02', 0.18, 1.91, 1.7, 0.33, '#ffd278');
  anchors.push(p);
  const rings = anchors.map((a, i) => {
    const r = new T.Mesh(
      new T.RingGeometry(0.85, 0.94, 48),
      new T.MeshBasicMaterial({
        color: markColor[i] || 0xffdf79,
        depthWrite: false,
        transparent: true,
        side: T.DoubleSide,
      }),
    );
    r.position.set(i === venues.length ? 1.32 : 1.48, 0.026, 0);
    r.rotation.x = -Math.PI / 2;
    a.add(r);
    return r;
  });
  // Reuse the hotel's lit fascia and restore its normal colour in shared play.
  const reduceMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  let signaling = false;
  return (p: Point, t: number, hide: boolean, lit = false) =>
    rings.forEach((r, i) => {
      const d = dist(p, anchors[i]!.position);
      if (i === 0 && (lit || signaling)) {
        const phase = t % 4;
        const on =
          reduceMotion?.matches ||
          phase < 0.18 ||
          (phase > 0.36 && phase < 0.54) ||
          (phase > 0.72 && phase < 1.5);
        signaling = lit && d < 75;
        porch.setHex(signaling ? (on ? 0xfff4ab : 0x42343b) : markColor[0]!);
      }
      anchors[i]!.visible = d < 160;
      r.visible = !hide && d < 45;
      r.material.opacity = 0.66 + 0.23 * Math.sin(t * 3);
    });
}
export function campaign(
  g: Game,
  { scene, person, people, car, persist, clear, toast, audio, halt, place, resetPolice }: Services,
) {
  const personal = (g.save.story = stateOf(g.save.story));
  let saved = personal,
    team: Team | null = null,
    queued = 0,
    slot = 0;
  g.save.teamPaid = Number.isInteger(g.save.teamPaid) ? clamp(g.save.teamPaid, 0, 6) : 0;
  let hold = 0,
    station = -1;
  function operationText(id: string, online: string[]) {
    return online.length < 2 ? t('请等待队友加入') : operationHint(team!, id, slot, hold, online);
  }
  function operationTick(dt: number) {
    const activeTeam = team;
    if (!activeTeam) return;
    const op = getOperation(activeTeam),
      id = g.network.playerId!,
      online = g.network.members;
    if (!op) return;
    const own = assigned(activeTeam, id, slot);
    const p = g.p;
    g.chapter = op;
    g.path = op === null ? null : op.path;
    g.attempt = attempt;
    attempt.index = own;
    g.goal = op.path[own]!;
    g.storyHunt = false;
    const elapsed = activeTeam.start == null ? 0 : (g.network.now() - activeTeam.start) * 0.001;
    g.operationTime = Math.max(0, Math.min(op.limit, Math.ceil(op.limit - elapsed)));
    if (g.operationTime <= 0) {
      if (g.network.host || elapsed >= op.limit + 0.65) claim('retry');
    } else if (dt > 0 && online.length > 1) {
      if (activeTeam.kind === 'relay' && dist(p, g.goal) < 14.8 && activeTeam.last !== id)
        claim('gate', { index: own });
      else if (activeTeam.kind === 'grid' && !activeTeam.pads!.includes(id)) {
        // Allow swaps: the hint is a recommendation, both roles are playable.
        const at = op.path.findIndex(
          (q, i) => (activeTeam.gate ? i === 2 : i < 2 && !activeTeam.pads?.[i]) && dist(q, p) < 11.8,
        );
        if (station !== at || at < 0 || Math.abs(p.speed) > 1.2) hold = 0;
        else hold += dt;
        station = at;
        if (hold >= 1) claim('gate', { index: at });
      }
      if (activeTeam.start == null && Math.abs(p.speed) > 1) claim('roll');
    }
    g.action = null;
    g.storyText = operationText(id, online);
  }
  function claim(op: string, fields: Command = {}) {
    if (!team || performance.now() < queued) return;
    queued = performance.now() + (team.kind ? 1150 : 2100);
    g.network.sendTeam({ op, rev: team.rev, run: team.id, ...fields });
  }
  function rally() {
    if (!team) return;
    resetPolice();
    attempt = trip();
    if (team.kind) {
      hold = 0;
      station = -1;
      place(laneStart(team, slot));
      operationTick(0);
      return;
    }
    const e = current();
    if (!e) return;
    if (e.path) {
      const start = e.start;
      place({
        ...start,
        x: start.x + [0, -3, 3, -4, 4, -1.5][slot]!,
        z: start.z + (slot >= 3 ? 6 : 0) * Math.cos(start.yaw),
      });
      attempt.index = team.gate;
    } else if (e.point) {
      place({ x: 4, z: -269, yaw: Math.PI });
      move({ x: 18.8, z: -269 + slot * 0.55, yaw: Math.PI / 2 });
    } else {
      go(e.venue);
      person.z += [0, 0.83, -0.83, 1.46, -1.46, 0.42][slot]!;
    }
    sync();
  }
  function applyTeam(next: Team | null, seat: number) {
    if (!team && (!next || next.chapter >= 6)) return;
    if (team && team.id === next?.id && team.rev >= next.rev) return;
    const prior = team;
    slot = Math.max(0, seat);
    queued = 0;
    const active = next && next.chapter < 6;
    const change = prior?.id !== next?.id || prior?.chapter !== next?.chapter || prior?.fail !== next?.fail;
    if (change && g.dialogue) $('talkClose').click();
    const beaten = prior && next && prior.id === next.id && next.chapter > prior.chapter;
    let award = 0;
    const op = getOperation(next);
    if (beaten && prior.kind && op) {
      const records = g.save.opsBest || {};
      if (!Number.isFinite(records[prior.kind])) {
        award = op.reward;
        g.save.cash += award;
      }
      g.save.opsBest = { ...records, [prior.kind]: Math.min(records[prior.kind] || Infinity, next.elapsed!) };
      persist();
    } else if (beaten && g.save.teamPaid <= prior.chapter) {
      award = episodes[prior.chapter]!.reward;
      g.save.cash += award;
      g.save.teamPaid = prior.chapter + 1;
      persist();
    }
    team = active ? next : null;
    g.team = team;
    if (!active || !team) {
      if (!prior) return;
      exit();
      resetPolice();
      attempt = trip();
      saved = personal;
      g.goal = null;
      sync();
      if (saved.active && current()?.path) place(current()!.start!);
      if (next?.chapter === 6 && op) {
        toast(
          t('{title} 完成　{time} 秒', { title: t(op.title), time: (next.elapsed! / 1000).toFixed(1) }) +
            (award ? '　+$' + award : ''),
          6,
        );
        audio.cue('won');
      } else if (next?.chapter === 6) {
        const end = finales[next.ending!]!;
        g.save.teamEnding = next.ending;
        persist();
        toast(t('合作结局 · {ending}', { ending: t(end.name) }) + (award ? '　+$' + award : ''), 6);
        audio.cue('won');
      } else toast(t('合作结束，个人主线已恢复'));
      return;
    }
    if (op) {
      saved = { ...personal, active: false };
      if (change || team.gate !== prior?.gate || team.pads!.includes(g.network.playerId!)) {
        hold = 0;
        station = -1;
      }
      if (change) {
        if (team.kind === 'grid') {
          g.save.weather = 2;
          g.save.night = true;
        }
        rally();
        toast(
          (team.fail ? t('重试 · {title}', { title: t(op.title) }) : t(op.title)) + '　' + t(op.subtitle),
          3.4,
        );
        audio.cue('switch');
      } else {
        operationTick(0);
        if (team.gate !== prior!.gate || team.pads!.length !== prior!.pads!.length) {
          const message =
            team.kind === 'relay'
              ? '{name}　交棒！'
              : team.gate !== prior!.gate
                ? '{name}　两站已送电，前往风场'
                : team.gate
                  ? '{name}　已抵达风场'
                  : '{name}　已恢复一站';
          toast(t(message, { name: team.driver }), 2.3);
          audio.cue('passed');
        }
      }
      return;
    }
    saved = { ...personal, chapter: team.chapter, active: true };
    if (change) {
      if (team.chapter === 2) {
        g.save.weather = 2;
        g.save.night = true;
      }
      if (team.chapter === 5) g.save.weather = 1;
      rally();
      const msg = team.fail
        ? t('车队重试')
        : beaten
          ? t('{name} 完成目标', { name: team.driver }) + (award ? '　+$' + award : '')
          : t('合作主线');
      toast(msg + '　·　' + t(current()!.title), 3.7);
      audio.cue(team.fail ? 'failed' : beaten ? 'won' : 'switch');
    } else {
      attempt.index = team.gate;
      if (team.start != null) attempt.moving = true;
      if (prior!.gate < team.gate) {
        toast(t('{name} 通过检查点 {gate}', { name: team.driver, gate: team.gate }), 1.4);
        audio.cue('passed');
      }
      sync();
    }
  }

  g.save.venueStamps = stampsOf(g.save.venueStamps);
  let visitedCounter = false;
  const signsToRefresh: Array<() => void> = [],
    doors = entrances(scene, signsToRefresh),
    rooms = new Map<number, ReturnType<typeof makeInterior>>();
  let attempt = trip();
  g.inside = null;
  g.roomScene = null;
  g.dialogue = false;
  const current = () => (saved.active ? episodes[saved.chapter]! : null);
  function loadRoom(i: number) {
    if (!rooms.has(i)) rooms.set(i, makeInterior(i));
    return rooms.get(i)!;
  }
  function move(pt: Position) {
    Object.assign(person, vehicle(pt.x, pt.z, pt.yaw ?? 0));
    g.p = person;
    g.foot = true;
    g.cameraYaw = person.yaw;
    clear();
    halt();
  }
  const useKey = () => t(g.pad ? '按 X' : g.touch ? '点互动' : '按 F');
  function enter(i: number) {
    if (!venues[i] || g.inside !== null) return;
    visitedCounter = false;
    const room = loadRoom(i);
    g.inside = i;
    g.roomScene = room.scene;
    room.scene.add(people);
    move(room.spawn);
    audio.cue('switch');
    g.messageUntil = 0;
    sync();
  }
  function exit() {
    if (g.inside === null) return;
    const v = venues[g.inside];
    g.inside = null;
    g.roomScene = null;
    scene.add(people);
    move({ ...outside(v!), yaw: Math.PI / 2 });
    g.goal = null;
    sync();
  }
  function go(i: number) {
    if (!venues[i]) return;
    exit();
    if (i === 0) g.guide?.arrival();
    place(i === 1 ? episodes[2]!.start! : { x: venues[i].x + 8.1, z: venues[i].z, yaw: Math.PI });
    move({ ...outside(venues[i]), yaw: -Math.PI / 2 });
    sync();
    toast(t('已到{venue} · {key} 进入', { venue: t(venues[i].name), key: useKey() }));
  }
  function deactivate() {
    if (team) return;
    if (saved.active) {
      saved.active = false;
      persist();
    }
    attempt = trip();
    g.chapter = null;
    g.path = null;
    g.storyHunt = false;
  }
  function resume(replay = false) {
    if (team) return rally();
    if (saved.chapter >= 6 || replay) saved.chapter = 0;
    saved.active = true;
    attempt = trip();
    persist();
    const e = current();
    if (!e) return;
    if (e.path) place(e.start);
    else if (e.point) place({ x: 4, z: -269, yaw: Math.PI });
    else go(e.venue);
    sync();
  }
  function sync() {
    const i = g.inside,
      e = current();
    g.chapter = e;
    g.path = e?.path;
    g.attempt = attempt;
    g.storyHunt = !!(e?.chase && attempt.moving && !attempt.done);
    const game = i !== null && venues[i]?.game;
    if (i !== null)
      g.goal = e?.venue === i || ((!e || game) && !visitedCounter) ? rooms.get(i)!.spot : rooms.get(i)!.exit;
    else if (e) g.goal = e.path ? e.path[attempt.index]! : e.point || outside(venues[e.venue]!);
    storyText(i, e);
  }
  function storyText(i: number | null, e: Chapter | null | undefined) {
    if (i !== null) {
      const game = venues[i]!.game;
      const spot = t(venues[i]!.action).toLowerCase();
      g.storyText =
        game && !visitedCounter
          ? t('靠近{spot} · {game}', { spot, game: t(game) })
          : e?.venue === i
            ? t(action[i]!)
            : !e && !visitedCounter
              ? t('靠近{spot}交谈', { spot })
              : t('回到入口离开');
    } else if (e?.path) {
      const progress = attempt.index + 1 + ' / ' + e.path.length;
      g.storyText = g.foot
        ? t('上车出发 · R 回到起点')
        : progress +
          (e.limit
            ? t(' · {time} 秒', { time: Math.max(0, Math.ceil(e.limit - attempt.clock)) })
            : t(' · 摆脱追捕'));
    } else {
      g.storyText = e?.point
        ? t('步行打开二号柜')
        : e
          ? t('前往{venue}', { venue: t(venues[e.venue]!.name) })
          : '';
    }
  }
  function finish(choice = 0) {
    if (team) {
      claim('scene', { choice });
      toast(t('正在同步全队进度…'), 1.5);
      return;
    }
    if (g.inside !== null) visitedCounter = true;
    const id = saved.chapter,
      award = beat(saved, choice);
    g.save.cash += award;
    attempt = trip();
    g.goal = null;
    resetPolice();
    if (id === 1) {
      g.save.weather = 2;
      g.save.night = true;
    }
    if (id === 4) g.save.weather = 1;
    persist();
    audio.cue('won');
    sync();
    const next = current();
    if (id === 0 && g.guide && !g.network?.busy && !g.save.lantern?.trail.length) {
      toast((award ? '＋ $ ' + award + '　' : '') + t('前台有一段匿名留言。留下听，或继续去车坊。'), 5);
      return;
    }
    toast(
      (award ? '＋ $ ' + award + '　' : '') +
        (next
          ? t('下一章 · {chapter}', { chapter: t(next.title) })
          : t('故事完结 · {ending}', { ending: t(finales[choice]!.name) })),
      3.6,
    );
  }
  function chat(title: Label, lines: string[][], callback?: (choice: number) => void) {
    if (g.dialogue) return;
    const box = $('talk'),
      name = $('speakerName'),
      line = $('sentence'),
      buttons = $('answers');
    g.dialogue = true;
    g.paused = true;
    clear();
    halt();
    if (g.inside !== null) g.cameraYaw = 0;
    g.messageUntil = 0;
    $('hud').hidden = true;
    // Translate only the current row. Keep the active controls, tuner
    // frequency, choice callbacks and co-op line number intact.
    const labels = new Map<HTMLElement, Label>();
    const display = (element: HTMLElement, source: Label) => {
      element.textContent = typeof source === 'function' ? source() : t(source);
    };
    function bind(element: HTMLElement, source: Label) {
      labels.set(element, source);
      display(element, source);
    }
    const unsubscribe = onLocaleChange(() => {
      for (const [element, source] of labels) display(element, source);
    });
    box.showModal();
    let stopBoard: (() => void) | undefined,
      at = 0,
      choice = 0;
    function button(text: string, on: () => void, primary = false, track = true) {
      const b = document.createElement('button');
      if (track) bind(b, text);
      else b.textContent = text;
      b.className = primary ? 'primary' : 'soft';
      b.onclick = on;
      buttons.appendChild(b);
      return b;
    }
    function close(complete?: boolean) {
      unsubscribe();
      $('dialFM').oninput = null;
      stopBoard?.();
      buttons.replaceChildren();
      box.oncancel = $('talkClose').onclick = null;
      box.close();
      g.dialogue = false;
      g.line = -1;
      g.paused = false;
      $('hud').hidden = false;
      clear();
      if (complete) callback?.(choice);
      else toast(t('对话已暂停，可再次交谈'));
    }
    box.oncancel = (e) => {
      e.preventDefault();
      close(false);
    };
    $('talkClose').onclick = () => close(false);
    function show() {
      if (at === lines.length) return close(true);
      const [who, said, mode] = lines[at]!;
      g.line = team && title === current()?.title ? at : -1;
      $('tuner').hidden = mode !== 'tune';
      labels.clear();
      bind($('talkTitle'), title);
      if (mode !== 'outing') {
        bind(name, who!);
        bind(line, said!);
      }
      buttons.replaceChildren();
      const next = () => {
        at++;
        show();
      };
      if (mode === 'outing') {
        const id = g.inside!;
        const round = newRound(id);
        stopBoard = showBoard(round, {
          button: (text: string, on: () => void, primary: boolean) => button(text, on, primary, false),
          line,
          name,
          buttons,
          audio,
          done() {
            const credit = awardStamp(g.save, round);
            visitedCounter = true;
            sync();
            if (credit) persist();
            audio.cue('won');
            const count = g.save.venueStamps.length;
            bind($('talkTitle'), title);
            bind(name, () => t('挑战成功　·　场馆印章 {count} / {total}', { count, total: outings.length }));
            const bonus = credit && count === outings.length;
            if (credit)
              bind(line, () =>
                t(
                  bonus
                    ? '获得 $ {amount}，含集齐印章奖励 $ {bonus}。'
                    : '获得 $ {amount}。集齐六枚印章再得 $ {bonus}。',
                  { amount: credit, bonus: completeBonus },
                ),
              );
            else bind(line, '已经拿到本馆的印章。欢迎再来！');
            buttons.replaceChildren();
            button('再玩一次', show);
            button('返回场馆', () => close(true), true).focus();
          },
        });
      } else if (mode === 'epilogue') {
        bind($('talkTitle'), () => t('结局　/　{ending}', { ending: t(finales[choice]!.name) }));
        button('返回落日湾', next, true).focus();
      } else if (mode === 'tune') {
        let f = 979;
        const read = document.createElement('strong');
        read.id = 'frequency';
        const range = $('dialFM');
        const tune = (d: number) => {
          f = clamp(f + d, 975, 999);
          const err = Math.abs(f - 986);
          range.value = String(f);
          range.ariaValueText = read.textContent = (f / 10).toFixed(1) + ' MHz';
          read.className = err ? '' : 'gold';
          bind($('signalMeter'), () =>
            err ? t('信号　{percent}%', { percent: Math.max(3, 100 - err * 12) }) : t('信号清晰　100%'),
          );
          if (d) {
            bind(line, err ? said! : '听到了整点报时，按锁定回放。');
            audio.tune?.(err);
          }
        };
        range.oninput = () => tune(+range.value - f);
        button('− 0.1', () => tune(-1));
        buttons.appendChild(read);
        button('+ 0.1', () => tune(1)).focus();
        tune(0);
        button(
          '锁定',
          () => {
            if (f === 986) {
              audio.cue('tape');
              next();
            } else {
              bind(line, '仍然有杂音。调到 98.6 MHz，再按锁定。');
              audio.cue('hit');
            }
          },
          true,
        );
      } else if (mode === 'choice') {
        finales.forEach((f, i) =>
          button(
            f.choice,
            () => {
              choice = i;
              lines.push(...f.lines);
              lines[lines.length - 1] = [...f.lines[f.lines.length - 1]!, 'epilogue'];
              next();
            },
            i === 0,
          ),
        );
        (buttons.firstElementChild as HTMLElement).focus();
      } else button(at === lines.length - 1 ? '结束对话' : '继续  ›', next, true).focus();
    }
    show();
  }
  function prompt() {
    let e = current();
    if (g.ride || g.network?.racing) return null;
    if (g.inside !== null) {
      const i = g.inside,
        room = rooms.get(i)!;
      if (dist(person, room.spot) < 2.55)
        return {
          label: t(e?.venue === i ? action[i]! : venues[i]!.game || '交谈'),
          fn: () => {
            if (e?.venue === i) {
              const lines = [...e.lines];
              const hello = !team && i === 0 && g.guide?.greeting();
              if (hello) lines[0] = ['潘姨', hello];
              chat(e.title, lines, finish);
            } else if (venues[i]!.game) {
              const v = venues[i]!;
              const heading = () => {
                const reward = g.save.venueStamps.includes(i)
                  ? t('已盖章')
                  : t('首通 $ {amount}', { amount: v.reward });
                return t(v.name) + '　/　' + t(v.game!) + '　·　' + reward;
              };
              chat(heading, [['', '', 'outing']]);
            } else {
              visitedCounter = true;
              chat(venues[i]!.name, [
                [
                  ['潘姨', '阿野', '林汐'][i]!,
                  [
                    '有时候等上一整晚，客人只是来借一把伞。我还是会留灯。',
                    '下雨别急着给油。先把方向回正，再加速。',
                    '从收音机里听自己的声音，像在听另一个人说梦话。',
                  ][i]!,
                ],
              ]);
            }
          },
        };
      if (dist(person, room.exit) < 1.18) return { label: t('离开'), fn: exit };
      return null;
    }
    if (!g.foot || g.run.id >= 0 || g.heat > 0 || e?.path) return null;
    if (e?.point && dist(g.p, evidence) < 3.6)
      return { label: t('开柜'), fn: () => chat(e.title, [...e.lines], finish) };
    const i = venues.findIndex((v) => dist(g.p, outside(v)) < 2.9);
    if (i !== -1) return { label: t('进门'), fn: () => enter(i) };
    if (dist(g.p, car) > 4.5 && g.life?.neighbor?.(g.p)) {
      return {
        label: t('问路'),
        fn: () => {
          const tips = g.life.ask(g);
          if (tips) toast(tips, 4.3);
        },
      };
    }
    return null;
  }
  function update(dt: number, range: number) {
    if (team?.kind) return operationTick(dt);
    const e = current();
    if (e?.path && team) {
      attempt.index = team.gate;
      attempt.moving = team.start !== null;
      attempt.clock = attempt.moving ? Math.max(0, (g.network.now() - team.start!) / 1000) : 0;
      if (e.chase && attempt.moving)
        attempt.pressure = clamp(
          attempt.pressure + dt * (range < 5 && Math.abs(g.pursuitSpeed ?? g.p.speed) < 3 ? 1 : -0.7),
          0,
          7,
        );
      if (g.network.host && (attempt.pressure >= 7 || (e.limit && attempt.clock > e.limit))) claim('retry');
      else if (!g.foot && dist(g.p, e.path[team.gate]!) < 14.5) claim('gate', { index: team.gate });
      else if (!attempt.moving && !g.foot && Math.abs(g.p.speed) > 1) claim('roll');
    } else if (e?.path) {
      const state = routeTick(e, attempt, g.p, dt, !g.foot, range);
      if (state === 'fail') {
        resetPolice();
        place(e.start);
        attempt = trip();
        toast(t(e.chase ? '被截停 · 本章已重置' : '港口已关闭 · 本章已重置'), 3.5);
        audio.cue('failed');
      } else if (state === 'done') {
        finish();
      } else if (state === 'point') {
        audio.cue('passed');
      }
    }
    if (g.inside !== null || e) sync();
    g.action = prompt()?.label;
  }
  function render(dt: number, photo: boolean) {
    const reply = g.guide?.reply ?? null;
    doors(g.p, g.time, photo, reply === 'porch');
    if (g.inside !== null) rooms.get(g.inside)!.update(dt, g.time, reply);
  }
  const room = () => rooms.get(g.inside!)!;
  const unsubscribe = onLocaleChange(() => {
    for (const paint of signsToRefresh) paint();
    // Do not resync the campaign here. That would reset a custom waypoint
    // or advance a timed objective while the settings dialog was open.
    if (team?.kind) g.storyText = operationText(g.network.playerId!, g.network.members);
    else {
      storyText(g.inside, current());
      g.action = prompt()?.label;
    }
  });
  sync();
  return {
    dispose: unsubscribe,
    applyTeam,
    rally,
    go,
    room,
    deactivate,
    enter,
    exit,
    resume,
    current,
    sync,
    update,
    render,
    interact() {
      const a = prompt();
      if (!a) return false;
      a.fn();
      return true;
    },
  };
}
