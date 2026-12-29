import { notebookCamera, test } from './fixtures.ts';
import { expect } from '@playwright/test';
import type { SessionSave } from '../../apps/game/state.ts';

// Pin the stored fields independently of the defaults used by a new game.
const savedProfile: SessionSave = {
  cash: 1250,
  owned: [true, true, false],
  selected: 0,
  colors: [0, 6, 1],
  records: { 0: 39.32, 2: 91 },
  tapes: [0, 3, 11],
  quality: 1,
  audio: false,
  radio: 0,
  night: false,
  weather: 1,
  story: { chapter: 6, active: false, paid: 6, ending: 1, badges: [0, 1] },
  social: { met: [2, 6], duets: [2], delivered: [6] },
  teamPaid: 6,
  teamEnding: 1,
  opsBest: { relay: 83.5 },
  venueStamps: [3, 6, 8],
  lantern: { trail: [], reply: null, seen: ['wind'], accepted: null, assist: true },
};

const url = new URL('../../SunsetBay.html', import.meta.url).href;
test('a profile without a notebook keeps its progress across saves and reloads', async ({ newPlayer }) => {
  const page = await newPlayer({
    locale: 'en-US',
    viewport: { width: 850, height: 560 },
    deviceScaleFactor: 0.45,
    offline: true,
  });
  const profile = { ...savedProfile };
  delete profile.lantern;
  const readSave = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('sunset-bay-v1')!) as SessionSave);
  // Seed once in the running game's storage. No init script runs on reload.
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('#hud').waitFor();
  await page.evaluate((initial) => localStorage.setItem('sunset-bay-v1', JSON.stringify(initial)), profile);
  expect(await readSave()).toEqual(profile);
  const normalized = {
    ...profile,
    lantern: { trail: [], reply: null, seen: [], accepted: null, assist: true },
  };
  for (const audio of [true, false]) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#hud').waitFor();
    if (!audio) expect(await readSave()).toEqual({ ...normalized, audio: true });
    await page.keyboard.press('v');
    await expect(page.locator('#toast')).toHaveText(audio ? 'Sound on' : 'Muted');
    expect(await readSave()).toEqual({ ...normalized, audio });
  }
});

