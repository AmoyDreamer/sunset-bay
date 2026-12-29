interface Packet {
  t: string;
  id: string;
  code: string;
  text?: string;
  players?: { id: string; ready: boolean }[];
  team?: { driver: string; id: string; chapter: number; rev: number };
}
// This script travels with the LAN ZIP. Use Node's built-ins and loopback only.
import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const file = (name: string) => new URL('../../' + name, import.meta.url);

export async function checkLan(html: string, signal: AbortSignal) {
  const { roomServer } = await import(file('RoomServer.mjs').href);
  const { server, close } = roomServer();
  const clients: WebSocket[] = [];
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening', { signal });
    const address = '127.0.0.1:' + server.address().port;
    const page = await fetch('http://' + address + '/', { signal, redirect: 'error' });
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type') ?? '', /^text\/html/);
    assert.ok((await page.text()) === html, 'LAN server returned a different game');

    async function join(name: string, code = '') {
      const ws = new WebSocket('ws://' + address + '/ws');
      clients.push(ws);
      // Queue frames before joining. The server can send joined and room
      // together, with further snapshots arriving on every heartbeat.
      const messages = on(ws, 'message', { signal, close: ['close', 'error'] });
      async function until(matches: (packet: Packet) => unknown) {
        for (;;) {
          const { done, value } = await messages.next();
          assert.ok(!done, name + ' disconnected before the expected update');
          const packet: Packet = JSON.parse(value[0].data);
          if (packet.t === 'error') throw new Error(name + ' received ' + packet.text);
          if (matches(packet)) return packet;
        }
      }
      const send = (packet: object) => ws.send(JSON.stringify(packet));
      await once(ws, 'open', { signal });
      send({ t: 'join', code, name });
      const joined = await until((p) => p.t === 'joined');
      return { ...joined, send, until };
    }

    const host = await join('房主');
    assert.match(host.code, /^[A-Z2-9]{6}$/);
    const guest = await join('车友', host.code);
    assert.equal(guest.code, host.code);
    assert.notEqual(guest.id, host.id);
    guest.send({ t: 'ready', value: true });
    await host.until((p) => p.players?.some((m) => m.id === guest.id && m.ready));
    host.send({ t: 'team', op: 'start' });
    const { team } = await guest.until((p) => p.team?.chapter === 0);
    assert.ok(team);
    const p = {
      x: 0,
      z: 0,
      yaw: 0,
      speed: 0,
      foot: true,
      inside: 0,
      model: 0,
      paint: 1,
      car: { x: 4, z: 45, yaw: 0 },
    };
    guest.send({ t: 'team', op: 'scene', run: team.id, rev: team.rev, p });
    for (const client of [host, guest]) {
      const room = await client.until((m) => m.team?.chapter === 1);
      assert.ok(room.team);
      assert.equal(room.team.id, team.id);
      assert.equal(room.team.rev, team.rev + 1);
      assert.equal(room.team.driver, '车友');
    }
    console.log('✓ Packaged LAN server, HTTP game and two WebSocket story clients');
  } finally {
    for (const ws of clients) ws.close();
    server.closeAllConnections();
    await close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const html = await readFile(file('SunsetBay.html'), 'utf8');
  await checkLan(html, AbortSignal.timeout(8000));
}
