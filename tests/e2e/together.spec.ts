import { agree, expect, hosts, open, openWindow, ready, state, test } from './helpers';

// Runs in every engine, so it assumes nothing about window positions.

test('windows find each other, share one world and take different prints', async ({ context }) => {
  const a = await open(context);
  const b = await openWindow(a);
  const c = await openWindow(a);
  const all = [a, b, c];
  for (const p of all) await expect.poll(async () => new Set((await state(p)).aps.map((x) => x.win)).size).toBe(3);
  expect(await hosts(all)).toBe(1);
  await agree(all);
  const prints = await Promise.all(all.map((p) => p.evaluate(() => (window as any).knothole.me.print)));
  expect(new Set(prints).size).toBe(3);
  await b.close();
  for (const p of [a, c]) await expect.poll(async () => (await state(p)).aps.length).toBe(2);
  await agree([a, c]);
});

test('changing world in one window changes it in all', async ({ context }) => {
  const a = await open(context);
  const b = await openWindow(a);
  await b.keyboard.press('3');
  for (const p of [a, b]) await expect.poll(async () => (await state(p)).exp).toBe('shoal');
  await agree([a, b], 6);
});

test('the world outlives the window that was running it', async ({ context }) => {
  const a = await open(context, 'exp=tumble');
  const b = await openWindow(a);
  await expect.poll(async () => (await state(b)).things.length).toBeGreaterThan(5);
  const host = (await state(a)).host ? a : b;
  const other = host === a ? b : a;
  const before = (await state(other)).things.map((e) => e.id);
  await host.close();
  await expect.poll(async () => (await state(other)).host).toBe(true);
  expect((await state(other)).things.map((e) => e.id)).toEqual(before);
});

test('reloading keeps the same window identity and the same world', async ({ context }) => {
  const a = await open(context, 'exp=tumble');
  const b = await openWindow(a);
  const was = await state(b);
  await b.reload();
  await ready(b);
  const is = await state(b);
  expect(is.id).toBe(was.id);
  expect(is.things.map((e) => e.id)).toEqual(was.things.map((e) => e.id));
  await expect.poll(async () => (await state(a)).aps.length).toBe(2);
});

test('works on the localStorage bus, without BroadcastChannel or Web Locks', async ({ context }) => {
  await context.addInitScript(() => {
    delete (window as any).BroadcastChannel;
    Object.defineProperty(navigator, 'locks', { value: undefined });
  });
  const a = await open(context);
  expect(await a.evaluate(() => (window as any).knothole.bus.transport.name)).toBe('localStorage');
  const b = await openWindow(a);
  for (const p of [a, b]) await expect.poll(async () => (await state(p)).aps.length).toBe(2);
  await expect.poll(() => hosts([a, b])).toBe(1);
  await agree([a, b], 8);
  await a.close();
  await expect.poll(async () => (await state(b)).host).toBe(true);
});
