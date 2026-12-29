import assert from 'node:assert/strict';
import { once } from 'node:events';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { test, type Browser } from '@playwright/test';
import { rendererClass } from '../../apps/game/render/renderBudget.ts';
import { observeShaders } from '../fixtures/observe-shaders.ts';
import type { Room } from '../../apps/game/network/packets.ts';
import { installDriver } from '../fixtures/observe-session.ts';

test('sustained driving on the packaged loopback server', async ({ playwright }, info) => {
  const seats = Number(process.env.BAY_PLAYERS ?? 1);
  const minutes = Number(process.env.BAY_MINUTES ?? 1);
  assert.ok(seats === 1 || seats === 6, 'BAY_PLAYERS must be 1 or 6');
  assert.ok(Number.isInteger(minutes) && minutes >= 1 && minutes <= 120, 'BAY_MINUTES must be 1–120');
  test.setTimeout((minutes + 4) * 60000);
  const folder = 'artifacts/endurance';
  await mkdir(folder, { recursive: true });
  const file = folder + '/' + seats + '-player.jsonl';
  const { roomServer } = await import(new URL('../../RoomServer.mjs', import.meta.url).href);
  const { server, close } = roomServer();
  const browsers: Browser[] = [];
  let active = false,
    errors = 0;
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port;
    for (let i = 0; i < Math.min(seats, 3); i++) {
      browsers.push(
        await playwright.chromium.launch({
          ...info.project.use.launchOptions,
          ...(info.project.use.channel ? { channel: info.project.use.channel } : {}),
        }),
      );
    }
    const players = await Promise.all(
      Array.from({ length: seats }, async (_, seat) => {
        const page = await browsers[seat % browsers.length]!.newPage({
          locale: seat % 2 ? 'en-US' : 'zh-CN',
          viewport: seats === 1 ? { width: 1280, height: 720 } : { width: 880, height: 540 },
          deviceScaleFactor: seats === 1 ? 1 : 0.55,
          serviceWorkers: 'block',
        });
        page.on('pageerror', () => errors++);
        page.on('crash', () => errors++);
        page.setDefaultTimeout(60000);
        // Inspect rosters in memory only. Keep invites, player identifiers and payloads out of artifacts.
        let packets = 0,
          host: string | null = null,
          sockets = 0;
        page.on('websocket', (ws) => {
          sockets++;
          ws.on('close', () => {
            if (active) errors++;
          });
          ws.on('framereceived', ({ payload }) => {
            if (!active) return;
            const room = JSON.parse(payload.toString()) as Room;
            if (room.t !== 'room') return;
            host ??= room.host;
            if (
              !host ||
              host !== room.host ||
              room.players.length !== seats ||
              room.players.some((p) => !p.online)
            )
              errors++;
            packets++;
          });
        });
        await page.addInitScript(observeShaders);
        await page.addInitScript(installDriver, seat);
        await page.goto(url);
        await page.locator('#hud').waitFor();
        if (seats > 1) {
          await page.keyboard.press('l');
          await page.fill('#netName', 'Driver' + (seat + 1));
        }
        const cdp = await page.context().newCDPSession(page);
        async function sample(gc: boolean) {
          const stats = await page.evaluate(() => window.driveSession.sample());
          const rooms = packets;
          packets = 0;
          if (gc) await cdp.send('HeapProfiler.collectGarbage');
          const { usedSize, backingStorageSize } = await cdp.send('Runtime.getHeapUsage');
          const counters = await cdp.send('Memory.getDOMCounters');
          return { seat: seat + 1, ...stats, gc, usedSize, backingStorageSize, ...counters, rooms, sockets };
        }
        return { page, sample };
      }),
    );
    if (seats > 1) {
      const host = players[0]!.page;
      await host.click('#netCreate');
      const code = await host.locator('#netRoomCode').innerText();
      for (const { page } of players.slice(1)) {
        await page.fill('#netCode', code);
        await page.click('#netJoin');
        await page.locator('#netRoomCode').waitFor();
      }
      await Promise.all(
        players.map(async ({ page }) => {
          await page
            .locator('#netCount')
            .filter({ hasText: /6\s*\/\s*6/ })
            .waitFor();
          await page.click('#resume');
        }),
      );
    }
    const devices = await Promise.all(
      players.map(async ({ page }) => {
        await page.waitForFunction(() => window.driveSession?.ready());
        const name = await page.evaluate(() => window.driveSession.device());
        return rendererClass(name);
      }),
    );
    if (process.env.BAY_REQUIRE_HARDWARE === '1')
      assert.ok(
        devices.every((device) => device === 'hardware'),
        'Expected hardware on every seat',
      );
    await writeFile(
      file,
      JSON.stringify({ seats, minutes, devices, browser: browsers[0]!.version() }) + '\n',
    );
    await Promise.all(players.map(({ page }) => page.evaluate(() => window.driveSession.start())));
    active = true;
    const start = performance.now();
    for (let minute = 1; minute <= minutes; minute++) {
      await delay(Math.max(1, minute * 60000 - (performance.now() - start)));
      const samples = await Promise.all(players.map((p) => p.sample(minute % 5 === 0 || minute === minutes)));
      const elapsed = performance.now() - start;
      await appendFile(file, JSON.stringify({ minute, elapsed, samples, errors }) + '\n');
      console.log(
        'Minute',
        minute,
        'meters per seat',
        samples.map((s) => Math.round(s.meters)),
      );
      assert.equal(errors, 0, 'Browser or room error while driving');
      for (const s of samples) {
        assert.ok(
          s.meters > 0 && s.submissions > 0 && !s.hidden && !s.lost,
          'Inactive driver or lost context',
        );
        const gap = s.longestGap;
        assert.ok(gap && gap.ms <= s.maxGap && gap.end <= s.ms, 'Missing completed submission gap');
        if (gap.callbackMs !== null)
          assert.ok(
            gap.beforeCallbackMs !== null && Math.abs(gap.ms - gap.beforeCallbackMs - gap.callbackMs) < 0.001,
          );
        if (seats > 1) assert.ok(s.rooms > 0 && s.sockets === 1, 'Missing updates or reconnected seat');
      }
    }
    active = false;
    if (seats > 1) {
      for (const { page } of players.toReversed()) {
        await page.keyboard.press('l');
        await page.click('#netLeave');
        await page.locator('#netCreate').waitFor();
      }
    }
    const shaders = await Promise.all(players.map(({ page }) => page.evaluate(() => window.auditShaders())));
    assert.ok(shaders.every(({ checked, logReads }) => checked > 0 && logReads === 0));
    assert.equal(errors, 0);
    await appendFile(file, JSON.stringify({ complete: true, shaders }) + '\n');
  } finally {
    await Promise.all(browsers.map((browser) => browser.close()));
    await close();
  }
});
