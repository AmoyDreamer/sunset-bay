import { record, type Credit, type RaceRow, type PlayerState } from '../../modules/protocol/protocol.ts';
import type { Team } from '../../modules/room/team.ts';
import { favicon } from './favicon.ts';
declare const GAME_HTML: string;
declare const GAME_VERSION: string;
declare const GAME_SHA256: string;
export interface PlayerRow {
  code: string;
  pid: string;
  ticket: string;
  nickname: string;
  joined: number;
  touched: number;
  main_thread: number;
  state: string | null;
  ready: number;
  heat: string;
  start_ms: number;
  lane: number;
  progress: string | null;
  city: string | null;
  crew: string | null;
  direct: number;
  signals: string | null;
}
type Signal = { at: number; session: string; type: string; sdp: string };
type Changes = { meta: { changes: number } };
type Query = { results: PlayerRow[] };
type AsyncResult<T> = T | Promise<T>;
interface Statement {
  run(): AsyncResult<Changes>;
  all(): AsyncResult<Query>;
}
export interface RoomDatabase {
  prepare(sql: string): { bind(...data: unknown[]): Statement };
  batch(operations: Statement[]): AsyncResult<(Changes | Query)[]>;
}
function read(result: Changes | Query | undefined) {
  if (!result || !('results' in result)) throw new Error('Missing room snapshot');
  return result.results;
}
function changes(result: Changes | Query | undefined) {
  if (!result || !('meta' in result)) throw new Error('Missing command result');
  return result.meta.changes;
}
import { decideTeam, running } from '../../modules/room/team.ts';
import { cleanCity, vicinity } from '../../modules/protocol/streampack.ts';
import {
  goodName,
  isCode,
  randomId,
  lanes,
  capacity,
  cleanState,
  raceSample,
  raceMs,
} from '../../modules/protocol/protocol.ts';
const ttl = 24000;
const onlineMs = 7800;
// A page without the heartbeat worker cannot distinguish a frozen frame
// from a lost link. A 9 s UI stall can follow a 2.1 s transition with
// no opportunity to send. Leave 1.9 s for scheduling and network transit.
// Only the server chooses this bound. Observing a seat never renews it.
const mainThreadMs = 13000;
// joined is the election order. A seat returning after a handover goes
// behind the current members. Test the prior heartbeat and rotate in the
// same UPDATE so overlapping requests cannot move it twice.
const deadline = `touched + CASE WHEN main_thread=1 THEN ${mainThreadMs} ELSE ${onlineMs} END`;
const reentry = `joined=CASE WHEN ${deadline} <= ? THEN (SELECT max(joined)+1 FROM bay_players WHERE code=?) ELSE joined END`;
const err = (error: string, expired = false) => ({ error, expired });
const validTicket = (t: unknown): t is string => typeof t === 'string' && /^[A-HJ-NP-Z2-9]{28}$/.test(t);
function summary(rows: PlayerRow[], now: number, ticket: string, msg: Record<string, unknown> = {}) {
  const roster = rows.map((p) => ({
    id: p.pid,
    name: p.nickname,
    ready: !!p.ready,
    direct: !!p.direct,
    online: now - p.touched < (p.main_thread === 1 ? mainThreadMs : onlineMs),
    sampledAt: p.touched,
    state: JSON.parse(p.state || 'null') as PlayerState | null,
  }));
  const host = roster.find((p) => p.online)?.id || roster[0]?.id || null;
  const event = rows.find((p) => p.heat);
  let race = null;
  if (event) {
    const entries = rows
      .filter((p) => p.heat === event.heat)
      .map((p) => {
        const record: RaceRow = JSON.parse(p.progress!);
        return {
          id: p.pid,
          name: p.nickname,
          x: p.lane,
          cp: record.cp,
          ms: record.ms,
          dnf: record.dnf || (!record.ms && now >= event.start_ms + raceMs),
        };
      });
    race = {
      id: event.heat,
      start: event.start_ms,
      end: event.start_ms + raceMs,
      rows: entries,
      ended: entries.every((r) => r.ms != null || r.dnf),
    };
  }
  const team: Team | null = JSON.parse(rows.find((r) => r.crew)?.crew || 'null');
  const city = rows.find((r) => r.pid === host)?.city || null;
  const me = rows.find((r) => r.ticket === ticket);
  const seeds: Record<string, Signal> = {};
  if (me?.direct)
    for (const row of rows) {
      const signal: Signal | undefined =
        row.direct && row.signals ? JSON.parse(row.signals)[me.pid] : undefined;
      if (
        signal &&
        signal.at > now - 30000 &&
        !(typeof msg.seenSignals === 'number' && signal.at <= msg.seenSignals) &&
        (!record(msg.seenSignals) || msg.seenSignals[row.pid] !== signal.session)
      )
        seeds[row.pid] = signal;
    }
  const state = roster.find((p) => p.id === me?.pid)?.state;
  const fresh =
    city &&
    host &&
    host !== me?.pid &&
    msg.seenCity !== host + city.slice(0, 20) &&
    msg.seenCity !== host + city.slice(2, 18);
  return {
    t: 'room' as const,
    time: now,
    code: rows[0]?.code,
    host,
    players: roster,
    race,
    team,
    city: !fresh
      ? null
      : msg.area === true
        ? vicinity(city, state?.inside === null ? state : state?.car)
        : city,
    seeds,
  };
}
type Ticket = { t: 'joined'; code: string; id: string; token: string };
type Success = { error?: never; expired?: never } & (
  | { room: ReturnType<typeof summary>; joined?: Ticket | undefined }
  | ({ room?: never; joined?: never } & ({ left: true } | { alive: boolean } | { sent: boolean }))
);
export type Reply = (Success | (ReturnType<typeof err> & { room?: never; joined?: never })) & {
  alive?: boolean;
  left?: boolean;
  sent?: boolean;
};
export async function handle(db: RoomDatabase, msg: unknown, now = Date.now()): Promise<Reply> {
  if (
    !record(msg) ||
    typeof msg.t !== 'string' ||
    !['join', 'leave', 'sync', 'ready', 'start', 'forfeit', 'team', 'signal'].includes(msg.t)
  )
    return err('无效请求。');
  let { code, token } = msg;
  const mainThread = +(msg.mainThread === true);
  const sql = (q: string, ...args: unknown[]) => db.prepare(q).bind(...args);
  const list = () =>
    sql('SELECT * FROM bay_players WHERE code=? AND touched>? ORDER BY joined,pid', code, now - ttl);
  if (msg.t === 'join' && !token) {
    if (typeof msg.name !== 'string' || !goodName(msg.name)) return err('请检查昵称。');
    const create = code === '' || code == null;
    if (create) code = randomId(6);
    if (!isCode(code)) return err('邀请码无效。');
    const token = randomId(28);
    const id = randomId(12);
    // The capacity check and claim are one SQLite statement.
    const claim = sql(
      'INSERT INTO bay_players (code,pid,ticket,nickname,joined,touched,direct,main_thread,crew) SELECT ?,?,?,?,max(?,coalesce((SELECT max(joined)+1 FROM bay_players WHERE code=?),0)),?,?,?,(SELECT crew FROM bay_players WHERE code=? AND crew IS NOT NULL LIMIT 1) WHERE (SELECT COUNT(*) FROM bay_players WHERE code=?) BETWEEN ? AND ? AND (SELECT COUNT(*) FROM bay_players)<1200',
      code,
      id,
      token,
      msg.name.trim(),
      now,
      code,
      now,
      +(msg.direct === true),
      mainThread,
      code,
      code,
      create ? 0 : 1,
      create ? 0 : capacity - 1,
    );
    const [, added, all] = await db.batch([
      sql('DELETE FROM bay_players WHERE touched<=?', now - ttl),
      claim,
      list(),
    ]);
    if (!changes(added)) return err(create ? '创建失败，请稍后重试。' : '房间已满、已关闭或邀请码无效。');
    return { joined: { t: 'joined', id, token, code }, room: summary(read(all), now, token, msg) };
  }
  if (!isCode(code) || !validTicket(token)) return err('加入凭证无效。', true);
  if (msg.t === 'leave') {
    await sql('DELETE FROM bay_players WHERE code=? AND ticket=?', code, token).run();
    return { left: true };
  }
  if (msg.t === 'sync' && msg.presence === true) {
    // A stalled client has no new simulation sample. Do not replay a pose,
    // run race adjudication, return the city or revive a departed player.
    const result = await sql(
      `UPDATE bay_players SET ${reentry},main_thread=0,touched=? WHERE code=? AND ticket=? AND touched>? AND touched<=?`,
      now,
      code,
      now,
      code,
      token,
      now - ttl,
      now,
    ).run();
    return { alive: result.meta.changes === 1 };
  }
  if (msg.t === 'signal') {
    const s = msg.offer;
    if (
      typeof msg.to !== 'string' ||
      !/^[A-HJ-NP-Z2-9]{12}$/.test(msg.to) ||
      !record(s) ||
      typeof s.type !== 'string' ||
      typeof s.session !== 'string' ||
      !['answer', 'offer'].includes(s.type) ||
      !/^[A-HJ-NP-Z2-9]{12}$/.test(s.session) ||
      typeof s.sdp !== 'string' ||
      s.sdp.length > 6500 ||
      !s.sdp.startsWith('v=0') ||
      !s.sdp.includes('m=application ') ||
      /m=(audio|video) /.test(s.sdp)
    )
      return err('连接协商无效');
    const sig = JSON.stringify({ type: s.type, sdp: s.sdp, session: s.session, at: now });
    const result = await sql(
      "UPDATE bay_players SET signals=json_set(coalesce(signals,'{}'),?,json(?)) WHERE code=? AND ticket=? AND direct=1 AND touched>? AND EXISTS(SELECT 1 FROM bay_players WHERE code=? AND pid=? AND direct=1 AND touched>?) AND (length(coalesce(signals,''))<40000 OR json_extract(signals,?) IS NOT NULL)",
      '$.' + msg.to,
      sig,
      code,
      token,
      now - ttl,
      code,
      msg.to,
      now - ttl,
      '$.' + msg.to,
    ).run();
    return { sent: !!result.meta.changes };
  }
  const state = msg.p === undefined ? null : cleanState(msg.p);
  if (msg.p !== undefined && !state) return err('位置数据无效。');
  const city = cleanCity(msg.city);
  const packed = state ? JSON.stringify(state) : null;
  const expired = () => err('房间已过期，请重新加入。', true);
  let rows;
  if (msg.t === 'sync') {
    // Ordinary movement and a fresh roster travel to the database together.
    // An open race still requires validation against the previous sample.
    const step = sql(
      `UPDATE bay_players SET ${reentry},main_thread=?,state=coalesce(?,state),city=coalesce(?,city),touched=? WHERE code=? AND ticket=? AND touched>? AND touched<=? AND (?=0 OR coalesce(json_extract(state,'$.stamp'),0)<=?) AND (heat='' OR start_ms+?<=? OR json_extract(progress,'$.dnf')=1 OR json_extract(progress,'$.ms') IS NOT NULL)`,
      now,
      code,
      mainThread,
      packed,
      city,
      now,
      code,
      token,
      now - ttl,
      now,
      state?.stamp || 0,
      state?.stamp || 0,
      raceMs,
      now,
    );
    const ops = [step, list()];
    if (Math.random() < 0.018) ops.push(sql('DELETE FROM bay_players WHERE touched<=?', now - ttl));
    const [change, snapshot] = await db.batch(ops);
    rows = read(snapshot);
    if (changes(change)) return { room: summary(rows, now, token, msg) };
  } else rows = (await list().all()).results;
  const me = rows.find((r) => r.ticket === token);
  if (!me) return expired();
  const room = summary(rows, now, token, msg),
    active = room.race && !room.race.ended;
  if (
    msg.t === 'sync' &&
    (me.touched > now ||
      (state && state.stamp > 0 && state.stamp < (JSON.parse(me.state || 'null')?.stamp || 0)))
  )
    return { room };
  if (msg.t === 'team') {
    const actor = room.players.find((p) => p.id === me.pid);
    if (!actor?.online) return err('请等待位置重新同步。');
    if (state) actor.state = state;
    const next = decideTeam(room, actor, msg, now);
    if (next.error) return err(next.error);
    if (next.stale) return { room };
    const write = sql(
      'UPDATE bay_players SET crew=?,ready=0 WHERE code=? AND crew IS ? AND EXISTS(SELECT 1 FROM bay_players WHERE code=? AND ticket=? AND touched>? AND heat=? AND joined=?)',
      next.team ? JSON.stringify(next.team) : null,
      code,
      me.crew,
      code,
      token,
      now - ttl,
      me.heat,
      me.joined,
    );
    const [, updated] = await db.batch([write, list()]);
    if (!read(updated).some((r) => r.ticket === token)) return expired();
    return { room: summary(read(updated), now, token, msg) };
  }
  if (running(room.team) && ['ready', 'start'].includes(msg.t)) return err('请先结束合作主线。');
  if (msg.t === 'ready') {
    // A retried lobby command is never a race sample, even if the race
    // began while the client was waiting for its first acknowledgement.
    if (active) return { room };
    // A concurrent presence pulse may have advanced touched since list().
    // Also compare source stamps: a newer pose may already be in the DB.
    const ready = sql(
      `UPDATE bay_players SET ${reentry},main_thread=CASE WHEN touched<=? THEN ? ELSE main_thread END,ready=?,state=CASE WHEN touched<=? AND coalesce(json_extract(state,'$.stamp'),0)<=? THEN coalesce(?,state) ELSE state END,touched=max(touched,?) WHERE code=? AND ticket=? AND touched>? AND heat=? AND crew IS ?`,
      now,
      code,
      now,
      mainThread,
      +(msg.value === true),
      now,
      state?.stamp || 0,
      packed,
      now,
      code,
      token,
      now - ttl,
      me.heat,
      me.crew,
    );
    const [, updated] = await db.batch([ready, list()]);
    if (!read(updated).some((r) => r.ticket === token)) return expired();
    return { room: summary(read(updated), now, token, msg) };
  }
  if (msg.t === 'start') {
    if (room.host !== me.pid || active) return err('仅房主可在等待时发车。');
    if (rows.length < 2 || room.players.some((p) => !p.online || (!p.ready && p.id !== me.pid)))
      return err('请等待其他玩家准备。');
    const heat = randomId(14),
      begin = now + 4200;
    // The host can leave or move to the back of the roster between list() and
    // this transaction. Validate the same seat and election order on every lane.
    const claims = rows.map((r, i) =>
      sql(
        'UPDATE bay_players SET heat=?, start_ms=?, lane=?, ready=0, progress=? WHERE code=? AND pid=? AND heat=? AND crew IS ? AND EXISTS(SELECT 1 FROM bay_players WHERE code=? AND ticket=? AND joined=?)',
        heat,
        begin,
        lanes[i],
        JSON.stringify({
          cp: 0,
          dnf: false,
          ms: null,
          sample: { x: lanes[i], z: 45, time: begin, credit: 10 },
        }),
        code,
        r.pid,
        r.heat,
        r.crew,
        code,
        token,
        me.joined,
      ),
    );
    const batch = await db.batch([...claims, list()]);
    const updated = read(batch[batch.length - 1]);
    if (!updated.some((r) => r.ticket === token)) return expired();
    return { room: summary(updated, now, token, msg) };
  }
  let member = me,
    snapshot = room;
  // A race sample and a forfeit may arrive concurrently. Retry a losing
  // compare-and-swap only in this heat, from the newest race progress.
  for (let pass = 0; pass < 2; pass++) {
    const me = member,
      room = snapshot;
    const active = room.race && !room.race.ended;
    let prog = me.progress;
    if (active && room.race && me.heat === room.race.id) {
      const row = room.race.rows.find((r) => r.id === me.pid)!,
        record: { sample: Credit } = JSON.parse(me.progress!);
      const player = { id: me.pid, sample: record.sample };
      if (msg.t === 'forfeit' && row.ms == null) row.dnf = true;
      else if (state) raceSample(room, player, state, now);
      prog = JSON.stringify({ cp: row.cp, dnf: row.dnf, ms: row.ms, sample: player.sample });
    }
    // Never allow a delayed packet to undo the finish or an explicit forfeit.
    const entry = sql(
      `UPDATE bay_players SET ${reentry},main_thread=CASE WHEN touched<=? THEN ? ELSE main_thread END,state=coalesce(?,state),city=coalesce(?,city),touched=?,progress=? WHERE code=? AND ticket=? AND touched<=? AND heat=? AND progress IS ? AND crew IS ?`,
      now,
      code,
      now,
      mainThread,
      msg.t === 'forfeit' ? null : packed,
      msg.t === 'sync' ? city : null,
      Math.max(now, me.touched),
      prog,
      code,
      token,
      Math.max(now, me.touched),
      me.heat,
      me.progress,
      me.crew,
    );
    const [write, updated] = await db.batch([entry, list()]);
    const refreshed = read(updated).find((r) => r.ticket === token);
    if (!refreshed) return expired();
    member = refreshed;
    snapshot = summary(read(updated), now, token, msg);
    if (changes(write) || !active || me.heat !== member.heat || !['sync', 'forfeit'].includes(msg.t)) break;
    if (
      msg.t === 'sync' &&
      (now < member.touched ||
        (state && state.stamp > 0 && state.stamp <= (JSON.parse(member.state || 'null')?.stamp || 0)))
    )
      break;
  }
  const joined: Ticket | undefined = msg.t === 'join' ? { t: 'joined', code, id: me.pid, token } : undefined;
  return { room: snapshot, joined };
}
const common = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "base-uri 'none'; object-src 'none'; form-action 'none'",
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};
const standard = { ...common, 'cache-control': 'no-store', 'cdn-cache-control': 'no-store' };
const empty = (status: number) => new Response(null, { status, headers: standard });

