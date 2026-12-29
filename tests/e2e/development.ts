import { createServer } from 'vite';
import { expect } from '@playwright/test';
import { test } from './fixtures.ts';
import { observeShaders } from '../fixtures/observe-shaders.ts';

test('Vite serves the game entry and both HUD languages on loopback', async ({ page }) => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.name));
  try {
    await server.listen();
    const url = server.resolvedUrls!.local[0]!;
    expect(new URL(url).hostname).toBe('127.0.0.1');
    await page.addInitScript(observeShaders);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#hud')).toBeVisible({ timeout: 120000 });
    await expect(page.locator('#hud #name')).toHaveText('For Tomorrow');
    await page.keyboard.press('l');
    await page.locator('#language').selectOption('zh-CN');
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page.locator('#netCreate')).toHaveText('创建房间');
    const { checked, logReads } = await page.evaluate(() => window.auditShaders());
    expect(checked).toBeGreaterThan(0);
    expect(logReads).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  } finally {
    await server.close();
  }
});
