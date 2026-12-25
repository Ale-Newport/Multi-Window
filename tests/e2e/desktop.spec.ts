import { act, agree, expect, hosts, open, openWindow, place, ready, state, test, patience } from './helpers';

// Needs a desktop with real window positions. Playwright's Chromium provides one.

const BALL = 1;

test('first visit: open a window, drag it, get it', async ({ context }) => {
  const a = await context.newPage();
  await a.goto('./?test');
  await ready(a);
  const b = await openWindow(a);
  await expect(a.getByText('Two windows, one world.')).toBeVisible();
  const from = await b.evaluate(() => [screenX, screenY] as const);
  for (let i = 1; i <= 15; i++) await b.evaluate(([x, y]) => moveTo(x, y), [from[0] - i * 12, from[1] + i * 4] as const);
  await expect(a.getByText('That is all there is to it.')).toBeVisible();
  await a.getByRole('button', { name: 'Show me' }).click();
  await expect(a.getByRole('dialog', { name: 'Choose what to play with' })).toBeVisible();
});

test('a moved or resized window is known everywhere within a few frames', async ({ context }) => {
  const a = await open(context);
  const b = await openWindow(a, { x: 900, y: 100, w: 420, h: 400 });
  const id = (await state(b)).id;
  await b.evaluate(() => (resizeTo(600, 500), moveTo(700, 300)));
  await expect
    .poll(async () => {
      const [mine, theirs] = [(await state(b)).view, (await state(a)).aps.find((x) => x.win === id)!];
      return [theirs.x - mine.x, theirs.y - mine.y, theirs.w - mine.w, theirs.h - mine.h, Math.round(mine.x)];
    })
    .toEqual([0, 0, 0, 0, 700]);
  expect((await state(a)).aps.find((x) => x.win === id)!.w).toBe(600);
});

test('a ball thrown out of one window lands in the next, as the same ball', async ({ context }) => {
  const a = await open(context, 'exp=tumble');
  await place(a, { x: 20, y: 60, w: 700, h: 620 });
  const b = await openWindow(a, { x: 730, y: 60, w: 600, h: 620 });
  await act(a, 'clear');
  await act(a, 'param:gravity', 0);
  await expect.poll(async () => (await state(a)).things.length).toBe(0);
  await a.locator('[data-tool=ball]').click();
  const y = await a.evaluate(() => innerHeight / 2);
  await a.mouse.move(300, y);
  await a.mouse.down();
  for (let i = 1; i <= 8; i++) await a.mouse.move(300 + i * 28, y);
  await a.mouse.up();
  const id = (await state(a)).things.find((e) => e.k === BALL)!.id;
  await expect
    .poll(async () => {
      const s = await state(b);
      const e = s.things.find((q) => q.id === id)!;
      return e.x > s.view.x && e.x < s.view.x + s.view.w && e.y > s.view.y && e.y < s.view.y + s.view.h;
    })
    .toBe(true);
  for (const p of [a, b]) expect((await state(p)).things.filter((e) => e.k === BALL)).toHaveLength(1);
  await agree([a, b]);
});

test('Loop pours balls through portals into another window', async ({ context }) => {
  const a = await open(context, 'exp=drift');
  await place(a, { x: 20, y: 40, w: 760, h: 760 });
  const b = await openWindow(a, { x: 950, y: 160, w: 560, h: 600 });
  await a.keyboard.press('6');
  await expect.poll(async () => (await state(b)).meta.caught, { timeout: 20_000 * patience }).toBeGreaterThan(2);
  const s = await state(b);
  const cup = s.things.find((e) => e.k === 17)!;
  const [mine] = [(await state(a)).view];
  expect(cup.x > mine.x + mine.w || cup.x < mine.x).toBe(true);
});

