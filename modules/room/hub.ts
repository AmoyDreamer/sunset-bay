import { record, type Race, type Credit, type PlayerState } from '../protocol/protocol.ts';
import type { Team } from './team.ts';
interface Player {
  id: string;
  name: string;
  state: PlayerState | null;
  token: string;
  ready: boolean;
  link?: Connection | null;
  until?: number;
  sample?: Credit;
}
interface Room {
  code: string;
  players: Map<string, Player>;
  host: string | null;
  team?: Team | null;
  city?: string | null;
  race: Race | null;
}
interface Connection {
  joined: () => boolean;
  last: number;
  stop: () => void;
  send: Send;
}
export type HubPacket =
  | { t: 'error'; text: string; retry?: boolean }
  | { t: 'joined'; code: string; token: string; id: string }
  | {
      t: 'room';
      team: Team | null;
      city: string | null;
      time: number;
      code: string;
      players: Array<Pick<Player, 'id' | 'name' | 'ready' | 'state'> & { online: boolean }>;
      host: string | null;
      race: Race | null;
    };
type Send = (packet: HubPacket) => void;

import { decideTeam, running } from './team.ts';
import { cleanCity } from '../protocol/streampack.ts';
import {
  goodName,
  isCode,
  randomId,
  lanes,
  capacity,
  cleanState,
  raceSample,
  countdownMs,
  raceMs,
  graceMs,
} from '../protocol/protocol.ts';
// The Node server and optional same-browser host share one clock-driven ruleset.
// The only client inputs are lobby commands and bounded position samples.
export function createHub(now = () => performance.now()) {
  const rooms = new Map<string, Room>(),
    links = new Set<Connection>();
  function remove(room: Room, id: string) {
    room.players.delete(id);
    if (room.host === id) room.city = null;
    if (room.host === id)
      room.host =
        [...room.players.values()].find((p) => p.link)?.id ?? room.players.keys().next().value ?? null;
    const row = room.race?.rows.find((r) => r.id === id);
    if (row && row.ms == null) row.dnf = true;
    if (!room.players.size) rooms.delete(room.code);
  }
  function expireSeats(room: Room, time: number) {
    for (const p of room.players.values())
      if (!p.link && p.until !== undefined && time >= p.until) remove(room, p.id);
  }
  function broadcast(room: Room, time: number) {
    const race = room.race;
    if (race && !race.ended && (time >= race.end || race.rows.every((r) => r.dnf || r.ms != null))) {
      for (const row of race.rows) if (row.ms == null) row.dnf = true;
      race.ended = true;
    }
    const members = [...room.players.values()];
    const players = members.map((p) => ({
      id: p.id,
      name: p.name,
      ready: p.ready,
      online: !!p.link,
      state: p.state,
    }));
    // A returning player keeps their seat. Leave the current city stream
    // intact as long as its host is still online.
    if (!room.host || !room.players.get(room.host)?.link) {
      const successor = members.find((p) => p.link);
      if (successor) {
        room.city = null;
        room.host = successor.id;
      }
    }
    const packet: HubPacket = {
      team: room.team || null,
      city: room.city || null,
      t: 'room',
      time,
      code: room.code,
      players,
      host: room.host,
      race,
    };
    for (const p of members) p.link?.send(packet);
  }
  function connect(send: Send, terminate = () => {}) {
    let room: Room,
      player: Player,
      closed = false;
    const born = now();
    let budget = 40,
      budgetTime = born,
      commandTime = -Infinity,
      bad = 0;
    const error = (text: string) => send({ t: 'error', text });
    const drop = (leave = false) => {
      if (closed) return;
      closed = true;
      links.delete(link);
      if (player?.link === link) {
        player.link = null;
        player.ready = false;
        player.until = now() + graceMs;
        if (leave) remove(room, player.id);
        broadcast(room, now());
      }
    };
    const stop = () => {
      drop();
      terminate();
    };
    const invalid = () => {
      if (++bad >= 5) stop();
    };
    function enter(msg: Record<string, unknown>, time: number) {
      if (typeof msg.name !== 'string' || !goodName(msg.name))
        return error('昵称可用中文、字母、数字、空格、横线或下划线，最多 14 个字。');
      if (typeof msg.code !== 'string') return error('请输入六位邀请码。');
      let code = msg.code;
      if (code === '') {
        if (msg.token) return error('重连时需要原房间的邀请码。');
        if (rooms.size >= 48) return error('房间已满，稍后再试。');
        do code = randomId(6);
        while (rooms.has(code));
        rooms.set(code, { code, host: null, players: new Map(), race: null });
      }
      if (!isCode(code)) return error('请输入六位邀请码。');
      const r = rooms.get(code);
      if (r) expireSeats(r, time);
      if (!r || !rooms.has(code)) return error('找不到房间，请核对联机方式和邀请码。');
      const resume = msg.token ? [...r.players.values()].find((p) => p.token === msg.token) : undefined;
      if (msg.token && !resume) return error('重连已过期，请重新加入。');
      // A transport can close in the browser before the server sees the
      // disconnect. Keep the active socket authoritative until it goes quiet.
      if (resume?.link && time - resume.link.last < 8000)
        return send({ t: 'error', text: '连接中断，尝试返回房间…', retry: true });
      if (!resume && r.players.size >= capacity) return error('房间已满，最多 6 人。');
      room = r;
      player = resume || {
        id: randomId(10),
        token: randomId(28),
        name: msg.name.trim(),
        ready: false,
        state: null,
      };
      // When a broken socket did not close cleanly, replace it atomically.
      // drop() checks link identity before detaching a player.
      const silent = player.link;
      player.link = link;
      silent?.stop();
      if (!room.host) room.host = player.id;
      room.players.set(player.id, player);
      send({ t: 'joined', id: player.id, code, token: player.token });
      broadcast(room, time);
    }
    function receive(msg: unknown) {
      if (closed) return;
      const time = now();
      link.last = time;
      budget = Math.min(40, budget + (time - budgetTime) * 0.032) - 1;
      budgetTime = time;
      if (budget < 0) return stop();
      if (!record(msg) || typeof msg.t !== 'string') return invalid();
      if (!player) return msg.t === 'join' ? enter(msg, time) : invalid();
      if (msg.t === 'leave') return drop(true);
      if (msg.t === 'move') {
        const state = cleanState(msg.p);
        if (!state) return invalid();
        if (room.host === player.id && typeof msg.city === 'string' && cleanCity(msg.city))
          room.city = msg.city;
        player.state = state;
        raceSample(room, player, state, time);
        return;
      }
      if (msg.t === 'team') {
        const members = [...room.players.values()].map((p) => ({
          id: p.id,
          name: p.name,
          online: !!p.link,
          ready: p.ready,
        }));
        const next = decideTeam(
          { ...room, players: members },
          { id: player.id, name: player.name, state: cleanState(msg.p) || player.state },
          msg,
          time,
        );
        if (next.error !== undefined) return error(next.error);
        room.team = next.team;
        for (const participant of room.players.values()) participant.ready = false;
        return broadcast(room, time);
      }
      if (running(room.team)) return error('请先结束合作主线。');
      if (time - commandTime < 250) return;
      commandTime = time;
      if (room.race && !room.race.ended) {
        if (msg.t === 'forfeit') {
          const me = room.race.rows.find((r) => r.id === player.id);
          if (me && me.ms == null) me.dnf = true;
          return broadcast(room, time);
        }
        return error('本轮比赛进行中。');
      }
      if (msg.t === 'ready' && player.id !== room.host && typeof msg.value === 'boolean') {
        player.ready = msg.value;
      } else if (msg.t === 'start') {
        if (player.id !== room.host) return error('仅房主可以发车。');
        const drivers = [...room.players.values()].filter((p) => p.link);
        if (drivers.length < 2 || drivers.some((p) => p.id !== room.host && !p.ready))
          return error('至少两人参加，等待车友准备好。');
        const start = time + countdownMs;
        const rows = drivers.map((p, i) => {
          p.sample = { x: lanes[i]!, z: 45, time: start, credit: 10 };
          p.ready = false;
          return { id: p.id, name: p.name, x: lanes[i]!, cp: 0, ms: null, dnf: false };
        });
        room.race = { id: randomId(10), start, end: start + raceMs, rows, ended: false };
      } else return invalid();
      broadcast(room, time);
    }
    const link = { receive, send, drop, stop, last: born, joined: () => !!player };
    links.add(link);
    return link;
  }
  function tick() {
    const time = now();
    for (const link of links) if (time - link.last > (link.joined() ? 25000 : 6000)) link.stop();
    for (const room of rooms.values()) {
      expireSeats(room, time);
      if (room.players.size) broadcast(room, time);
    }
  }
  return { connect, tick };
}
