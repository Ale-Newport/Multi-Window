import { expect, ready, state, test } from './helpers';

test('the front door explains itself and one click opens the first world', async ({ page }) => {
  await page.goto('./?test');
  await expect(page.getByRole('heading', { name: 'Knothole' })).toBeVisible();
  await expect(page.getByText('Every window is a hole in the wall.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open a window' })).toBeVisible();
  await ready(page);
  await expect.poll(async () => (await state(page)).aps.filter((a) => a.kind === 'pane').length).toBe(2); // the two Os
  await page.getByRole('button', { name: 'Just look through this one' }).click();
  await expect(page.getByRole('button', { name: /^Drift/ })).toBeVisible();
  await expect.poll(async () => (await state(page)).aps.map((a) => a.kind)).toEqual(['window']);
  expect((await state(page)).things.length).toBeGreaterThan(3);
});

test('loads only from its own origin, from any sub-path', async ({ page, baseURL }) => {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  const failed: string[] = [];
  page.on('response', (r) => r.status() >= 400 && failed.push(r.url()));
  await page.goto('./?test');
  await ready(page);
  await page.evaluate(() => document.fonts.ready);
  expect(failed).toEqual([]);
  expect(urls.length).toBeGreaterThan(3);
  for (const u of urls) expect(u.startsWith(baseURL!) || u.startsWith('data:'), u).toBe(true);
  expect(await page.evaluate(() => document.fonts.check('20px "Bagel Fat One"'))).toBe(true);
});

test('draws something', async ({ page }) => {
  for (const flat of ['', '&flat']) {
    await page.goto(`./?test&exp=drift${flat}`);
    await ready(page);
    // Some machines have no WebGL2 at all (Firefox on CI). Where there is, a broken shader must not hide behind the fallback.
    const gl = await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'));
    expect(await page.evaluate(() => (window as any).knothole.backendKind)).toBe(gl && !flat ? 'webgl2' : 'canvas2d');
    await page.waitForTimeout(500);
    const shot = await page.locator('#stage').screenshot();
    // Flat colour compresses to almost nothing; a planetary system does not.
    expect(shot.byteLength).toBeGreaterThan(20_000);
  }
});

test('survives damaged storage', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('knothole:settings', '{"volume":"loud"');
    localStorage.setItem('knothole:last', '"nowhere"');
    localStorage.setItem('knothole:world:drift', '{"v":1,"at":1,"meta":7,"rows":[[1,2],"x"]}');
    sessionStorage.setItem('knothole:id', '{{{');
  });
  await page.goto('./?test&exp=drift');
  await ready(page);
  expect((await state(page)).things.length).toBeGreaterThan(3);
});

test('runs without storage at all', async ({ page }) => {
  await page.addInitScript(() => {
    for (const k of ['localStorage', 'sessionStorage']) Object.defineProperty(window, k, { get: () => { throw new DOMException('blocked', 'SecurityError'); } });
  });
  await page.goto('./?test&exp=tumble');
  await ready(page);
  expect((await state(page)).things.length).toBeGreaterThan(5);
});
