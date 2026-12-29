import {
  isPacket,
  type Join,
  type Move,
  type Control,
  type Room,
  type Receive,
  type Incoming,
  type Ticket,
  type Transport,
} from './packets.ts';
import type { Game, Toast } from '../state.ts';
import type { PlayerState, Race, RaceRow } from '../../../modules/protocol/protocol.ts';
import type { Team, Command } from '../../../modules/room/team.ts';
import type { Position } from '../../../modules/simulation/sim.ts';
type Connection = ReturnType<ReturnType<typeof createHub>['connect']>;
interface Peer extends Position {
  id: string;
  name: string;
  inside: number | null;
  state: PlayerState;
  fast?: number;
  stamp: number;
  lag?: number;
  cue?: number;
  cueUntil: number;
  accept(p: PlayerState, lag: number): void;
  dispose(): void;
  show(dt: number, camera: T.Camera, local: Game, clock: number): void;
}
interface NetworkOptions {
  scene: T.Scene;
  g: Game;
  toast: Toast;
  recover: () => void;
  teamChange: (next: Team | null, seat: number, leaving?: boolean) => void;
}
import { getOperation, operations } from '../../../modules/room/operations.ts';
import { movement, advancePose } from '../../../modules/protocol/motion.ts';
import { t, locale, translate } from '../ui/locale.ts';
// IDs 1–4 are shared by existing rooms and both movement transports.
const phrases = ['', '跟我走', '等我一下', '我来接棒', '收到'];
import { running } from '../../../modules/room/team.ts';

import { episodes, finales } from '../../../modules/simulation/plot.ts';
import * as T from 'three';
import { makeCar } from '../render/cars.ts';
import { makePerson } from '../render/people.ts';
import { cars, paints, clamp } from '../../../modules/simulation/sim.ts';
import { level } from '../gameplay/life.ts';

import {
  goodName,
  isCode,
  randomId,
  lanes,
  capacity,
  gates,
  cleanState,
} from '../../../modules/protocol/protocol.ts';
import { cloudRoom, leaveCloud } from './internet.ts';
import { createHub } from '../../../modules/room/hub.ts';
// Same-browser sessions are opt-in and never contact the network. The creator
// owns a private in-memory hub and publishes only to the room's channel.
export function browserRoom(join: Join, onMessage: Receive, onClose: () => void) {
  const host = !join.code,
    id = randomId(18),
    guests = new Map<string, Connection>();
  let channel!: BroadcastChannel, local: Connection, timer: ReturnType<typeof setInterval>;
  function listen(code: string) {
    channel = new BroadcastChannel('sunset-bay-4-' + code);
    channel.onmessage = ({ data }) => {
      if (!data || typeof data !== 'object') return;
      if (!host) {
        if (data.shutdown || (data.to === id && data.closed)) return onClose();
        if (data.to === id && isPacket(data.msg)) onMessage(data.msg);
        return;
      }
      const key = data.from;
      if (typeof key !== 'string' || !/^[A-HJ-NP-Z2-9]{18}$/.test(key)) return;
      if (!guests.has(key)) {
        if (data.msg?.t !== 'join' || data.msg.code !== code || guests.size >= 10) return;
        guests.set(
          key,
          hub!.connect(
            (msg) => {
              const packet: Incoming = { ...msg };
              if (packet.t === 'joined') delete packet.token;
              channel.postMessage({ to: key, msg: packet });
            },
            () => {
              guests.delete(key);
              channel.postMessage({ to: key, closed: true });
            },
          ),
        );
      }
      guests.get(key)!.receive(data.msg);
      if (data.msg?.t === 'leave') guests.delete(key);
    };
  }
  const hub = host ? createHub() : null;
  if (host) {
    local = hub!.connect((msg) => {
      if (msg.t === 'joined') listen(msg.code);
      const copy = structuredClone(msg);
      queueMicrotask(() => onMessage(copy));
    }, onClose);
    local.receive(join);
    timer = setInterval(hub!.tick, 80);
  } else {
    listen(join.code);
    channel.postMessage({ from: id, msg: join });
  }
  return {
    send(msg: Move | Control) {
      if (host) local.receive(msg);
      else channel.postMessage({ from: id, msg });
    },
    close() {
      clearInterval(timer);
      if (host) channel?.postMessage({ shutdown: true });
      channel?.close();
    },
  };
}

