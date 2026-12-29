import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import { combineDrives } from '../scenarios/field-drive-results.ts';
import { test } from './fixtures.ts';
import { parseSeat, stages } from '../scenarios/field-results.ts';

test('offline field recorder exports six seats and rejects a mixed import', async ({ newPlayer }) => {
  const page = await newPlayer({
    locale: 'zh-CN',
    offline: true,
    viewport: { width: 375, height: 812 },
    hasTouch: true,
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.name));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('network');
  });
  const url = new URL('../../artifacts/field-check.html', import.meta.url).href;
  const records: { name: string; mimeType: string; buffer: Buffer }[] = [];
  const download = async (control: string) => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator(control).click()]);
    return {
      name: file.suggestedFilename(),
      mimeType: 'application/json',
      buffer: await readFile(await file.path()),
    };
  };
  await page.clock.install();
  for (let seat = 1; seat <= 6; seat++) {
    await page.goto(url);
    const version = await page.locator('#version').innerText();
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    if (seat === 1) {
      await page.locator('#probe').tap();
      assert.ok(await page.locator('#graphics').innerText());
    }
    await page.locator('#mark').tap();
    assert.ok(await page.locator('#error').innerText());
    await page.locator('#batch').fill('0627');
    await page.selectOption('#seat', String(seat));
    if (seat > 3) {
      await page.selectOption('#carrier', '2');
      await page.selectOption('#region', '2');
      await page.selectOption('#language', 'en');
    }
    await page.check('#independent');
    const steps = stages(seat, 1);
    for (const key of steps) {
      if (key === 'restore') await page.clock.fastForward(11500);
      await page.locator('#mark').tap();
      if (key === 'full') {
        await page.locator('#lang').tap();
        assert.equal(await page.locator('html').getAttribute('lang'), 'en');
        assert.ok(await page.locator('#seat').isDisabled());
      }
      if (key === 'cut' && seat === 1) await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    }
    await page.locator('#undo').tap();
    await page.locator('#mark').tap();
    assert.ok(await page.locator('#mark').isDisabled());
    await page.selectOption('#successor', '2');
    await page.selectOption('#ending', '1');
    await page.selectOption('#outcome', 'ok');
    const file = await download('#save');
    const record = parseSeat(JSON.parse(file.buffer.toString()), version);
    assert.equal(record.seat, seat);
    assert.equal(record.offline, seat === 1 ? 1 : 0);
    assert.equal(record.marks.length, steps.length);
    records.push(file);
  }
  await page.locator('summary').tap();
  await page.setInputFiles('#files', records);
  await page.locator('#combine').filter({ hasText: 'Six observations agree' }).waitFor();
  const merged = await download('#summary');
  assert.equal(JSON.parse(merged.buffer.toString()).rows.length, 6);
  await page.setInputFiles('#files', [...records.slice(1), records[1]!]);
  await page.locator('#combine').filter({ hasText: 'six distinct seats' }).waitFor();
  assert.ok(await page.locator('#summary').isHidden());
  assert.deepEqual(errors, []);
});