test('shaking a window throws its contents about and loses nothing', async ({ context }) => {
  const a = await open(context, 'exp=drift');
  await place(a, { x: 10, y: 20, w: 500, h: 480 });
  const b = await openWindow(a, { x: 800, y: 300, w: 480, h: 480 });
  await b.keyboard.press('2');
  await expect.poll(async () => (await state(a)).exp).toBe('tumble');
  await b.waitForTimeout(2500);
  const calm = await state(a);
  const top = Math.max(
    ...(await b.evaluate(
      () =>
        new Promise<number[]>((done) => {
          const speeds: number[] = [];
          let i = 0;
          const go = () => {
            moveTo(800 + Math.round(Math.sin(i / 3) * 160), 300 + Math.round(Math.cos(i / 4) * 90));
            speeds.push(...(window as any).knothole.world.list.map((e: any) => Math.hypot(e.vx, e.vy)));
            if (++i < 150) requestAnimationFrame(go);
            else done([Math.max(...speeds)]);
          };
          go();
        }),
    )),
  );
  expect(top).toBeGreaterThan(300);
  await b.waitForTimeout(2500);
  const after = await state(a);
  expect(after.things.map((e) => e.id).sort()).toEqual(calm.things.map((e) => e.id).sort());
  for (const e of after.things.filter((q) => q.k === 1 || q.k === 2)) expect(after.aps.some((r) => e.x > r.x - 5 && e.x < r.x + r.w + 5 && e.y > r.y - 5 && e.y < r.y + r.h + 5)).toBe(true);
});

test('closing a window sends its contents home', async ({ context }) => {
  const a = await open(context, 'exp=drift');
  await place(a, { x: 10, y: 20, w: 600, h: 600 });
  const b = await openWindow(a, { x: 900, y: 200, w: 480, h: 480 });
  await a.keyboard.press('2');
  await expect.poll(async () => (await state(a)).things.length).toBeGreaterThan(5);
  await a.waitForTimeout(800);
  const ids = (await state(a)).things.map((e) => e.id).sort();
  await b.close();
  await expect
    .poll(async () => {
      const s = await state(a);
      return s.things.filter((e) => (e.k === 1 || e.k === 2) && (e.x < s.view.x - 5 || e.x > s.view.x + s.view.w + 5)).length;
    })
    .toBe(0);
  expect((await state(a)).things.map((e) => e.id).sort()).toEqual(ids);
});

test('a crashed host is replaced at once and disappears', async ({ context, problems }) => {
  const a = await open(context, 'exp=tumble');
  const b = await open(context, 'w=1');
  await expect.poll(async () => (await state(b)).things.length).toBeGreaterThan(5);
  const ids = (await state(b)).things.map((e) => e.id);
  const cdp = await context.newCDPSession(a);
  void cdp.send('Page.crash').catch(() => {});
  await expect.poll(async () => (await state(b)).host).toBe(true);
  await expect.poll(async () => (await state(b)).aps.length).toBe(1);
  expect((await state(b)).things.map((e) => e.id)).toEqual(ids);
  problems.length = 0;
});

test('a hung host is overruled, and steps down when it wakes', async ({ context }) => {
  const a = await open(context, 'exp=tumble');
  const b = await open(context, 'w=1');
  expect((await state(a)).host).toBe(true);
  const hang = a.evaluate((ms) => {
    for (const end = performance.now() + ms; performance.now() < end; );
  }, 7000 * patience);
  await expect.poll(async () => (await state(b)).host, { timeout: 6500 * patience }).toBe(true);
  await hang;
  await expect.poll(() => hosts([a, b])).toBe(1);
  await b.waitForTimeout(3000);
  expect((await state(b)).host).toBe(true);
  expect((await state(a)).host).toBe(false);
  await agree([a, b], 6);
});

for (const [way, step] of [['back', -3_600_000], ['forwards', 3_600_000]] as const)
  test(`the world carries on when the system clock is set ${way} an hour`, async ({ context }) => {
    const a = await open(context, 'exp=shoal');
    await place(a, { x: 20, y: 20, w: 700, h: 600 });
    const b = await openWindow(a, { x: 800, y: 100, w: 500, h: 500 });
    await agree([a, b]);
    const term = (await state(a)).term;
    for (const p of [a, b])
      await p.evaluate((ms) => {
        const real = Date.now.bind(Date);
        Date.now = () => real() + ms;
      }, step);
    await a.waitForTimeout(4000); // longer than it takes to give up on a silent host
    await agree([a, b]);
    // Nobody had to take over, and the followers still hear from the host.
    expect((await state(a)).term).toBe(term);
    const heard = () => a.evaluate(() => (window as any).knothole.stats.snaps);
    const before = await heard();
    // One update per frame at most, so how long this takes depends on the machine. Stopped is stopped, though.
    await expect.poll(heard).toBeGreaterThan(before + 5);
  });