function serve(url: URL, head: boolean) {
  switch (url.pathname) {
    case '/favicon.ico':
      return new Response(head ? null : favicon(), {
        headers: {
          ...common,
          'content-type': 'image/vnd.microsoft.icon',
          'cache-control': 'public, max-age=86400',
        },
      });
    case '/robots.txt':
      return new Response(
        head ? null : 'User-agent: *\nDisallow: /api/\nSitemap: ' + url.origin + '/sitemap.xml\n',
        {
          headers: { ...standard, 'content-type': 'text/plain; charset=utf-8' },
        },
      );
    case '/sitemap.xml': {
      const origin = url.origin.replaceAll('&', '&amp;').replaceAll("'", '&apos;').replaceAll('"', '&quot;');
      const xml =
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>' +
        origin +
        '/</loc></url></urlset>\n';
      return new Response(head ? null : xml, {
        headers: { ...standard, 'content-type': 'application/xml; charset=utf-8' },
      });
    }
    case '/':
    case '/index.html':
    case '/version.json': {
      const manifest = url.pathname === '/version.json';
      const release = { version: GAME_VERSION, sha256: GAME_SHA256 };
      return new Response(head ? null : manifest ? JSON.stringify(release) : GAME_HTML, {
        headers: {
          ...standard,
          'content-type': manifest ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8',
          'x-bay-version': release.version,
          'x-bay-sha256': release.sha256,
        },
      });
    }
    default:
      return empty(404);
  }
}