test('the separate field game records real draws, flags a solo session and rejects mixed drive exports', async ({
  newPlayer,
}) => {
  const page = await newPlayer({
    locale: 'en-US',
    offline: true,
    viewport: { width: 880, height: 540 },
    deviceScaleFactor: 0.4,
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.name));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('network');
  });
  await page.goto(new URL('../../artifacts/field/SunsetBay.html', import.meta.url).href);
  await page.locator('#hud').waitFor();
  await page.keyboard.press('l');
  await page.locator('#fieldTitle').click();
  await page.locator('#fieldArm').click();
  assert.match(await page.locator('#fieldStatus').innerText(), /four digits/);
  await page.locator('#fieldBatch').fill('0617');
  await page.locator('#fieldArm').click();
  await page.locator('#resume').click();
  await page.keyboard.down('w');
  await page.waitForFunction(() => !document.getElementById('fieldSave')!.hidden, undefined, {
    polling: 100,
    timeout: 30000,
  });
  await page.keyboard.up('w');
  await page.keyboard.press('l');
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#fieldSave').click()]);
  const row = JSON.parse(await readFile(await file.path(), 'utf8'));
  assert.equal(row.mode, 'fence');
  assert.equal(row.details.backend, 'software');
  assert.ok(row.details.submissions >= row.frames);
  assert.equal(row.details.quality, 0);
  assert.ok(row.frames > 0 && row.firstMs !== null && row.submitMs <= row.firstMs && row.dialMs !== null);
  assert.equal(row.full, false);
  assert.equal(row.independent, false);
  assert.equal(row.stable, false);
  await page.goto(new URL('../../artifacts/field/field-check.html', import.meta.url).href);
  await page.locator('summary').click();
  const files = Array.from({ length: 6 }, (_, i) => ({
    name: i + '.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...row, seat: i + 1 })),
  }));
  await page.setInputFiles('#drives', files);
  await page.locator('#driveResults').filter({ hasText: 'Shared or unconfirmed' }).waitFor();
  await page.locator('#lang').click();
  assert.match(await page.locator('#driveResults').innerText(), /未满房/);
  assert.match(await page.locator('#driveResults').innerText(), /软件 · 流畅/);
  assert.ok(await page.locator('#driveSave').isVisible());
  await page.setInputFiles('#drives', [...files.slice(1), files[1]!]);
  await page.locator('#driveResults').filter({ hasText: '六个不同席位' }).waitFor();
  assert.ok(await page.locator('#driveSave').isHidden());
  assert.deepEqual(errors, []);
});

