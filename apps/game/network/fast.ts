import type { FastPacket, State, Offer, Signal, Room } from './packets.ts';
import type { Point } from '../../../modules/simulation/sim.ts';
interface Link {
  id: string;
  pc: RTCPeerConnection;
  session: string;
  n: number;
  created: number;
  last: number;
  probes: Set<number>;
  meter: ReturnType<typeof probe>;
  lastSent: number;
  dc?: RTCDataChannel;
  ping?: number;
  binary?: boolean;
  position?: Point;
  answered?: boolean;
  busy?: boolean;
  sent?: State;
  city?: string;
  citySent?: number;
}
import { randomId, cleanState, record } from '../../../modules/protocol/protocol.ts';
import { cleanCity, vicinity } from '../../../modules/protocol/streampack.ts';
import { packMotion, unpackMotion } from '../../../modules/protocol/datagram.ts';
import { probe } from '../../../modules/protocol/motion.ts';

// Up to six opted-in peers. Each unordered data channel carries only its
// sender's movements. The city simulation has one owner. Race and mission
// authority always remain on the server.
export function fastLane(
  identity: { id: string },
  post: (packet: Signal) => Promise<void>,
  deliver: (p: FastPacket) => void,
) {
  let host: string | null,
    closed = false,
    own: State,
    city: string | null,
    serial = 0;
  const links = new Map<string, Link>(),
    requests = new Map<string, Offer>();
  const current = (l: Link) => !closed && links.get(l.id) === l;
  const live = (l: Link) => l.dc?.readyState === 'open' && performance.now() - l.last < 1000;
  function drop(l: Link) {
    links.delete(l.id);
    l.dc?.close();
    l.pc.close();
  }
  function send(l: Link, packet: object, max = 10000) {
    const dc = l.dc;
    if (dc?.readyState !== 'open' || dc.bufferedAmount > max) return false;
    try {
      if (packet instanceof ArrayBuffer) dc.send(packet);
      else dc.send(JSON.stringify(packet));
      return true;
    } catch {
      return false;
    }
  }
  function bind(l: Link, dc: RTCDataChannel) {
    if (!current(l) || dc.label !== 'bay5' || l.dc) {
      dc.close();
      return;
    }
    l.dc = dc;
    dc.binaryType = 'arraybuffer';
    dc.onopen = () => {
      l.ping = 0;
    };
    dc.onmessage = (e) => {
      if (!current(l)) return;
      let data: unknown;
      const binary = typeof e.data !== 'string';
      if (binary) data = unpackMotion(e.data);
      else {
        if (e.data.length > 7000) return;
        try {
          data = JSON.parse(e.data);
        } catch {
          return;
        }
      }
      if (!record(data)) return;
      const t = performance.now();
      if (data.t === 'ping' && Number.isFinite(data.at)) {
        if (data.binary === 1) l.binary = true;
        return send(l, { t: 'pong', at: data.at, binary: 1 });
      }
      if (data.t === 'pong' && typeof data.at === 'number' && l.probes.delete(data.at)) {
        if (data.binary === 1) l.binary = true;
        l.meter.add(t - data.at);
        return;
      }
      const ms = l.meter.values.ms;
      if (data.t === 'city') {
        if (l.id === host && typeof data.city === 'string' && cleanCity(data.city))
          deliver({ t: 'fast', id: l.id, city: data.city, ms });
        return;
      }
      if (typeof data.n !== 'number' || !Number.isSafeInteger(data.n) || data.n <= l.n) return;
      const p = cleanState(data.p);
      if (!p) return;
      l.n = data.n;
      l.last = t;
      l.position = p.inside === null ? p : p.car;
      deliver({ t: 'fast', id: l.id, p, ms });
    };
  }
  function add(id: string, session: string) {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] });
    const l: Link = {
      id,
      pc,
      session,
      n: -1,
      created: performance.now(),
      last: -Infinity,
      probes: new Set(),
      meter: probe(),
      lastSent: -Infinity,
    };
    links.set(id, l);
    pc.ondatachannel = (e) => bind(l, e.channel);
    return l;
  }
  async function publish(l: Link, desc: RTCSessionDescriptionInit) {
    await l.pc.setLocalDescription(desc);
    if (l.pc.iceGatheringState !== 'complete')
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 2100);
        l.pc.onicegatheringstatechange = () => {
          if (l.pc.iceGatheringState === 'complete') {
            clearTimeout(timer);
            resolve();
          }
        };
      });
    if (!current(l)) return;
    const { type, sdp } = l.pc.localDescription!;
    await post({ t: 'signal', to: l.id, offer: { type, sdp, session: l.session } });
  }
  async function negotiate(id: string, initiator: boolean, sig: Offer | undefined) {
    let link = links.get(id);
    if (initiator) {
      if (link && !live(link) && performance.now() - Math.max(link.last, link.created) > 18000) {
        drop(link);
        link = undefined;
      }
      if (!link) {
        link = add(id, randomId(12));
        bind(link, link.pc.createDataChannel('bay5', { ordered: false, maxRetransmits: 0 }));
        await publish(link, await link.pc.createOffer());
      } else if (sig?.type === 'answer' && sig.session === link.session && !link.answered) {
        await link.pc.setRemoteDescription({ type: 'answer', sdp: sig.sdp });
        link.answered = true;
      }
    } else if (sig?.type === 'offer' && sig.session !== link?.session) {
      if (link) drop(link);
      link = add(id, sig.session);
      await link.pc.setRemoteDescription({ type: 'offer', sdp: sig.sdp });
      await publish(link, await link.pc.createAnswer());
    }
  }
  function room(data: Room) {
    if (closed) return;
    if (host !== data.host) city = null;
    host = data.host;
    const self = data.players.findIndex((p) => p.id === identity.id);
    const allowed = data.players.filter((p) => p.online && p.direct && p.id !== identity.id);
    for (const l of links.values()) if (!allowed.some((p) => p.id === l.id)) drop(l);
    for (const p of allowed) {
      if (data.seeds?.[p.id]) requests.set(p.id, data.seeds[p.id]!);
      const link = links.get(p.id);
      if (link?.busy) continue;
      const job = negotiate(p.id, self < data.players.indexOf(p), requests.get(p.id));
      const l = links.get(p.id);
      if (l) l.busy = true;
      job
        .catch(() => {
          if (l && current(l) && l.pc.connectionState === 'failed') drop(l);
        })
        .finally(() => {
          if (l) l.busy = false;
        });
    }
  }
  function flush() {
    if (closed || !own) return;
    const t = performance.now(),
      n = ++serial;
    let datagram;
    for (const l of links.values()) {
      if (l.dc?.readyState !== 'open') continue;
      if (!l.ping || t - l.ping > 875) {
        for (const p of l.probes) if (t - p > 4500) l.probes.delete(p);
        if (send(l, { t: 'ping', at: t, binary: 1 })) {
          l.ping = t;
          l.probes.add(t);
        }
      }
      // Drop obsolete samples under backpressure; never queue old turns behind
      // a large city frame. One player packet is always independently usable.
      const { ms, jitter } = l.meter.values;
      const congested = ms > 330 || jitter > 105;
      const critical =
        own.cue !== l.sent?.cue ||
        own.foot !== l.sent?.foot ||
        own.inside !== l.sent?.inside ||
        own.braking !== l.sent?.braking;
      if ((critical || t - l.lastSent >= (congested ? 46 : 24)) && (own !== l.sent || t - l.lastSent > 300)) {
        // Encode at most once per tick. A peer advertises binary support via
        // the RTT handshake. Older clients continue to receive JSON.
        if (l.binary) datagram ??= packMotion(n, own);
        const packet = l.binary ? datagram : { n, p: own };
        if (packet && send(l, packet, critical ? 3600 : congested ? 680 : 1800)) {
          l.lastSent = t;
          l.sent = own;
        }
      }
      if (
        host === identity.id &&
        city &&
        l.city !== city &&
        l.dc.bufferedAmount < (congested ? 420 : 1250) &&
        (!congested || t - (l.citySent || 0) > 198)
      ) {
        const encoded = vicinity(city, l.position);
        if (send(l, { t: 'city', city: encoded }, 1250)) {
          l.city = city;
          l.citySent = t;
        }
      }
    }
  }
  const timer = setInterval(flush, 55);
  return {
    room,
    move(p: State, w: string | null | undefined) {
      own = p;
      if (w) city = w;
      flush();
    },
    get stats() {
      const good = [...links.values()].filter(live);
      return {
        count: good.length,
        ms: Math.max(0, ...good.map((l) => l.meter.values.ms)),
        jitter: Math.max(0, ...good.map((l) => l.meter.values.jitter)),
      };
    },
    close() {
      closed = true;
      clearInterval(timer);
      for (const l of links.values()) drop(l);
      requests.clear();
    },
  };
}
