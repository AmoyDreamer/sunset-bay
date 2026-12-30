import {
  cloudReply,
  type Control,
  type Move,
  type Room,
  type Join,
  type State,
  type Receive,
  type Session,
} from './packets.ts';
declare global {
  var BAY_PRESENCE_WORKER: string | undefined;
}
type Drain = { started: number; until: number; counted: boolean };
type InFlight = { command: Control; sequence: number; controller: AbortController; confirmed: boolean };
import { record } from '../../../modules/protocol/protocol.ts';
import { probe } from '../../../modules/protocol/motion.ts';
import { running } from '../../../modules/room/team.ts';
import { fastLane } from './fast.ts';

// Only the page owns the simulation and the receive watchdog. Have a
// dedicated worker bridge UI stalls without sending any game state.
function protectPresence(session: Session) {
  const script = globalThis.BAY_PRESENCE_WORKER;
  if (!script || typeof Worker === 'undefined') return;
  let url,
    worker: Worker | null,
    lastTick = performance.now();
  function close() {
    worker?.terminate();
    worker = null;
  }
  try {
    url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
    worker = new Worker(url, { name: 'room-presence' });
    worker.onerror = (event) => {
      event.preventDefault();
      close();
    };
    worker.postMessage({ origin: location.origin, ...session });
  } catch {
    // Browsers that block blob workers still have the normal transport.
    close();
    return;
  } finally {
    if (url) URL.revokeObjectURL(url);
  }
  return {
    get active() {
      return !!worker;
    },
    tick() {
      const now = performance.now();
      if (worker && now - lastTick >= 600) {
        try {
          worker.postMessage(null);
          lastTick = now;
        } catch {
          close();
        }
      }
    },
    close,
  };
}

// Room tickets and direct-link negotiation belong only to this endpoint.
// Send the origin for the server's POST check, without a page path or query.
function postRoom(packet: object, options: Pick<RequestInit, 'signal' | 'keepalive'>) {
  return fetch('/api/room', {
    ...options,
    method: 'POST',
    mode: 'same-origin',
    redirect: 'error',
    credentials: 'omit',
    referrerPolicy: 'origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-Bay': '5' },
    body: JSON.stringify(packet),
  });
}

// Leaving is independent of the movement pipeline. A reconnecting client
// still owns its ticket even when its previous transport has already closed.
export function leaveCloud({ code, token }: Session) {
  return postRoom({ code, token, t: 'leave' }, { keepalive: true }).catch(() => {});
}

// A teammate may have won the objective. The referee will never accept
// another claim for that revision, regardless of who submitted it.
function superseded(team: Room['team'], command: Control) {
  return (
    command.t === 'team' &&
    command.op !== 'start' &&
    command.op !== 'stop' &&
    typeof command.run === 'string' &&
    command.run === team?.id &&
    typeof command.rev === 'number' &&
    Number.isSafeInteger(command.rev) &&
    Number.isSafeInteger(team.rev) &&
    team.rev > command.rev
  );
}

// A request's time is sampled before the Worker awaits storage. Only the
// revision within one run orders its objectives, including the ending.
function newerTeam(a: Room, b: Room) {
  const next = a.team,
    prior = b.team;
  return (
    a.code === b.code &&
    next &&
    prior &&
    typeof next.id === 'string' &&
    next.id.length > 0 &&
    next.id === prior.id &&
    Number.isSafeInteger(next.rev) &&
    Number.isSafeInteger(prior.rev) &&
    next.rev > prior.rev
  );
}

// Only infer success from the issuing player's own authoritative result.
function confirms(room: Room, id: string, command: Control) {
  const self = room.players.find((p) => p.id === id);
  if (!self?.online) return false;
  if (command.t === 'ready') {
    // Both launches consume Ready. A new snapshot showing us in the session
    // supersedes the lobby command, even if its acknowledgement never arrived.
    if (self.ready === command.value || running(room.team)) return true;
    return room.race?.ended === false && room.race.rows?.some((row) => row.id === id);
  }
  if (room.host !== id) return false;
  if (command.t === 'start') return room.race && !room.race.ended;
  return (
    command.t === 'team' && command.op === 'start' && running(room.team) && room.team?.kind === command.kind
  );
}