export default {
  async fetch(req: Request, env: { DB: RoomDatabase }) {
    const url = new URL(req.url);
    if (req.method === 'GET' || req.method === 'HEAD') return serve(url, req.method === 'HEAD');
    if (req.method !== 'POST' || url.pathname !== '/api/room') return empty(404);
    // Allow non-browser clients without Origin. Never trust a sibling site or opaque origin.
    const origin = req.headers.get('origin');
    const mediaType = req.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
    if (
      (origin !== null && origin !== url.origin) ||
      ['cross-site', 'same-site'].includes(req.headers.get('sec-fetch-site') ?? '') ||
      mediaType !== 'application/json'
    )
      return empty(403);
    const limit = ['4', '5'].includes(req.headers.get('X-Bay') ?? '') ? 10240 : 2200;
    if (Number(req.headers.get('Content-Length')) > limit) return empty(413);
    if (!req.body) return empty(400);
    let msg: unknown;
    try {
      const stream = req.body.getReader();
      const data = new Uint8Array(limit);
      let n = 0;
      while (true) {
        const part = await stream.read();
        if (part.done) break;
        if (n + part.value.byteLength > limit) {
          // Cancellation may fail when a client has already disconnected.
          await stream.cancel().catch(() => {});
          return empty(413);
        }
        data.set(part.value, n);
        n += part.value.byteLength;
      }
      msg = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(0, n)));
    } catch {
      return empty(400);
    }
    try {
      const reply = await handle(env.DB, msg);
      return Response.json(reply, { headers: standard });
    } catch {
      return Response.json({ error: '服务器暂时无法处理，请稍后重试。' }, { status: 503, headers: standard });
    }
  },
};