const cases = [false, true].flatMap((en) => {
  const choices = process.env.BAY_NOTES_MATRIX === '1' ? [false, true] : [en];
  return choices.flatMap((towers) => choices.map((message) => ({ en, towers, message })));
});
for (const { en, towers, message } of cases) {
  test(
    [
      'leave a light',
      en ? 'English touch' : 'Chinese keyboard',
      towers ? 'towers first' : 'airport first',
      message ? 'message' : 'porch',
    ].join(', '),
    async ({ newPlayer }) => {
      const page = await newPlayer({
        locale: en ? 'en-US' : 'zh-CN',
        reducedMotion: en ? 'reduce' : 'no-preference',
        hasTouch: en,
        viewport: en ? { width: 390, height: 780 } : { width: 960, height: 640 },
        deviceScaleFactor: 0.65,
        offline: true,
      });
      page.setDefaultTimeout(30000);
      const camera = await notebookCamera(page);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));

      const save = () =>
        page.evaluate(() => JSON.parse(localStorage.getItem('sunset-bay-v1')!) as SessionSave);
      const locator = (s: string) => page.locator(s);
      const click = (s: string) => (en ? locator(s).tap() : locator(s).click());
      const press = (k: string) => page.keyboard.press(k);
      const inspect = () => (en ? click('#interact') : press('f'));
      const action = (text: RegExp) =>
        locator('#context').filter({ hasText: text }).waitFor({ state: 'visible', timeout: 30000 });
      async function job(id: string) {
        if (en) await click('#objective');
        else await press('j');
        await click('#' + id);
        await locator('#menu').waitFor({ state: 'hidden' });
      }
      const pick = (id: string) => click('#case-' + id);
      const suffix = [en ? 'en' : 'zh', towers ? 'towers' : 'airport', message ? 'message' : 'porch'].join(
        '-',
      );
      const capture = async (name: string) => {
        await camera(suffix + '-' + name);
        expect(await locator('#talk').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        if (en) expect(await locator('#talk').innerText()).not.toMatch(/\p{Script=Han}/u);
      };
      async function enter(which: RegExp) {
        await action(/进门|Enter/);
        await inspect();
        await locator('#mini').waitFor({ state: 'hidden' });
        if (en) {
          // Hold the real touch control. A tap can begin and end between steps.
          const cdp = await page.context().newCDPSession(page);
          const pad = await locator('[data-key=KeyW]').boundingBox();
          if (!pad) throw new Error('Missing touch controls');
          await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 }],
          });
          try {
            await action(which);
          } finally {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await cdp.detach();
          }
        } else {
          await page.keyboard.down('w');
          try {
            await action(which);
          } finally {
            await page.keyboard.up('w');
          }
        }
        await inspect();
      }
      async function street(id: string) {
        await job('notes-go-' + id);
        await inspect();
        await action(/调查|Examine/);
        await inspect();
      }
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await locator('#hud').waitFor({ state: 'visible' });
      if (en) {
        await page.evaluate(
          (base) => localStorage.setItem('sunset-bay-v1', JSON.stringify(base)),
          savedProfile,
        );
        await page.reload({ waitUntil: 'domcontentloaded' });
        await locator('#hud').waitFor({ state: 'visible' });
        expect(await save()).toEqual(savedProfile);
      }
      if (!en) {
        await press('j');
        await click('#notes-assist');
        await click('.notebook summary');
        await expect(locator('.notebook details p')).toBeVisible();
        await click('#notes-assist');
        await click('#follow');
        await enter(/询问前台/);
        await expect(locator('#sentence')).toContainText('一转眼');
        for (let i = 0; i < 5; i++) await click('#answers .primary');
        expect((await save()).story.chapter).toBe(1);
        await action(/听留言/);
        await inspect();
        await pick('later');
        expect((await save()).story.active).toBe(true);
        await inspect();
        await pick('accept');
      } else {
        await job('notes-go-desk');
        await enter(/Listen/);
      }
      await pick('rain');
      await pick('compare');
      await pick('rain');
      await expect(locator('.caption')).toContainText(en ? 'Rain' : '雨声');
      await pick('hear');
      await expect(locator('.caption')).toContainText(en ? 'Hoist' : '吊索');
      await pick('long');
      await pick('even');
      await capture('desk');
      await pick('match');
      await pick('close');
      await street('port');
      await capture('port');
      await expect(locator('.negative svg')).toHaveCount(0);
      await expect(locator('.caption')).not.toContainText('07');
      // Both default cases exercise recovery. The extended matrix also
      // chooses the booth directly without ever opening the chart.
      if (towers === message) {
        await pick('booth04');
        await pick('booth09');
        await expect(locator('.caption')).not.toContainText('07');
        await pick('chart');
        await expect(locator('.negative svg')).toBeVisible();
        await pick('hint');
        await expect(locator('.caption')).toContainText(en ? 'slip for 07' : '07 号交接单');
        await click('#talkClose');
        expect((await save()).lantern?.trail).toEqual(['desk']);
        await action(/调查|Examine/);
        await inspect();
        await expect(locator('.negative svg')).toHaveCount(0);
      }
      await pick('booth07');
      await pick(towers ? 'towers' : 'airport');
      expect((await save()).lantern?.trail).toEqual(['desk', 'port']);
      async function flight() {
        await street('airport');
        expect(await locator('[id^=case-tag]').count()).toBe(towers ? 2 : 4);
        await pick('tag1');
        await pick('tag3');
        await pick('close');
      }
      async function river() {
        await street('towers');
        await pick('read');
        await pick('frame');
        if (towers) await pick('frame');
        if (en) {
          await pick('align');
        } else {
          for (let i = 0; i < 5; i++) await press('ArrowRight');
          for (let i = 0; i < 4; i++) await press('ArrowUp');
        }
        await capture('river');
        await pick('read');
        await pick('close');
      }
      if (towers) {
        await river();
        await flight();
      } else {
        await flight();
        await river();
      }
      await job('notes-go-gallery');
      await enter(/调查|Examine/);
      await pick('overlap');
      await pick('swap');
      for (let i = 0; i < 3; i++) await pick('later');
      await pick('overlap');
      await pick('close');
      await job('notes-go-answer');
      await enter(/调查|Examine/);
      await pick('wen');
      await pick('crew');
      await pick('porch');
      await pick('back');
      expect((await save()).lantern?.reply).toBeNull();
      await pick(message ? 'message' : 'porch');
      const preview = await locator('#sentence').innerText();
      await expect(locator('.caption')).toContainText(en ? 'Preview' : '预览');
      await expect(locator('.negative svg text')).toHaveCount(2);
      expect((await save()).lantern?.reply).toBeNull();
      await pick('confirm');
      const receipt = await locator('#sentence').innerText();
      expect(receipt).not.toBe(preview);
      await expect(locator('.caption')).toContainText(message ? '03' : en ? 'short' : '两短一长');
      await capture('reply');
      await pick('close');
      await action(message ? /回访.*03|Revisit.*03/ : /回访.*两短一长|Revisit.*Porch/);
      const result = await save();
      expect(result.lantern?.reply).toBe(message ? 'message' : 'porch');
      expect(result.cash).toBe(en ? 1250 : 1650);
      expect(result.story.chapter).toBe(en ? 6 : 1);
      console.log('Saved notebook', result.lantern);

      await page.reload({ waitUntil: 'domcontentloaded' });
      await locator('#hud').waitFor({ state: 'visible' });
      console.log('Reloaded notebook', (await save()).lantern);
      expect((await save()).lantern).toEqual(result.lantern);
      await job('notes-go-answer');
      await enter(/回访|Revisit/);
      console.log('Reopened hotel reply', en);
      await expect(locator('#sentence')).toContainText(
        message ? (en ? 'Tonight' : '今晚') : en ? 'short' : '两短一长',
      );
      expect(await locator('#sentence').innerText()).not.toBe(receipt);
      await capture('revisit');
      await pick('again');
      await expect(locator('#sentence')).toHaveText(receipt);
      await pick('close');
      expect((await save()).lantern).toEqual(result.lantern);
      if (!en) {
        await press('j');
        await click('#menu [data-open="settings"]');
        await locator('#language').selectOption('en');
        await click('#resume');
        await action(/Revisit/);
        await inspect();
        await expect(locator('#talk')).not.toContainText(/\p{Script=Han}/u);
        await expect(locator('.caption')).toContainText(message ? '03' : 'short');
        await pick('close');
        expect((await save()).lantern).toEqual(result.lantern);
      }
      const reloaded = await save();
      expect(reloaded.cash).toBe(result.cash);
      if (en) {
        expect(reloaded).toEqual({ ...savedProfile, lantern: result.lantern });
        expect(reloaded.lantern?.seen).toEqual(['wind']);
      }
      expect(errors).toEqual([]);
    },
  );
}