function serverRoom(join: Join, onMessage: Receive, onClose: () => void) {
  const address =
    location.protocol === 'file:'
      ? 'ws://127.0.0.1:8787/ws'
      : (location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/ws';
  const ws = new WebSocket(address);
  const send = (msg: Move | Control | Join) => {
    // New movement samples supersede queued ones. A lobby command has no replacement.
    if (ws.readyState !== WebSocket.OPEN || (msg.t === 'move' && ws.bufferedAmount >= 32768)) return;
    ws.send(JSON.stringify(msg));
  };
  ws.onopen = () => send(join);
  ws.onclose = onClose;
  ws.onmessage = (e) => {
    let msg: unknown;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    if (isPacket(msg)) onMessage(msg);
  };
  return { send, close: () => ws.close() };
}

// A map selects the same shader variant before any player name is known.
// The empty texture is never drawn or uploaded.
export function tagSprite(map: T.Texture = new T.Texture()) {
  return new T.Sprite(new T.SpriteMaterial({ map, depthWrite: false, fog: false, toneMapped: false }));
}

function nameTag(name: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.font = 'bold 36px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = Math.min(500, ctx.measureText(name).width + 74);
  ctx.fillStyle = 'rgba(13,17,38,.9)';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(256 - w / 2, 5, w, 67, 26);
  else ctx.rect(256 - w / 2, 5, w, 67);
  ctx.fill();
  ctx.fillStyle = '#8affeb';
  ctx.fillText(name, 256, 39, w - 40);
  ctx.beginPath();
  ctx.moveTo(241, 76);
  ctx.lineTo(271, 76);
  ctx.lineTo(256, 91);
  ctx.fill();
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  return tagSprite(tex);
}

function makePeer(scene: T.Scene, id: string, name: string, state: PlayerState) {
  const tag = nameTag(name);
  // Lobby compilation traverses hidden objects too. A distant peer may
  // appear beside the driver as soon as the next chapter starts.
  tag.visible = false;
  scene.add(tag);
  const track = movement();
  const person = makePerson();
  const peer = {
    stamp: -Infinity,
    cueUntil: 0,
    id,
    name,
    x: state.x,
    z: state.z,
    yaw: state.yaw,
    inside: state.inside,
    state,
  } as Peer;
  let car: ReturnType<typeof makeCar>,
    modelKey: string,
    foot = state.foot;
  peer.accept = (p, lag) => {
    if (!track.push(p, performance.now() * 0.001, lag)) return;
    if (p.cue && p.cue !== peer.cue) peer.cueUntil = performance.now() + 3200;
    peer.cue = p.cue;
    peer.state = p;
  };
  function removeCar() {
    if (!car) return;
    car.removeFromParent();
    car.disposeTrafficTrim();
  }
  peer.dispose = () => {
    tag.removeFromParent();
    tag.material.map!.dispose();
    tag.material.dispose();
    person.removeFromParent();
    person.dispose();
    removeCar();
  };
  peer.show = (dt, camera, local, clock) => {
    const p = peer.state;
    const key = p.model + '-' + p.paint;
    if (key !== modelKey) {
      removeCar();
      car = makeCar(paints[p.paint]!, cars[p.model]!.type, false);
      scene.add(car);
      modelKey = key;
    }
    const view = track.read(clock) || p;
    const discontinuity = ('reset' in view && view.reset) || foot !== p.foot || peer.inside !== p.inside;
    foot = p.foot;
    peer.inside = p.inside;
    advancePose(peer, view, dt, discontinuity);
    const { x, z, yaw } = peer;
    const cx = foot ? p.car.x : x,
      cz = foot ? p.car.z : z;
    const same = (local.inside ?? null) === peer.inside;
    const parent = peer.inside === null ? scene : same ? local.roomScene : null;
    const d = Math.hypot(x - local.p.x, z - local.p.z);
    const touchesCar = Math.hypot(cx - local.car.x, cz - local.car.z) < 2.46;
    const touchesPedestrian = local.foot && Math.hypot(cx - local.p.x, cz - local.p.z) < 2;
    const hood = camera.position;
    car.visible =
      local.inside == null &&
      !touchesCar &&
      !touchesPedestrian &&
      Math.hypot(cx - hood.x, cz - hood.z) > 2.45;
    car.position.set(cx, level(cx, cz), cz);
    car.rotation.y = -(foot ? p.car.yaw : yaw);
    car.userData.update(dt, foot ? 0 : p.speed, p.steer, p.braking, clock, p.boost);
    if (!parent || !same || d > (peer.inside == null ? 185 : 32)) {
      person.visible = false;
      tag.visible = false;
      return;
    }
    const y = peer.inside === null ? level(x, z) : 0;
    if (person.parent !== parent) parent.add(person);
    person.visible = foot && d > (local.foot ? 0.72 : 1.95) && Math.hypot(x - hood.x, z - hood.z) > 0.65;
    if (person.visible) {
      person.position.set(x, y, z);
      person.rotation.y = -yaw;
      const pose =
        p.pose.action === 'idle'
          ? p.pose
          : { action: p.pose.action, t: p.pose.t + Math.min('age' in view ? view.age : 0, 0.75) };
      person.userData.update(dt, p.speed, clock, pose);
    }
    if (tag.parent !== parent) parent.add(tag);
    tag.visible = foot ? person.visible : car.visible;
    const size = clamp(camera.position.distanceTo((foot ? person : car).position) * 0.119, 0.58, 13.5);
    tag.position.set(x, y + (foot ? 1.99 : 1.78) + size * 0.2, z);
    tag.scale.set(size * 2.35, size * 0.44, 1);
  };
  return peer;
}

function raceGate(scene: T.Scene) {
  const group = new T.Group();
  const light = new T.MeshBasicMaterial({ color: 0x5cffe3, toneMapped: false });
  const box = new T.BoxGeometry();
  for (const side of [-1, 1]) {
    const post = new T.Mesh(box, light);
    post.position.set(8.96 * side, 2.75, 0);
    post.scale.set(0.18, 5.5, 0.18);
    group.add(post);
  }
  for (const y of [5.44, 0.05]) {
    const bar = new T.Mesh(box, light);
    bar.position.y = y;
    bar.scale.set(18, 0.12, y > 1 ? 0.26 : 0.71);
    group.add(bar);
  }
  let tag: ReturnType<typeof nameTag>, label: string;
  group.visible = false;
  scene.add(group);
  return (cp?: number | null) => {
    group.visible = cp != null && cp < gates.length;
    if (group.visible) {
      const title = t('海岸冲刺');
      if (label !== title) {
        if (tag) {
          tag.removeFromParent();
          tag.material.map!.dispose();
          tag.material.dispose();
        }
        label = title;
        tag = nameTag(label);
        tag.position.y = 6.92;
        tag.scale.set(11, 2.1, 1);
        group.add(tag);
      }
      group.position.z = gates[cp!]!;
      light.color.setHex(cp === gates.length - 1 ? 0xffce4a : 0x5cffe3);
    }
  };
}

function snapshot(g: Game): Move {
  const { p, car, save } = g;
  const model = save.selected;
  return {
    t: 'move',
    city: g.city?.sample(),
    follower: !g.city?.leader,
    p: {
      stamp: Math.floor(performance.now() * 10) / 10,
      cue: g.cueUntil > performance.now() ? g.cue : 0,
      turnRate: g.foot ? 0 : car.yawRate,
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      speed: g.paused ? 0 : p.speed,
      foot: g.foot,
      chapter: g.team?.chapter ?? -1,
      line: g.dialogue && g.team ? g.line : -1,
      hunt: g.hunting,
      steer: car.steer,
      pose: g.foot && g.social ? { ...g.social.pose } : null,
      inside: g.inside ?? null,
      model,
      paint: save.colors[model]!,
      braking: car.braking,
      boost: car.boost,
      car: { x: car.x, z: car.z, yaw: car.yaw },
    },
  };
}
const finishOrder = (race: Race) =>
  race.rows.filter((row: RaceRow) => row.ms != null).sort((a, b) => a.ms! - b.ms!);
const rank = (race: Race, row: RaceRow) => 1 + finishOrder(race).indexOf(row);
const resultText = (race: Race, row: RaceRow) =>
  row.dnf
    ? t('未完赛')
    : row.ms != null
      ? t('第 {rank} 名 · {seconds} 秒', { rank: rank(race, row), seconds: (row.ms / 1000).toFixed(2) })
      : t('通过 {passed} / {total}', { passed: row.cp, total: gates.length });
const place = (p: PlayerState | null) =>
  t(
    [
      '鹈鹕酒店',
      '霓虹车坊',
      '海风电台',
      '潮汐咖啡',
      '幻光街机厅',
      '星港天文馆',
      '潜蓝水族馆',
      '环湾美术馆',
      '云岭花房',
    ][p?.inside ?? -1] || (p?.foot ? '步行' : '驾驶'),
  );

// Each client resolves the same line and cue IDs from its own catalog.
// Nicknames always come from the roster and are never translation keys.
export function teamCaption(
  team: Pick<Team, 'chapter' | 'kind'> | null | undefined,
  peers: {
    values(): Iterable<{
      name: string;
      state: Pick<Peer['state'], 'chapter' | 'line'>;
      cue?: number;
      cueUntil?: number;
    }>;
  },
  now: number,
  language = locale(),
) {
  if (team && !team.kind) {
    const part = episodes[team.chapter]!;
    for (const peer of peers.values()) {
      const { line, chapter } = peer.state;
      const row = part?.lines?.[line];
      if (row && line >= 0 && chapter === team.chapter)
        return translate(language, '{name} 接通　{speaker}　{line}', {
          name: peer.name,
          speaker: translate(language, row[0]!),
          line: translate(language, row[1]!),
        });
    }
  }
  for (const p of peers.values())
    if (p.cue && phrases[p.cue] && (p.cueUntil ?? 0) > now)
      return p.name + '　›　' + translate(language, phrases[p.cue]!);
  return '';
}

export function crewDescription(team: Team | null | undefined) {
  if (!team) return t('所有队友准备后，房主可发起主线、合作挑战或冲刺赛。个人主线另存。');
  const op = getOperation(team);
  if (op)
    return running(team)
      ? t(op.description)
      : t('{title}已完成 · {seconds} 秒', {
          title: t(op.title),
          seconds: (team.elapsed! / 1000).toFixed(2),
        });
  if (running(team)) {
    const part = episodes[team.chapter]!;
    return t(part.title) + '　' + t(part.description);
  }
  const ending = finales[team.ending!]!;
  return t('合作结局 · {ending}　{line}', { ending: t(ending.name), line: t(ending.lines.at(-1)![1]!) });
}

export function makeNetwork({ scene, g, toast, recover, teamChange }: NetworkOptions) {
  const peers = new Map<string, Peer>();
  const hud = document.createElement('div');
  hud.id = 'netHud';
  hud.hidden = true;
  document.getElementById('hud')!.append(hud);
  let direct = false,
    lastStatus = 0;
  const hosted = !!document.querySelector('meta[name="bay-live"]');
  const invite = location.hash.slice(1).trim().toUpperCase();
  let mode = hosted ? 'cloud' : location.protocol === 'file:' && 'BroadcastChannel' in window ? 'tabs' : 'ws';
  const number = Math.floor(Math.random() * 9000 + 1000);
  const displayName = () => name ?? t('车手 {number}', { number });
  let name: string,
    code = isCode(invite) ? invite : '',
    status = '',
    root: HTMLElement | null;
  let socket: Transport | null,
    identity: Ticket | null,
    room: Room | null,
    slot: RaceRow | null | undefined,
    gate: ReturnType<typeof raceGate>,
    connected = false,
    attempt = 0,
    retryUntil = 0,
    generation = 0,
    waiting = false;
  let lastSample = 0,
    lastPacket = 0,
    lastPulse = 0,
    confirmBy = 0,
    seenRace = '',
    offset = 0,
    signature = '',
    rosterSignature = '',
    timer: ReturnType<typeof setInterval>,
    retry: ReturnType<typeof setTimeout>,
    timeout: ReturnType<typeof setTimeout>;
  const now = () => performance.now() + offset;
  const racing = () => !!(slot && !slot.dnf && slot.ms == null && !room?.race?.ended);
  const locked = () => racing() && now() < room!.race!.start;
  function notify(text: string) {
    // Legacy hosts send the original Chinese error. Keep it untranslated
    // until rendering so a locale change also updates the current status.
    status = text;
    const el = root?.querySelector('.net-status');
    if (el) el.textContent = text ? t(text) : '';
  }
  function leave(message = '已离开房间。', intentional = true) {
    generation++;
    clearInterval(timer);
    clearTimeout(retry);
    clearTimeout(timeout);
    if (intentional && mode === 'cloud' && identity?.token)
      leaveCloud({ code: identity.code, token: identity.token });
    else if (intentional && connected) socket?.send({ t: 'leave' });
    socket?.close();
    if (g.team) teamChange(null, -1, intentional);
    g.city.restore();
    socket = identity = slot = room = null;
    connected = waiting = false;
    seenRace = '';
    attempt = 0;
    for (const peer of peers.values()) peer.dispose();
    peers.clear();
    gate?.(null);
    hud.hidden = true;
    document.getElementById('teamLine')!.hidden = true;
    notify(message);
    refresh(true);
  }
  function reconnect() {
    // Six LAN attempts span 9s, past the hub's 8s silent-socket guard.
    // Cloud reservations last 24s. Fast failures must not exhaust retries
    // early, and a joined acknowledgement alone must not extend the window.
    const delay = Math.min(2000, 500 * (attempt + 1));
    if (!attempt) retryUntil = lastPacket + 23500;
    const retryable =
      mode === 'cloud' ? performance.now() + delay < retryUntil : mode === 'ws' && attempt < 6;
    if (identity && retryable) {
      generation++;
      connected = false;
      waiting = true;
      clearInterval(timer);
      socket?.close();
      socket = null;
      clearTimeout(timeout);
      notify('连接中断，尝试返回房间…');
      refresh();
      attempt++;
      retry = setTimeout(() => connect(false, true), delay);
      return;
    }
    const message =
      mode === 'tabs'
        ? '未找到房主。请在同一浏览器打开相同页面，核对邀请码。'
        : '连接失败，请通过房主的游戏网址进入。';
    leave(message, false);
    if (!g.paused) toast(t('联机已断开，可在菜单重新加入'));
  }
  function receivedPacket() {
    lastPacket = lastPulse = performance.now();
    confirmBy = 0;
  }
  function sendState() {
    if (!connected) return;
    const t = performance.now();
    // After a long main-thread stall a timer or rAF can run before queued
    // socket events. Allow one drain window per silence, never one per tick.
    const silence = t - lastPacket;
    const timeoutMs = 8500,
      drainMs = 1500;
    if (!confirmBy && t - lastPulse > 1000 && silence > timeoutMs - drainMs) confirmBy = t + drainMs;
    lastPulse = t;
    if (silence > timeoutMs && t >= confirmBy) return reconnect();
    if (!waiting && t - lastSample >= (mode === 'cloud' && direct ? 24 : 49)) {
      socket?.send(snapshot(g));
      lastSample = t;
    }
  }
  function connect(create: boolean, resume = false) {
    const id = ++generation;
    clearTimeout(timeout);
    const join: Join = {
      t: 'join',
      code: create ? '' : code,
      name: displayName().trim(),
      direct: mode === 'cloud' && direct,
    };
    if (!goodName(join.name)) return notify('昵称请用 1 到 14 个汉字、字母或数字。');
    if (!create && !isCode(join.code)) return notify('请输入六位邀请码。');
    if (resume && identity?.token) join.token = identity.token;
    else {
      name = join.name;
      g.guide?.suspend();
      waiting = true;
      notify('正在连接…');
      refresh(true);
    }
    const lost = () => {
      if (id === generation) reconnect();
    };
    const receive: Receive = (msg, change) => {
      if (id !== generation || !msg) return;
      if (msg.t === 'fast' && connected && !waiting && room) {
        const player = room.players.find((p) => p.id === msg.id && p.online);
        if (!player || player.id === identity!.id) return;
        if (msg.city && msg.id === room.host)
          g.city.accept(msg.city, clamp((msg.ms || 50) * 0.0005, 0.005, 0.36));
        if (msg.p && goodName(player.name)) {
          const p = cleanState(msg.p);
          if (!p) return;
          if (!peers.has(msg.id)) peers.set(msg.id, makePeer(scene, msg.id, player.name, p));
          const peer = peers.get(msg.id)!;
          peer.accept(p, clamp((msg.ms || 36) * 0.0005, 0.002, 0.35));
          peer.fast = performance.now();
        }
        return;
      }
      if (msg.t === 'error') {
        if (!connected && resume && mode === 'ws' && msg.retry === true) return reconnect();
        if (!connected || msg.expired) leave(String(msg.text), false);
        else {
          notify(String(msg.text));
          if (!g.paused) toast(t(String(msg.text)));
        }
        return;
      }
      if (msg.t === 'joined' && !connected && isCode(msg.code)) {
        identity = msg;
        code = msg.code;
        receivedPacket();
        connected = true;
        clearTimeout(timeout);
        clearInterval(timer);
        timer = setInterval(sendState, direct ? 32 : 86);
        return;
      }
      if (
        msg.t === 'room' &&
        connected &&
        msg.code === identity!.code &&
        Array.isArray(msg.players) &&
        msg.players.length <= capacity &&
        Number.isFinite(msg.time)
      ) {
        // Don't count a team correction as a fresh heartbeat or replay
        // movement, host changes, city frames or race samples.
        if (change === 'team') {
          if (waiting || !room) return;
          room = msg;
          applyTeam(msg);
          refresh();
          return;
        }
        const firstRoster = waiting;
        if (firstRoster) {
          // A joined acknowledgement alone cannot authorize an action based
          // on the previous connection's roster.
          if (!msg.players.some((player) => player.id === identity!.id && player.online)) return;
          waiting = false;
          attempt = 0;
          notify(resume ? '已重新连接。' : '');
        }
        receivedPacket();
        onRoom(msg);
        if (firstRoster) sendState();
      }
    };
    try {
      socket = (mode === 'tabs' ? browserRoom : mode === 'cloud' ? cloudRoom : serverRoom)(
        join,
        receive,
        lost,
      );
      timeout = setTimeout(lost, mode === 'tabs' ? 4200 : mode === 'cloud' ? 12500 : 4800);
    } catch {
      lost();
    }
  }

  function applyTeam(msg: Room) {
    if (msg.team || g.team)
      teamChange(
        msg.team || null,
        msg.players.findIndex((p) => p.id === identity!.id),
      );
  }
  function onRoom(msg: Room) {
    const first = !room;
    const old = slot;
    room = msg;
    const sampleOffset = msg.time - performance.now();
    offset =
      first || Math.abs(sampleOffset - offset) > 2100
        ? sampleOffset
        : offset + clamp((sampleOffset - offset) * 0.22, -14, 14);
    g.city.role(msg.host, msg.host === identity!.id);
    if (msg.city)
      g.city.accept(
        msg.city,
        mode === 'cloud' ? Math.min(0.46, (socket?.stats?.tripMs || 400) * 0.00055) : 0.05,
      );
    applyTeam(msg);
    const ids = new Set();
    for (const p of room.players) {
      if (!p.online || p.id === identity!.id || !goodName(p.name)) continue;
      // Timestamped updates from either path may win. If the data channel
      // stalls, a fresher HTTPS sample can take over on the next frame.
      if (!p.state?.stamp && performance.now() - (peers.get(p.id)?.fast ?? -5000) < 1000) {
        ids.add(p.id);
        continue;
      }
      const state = cleanState(p.state);
      if (!state) continue;
      ids.add(p.id);
      if (!peers.has(p.id)) {
        peers.set(p.id, makePeer(scene, p.id, p.name, state));
        if (!first && !g.paused) toast(t('{name} 已加入海湾', { name: p.name }));
      }
      const peer = peers.get(p.id)!;
      if (p.sampledAt != null) {
        if (peer.stamp >= p.sampledAt) continue;
        peer.stamp = p.sampledAt;
        peer.lag = clamp((msg.time - p.sampledAt) * 0.001, 0, 0.62);
      }
      peer.accept(state, peer.lag || 0.04);
    }
    for (const [id, peer] of peers)
      if (!ids.has(id)) {
        peer.dispose();
        peers.delete(id);
      }
    const { race } = room;
    slot = race?.rows?.find((r) => r.id === identity!.id);
    if (race && slot && racing() && seenRace !== race.id) {
      seenRace = race.id!;
      recover();
      g.car.x = slot.x!;
      g.car.z = 45;
      g.car.speed = 0;
      g.car.yaw = 0;
      gate ??= raceGate(scene);
    } else if (
      first &&
      !racing() &&
      !g.foot &&
      !g.car.speed &&
      Math.hypot(g.car.x - 4, g.car.z - 45) < 0.25
    ) {
      const available = lanes.find((x) =>
        msg.players.every((p, i) => {
          if (p.id === identity!.id) return true;
          const pos = p.state?.car || { x: lanes[i]!, z: 45 };
          return Math.hypot(pos.x - x, pos.z - 45) > 2.6;
        }),
      );
      if (available != null) g.car.x = available;
    }
    if (old && slot && seenRace === race?.id) {
      if (!old.dnf && slot.dnf) toast(t('海岸冲刺 · 本轮未完赛'), 3);
      else if (old.ms == null && slot.ms != null)
        toast(t('冲线 · {result}', { result: resultText(race, slot) }), 4);
      else if (old.cp < slot.cp)
        toast(t('通过检查点 {passed} / {total}', { passed: slot.cp, total: gates.length }), 1.1);
    }
    gate?.(racing() ? slot!.cp : null);
    refresh();
  }
  function signal(cue: number) {
    if (!phrases[cue] || !connected || waiting) return;
    g.cue = cue;
    g.cueUntil = performance.now() + 3300;
    socket?.send(snapshot(g));
    toast(t('已发送 · {phrase}', { phrase: t(phrases[cue]) }), 1.35);
  }
  function sendTeam(command: Command) {
    if (!connected || waiting) return;
    socket?.send({ t: 'team', ...command, p: snapshot(g).p });
  }
  function statusLine() {
    const stats = socket?.stats;
    const transport =
      mode === 'tabs'
        ? t('同浏览器')
        : mode === 'ws'
          ? t('局域网')
          : stats?.count
            ? t('好友直连 · {count} 路', { count: stats.count })
            : t('公网中继');
    const ping = stats?.count ? stats.ms : stats?.tripMs;
    return (
      transport +
      (ping ? ' · ' + ping + ' ms' : '') +
      (stats?.jitter != null ? ' · ' + t('波动 {ms} ms', { ms: stats.jitter }) : '') +
      '　/　' +
      t(g.city.leader ? '主持城市' : g.city.following ? '城市同步中' : '接收城市中') +
      '　' +
      t(['晴', '雨后', '阵雨'][g.save.weather]!) +
      ' · ' +
      t(g.save.night ? '月夜' : '日落')
    );
  }
  function update(dt: number, camera: T.Camera) {
    if (!identity) return;
    sendState();
    if (!room) return;
    const clock = performance.now() / 1000;
    for (const peer of peers.values()) peer.show(dt, camera, g, clock);
    const race = room.race;
    const left = race ? race.start - now() : 0;
    let text;
    if (!connected || waiting) text = t('正在重连…');
    else if (locked()) text = t('海岸冲刺') + '  ·  ' + Math.ceil(left / 1000);
    else if (race && slot && racing())
      text = t('{race}  ·  {passed} / {total}  ·  {seconds} 秒', {
        race: t(left > -900 ? '出发！' : '海岸冲刺'),
        passed: slot.cp,
        total: gates.length,
        seconds: Math.max(0, Math.ceil((race.end - now()) / 1000)),
      });
    else if (race && slot && (slot.dnf || slot.ms != null) && !race.ended)
      text = resultText(race, slot) + '  ·  ' + t('等待结算');
    else if (g.team?.kind) {
      const team = g.team;
      const step =
        team.kind === 'grid'
          ? t(team.gate ? '风场集合' : '恢复供电') + ' ' + team.pads!.filter(Boolean).length + ' / 2'
          : t('已交棒 {passed} / 5', { passed: team.gate });
      text = t('合作 · {step}　{driver}', { step, driver: team.driver });
    } else if (g.team) {
      text =
        t('合作 · {step}　{driver}', {
          step: '0' + (g.team.chapter + 1) + ' / 06',
          driver: g.team.driver || '',
        }) + (g.team.gate ? ' · ' + t('{count} 道门', { count: g.team.gate }) : '');
    } else
      text = t('联机  ·  {code}  ·  {count} 人', {
        code: room.code,
        count: room.players.filter((p) => p.online).length,
      });
    if (clock - lastStatus > 0.28) {
      const line = root?.querySelector('#netSignal');
      if (line?.isConnected) line.textContent = statusLine();
      lastStatus = clock;
    }
    if ((!race || race.ended) && socket?.stats?.count) text += ' · ' + t('直连');
    const sceneText = g.dialogue ? '' : teamCaption(g.team, peers, performance.now());
    const captions = document.getElementById('teamLine')!;
    captions.hidden = !sceneText;
    if (captions.textContent !== sceneText) captions.textContent = sceneText;
    hud.hidden = false;
    if (hud.textContent !== text) hud.textContent = text;
  }
  function refresh(force = false) {
    if (!root?.isConnected) return;
    // Keep input elements mounted when only the roster changes. Replacing
    // a pressed button between pointerdown and pointerup cancels its click.
    const key = JSON.stringify([locale(), waiting, room?.host, room?.race, room?.team]);
    const roster = JSON.stringify(
      room?.players.map((p) => [p.id, p.name, p.ready, p.online, place(p.state)]),
    );
    const rebuild = force || key !== signature;
    if (!rebuild && roster === rosterSignature) return;
    signature = key;
    rosterSignature = roster;
    function $(id: 'netName' | 'netCode' | 'netFast'): HTMLInputElement;
    function $(id: 'netMode'): HTMLSelectElement;
    function $(id: string): HTMLButtonElement;
    function $(id: string) {
      return root!.querySelector<HTMLElement>('#' + id)!;
    }
    if (!room) {
      const directOption =
        hosted && typeof RTCPeerConnection !== 'undefined'
          ? `<label id="fastOption"><input type="checkbox" id="netFast"> ${t('启用好友直连')} <small>${t('与房间内同样勾选的队友逐一尝试 WebRTC。连接使用 Cloudflare STUN，直连的队友可能看到你的网络地址。失败时自动沿用公网中继。')}</small></label>`
          : '';
      root.innerHTML = `
        <div class="row"><h2>${t('邀请车友')}</h2><span class="gold">${t('最多 6 人')}</span></div>
        <div class="row"><label for="netName">${t('你的昵称')}</label><input id="netName" maxlength="14" autocomplete="off"></div>
        <div class="row"><label for="netMode">${t('联机方式')}</label><select id="netMode">
          <option value="${hosted ? 'cloud' : 'ws'}">${t(hosted ? '公网房间' : '联机服务器')}</option>
          ${'BroadcastChannel' in window ? `<option value="tabs">${t('同浏览器多窗口')}</option>` : ''}
        </select></div>
        <p id="netHint"></p>
        ${directOption}
        <div class="row"><button class="primary" id="netCreate">${t('创建房间')}</button><span>${t('或')}</span>
          <input id="netCode" aria-label="${t('六位邀请码')}" placeholder="${t('六位邀请码')}" size="9" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false">
          <button class="soft" id="netJoin">${t('加入房间')}</button></div>
        <p role="status" class="net-status"></p>`;
      $('netName').value = displayName();
      $('netCode').value = code;
      $('netMode').value = mode;
      $('netName').oninput = (e) => (name = (e.target as HTMLInputElement).value);
      $('netCode').oninput = (e) => {
        code = (e.target as HTMLInputElement).value.trim().toUpperCase();
        (e.target as HTMLInputElement).value = code;
      };
      if ($('netFast')) {
        $('netFast').checked = direct;
        $('netFast').onchange = (e) => {
          direct = (e.target as HTMLInputElement).checked;
        };
      }
      const selectMode = () => {
        mode = $('netMode').value;
        if ($('fastOption')) $('fastOption').hidden = mode !== 'cloud';
        $('netHint').textContent = t(
          mode === 'tabs'
            ? '在同一浏览器的两个窗口里打开本页，用邀请码会合。房主需要保持页面打开。'
            : mode === 'cloud'
              ? '创建房间后分享邀请链接。好友打开链接即可加入，无需开服。请使用昵称，房间内会同步人物及车辆状态。'
              : location.protocol === 'file:'
                ? '需要先运行本机联机服务。其他设备请使用房主提供的游戏网址。'
                : '同一网络的车友打开相同的游戏网址，再输入房主的邀请码。',
        );
      };
      $('netMode').onchange = selectMode;
      selectMode();
      $('netCreate').onclick = () => connect(true);
      $('netJoin').onclick = () => connect(false);
      for (const control of root.querySelectorAll<HTMLButtonElement>('input,select,button'))
        control.disabled = waiting;
      if (waiting) {
        const cancel = document.createElement('button');
        cancel.textContent = t('取消连接');
        cancel.className = 'soft';
        cancel.onclick = () => leave('已取消连接。');
        root.append(cancel);
      }
    } else {
      const host = identity!.id === room.host;
      const me = room.players.find((p) => p.id === identity!.id);
      const race = room.race;
      const active = race && !race.ended;
      const online = room.players.filter((p) => p.online);
      const part = room.team;
      const coop = running(part);
      const op = getOperation(part);
      const description = crewDescription(part);
      const ready = !waiting && online.length > 1 && online.every((p) => p.id === room!.host || p.ready);
      if (rebuild) {
        const shortMessages = phrases
          .slice(1)
          .map(
            (label, i) =>
              `<button class="soft" data-radio="${i + 1}"><kbd>${i + 1}</kbd> ${t(label)}</button>`,
          )
          .join('');
        const challenges =
          active || coop
            ? ''
            : Object.entries(operations)
                .map(([key, o]) => {
                  const best = g.save.opsBest?.[key];
                  const result = Number.isFinite(best)
                    ? t('最佳 {seconds}s', { seconds: (best! / 1000).toFixed(1) })
                    : t('首通 ${reward}', { reward: o.reward });
                  const hint = t(key === 'relay' ? '从机场开到峡谷，交替过门' : '分头接通两站，再到风场会合');
                  return `<button class="soft" data-op="${key}">
            <b>${t(o.title)}</b><small>${t(o.subtitle)} · ${result}</small><span>${hint}</span></button>`;
                })
                .join('');
        root.innerHTML = `
        <div class="row"><h2>${t('邀请码')}　<span class="gold" id="netRoomCode"></span></h2>
          <button id="netCopy" class="soft">${t(mode === 'cloud' ? '复制邀请链接' : '复制邀请码')}</button></div>
        <p>${t(mode === 'cloud' ? '公网房间' : mode === 'ws' ? '联机服务器' : '同浏览器多窗口')} · <span id="netCount"></span></p>
        <p id="netSignal" class="connection"></p><div class="net-list" id="netRoster"></div>
        <div class="crewRadios">${shortMessages}</div>
        <section class="crewPanel">
          <div class="row"><h2>${t(coop && op ? op.title : '合作主线 · 最后一班船')}</h2><span class="gold">${op && coop ? t(op.subtitle) : coop ? '0' + (part.chapter + 1) + ' / 06' : t('六章 · 双结局')}</span></div>
          <p>${description}</p>
          <div class="row"><button class="primary" id="netTeam"></button><button class="soft" id="netStop">${t('结束合作')}</button></div>
        </section>
        ${challenges ? `<div class="operations">${challenges}</div>` : ''}
        <div id="sprint">
        <div class="row"><h2>${t('海岸冲刺 · 390 米')}</h2><span class="gold">${t(active ? '比赛中' : '45 秒 · 4 个检查点')}</span></div>
        <p>${t('继续游戏即可一起探索。参赛会结束当前任务，倒计时后沿海岸大道直行。离开赛道、下车或超时将退赛，暂停时计时继续。')}</p>
        </div><div class="row"><button id="netLeave" class="soft">${t('离开房间')}</button>
          <button id="netStart" class="primary"></button></div>
        <p role="status" class="net-status"></p>`;
        root
          .querySelectorAll<HTMLButtonElement>('[data-op]')
          .forEach((b) => (b.onclick = () => sendTeam({ op: 'start', kind: b.dataset.op })));
        root.querySelectorAll<HTMLButtonElement>('[data-radio]').forEach(
          (b) =>
            (b.onclick = () => {
              document.getElementById('play')!.click();
              signal(+b.dataset.radio!);
            }),
        );
        $('netRoomCode').textContent = room.code;
      }
      $('netCount').textContent = t('{count} / {capacity} 人在线', { count: online.length, capacity });
      for (const button of root.querySelectorAll<HTMLButtonElement>('[data-op]'))
        button.disabled = !host || !ready;
      for (const button of root.querySelectorAll<HTMLButtonElement>('[data-radio]'))
        button.disabled = waiting;
      $('netStop').disabled = waiting;
      $('netRoster').replaceChildren();
      $('netSignal').textContent = statusLine();
      $('sprint').hidden = coop;
      $('netStart').hidden = coop;
      $('netStop').hidden = !host || !coop;
      $('netStop').onclick = () => sendTeam({ op: 'stop', run: part!.id });
      const teamButton = $('netTeam');
      teamButton.hidden = active || (!coop && !host);
      teamButton.disabled = waiting || (!coop && !ready);
      teamButton.textContent = t(coop ? '前往全队目标' : ready ? '发起合作主线' : '等待车友准备');
      teamButton.onclick = () => {
        if (coop) {
          document.getElementById('play')!.click();
          g.story.rally();
        } else sendTeam({ op: 'start' });
      };
      for (const p of room.players) {
        const entry = document.createElement('div');
        entry.className = 'net-entry row';
        const nick = document.createElement('strong'),
          note = document.createElement('span');
        nick.textContent = p.name + (p.id === identity!.id ? t('（你）') : '');
        note.className = 'sub';
        note.textContent = p.online
          ? [
              place(p.state),
              t(p.id === room.host ? '房主' : coop ? '合作中' : active ? '' : p.ready ? '已准备' : '未准备'),
            ]
              .filter(Boolean)
              .join(' · ')
          : t('等待重连');
        entry.append(nick, note);
        $('netRoster').append(entry);
      }
      if (race && !coop) {
        const title = document.createElement('h3');
        title.textContent = t(active ? '比赛进度' : '上轮成绩');
        $('netRoster').append(title);
        for (const row of [...finishOrder(race), ...race.rows.filter((r) => r.ms == null)]) {
          const line = document.createElement('p');
          line.textContent = row.name + '　' + resultText(race, row);
          $('netRoster').append(line);
        }
      }
      $('netCopy').onclick = async () => {
        try {
          await navigator.clipboard.writeText(mode === 'cloud' ? location.origin + '/#' + code : code);
          notify(mode === 'cloud' ? '邀请链接已复制。' : '邀请码已复制。');
        } catch {
          const selection = window.getSelection();
          selection?.selectAllChildren($('netRoomCode'));
          notify(document.execCommand?.('copy') ? '邀请码已复制。' : '请手动复制上方的六位邀请码。');
        }
      };
      $('netLeave').onclick = () => leave();
      const button = $('netStart');
      if (active) {
        button.textContent = t(racing() ? '退出本轮' : '等待下一轮');
        button.disabled = waiting || !racing();
        button.onclick = () => socket?.send({ t: 'forfeit' });
      } else if (host) {
        const offlineSeat = mode === 'cloud' && online.length < room.players.length;
        button.textContent = t(
          offlineSeat ? '等待重连' : online.length < 2 ? '等待车友加入' : ready ? '发起比赛' : '等待车友准备',
        );
        button.disabled = !ready || offlineSeat;
        button.onclick = () => socket?.send({ t: 'start' });
      } else {
        button.disabled = waiting;
        button.textContent = t(me?.ready ? '取消准备' : '准备就绪');
        button.onclick = () => socket?.send({ t: 'ready', value: !me?.ready });
      }
    }
    notify(status);
  }
  function panel(container: HTMLElement) {
    root = document.createElement('div');
    root.className = 'net-panel';
    root.onkeydown = (e) => {
      if (e.target instanceof Element && e.target.matches('input, select')) {
        if (e.key === 'Enter' && e.target.id === 'netCode')
          root?.querySelector<HTMLButtonElement>('#netJoin')?.click();
        e.stopPropagation();
      }
    };
    container.replaceChildren(root);
    refresh(true);
  }
  window.addEventListener('pagehide', () => {
    if (identity || waiting) leave('');
  });
  return {
    panel,
    invite: hosted && (isCode(invite) || invite === 'ONLINE'),
    update,
    peers,
    sendTeam,
    signal,
    get busy() {
      return waiting || !!identity || !!room;
    },
    get online() {
      return connected && !waiting;
    },
    get playerId() {
      return identity?.id;
    },
    get members() {
      return (room?.players || []).filter((p) => p.online).map((p) => p.id);
    },
    now,
    get host() {
      return !!identity && room?.host === identity.id;
    },
    get outside() {
      return Array.from(peers.values(), (peer) => peer.state).filter((p) => p?.inside === null);
    },

    leave,
    get locked() {
      return locked();
    },
    get racing() {
      return racing();
    },
    get code() {
      return identity?.code || '';
    },
  };
}
