import type { Room } from '../../apps/game/network/packets.ts';
interface Packet {
  t?: string;
  name?: string;
  alive?: boolean;
  error?: string;
  left?: boolean;
  value?: boolean;
  room?: Room;
}
// Two independent WebGL clients. Use the packaged LAN server, or intercept
// the same-origin HTTP requests locally and pass them to the packaged Worker.
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from './fixtures.ts';
import type { Page, Route, WebSocket } from '@playwright/test';
import { fresh } from '../../modules/simulation/sim.ts';
import { lanternSave, routes } from '../../modules/simulation/lantern.ts';

const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
test('bilingual lobby, authoritative readiness and shared story', async ({
  newPlayer,
  browserName,
}, info) => {
  const cloud = info.project.name !== 'lan';
  const fallback = info.project.name === 'fallback';
  const personal = (en: boolean) =>
    lanternSave({
      trail: routes[en ? 1 : 0],
      reply: en ? 'message' : 'porch',
    });
  const lan = cloud
    ? null
    : (await import(new URL('../../RoomServer.mjs', import.meta.url).href)).roomServer();
  const worker = cloud
    ? (await import(new URL('../../dist/server/index.js', import.meta.url).href)).default
    : null;
  const env = cloud ? { DB: (await import('../fixtures/room-db.ts')).database() } : null;
  const joins: string[] = [];
  const readyCommands: [string, boolean][] = [];
  const departures: string[] = [];
  const events = new EventEmitter();
  let renewals = 0,
    tracking = false,
    offline = false;
  let stall:
    { language: string; name: string; lastSeen: number; silence: number; released?: number } | undefined;
  let isolated = false;
  const rosters = new Map<string, Room>();

  const started = Date.now();
  const log = (event: string) => console.log('[' + (Date.now() - started) + 'ms] ' + event);
  let interrupt!: (reason: string) => void;
  const interrupted = new Promise((_, reject) => {
    interrupt = (reason) => reject(new Error(reason));
  });

  // Observe the packaged transports without printing invitations, session tokens,
  // city snapshots or response bodies. Only log transitions, not every heartbeat.
  function observe(language: string) {
    let previous: string;
    function sent(packet: Packet) {
      if (/"(?:lantern|reply)"\s*:/.test(JSON.stringify(packet)))
        interrupt('A personal notebook field left the client');
      if (packet.t === 'join') {
        joins.push(packet.name!);
        if (joins.length > 2) interrupt(language + ' rejoined the room');
      }
      if (packet.t === 'leave') log(language + ' sent leave');
      if (packet.t === 'ready') {
        readyCommands.push([language, packet.value!]);
        log(language + ' sent ready=' + (packet.value === true));
      }
    }
    function received(packet: Packet) {
      if (packet?.t === 'error' || packet?.error) interrupt(language + ' received a room error');
      if (stall?.language === language && packet?.alive === true) renewals++;
      const room = packet?.room ?? (packet.t === 'room' ? (packet as Room) : undefined);
      if (packet?.left === true) {
        log(language + ' leave acknowledged');
        departures.push(language);
        events.emit(language);
      }
      if (room?.t !== 'room') return;
      rosters.set(language, room);
      if (tracking) {
        if (stall) {
          const sample = room.players.find((p) => p.name === stall!.name)?.sampledAt;
          if (language !== stall.language) {
            stall.lastSeen = room.time;
            if (typeof sample === 'number') stall.silence = Math.max(stall.silence, room.time - sample);
          } else if (room.team && stall.released && sample && sample >= stall.released) {
            events.emit('resumed');
          }
        }
        if (room.players.length !== 2 || room.players.some((p) => !p.online)) offline = true;
      }
      const guest = room.players.find((player) => player.name === 'Riley');
      const state = [room.players.filter((p) => p.online).length, !!guest?.ready, !!room.team].join('/');
      if (state !== previous) log(language + ' online/guest-ready/co-op ' + state);
      previous = state;
    }
    return { sent, received };
  }

  async function serve(route: Route, observer: ReturnType<typeof observe>) {
    const request = route.request();
    if (new URL(request.url()).pathname === '/test-stall') {
      // Reproduce a slow chapter transition immediately followed by a UI stall.
      // Hold the same synchronous request so no page timer runs between them.
      if (fallback) await delay(2053);
      await delay(9000);
      return route.fulfill({ status: 200, body: 'resumed' });
    }
    const body = request.postData() ?? undefined;
    if (body) observer.sent(JSON.parse(body));
    const response = await worker.fetch(
      new Request(request.url(), {
        method: request.method(),
        headers: request.headers(),
        ...(body === undefined ? {} : { body }),
      }),
      env,
    );
    const data = Buffer.from(await response.arrayBuffer());
    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: data,
    });
    if (!body) return;
    if (!response.ok) return interrupt('Worker returned HTTP ' + response.status);
    try {
      observer.received(JSON.parse(data.toString()));
    } catch {
      interrupt('Invalid Worker room response');
    }
  }
  const connections: WebSocket[] = [];
  function checkSessions() {
    assert.deepEqual(joins, ['岚', 'Riley'], 'Expected one join per player');
    if (cloud) {
      assert.equal(connections.length, 0);
    } else {
      assert.equal(connections.length, 2, 'Unexpected WebSocket count');
      assert.ok(connections.every((ws) => !ws.isClosed()));
    }
  }
  async function player(language: string, name: string) {
    const en = language === 'en-US';
    // Two test aliases share one in-memory Worker. Keep each client on its
    // own origin, including non-default ports, even during presence renewals.
    const origin = lan
      ? 'http://127.0.0.1:' + lan.server.address().port
      : en
        ? 'https://guest.invalid:9443'
        : 'https://host.invalid:8443';
    const page = await newPlayer({
      locale: language,
      viewport: { width: 880, height: 540 },
      deviceScaleFactor: 0.4,
      serviceWorkers: 'block',
    });
    await page.addInitScript(
      (save) => {
        if (sessionStorage.getItem('seeded')) return;
        sessionStorage.setItem('seeded', 'yes');
        localStorage.setItem('sunset-bay-v1', JSON.stringify(save));
      },
      { ...fresh(), lantern: personal(en) },
    );
    if (fallback)
      await page.addInitScript(() => {
        Object.defineProperty(globalThis, 'Worker', { value: undefined });
      });
    page.setDefaultTimeout(150_000);
    const observer = observe(language);
    page.on('pageerror', (error) => interrupt(language + ' page error: ' + error.name));
    page.on('crash', () => interrupt(language + ' page crashed'));
    page.on('websocket', (socket) => {
      if (cloud || socket.url() !== origin.replace(/^http/, 'ws') + '/ws')
        return interrupt(language + ' opened an unexpected WebSocket');
      connections.push(socket);
      socket.on('framesent', ({ payload }) => observer.sent(JSON.parse(String(payload))));
      socket.on('framereceived', ({ payload }) => observer.received(JSON.parse(String(payload))));
      socket.on('socketerror', () => interrupt(language + ' WebSocket error'));
      socket.on('close', () => interrupt(language + ' WebSocket closed'));
    });
    await page.context().route('**/*', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin || (request.method() === 'POST' && url.href !== origin + '/api/room')) {
        interrupt(language + ' requested an unexpected origin or room endpoint');
        return route.abort();
      }
      // WebKit exposes the embedded presence worker's blob to routing.
      if (url.protocol === 'blob:' && request.method() === 'GET') return route.continue();
      if (isolated && !en && request.method() === 'POST') return route.abort('internetdisconnected');
      return cloud ? serve(route, observer) : route.continue();
    });
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    await page.locator('#hud').waitFor({ state: 'visible' });
    assert.equal(await page.title(), en ? 'Sunset Bay' : '落日湾');
    assert.equal(await page.locator('html').getAttribute('lang'), en ? 'en' : 'zh-CN');
    assert.equal(await page.locator('#name').innerText(), en ? 'For Tomorrow' : '寄给明天');
    assert.equal(await page.locator('#district').innerText(), en ? 'Coast Avenue' : '海岸大道');
    await page.keyboard.press('l');
    await page.locator('#netName').fill(name);
    const label = page.locator('#menu header [data-version]');
    assert.equal(await label.getAttribute('data-version'), version, 'Wrong client build');
    assert.equal((await label.innerText()).match(/\d+\.\d+\.\d+$/)?.[0], version, 'Wrong menu version');
    assert.equal(await page.locator('#netCreate').innerText(), en ? 'Create room' : '创建房间');
    assert.equal(await page.locator('#language').inputValue(), 'auto');
    assert.equal(await page.locator('#netMode').inputValue(), cloud ? 'cloud' : 'ws');
    const localLinks = await page
      .locator('.net-panel')
      .evaluate((panel) =>
        Array.from(panel.querySelectorAll('a')).every(
          (a) => !a.href || a.origin === globalThis.location.origin,
        ),
      );
    assert.ok(localLinks, 'Lobby links to another site');
    page.setDefaultTimeout(30_000);
    log(language + (cloud ? ' opened Worker lobby' : ' opened LAN lobby'));
    return page;
  }
  async function checkInvite(page: Page, code: string) {
    // Exercise the real copy button without writing to the system clipboard
    // or including the invitation in assertion failures.
    await page.evaluate(() => {
      let copied: string;
      Object.defineProperty(globalThis.navigator, 'clipboard', {
        value: {
          async writeText(text: string) {
            copied = text;
          },
          async readText() {
            return copied;
          },
        },
      });
    });
    await page.locator('#netCopy').click();
    const copied = await page.evaluate(() => globalThis.navigator.clipboard.readText());
    const expected = cloud ? new URL(page.url()).origin + '/#' + code : code;
    assert.ok(copied === expected, 'Wrong invitation for this deployment');
  }
  async function exercise() {
    if (lan) {
      lan.server.listen(0, '127.0.0.1');
      await once(lan.server, 'listening');
    }
    const host = await player('zh-CN', '岚');
    const guest = await player('en-US', 'Riley');
    await host.locator('#netCreate').click();
    const code = await host.locator('#netRoomCode').innerText();
    await guest.locator('#netCode').fill(code);
    await guest.locator('#netJoin').click();
    await host.locator('#netRoster').filter({ hasText: 'Riley' }).waitFor();
    await guest.locator('#netRoster').filter({ hasText: '岚' }).waitFor();
    assert.ok((await guest.locator('#netRoomCode').innerText()) === code, 'Room changed');
    checkSessions();
    log('Two languages joined the same room.');
    await Promise.all([checkInvite(host, code), checkInvite(guest, code)]);
    log(cloud ? 'Both invitations use the current origin.' : 'Both LAN invitations contain only the code.');
    const picker = guest.locator('#language');
    await picker.selectOption('zh-CN');
    assert.equal(await guest.locator('#netLeave').innerText(), '离开房间');
    assert.ok((await guest.locator('#netRoomCode').innerText()) === code, 'Room changed');
    await picker.selectOption('auto');
    assert.equal(await guest.locator('#netLeave').innerText(), 'Leave room');
    assert.equal(await host.locator('#netLeave').innerText(), '离开房间');
    assert.ok((await guest.locator('#netRoomCode').innerText()) === code, 'Room changed');
    checkSessions();
    log('Locale restored. Checking readiness.');
    const ready = guest.locator('#netStart');
    const team = host.locator('#netTeam');
    const partner = host.locator('#netRoster .net-entry').filter({ hasText: 'Riley' });
    await ready.filter({ hasText: /^Ready up$/ }).waitFor();
    assert.equal(await team.isDisabled(), true, 'Host must wait for the guest');
    if (lan) {
      // Exercise a real roster update between pointer down and up. The button
      // must survive even when the host gets out of the car during the press.
      const driver = guest.locator('#netRoster .net-entry').filter({ hasText: '岚' });
      await driver.filter({ hasText: 'Drive' }).waitFor();
      await ready.hover();
      const pressed = await ready.evaluateHandle((button) => button);
      await guest.mouse.down();
      try {
        for (const key of ['l', 'f', 'l']) await host.keyboard.press(key);
        await driver.filter({ hasText: 'On foot' }).waitFor({ timeout: 20_000 });
        assert.ok(
          await pressed.evaluate((button) => button.isConnected && button.matches(':active')),
          'Roster update interrupted the Ready press',
        );
        log('Host is on foot. Guest still holds Ready.');
      } finally {
        await guest.mouse.up();
        await pressed.dispose();
      }
    } else await ready.click();
    log('Guest released Ready. Waiting for server confirmation.');
    await ready.filter({ hasText: /^Unready$/ }).waitFor({ timeout: 15_000 });
    await partner.filter({ hasText: '已准备' }).waitFor({ timeout: 15_000 });
    checkSessions();
    assert.equal(await team.isEnabled(), true, 'Host must be able to start after ready');
    assert.deepEqual(readyCommands, [['en-US', true]], 'Expected a single guest ready command');
    log('Guest confirmed ready. Host can start the story.');
    tracking = true;
    await team.click();
    async function checkChapter(page: Page, title: string) {
      await page.locator('#menu').waitFor({ state: 'hidden' });
      await page.locator('#name').filter({ hasText: title }).waitFor();
      await page.keyboard.press('l');
      await page.locator('.crewPanel').filter({ hasText: title }).waitFor();
      assert.ok((await page.locator('#netRoomCode').innerText()) === code, 'Room changed');
    }
    // Reopen both menus promptly so one client's software renderer doesn't
    // keep drawing the city while we check the other client's chapter.
    await Promise.all([checkChapter(host, '寄给明天'), checkChapter(guest, 'For Tomorrow')]);
    checkSessions();
    log('Both players entered the same co-op chapter with localized titles and no reconnect.');
    if (cloud) {
      if (browserName === 'webkit') {
        // WebKit can defer even worker network I/O during a UI stall.
        // Exercise a complete host outage, including the presence channel.
        const before = rosters.get('en-US')!;
        const successor = before.players.find((player) => player.id !== before.host)!.id;
        assert.ok(before.team && before.host && successor);
        isolated = true;
        try {
          await host.evaluate(() => {
            const end = performance.now() + 9000;
            while (performance.now() < end) {
              // WebKit rejects the intercepted synchronous XHR used in Chromium.
            }
          });
        } finally {
          isolated = false;
        }
        const migrated = rosters.get('en-US')!;
        assert.ok(migrated.host === successor && migrated.players.length === 2);
        assert.equal(migrated.players.find((player) => player.id === before.host)?.online, false);
        const restored = (language: string) => {
          const room = rosters.get(language)!;
          return (
            room.time > migrated.time &&
            room.host === successor &&
            room.team?.id === before.team?.id &&
            room.team?.rev === before.team?.rev &&
            room.players.length === 2 &&
            before.players.every(({ id }) => room.players.some((player) => player.id === id && player.online))
          );
        };
        const deadline = Date.now() + 5000;
        while (!restored('zh-CN') || !restored('en-US')) {
          assert.ok(Date.now() < deadline, 'Both players must recover the original seats and chapter');
          await delay(50);
        }
        await host.locator('.crewPanel').filter({ hasText: '寄给明天' }).waitFor({ timeout: 5000 });
        log('Successor retained the room. Both seats resumed the original chapter.');
      } else {
        async function block(page: Page, language: string, name: string, title: string) {
          if (fallback) {
            assert.equal(await page.evaluate(() => typeof Worker), 'undefined');
            // Wait for a real post-transition update. A slow menu draw must not
            // add an unmeasured gap to the two consecutive holds.
            const readyAt = Date.now();
            const sample = () => rosters.get(language)?.players.find((p) => p.name === name)?.sampledAt ?? 0;
            while (sample() < readyAt || Date.now() - sample() > 250) {
              assert.ok(Date.now() - readyAt < 5000, 'No fresh sample before the stall');
              await delay(10);
            }
            log(language + ' sample age before stall ' + (Date.now() - sample()) + 'ms.');
          }
          const before = rosters.get(language)!;
          stall = { language, name, lastSeen: 0, silence: 0 };
          renewals = 0;
          log('Holding ' + language + ' main thread for ' + (fallback ? '2053ms + 9000ms.' : '9s.'));
          const start = Date.now();
          // Suspend the UI without burning CPU or pausing the peer and server.
          await page.evaluate(() => {
            const request = new globalThis.XMLHttpRequest();
            request.open('GET', '/test-stall', false);
            request.send();
            if (request.responseText !== 'resumed') throw new Error('Stall injection failed');
          });
          assert.ok(stall.lastSeen - start >= 7800, 'No peer observation past the offline threshold');
          if (fallback) {
            assert.equal(renewals, 0, 'Fallback must run without background traffic');
            assert.ok(stall.silence >= 10000, 'Peer must observe at least 10s of silence');
          } else assert.ok(renewals > 0 && renewals <= 5, 'Expected bounded guest presence renewals');
          // A queued pre-stall response is not proof that the client has resumed.
          stall.released = Date.now();
          await once(events, 'resumed', { signal: AbortSignal.timeout(5000) });
          const after = rosters.get(language)!;
          assert.ok(after.host === before.host, 'Host changed during the stall');
          assert.ok(before.team && after.team?.id === before.team.id && after.team.rev === before.team.rev);
          assert.ok(before.players.every(({ id }) => after.players.some((p) => p.id === id && p.online)));
          assert.equal(offline, false, 'Unexpected co-op presence transition');
          log(language + ' resumed. Longest silence ' + stall.silence + 'ms, renewals ' + renewals + '.');
          stall = undefined;
          await page.locator('.crewPanel').filter({ hasText: title }).waitFor({ timeout: 5000 });
        }
        await block(guest, 'en-US', 'Riley', 'For Tomorrow');
        if (fallback) await block(host, 'zh-CN', '岚', '寄给明天');
      }
      assert.equal(offline, browserName === 'webkit', 'Unexpected co-op presence transition');
      checkSessions();
      tracking = false;
      for (const { client, language } of [
        { client: guest, language: 'en-US' },
        { client: host, language: 'zh-CN' },
      ]) {
        log(language + ' leaving');
        await Promise.all([
          once(events, language, { signal: AbortSignal.timeout(5000) }),
          client.locator('#netLeave').click({ timeout: 5000 }),
          client.locator('#netCreate').waitFor({ timeout: 5000 }),
        ]);
        if (client === guest) await partner.waitFor({ state: 'detached', timeout: 5000 });
      }
      assert.deepEqual(departures, ['en-US', 'zh-CN']);
      assert.equal(
        env!.DB.prepare('SELECT COUNT(*) AS n FROM bay_players').bind().all<{ n: number }>().results[0]!.n,
        0,
      );
      checkSessions();
      log('Both exits confirmed. No reserved seats remain.');
      for (const client of [host, guest]) {
        await client.reload({ waitUntil: 'domcontentloaded' });
        await client.locator('#hud').waitFor();
        await client.keyboard.press('v');
        const journal = await client.evaluate(
          () => JSON.parse(localStorage.getItem('sunset-bay-v1')!).lantern,
        );
        assert.deepEqual(journal, personal(client === guest));
      }
      log('Different personal routes and replies survived co-op, exit and reload.');
    }
  }
  try {
    await Promise.race([exercise(), interrupted]);
  } finally {
    lan?.server.closeAllConnections();
    await lan?.close();
  }
});