// Pipeline independent movement samples on long-distance connections. Lobby
// commands run in order, with sparse polls if a reply is overdue. Ignore
// replies overtaken by a fresher snapshot from the same room.
export function cloudRoom(join: Join, onMessage: Receive, lost: () => void) {
  const meter = probe();
  let lastWide = -Infinity;
  let fast: ReturnType<typeof fastLane>,
    city: string | null,
    tripMs = 0,
    lastCity = 0,
    rosterSize = 0,
    lastCityValue: string,
    seenCity: string,
    seenSignals: Record<string, string> = {};
  let session: Session | undefined,
    playerId: string,
    lastHeat: string | undefined,
    presence: ReturnType<typeof protectPresence>,
    state: State | undefined,
    closed = false,
    alarm: ReturnType<typeof setTimeout>,
    failures = 0,
    commandFailures = 0,
    activeCommand: InFlight | null;
  let roster: Room | undefined;
  let latest = -Infinity,
    serial = 0,
    latestSerial = 0,
    acknowledged = 0,
    lastAck = -Infinity,
    cadence = 700,
    lastSend = -Infinity,
    retryAt = 0,
    windowSize = 1;
  function healthyMesh() {
    const s = fast?.stats;
    return (
      s &&
      s.count >= rosterSize - 1 &&
      s.ms > 0 &&
      s.ms < Math.min(325, Math.max(100, tripMs * 0.84)) &&
      s.jitter < 100
    );
  }
  const flights = new Set<AbortController>(),
    queue: Control[] = [];
  const requestMs = 5300,
    initialPolls = 3,
    maxPolls = 5,
    commandPollMs = 2400,
    lateMs = 250,
    drainMs = 400;
  // Smoothed RTT grows behind a bottleneck too. Start conservatively and
  // let actual movement replies bound the window independently of commands.
  let pollLimit = initialPolls,
    lastPoll = 0,
    clearPolls = 0;
  function observePoll(sequence: number, trip: number | undefined) {
    // Discard stale rosters separately. A fast chapter reply can supersede
    // positions without proving that the movement queue has drained.
    if (sequence <= lastPoll) return;
    lastPoll = sequence;
    if (trip === undefined) {
      clearPolls = 0;
      return;
    }
    // Reserve half the deadline for a second round trip. Even on a fast
    // link, don't spend more than a quarter of the budget above baseline.
    const excess = trip - meter.values.floor;
    if (trip >= requestMs / 2 || excess >= requestMs / 4) {
      pollLimit = 1;
      clearPolls = 0;
      return;
    }
    // A solo host sends one poll at a time. Those replies cannot prove
    // that the link can carry a burst when the first guest arrives.
    if (rosterSize === 1) {
      pollLimit = Math.min(pollLimit, initialPolls);
      clearPolls = 0;
      return;
    }
    // Require two consecutive low-delay polls per additional slot.
    if (trip >= requestMs / 3 || excess >= requestMs / 8) clearPolls = 0;
    else if (pollLimit < maxPolls && ++clearPolls === 2) {
      pollLimit++;
      clearPolls = 0;
    }
  }
  let drain: Drain;
  function close() {
    if (closed) return;
    closed = true;
    presence?.close();
    fast?.close();
    clearTimeout(alarm);
    // Let only a pending first join drain until its original deadline.
    if (session || join.token) for (const f of flights) f.abort();
  }
  // On the first turn after a long UI stall, request a roster before
  // sending another buffered pose. Outstanding samples are already past
  // their deadlines, but may still be in the 400 ms drain window.
  // Sharing the send clock prevents a timer and a frame from both probing.
  function refreshAfterStall(now: number) {
    // Never block a queued Ready or compete with a command's own recovery poll.
    if (
      closed ||
      !session ||
      presence?.active ||
      queue.length ||
      activeCommand ||
      now - lastSend < 7000 ||
      now < retryAt
    )
      return false;
    lastSend = now;
    state = undefined;
    city = null;
    void dispatch();
    // The first reply after a stall can itself be lost. Keep the normal
    // cadence and let pump enforce the current in-flight limit.
    clearTimeout(alarm);
    alarm = setTimeout(pump, cadence);
    return true;
  }
  function pump() {
    clearTimeout(alarm);
    if (closed || (!session && flights.size)) return;
    if (refreshAfterStall(performance.now())) return;
    // A lost command reply must not suspend ordinary room updates through
    // multiple 5.3 s attempts. Allow at most one poll beside the command.
    if (activeCommand) {
      if (flights.size !== 1) return;
      const wait = lastSend + commandPollMs - performance.now();
      if (wait > 0) alarm = setTimeout(pump, Math.ceil(wait));
      else {
        lastSend = performance.now();
        dispatch();
      }
      return;
    }
    // A chapter claim has its own revision and position. No need to
    // drain several slow movement requests before submitting it.
    const capacity = Math.min(windowSize, pollLimit);
    if (queue[0]?.t !== 'team' && ((queue.length && flights.size) || flights.size >= capacity)) return;
    // A response can change the cadence, but cannot rewind the send clock
    // to before the most recent parallel poll.
    const wait = queue.length ? 0 : Math.max(lastSend + cadence, retryAt) - performance.now();
    if (wait > 0) {
      alarm = setTimeout(pump, Math.ceil(wait));
      return;
    }
    lastSend = performance.now();
    dispatch(queue.shift());
    if (session) alarm = setTimeout(pump, activeCommand ? commandPollMs : cadence);
  }
  async function dispatch(command?: Control) {
    const sequence = ++serial;
    const movement = !!session && !command && !activeCommand;
    const controller = new AbortController();
    if (command) activeCommand = { command, sequence, controller, confirmed: false };
    flights.add(controller);
    const begin = performance.now();
    // After a main-thread stall several overdue timers can run before the
    // corresponding fetch replies. Share one short, non-renewable window.
    let batch: Drain | undefined;
    let timeout = setTimeout(() => {
      const now = performance.now();
      if (!drain || now >= drain.until || begin + requestMs > drain.started) {
        if (now - begin <= requestMs + lateMs) return controller.abort();
        drain = { started: now, until: now + drainMs, counted: false };
      }
      // A full pipeline has no cadence timer. Between two stalls a move
      // can update the local pose without sending anything. Use the last
      // actual send and let the first overdue deadline wake the room.
      refreshAfterStall(now);
      batch = drain;
      timeout = setTimeout(() => {
        // A second pause can span the entire drain window. Never extend
        // it again. Wake once before the aborted batch enters backoff.
        refreshAfterStall(performance.now());
        controller.abort();
      }, batch.until - now);
    }, requestMs);
    try {
      const body: { city?: string; area?: boolean; [field: string]: unknown } = session
        ? {
            ...session,
            mainThread: presence?.active ? undefined : true,
            // A race can already be running even though Start is unanswered.
            // A fallback poll must never submit a pre-race pose to the referee.
            p: !command && activeCommand ? undefined : state,
            t: 'sync',
            seenCity,
            seenSignals,
            area: begin - lastWide < 3900,
            ...command,
          }
        : { ...join, mainThread: typeof Worker === 'undefined' ? true : undefined };
      if (
        session &&
        !command &&
        !activeCommand &&
        city &&
        city !== lastCityValue &&
        begin - lastCity > (healthyMesh() ? 960 : 222)
      ) {
        body.city = city;
        lastCityValue = city;
        lastCity = begin;
      }
      const res = await postRoom(body, { signal: controller.signal });
      if (!res.ok) throw new Error('offline');
      const raw: unknown = await res.json();
      if (closed) {
        // A new seat may already be allocated when Cancel is pressed.
        // A resume uses an existing ticket, released by the lobby itself.
        if (body.t === 'join' && !join.token && record(raw) && record(raw.joined)) {
          const { code, token } = raw.joined;
          if (typeof code === 'string' && typeof token === 'string') leaveCloud({ code, token });
        }
        return;
      }
      const answer = cloudReply(raw);
      const trip = performance.now() - begin;
      if (movement) observePoll(sequence, answer.room ? trip : undefined);
      if (command) commandFailures = 0;
      if (sequence > acknowledged) {
        acknowledged = sequence;
        lastAck = performance.now();
        failures = 0;
        retryAt = 0;
      }
      if (answer.error) {
        if (command && activeCommand?.confirmed && !answer.expired) return;
        onMessage({ t: 'error', text: answer.error, expired: !!answer.expired });
        if (answer.expired && !closed) {
          close();
          lost();
        }
        return;
      }
      if (answer.joined) {
        playerId = answer.joined.id;
        session = { code: answer.joined.code, token: answer.joined.token };
        presence = protectPresence(session);
        if (join.direct && typeof RTCPeerConnection !== 'undefined') {
          fast = fastLane(
            answer.joined,
            async (packet) => {
              await postRoom({ ...session, ...packet }, { signal: AbortSignal.timeout(6500) });
            },
            onMessage,
          );
        }
        onMessage(answer.joined);
      }
      if (answer.room) {
        let room = answer.room;
        const teamOnly = room.time < latest || (room.time === latest && sequence < latestSerial);
        if (teamOnly) {
          if (!roster || !newerTeam(room, roster)) return;
          room = { ...roster, team: room.team };
        } else {
          if (roster && newerTeam(roster, room)) room.team = roster.team;
          latest = room.time;
          latestSerial = sequence;
        }
        roster = room;
        // Room revisions order objectives even when requests cross in flight.
        // Lobby actions still require a poll sent after the command.
        const progress =
          (activeCommand || queue.length) &&
          room.team &&
          room.players.some((p) => p.id === playerId && p.online)
            ? room.team
            : null;
        for (let i = queue.length - 1; i >= 0; i--) if (superseded(progress, queue[i]!)) queue.splice(i, 1);
        if (
          activeCommand &&
          sequence !== activeCommand.sequence &&
          (superseded(progress, activeCommand.command) ||
            (!teamOnly &&
              sequence > activeCommand.sequence &&
              confirms(room, playerId, activeCommand.command)))
        ) {
          activeCommand.confirmed = true;
          activeCommand.controller.abort();
          commandFailures = 0;
        }
        if (teamOnly) return onMessage(room, 'team');
        rosterSize = room.players.length;
        // Keep a delayed roster authoritative, but don't report time spent
        // waiting for an overdue JS timer as network jitter. The initial
        // response still seeds the clock if no estimate is available.
        if (trip <= requestMs + lateMs || !Number.isFinite(meter.values.floor)) meter.add(trip);
        tripMs = meter.values.ms;
        fast?.room(room);
        if (room.city) {
          if (!body.area) lastWide = begin;
          seenCity = room.host + room.city.slice(2, 18);
        }
        for (const id of Object.keys(seenSignals))
          if (!room.players.some((p) => p.id === id)) delete seenSignals[id];
        for (const [id, seed] of Object.entries(room.seeds || {})) seenSignals[id] = seed.session;
        room.time += Math.min(550, (tripMs * 0.65 + meter.values.floor * 0.35) * 0.5);
        const alone = room.players.length === 1,
          racing = room.race && !room.race.ended;
        // A late launch response can arrive after the countdown. Do not
        // immediately replay the last lobby pose before the next game tick.
        if (racing && room.race!.id !== lastHeat) {
          lastHeat = room.race!.id;
          state = undefined;
        }
        const moving =
          racing ||
          room.players.some(
            (p) =>
              Math.abs(p.state?.speed ?? 0) > 0.2 ||
              (p.state?.pose?.action && p.state.pose.action !== 'idle'),
          );
        const direct = healthyMesh();
        const team = running(room.team);
        // Keep race adjudication independent from accelerated display. Back
        // off on queue growth instead of piling up already obsolete requests.
        const overloaded = tripMs > Math.max(730, meter.values.floor * 1.35);
        cadence = alone ? 830 : racing ? 125 : direct ? (team ? 260 : 660) : moving || team ? 136 : 276;
        if (overloaded && !alone) cadence += Math.min(250, Math.round(meter.values.jitter * 0.33));
        windowSize = alone
          ? 1
          : Math.min(overloaded ? initialPolls : maxPolls, Math.max(2, Math.ceil(tripMs / cadence) + 1));
        onMessage(room);
      }
    } catch {
      if (closed) return;
      if (movement) observePoll(sequence, controller.signal.aborted ? requestMs : undefined);
      // An acknowledged newer request has already proved the link recovered.
      if (command ? activeCommand?.confirmed : sequence < acknowledged) return;
      // Count simultaneous aborts from that stall once. HTTP errors and
      // normal request deadlines still count individually.
      if (command) commandFailures++;
      else if (!batch || !controller.signal.aborted) failures++;
      else if (!batch.counted) {
        batch.counted = true;
        failures++;
      }
      // Several pipelined samples can fail in a single radio fade. Allow
      // three slow round trips (up to twice the smoothed RTT each) for a
      // probe to succeed. Cap this below the server's offline threshold.
      // User commands have a separate, bounded retry budget.
      const quietMs = Math.min(4000, Math.max(1200, tripMs * 6));
      const silent = !activeCommand && failures >= 3 && performance.now() - lastAck >= quietMs;
      if (!session || commandFailures >= 3 || silent) {
        close();
        lost();
        return;
      }
      retryAt = performance.now() + 400;
      if (command) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        if (!activeCommand?.confirmed) queue.unshift(command);
      }
    } finally {
      clearTimeout(timeout);
      flights.delete(controller);
      if (command) activeCommand = null;
      pump();
    }
  }
  pump();
  return {
    get stats() {
      const rtc = fast?.stats;
      return { ...rtc, tripMs, jitter: rtc?.count ? rtc.jitter : meter.values.jitter };
    },
    send(msg: Control | Move) {
      if (closed) return;
      if (msg.t === 'move') {
        presence?.tick();
        const now = performance.now();
        refreshAfterStall(now);
        state = msg.p;
        if (msg.city) city = msg.city;
        if (msg.follower) city = null;
        fast?.move(state, city);
        return;
      }
      if (msg.t === 'team') {
        const same = (c: Control | undefined) =>
          c?.t === 'team' && c.run === msg.run && c.rev === msg.rev && c.op === msg.op;
        if (queue.length < 4 && !same(activeCommand?.command) && !queue.some(same)) queue.push(msg);
        pump();
        return;
      }
      if (session && !activeCommand && !queue.length) {
        queue.push(msg);
        pump();
      }
    },
    close,
  };
}