test('@hardware six local players confirm moving draws in the same bilingual co-op chapter', async ({
  newPlayer,
}) => {
  const { roomServer } = await import(new URL('../../artifacts/field/RoomServer.mjs', import.meta.url).href);
  const { server, close } = roomServer();
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port;
    let errors = 0;
    const pages = await Promise.all(
      Array.from({ length: 6 }, async (_, i) => {
        const page = await newPlayer({
          locale: i % 2 ? 'en-US' : 'zh-CN',
          viewport: { width: 880, height: 540 },
          deviceScaleFactor: 1,
        });
        page.on('pageerror', () => errors++);
        page.on('crash', () => errors++);
        page.on('websocket', (socket) => socket.on('close', () => errors++));
        await page.goto(url);
        await page.locator('#hud').waitFor();
        await page.keyboard.press('l');
        await page.fill('#netName', 'Driver' + (i + 1));
        return page;
      }),
    );
    const host = pages[0]!;
    await host.click('#netCreate');
    const code = await host.locator('#netRoomCode').innerText();
    for (const guest of pages.slice(1)) {
      await guest.fill('#netCode', code);
      await guest.click('#netJoin');
      await guest.locator('#netRoomCode').waitFor();
    }
    await Promise.all(
      pages.map((page) =>
        page
          .locator('#netCount')
          .filter({ hasText: /6\s*\/\s*6/ })
          .waitFor(),
      ),
    );
    await Promise.all(pages.slice(1).map((page) => page.click('#netStart')));
    await host.click('#netTeam');
    await Promise.all(
      pages.map(async (page, i) => {
        await page.locator('#menu').waitFor({ state: 'hidden' });
        await page
          .locator('#name')
          .filter({ hasText: i % 2 ? 'For Tomorrow' : '寄给明天' })
          .waitFor();
        await page.keyboard.press('l');
        await page.click('#fieldTitle');
        await page.fill('#fieldBatch', '0318');
        await page.click('#fieldArm');
        assert.match(await page.locator('#fieldStatus').innerText(), i % 2 ? /Get in the car/ : /请先上车/);
        await page.click('#resume');
        // At the hotel we face the entrance. Walk back to the parked car.
        await page.keyboard.down('s');
        await page
          .locator('#foot')
          .filter({ hasText: /上车|Get in/ })
          .waitFor({ timeout: 15000 });
        await page.keyboard.up('s');
        await page.keyboard.press('f');
        await page.locator('#dial').waitFor({ timeout: 15000 });
        await page.keyboard.press('l');
        await page.selectOption('#fieldSeat', String(i + 1));
        await page.click('#fieldArm');
        assert.ok(await page.isDisabled('#fieldBatch'));
        await page.click('#resume');
      }),
    );
    await Promise.all(pages.map((page) => page.keyboard.down('w')));
    const files = await Promise.all(
      pages.map(async (page) => {
        await page.waitForFunction(() => !document.getElementById('fieldSave')!.hidden, undefined, {
          polling: 100,
          timeout: 30000,
        });
        await page.keyboard.up('w');
        await page.keyboard.press('l');
        const [file] = await Promise.all([page.waitForEvent('download'), page.click('#fieldSave')]);
        return {
          name: file.suggestedFilename(),
          mimeType: 'application/json',
          buffer: await readFile(await file.path()),
        };
      }),
    );
    const result = combineDrives(files.map((f) => JSON.parse(f.buffer.toString())));
    await writeFile('artifacts/field-hardware.json', JSON.stringify(result, null, 2));
    assert.equal(errors, 0);
    assert.ok(result.hardware && result.eligible && !result.declaredIndependent);
    for (const [i, r] of result.rows.entries()) {
      assert.equal(r.language, i % 2 ? 'en' : 'zh-CN');
      assert.equal(r.host, i === 0);
      assert.equal(r.chapter, 1);
      assert.ok(r.details && r.details.p95Ms !== null);
      assert.ok(r.details.gap && r.worstMs !== null);
      assert.ok(r.details.gap.betweenMs <= r.worstMs && r.details.gap.endMs < 8000);
    }
    const coordinator = await newPlayer({ locale: 'en-US', offline: true });
    await coordinator.goto(new URL('../../artifacts/field/field-check.html', import.meta.url).href);
    await coordinator.locator('summary').click();
    await coordinator.setInputFiles('#drives', files);
    await coordinator
      .locator('#driveResults')
      .filter({ hasText: 'Hardware confirmed on all six seats' })
      .waitFor();
    assert.match(await coordinator.locator('#driveResults').innerText(), /Shared or unconfirmed/);
    await coordinator.click('#lang');
    const summary = await coordinator.locator('#driveResults').innerText();
    assert.match(summary, /六席均检测到硬件加速/);
    assert.match(summary, /章节 1/);
    assert.match(summary, /#1 zh-CN 房主/);
    assert.match(summary, /#2 en/);
  } finally {
    await close();
  }
});

test('@hardware sustained load keeps the backing store and restores full photo framing', async ({
  newPlayer,
}) => {
  const page = await newPlayer({
    offline: true,
    viewport: { width: 1100, height: 650 },
    deviceScaleFactor: 1.25,
  });
  // Exercise four slow budget windows deterministically in this page only.
  // This is a functional test. Do not use its clock for timing results.
  await page.addInitScript(() => {
    let tick = 0;
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (draw) => request(() => draw((tick += 50)));
  });
  await page.goto(new URL('../../artifacts/field/SunsetBay.html', import.meta.url).href);
  await page.waitForFunction(
    () => !!document.querySelector<HTMLCanvasElement>('#world')!.style.transform,
    undefined,
    { polling: 100 },
  );
  const measure = () =>
    page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
      const gl = canvas.getContext('webgl2')!;
      const rect = canvas.getBoundingClientRect();
      return {
        buffer: [canvas.width, canvas.height],
        viewport: Array.from(gl.getParameter(gl.VIEWPORT) as Int32Array),
        fits:
          Math.abs(rect.left) < 0.01 &&
          Math.abs(rect.bottom - innerHeight) < 0.01 &&
          rect.right >= innerWidth &&
          rect.top <= 0,
        scaled: !!canvas.style.transform,
        error: gl.getError(),
      };
    });
  assert.deepEqual(await measure(), {
    buffer: [1375, 812],
    // Visible 946 × 559 plus one filtering pixel at the top and right.
    viewport: [0, 0, 947, 560],
    fits: true,
    scaled: true,
    error: 0,
  });
  await page.keyboard.press('h');
  await page.locator('#photo').waitFor();
  const photo = await measure();
  assert.deepEqual(photo.buffer, [1375, 812]);
  assert.ok(
    !photo.scaled && photo.fits && !photo.error && photo.viewport[2] === 1375 && photo.viewport[3]! >= 812,
  );
  await page.keyboard.press('h');
  await page.locator('#hud').waitFor();
  await page.setViewportSize({ width: 1000, height: 600 });
  await page.waitForFunction(() => document.querySelector<HTMLCanvasElement>('#world')!.width === 860);
  assert.deepEqual(await measure(), {
    buffer: [860, 516],
    viewport: [0, 0, 860, 516],
    fits: true,
    scaled: false,
    error: 0,
  });
});
