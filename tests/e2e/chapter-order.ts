import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from './fixtures.ts';
import type { Room } from '../../apps/game/network/packets.ts';
import type { Team } from '../../modules/room/team.ts';

// Advance on UI observations. Deliver the late read once, then keep
// ordinary polls flowing while the browser updates the HUD and lobby.
test('the HUD and lobby keep chapter five when roster and story replies cross', async ({
  newPlayer,
  browserName,
}) => {
  const chinese = browserName === 'webkit';
  const title = chinese ? '静默区' : 'Radio Silence';
  const page = await newPlayer({
    locale: chinese ? 'zh-CN' : 'en-US',
    viewport: { width: 880, height: 540 },
    deviceScaleFactor: 0.4,
  });
  const html = readFileSync(new URL('../../SunsetBay.html', import.meta.url), 'utf8').replace(
    '<head>',
    '<head><meta name="bay-live" content="1">',
  );
  const origin = 'https://story.invalid';
  const players = ['Ava', 'Finn', 'Leo', 'Mia', 'Jay', 'Jin'].map((name) => ({
    name,
    id: name,
    online: true,
    ready: false,
    state: null,
  }));
  const code = 'ABCDEF';
  const fourth: Team = {
    id: 'story',
    rev: 8,
    chapter: 3,
    gate: 0,
    start: null,
    changed: 900,
    driver: 'Finn',
    fail: 0,
    ending: null,
  };
  const driving: Team = { ...fourth, rev: 10, chapter: 4, start: 1100, changed: 1100 };
  const base: Room = {
    t: 'room',
    code,
    time: 1200,
    host: 'Finn',
    players,
    city: null,
    race: null,
    team: fourth,
  };
  let room = base;
  let joins = 0;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.name));
  await page.context().route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && url.protocol === 'blob:') return route.continue();
    if (url.href === origin + '/' && request.method() === 'GET')
      return route.fulfill({ contentType: 'text/html', body: html });
    if (url.href !== origin + '/api/room' || request.method() !== 'POST') {
      errors.push('unexpected destination');
      return route.abort();
    }
    const msg = request.postDataJSON();
    if (msg.presence) return route.fulfill({ json: { alive: true } });
    if (msg.t === 'leave') return route.fulfill({ json: { left: true } });
    if (msg.t === 'join') joins++;
    const joined = msg.t === 'join' ? { t: 'joined', id: 'Ava', code, token: 'fixture' } : undefined;
    const response = room;
    if (room.team === driving) room = { ...base, time: 1250 };
    return route.fulfill({ json: { room: response, joined } });
  });
  await page.goto(origin + '/#online', { waitUntil: 'domcontentloaded' });
  await page.locator('#netName').fill('Ava', { timeout: 120_000 });
  page.setDefaultTimeout(16_000);
  await page.locator('#netCode').fill(code);
  await page.locator('#netJoin').click();
  async function chapter(expected: string) {
    await page.locator('#menu').waitFor({ state: 'hidden' });
    await page.locator('#name').filter({ hasText: expected }).waitFor();
    await page.keyboard.press('l');
    await page.locator('.crewPanel p').filter({ hasText: expected }).waitFor();
  }
  await chapter(chinese ? '名单上的人' : 'A Name on the List');
  // This earlier request observed a later write. It cannot elect Mia.
  room = { ...base, time: 1150, host: 'Mia', team: driving };
  await chapter(title);
  const host = (name: string) =>
    page
      .locator('#netRoster .net-entry')
      .filter({ hasText: name })
      .filter({ hasText: chinese ? '房主' : 'Host' });
  assert.ok(await host('Finn').isVisible());
  assert.equal(joins, 1);
  // A newer roster does elect Mia, but contains the pre-start chapter.
  room = { ...base, time: 1300, host: 'Mia' };
  await host('Mia').waitFor();
  assert.ok((await page.locator('.crewPanel p').innerText()).includes(title));
  assert.equal(await page.locator('#netRoster .net-entry').count(), 6);
  assert.equal(joins, 1);
  assert.deepEqual(errors, []);
  await page.locator('#netLeave').click();
  await page.locator('#netCreate').waitFor();
});
