import AxeBuilder from '@axe-core/playwright';
import { expect, open, ready, state, test } from './helpers';

test.describe('accessibility', () => {
  const check = async (page: import('@playwright/test').Page) => {
    // Colours fade between worlds, and halfway through they are nobody's design.
    await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)));
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => `${n.target} ${n.any[0]?.message ?? ''}`).join(' | ')}`)).toEqual([]);
  };
  test('landing', async ({ context }) => {
    const p = await context.newPage();
    await p.goto('./?test');
    await ready(p);
    await p.waitForTimeout(400);
    await check(p);
  });
  for (const id of ['drift', 'tumble', 'shoal', 'chime', 'workbench', 'loop', 'blink', 'overprint', 'longlight'])
    test(`playing ${id}`, async ({ context }) => {
      const p = await open(context, `exp=${id}`);
      await p.waitForTimeout(400);
      await check(p);
    });
  test('index, settings, forces and paper windows', async ({ context }) => {
    const p = await open(context, 'exp=tumble');
    await p.keyboard.press('i');
    await p.waitForTimeout(500);
    await check(p);
    await p.keyboard.press('Escape');
    await p.keyboard.press('h');
    await p.waitForTimeout(500);
    await check(p);
    await p.keyboard.press('Escape');
    await p.getByRole('button', { name: 'Forces' }).click();
    await p.locator('#stage').focus();
    await p.keyboard.press('p');
    await p.waitForTimeout(200);
    await check(p);
  });
});

test.describe('screens of every size', () => {
  for (const [w, h] of [[320, 568], [390, 844], [768, 1024], [844, 390], [1280, 720], [2560, 1300]] as const)
    test(`${w} × ${h}`, async ({ browser, baseURL }) => {
      const c = await browser.newContext({ viewport: { width: w, height: h }, baseURL });
      const p = await open(c, 'exp=workbench');
      for (const key of ['5', '7', '6', '1']) {
        await p.locator('#stage').focus();
        await p.keyboard.press(key);
        await p.waitForTimeout(250);
        const boxes = await p.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('.top button, .stat, .card button')]
            .filter((e) => e.checkVisibility())
            .map((e) => ({ name: e.getAttribute('aria-label') ?? e.textContent, tool: !!e.closest('.tools'), r: e.getBoundingClientRect().toJSON() })),
        );
        for (const b of boxes) {
          expect(b.r.left, `${b.name} left`).toBeGreaterThanOrEqual(0);
          expect(b.r.top, `${b.name} top`).toBeGreaterThanOrEqual(0);
          if (!b.tool) expect(b.r.right, `${b.name} right`).toBeLessThanOrEqual(w + 0.5);
          expect(b.r.bottom, `${b.name} bottom`).toBeLessThanOrEqual(h);
        }
        for (const [i, a] of boxes.entries())
          for (const b of boxes.slice(i + 1)) {
            if (a.tool || b.tool) continue;
            const over = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 1;
            expect(over, `${a.name} over ${b.name}`).toBe(false);
          }
      }
      await c.close();
    });
});

test('phones get paper windows and touch', async ({ browser, baseURL }) => {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, baseURL });
  const p = await c.newPage();
  await p.goto('./?test');
  await ready(p);
  await expect(p.getByRole('button', { name: 'Open a window' })).toHaveCount(0);
  await p.getByRole('button', { name: 'Cut two holes' }).tap();
  await expect(p.getByRole('group', { name: /Paper window/ })).toHaveCount(2);
  await expect.poll(async () => (await state(p)).aps.length).toBe(2);
  const s = await state(p);
  const r = s.aps[0]!;
  await p.getByRole('button', { name: /^Drift/ }).tap();
  await p.getByRole('button', { name: /^Tumble/ }).tap();
  await p.getByRole('radio', { name: 'Ball' }).tap();
  const n = (await state(p)).things.length;
  await p.touchscreen.tap(r.x - s.view.x + r.w / 2, r.y - s.view.y + r.h * 0.5);
  await expect.poll(async () => (await state(p)).things.length).toBe(n + 1);
  await c.close();
});

test('calm motion is respected', async ({ browser, baseURL }) => {
  const c = await browser.newContext({ reducedMotion: 'reduce', baseURL });
  const p = await open(c);
  expect(await p.evaluate(() => (window as any).knothole.reduced)).toBe(true);
  await c.close();
});
