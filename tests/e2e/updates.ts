import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from './fixtures.ts';

test('hosted settings reject a mixed release and translate a confirmed update without reloading', async ({
  newPlayer,
}) => {
  const page = await newPlayer({
    locale: 'en-US',
    viewport: { width: 800, height: 540 },
    deviceScaleFactor: 0.4,
  });
  const html = readFileSync(new URL('../../SunsetBay.html', import.meta.url), 'utf8').replace(
    '<head>',
    '<head><meta name="bay-live" content="1">',
  );
  const current = html.match(/data-version="([^"]+)"/)![1]!;
  const version = current.replace(/\d+$/, (part) => String(Number(part) + 1));
  const sha256 = 'ac'.repeat(32);
  const origin = 'https://updates.invalid';
  const errors: string[] = [];
  let loads = 0,
    checks = 0;
  page.on('pageerror', (e) => errors.push(e.name));
  await page.context().route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin && url.protocol === 'blob:') return route.continue();
    if (url.origin === origin && url.pathname === '/' && req.method() === 'GET') {
      loads++;
      return route.fulfill({ contentType: 'text/html', body: html });
    }
    if (url.origin === origin && !url.search && !req.headers().referer) {
      const headers = { 'cache-control': 'no-store', 'x-bay-version': version, 'x-bay-sha256': sha256 };
      if (url.pathname === '/version.json' && req.method() === 'GET') {
        checks++;
        if (checks === 3) return route.abort();
        if (checks === 4) {
          headers['x-bay-version'] = current;
          return route.fulfill({ headers, json: { version: current, sha256 } });
        }
        return route.fulfill({ headers, json: { version, sha256 } });
      }
      if (req.method() === 'HEAD' && ['/', '/index.html'].includes(url.pathname)) {
        if (checks === 1 && url.pathname === '/index.html') headers['x-bay-version'] = current;
        return route.fulfill({ headers, contentType: 'text/html' });
      }
    }
    errors.push('unexpected request');
    return route.abort();
  });
  await page.goto(origin + '/#online', { waitUntil: 'domcontentloaded' });
  await page.locator('#netName').waitFor({ timeout: 120_000 });
  const title = page.locator('#menu [data-version]');
  const displayed = async () => (await title.innerText()).match(/\d+\.\d+\.\d+/g);
  assert.deepEqual(await displayed(), [current]);
  assert.equal(checks, 0);
  page.setDefaultTimeout(16_000);
  await page.locator('#menu [data-open="settings"]').click();
  const status = page.locator('#updateStatus');
  const button = page.locator('#checkUpdate');
  await status.filter({ hasText: 'Could not verify' }).waitFor();
  await button.click();
  await status.filter({ hasText: 'Version ' + version + ' is available' }).waitFor();
  await page.locator('#language').selectOption('zh-CN');
  await status.filter({ hasText: '新版本 v' + version }).waitFor();
  assert.equal(await button.innerText(), '检查更新');
  assert.deepEqual(await displayed(), [current]);
  assert.equal(checks, 2);
  await button.click();
  await status.filter({ hasText: '请稍后重试' }).waitFor();
  await button.click();
  await status.filter({ hasText: '当前版本与服务器一致' }).waitFor();
  await page.locator('#language').selectOption('en');
  await status.filter({ hasText: 'Your version matches the server' }).waitFor();
  await page.locator('#menu [data-open="online"]').click();
  await page.locator('#netName').waitFor();
  assert.equal(checks, 4);
  assert.equal(loads, 1);
  assert.deepEqual(errors, []);
});
