import { chromium } from '@playwright/test';
import { agree, expect, open, openWindow, place, state, test } from './helpers';

// Two virtual monitors side by side, the second one lower and smaller.
test('windows on two monitors share one world', async ({ baseURL }, info) => {
  const use = info.project.use as { channel?: string; launchOptions?: { args?: string[] } };
  const args = (use.launchOptions?.args ?? []).filter((a) => !a.startsWith('--screen-info'));
  const browser = await chromium.launch({ channel: use.channel, args: [...args, '--screen-info={1600x1000}{1600,100 1200x800}'] });
  const context = await browser.newContext({ viewport: null, baseURL });
  const a = await open(context);
  expect(await a.evaluate(() => (screen as any).isExtended)).toBe(true);
  await place(a, { x: 40, y: 40, w: 900, h: 700 });
  const b = await openWindow(a, { x: 1800, y: 200, w: 500, h: 400 });
  await expect.poll(async () => (await state(a)).aps.map((q) => q.x)).toEqual([40, 1800]);
  await agree([a, b]);
  const { targetInfo } = await (await context.newCDPSession(a)).send('Target.getTargetInfo');
  await (await browser.newBrowserCDPSession()).send('Browser.grantPermissions', { permissions: ['windowManagement'], browserContextId: targetInfo.browserContextId });
  await a.keyboard.press('h');
  await a.getByRole('button', { name: 'Use all my screens' }).click();
  await expect(a.getByText('Every screen is now part of the desktop.')).toBeVisible();
  expect(await a.evaluate(() => (window as any).knothole.screens.rects)).toEqual([
    { x: 0, y: 0, w: 1600, h: 1000 },
    { x: 1600, y: 100, w: 1200, h: 800 },
  ]);
  await expect(a.locator('.map .screen')).toHaveCount(2);
  // The message sits inside the open dialog, where it can be read and dismissed.
  await a.getByRole('button', { name: 'Dismiss' }).click();
  await expect(a.getByText('Every screen is now part of the desktop.')).toBeHidden();
  await browser.close();
});