test('a cut link heals: one host, same things, nothing doubled', async ({ context }) => {
  const a = await open(context, 'exp=tumble');
  const b = await openWindow(a);
  const ids = (await state(a)).things.map((e) => e.id);
  const mute = (on: boolean) => Promise.all([a, b].map((p) => p.evaluate((m) => ((window as any).knothole.bus.muted = m), on)));
  await mute(true);
  await a.waitForTimeout(6000);
  await mute(false);
  await expect.poll(() => hosts([a, b]), { timeout: 12_000 * patience }).toBe(1);
  await a.waitForTimeout(3000);
  for (const p of [a, b]) {
    const s = await state(p);
    expect(s.things.map((e) => e.id).sort()).toEqual([...ids].sort());
    expect(s.aps).toHaveLength(2);
  }
  await agree([a, b], 6);
});

test('a window that goes to sleep stops being a hole and gives up hosting', async ({ context }) => {
  const a = await open(context, 'exp=tumble');
  const b = await openWindow(a);
  const sleep = (on: boolean) =>
    a.evaluate((h) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
      document.dispatchEvent(new Event('visibilitychange'));
    }, on);
  await sleep(true);
  await expect.poll(async () => (await state(b)).host).toBe(true);
  await expect.poll(async () => (await state(b)).aps.length).toBe(1);
  await expect(a).toHaveTitle('asleep');
  await sleep(false);
  for (const p of [a, b]) await expect.poll(async () => (await state(p)).aps.length).toBe(2);
  expect(await hosts([a, b])).toBe(1);
  await agree([a, b], 6);
});

test('all windows reloading at once end up in the same world', async ({ context }) => {
  const a = await open(context, 'exp=workbench');
  const all = [a, await openWindow(a), await openWindow(a), await openWindow(a)];
  await a.waitForTimeout(500);
  const kinds = (await state(a)).things.map((e) => e.k).sort();
  for (let round = 0; round < 3; round++) {
    await Promise.all(all.map((p) => p.reload()));
    await Promise.all(all.map(ready));
    await expect.poll(() => hosts(all)).toBe(1);
    for (const p of all) await expect.poll(async () => new Set((await state(p)).aps.map((x) => x.win)).size).toBe(4);
  }
  expect((await state(a)).things.map((e) => e.k).sort()).toEqual(kinds);
  await agree(all, 6);
});

test('eight windows open and close in a hurry', async ({ context }) => {
  const a = await open(context);
  const kids = await Promise.all(Array.from({ length: 7 }, () => open(context, 'w=1')));
  for (const p of [a, kids[3]!]) await expect.poll(async () => (await state(p)).aps.length, { timeout: 15_000 * patience }).toBe(8);
  await Promise.all(kids.slice(1).map((k) => k.close()));
  await expect.poll(async () => (await state(a)).aps.length, { timeout: 15_000 * patience }).toBe(2);
  await expect.poll(() => hosts([a, kids[0]!])).toBe(1);
  await agree([a, kids[0]!]);
});

test('a blocked pop-up leads somewhere useful', async ({ context }) => {
  const p = await open(context);
  await p.evaluate(() => (window.open = () => null));
  await p.getByRole('button', { name: 'Open a window' }).click();
  await expect(p.getByText('Your browser blocked the new window.')).toBeVisible();
  await p.getByRole('button', { name: 'Use paper windows' }).click();
  await expect(p.getByRole('group', { name: /Paper window/ })).toHaveCount(2);
});

test('the follower window chases its creature', async ({ context }) => {
  const p = await open(context, 'exp=shoal');
  await p.keyboard.press('h');
  const [f] = await Promise.all([context.waitForEvent('page'), p.getByRole('button', { name: 'Send one after a creature' }).click()]);
  await ready(f);
  const spots = new Set<string>();
  await expect
    .poll(async () => {
      spots.add(await f.evaluate(() => `${screenX},${screenY}`));
      return spots.size;
    }, { timeout: 10_000 * patience })
    .toBeGreaterThan(4);
  await f.getByRole('button', { name: 'Hold still' }).click();
  await f.waitForTimeout(300);
  const still = await f.evaluate(() => `${screenX},${screenY}`);
  await f.waitForTimeout(700);
  expect(await f.evaluate(() => `${screenX},${screenY}`)).toBe(still);
});

test('windows can be tidied and closed from the first one', async ({ context }) => {
  const a = await open(context);
  const kids = [await openWindow(a, { x: 50, y: 50, w: 420, h: 400 }), await openWindow(a, { x: 60, y: 60, w: 420, h: 400 })];
  await a.locator('#stage').focus();
  await a.keyboard.press('h');
  await a.getByRole('button', { name: 'Tidy them up' }).click();
  await expect
    .poll(async () => {
      const [p, q] = (await Promise.all(kids.map(state))).map((s) => s.view);
      return p!.x + p!.w <= q!.x || q!.x + q!.w <= p!.x;
    })
    .toBe(true);
  await a.getByRole('button', { name: 'Close them all' }).click();
  await expect.poll(() => kids.every((k) => k.isClosed())).toBe(true);
  await expect.poll(async () => (await state(a)).aps.length).toBe(1);
});

test('windows can be arranged by hand on the map', async ({ context }) => {
  const a = await open(context);
  const b = await openWindow(a);
  await a.locator('#stage').focus();
  await a.keyboard.press('h');
  await a.getByLabel('Arrange windows by hand').check();
  const other = a.locator('.map .win', { hasNotText: 'this one' });
  await expect(other).toBeVisible();
  const id = (await state(b)).id;
  const spot = async () => (await state(a)).aps.find((q) => q.win === id)!.x;
  const x0 = (await state(a)).view.w + 16; // lined up, not on top of each other
  await expect.poll(spot).toBe(x0);
  await other.focus();
  for (let i = 0; i < 5; i++) {
    await a.keyboard.press('ArrowRight');
    await a.waitForTimeout(160);
  }
  await expect.poll(spot).toBe(x0 + 120);
  // A window that joins later goes beside them, not on top of the one that opened it.
  await a.keyboard.press('Escape');
  const c = await openWindow(a);
  await expect.poll(async () => (await state(c)).view.x).toBe(x0 + 120 + (await state(b)).view.w + 16);
});

test('a window that hears from the others late still finds a free spot', async ({ context }) => {
  const a = await open(context);
  await a.locator('#stage').focus();
  await a.keyboard.press('h');
  await a.getByLabel('Arrange windows by hand').check();
  await a.keyboard.press('Escape');
  const w = (await state(a)).view.w;
  // The first window is too busy to answer until the new one has settled down alone.
  await a.evaluate(() => ((window as any).knothole.bus.muted = true));
  const b = await open(context, 'w=1');
  await b.waitForTimeout(1200);
  expect((await state(b)).view.x).toBe(0);
  await a.evaluate(() => ((window as any).knothole.bus.muted = false));
  await expect.poll(async () => (await state(b)).view.x).toBe(w + 16);
});

test('sound runs in exactly one window', async ({ context }) => {
  const a = await open(context, 'exp=chime');
  const b = await openWindow(a);
  await b.locator('#stage').click({ position: { x: 200, y: 200 } });
  const speakers = () => Promise.all([a, b].map((p) => p.evaluate(() => (window as any).knothole.audio.speaker as boolean)));
  await expect.poll(async () => (await speakers()).filter(Boolean).length).toBe(1);
  const loud = (await speakers())[0] ? a : b;
  await loud.close();
  await expect.poll(() => (loud === a ? b : a).evaluate(() => (window as any).knothole.audio.speaker)).toBe(true);
});
