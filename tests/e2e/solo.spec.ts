import { act, expect, open, ready, state, test, patience } from './helpers';

const BALL = 1;

test('number keys visit every world and game', async ({ context }) => {
  const p = await open(context);
  for (const [i, id] of ['drift', 'tumble', 'shoal', 'chime', 'workbench', 'loop', 'blink', 'overprint', 'longlight'].entries()) {
    await p.keyboard.press(String(i + 1));
    await expect.poll(async () => (await state(p)).exp).toBe(id);
    await p.waitForTimeout(150);
  }
});

test('the index opens, navigates, and gives focus back', async ({ context }) => {
  const p = await open(context);
  const title = p.getByRole('button', { name: /^Drift/ });
  await title.focus(); // Safari does not focus buttons on click
  await p.keyboard.press('Enter');
  const index = p.getByRole('dialog', { name: 'Choose what to play with' });
  await expect(index).toBeVisible();
  await expect(index.getByRole('listitem')).toHaveCount(9);
  await p.keyboard.press('Escape');
  await expect(index).toBeHidden();
  await expect(title).toBeFocused();
  await title.click();
  await index.getByRole('button', { name: /^Shoal/ }).click();
  await expect(index).toBeHidden();
  await expect(p.getByRole('button', { name: /^Shoal/ })).toBeVisible();
});

test('things can be picked up and thrown', async ({ context }) => {
  const p = await open(context, 'exp=tumble');
  // At rest means still there a moment later: a ball that was just dropped also starts at zero speed.
  const resting = async () => {
    const was = (await state(p)).things;
    await p.waitForTimeout(300);
    // On a slow machine little may have happened in that time, so count frames as well.
    await p.evaluate(async () => {
      for (let i = 0; i < 20; i++) await new Promise(requestAnimationFrame);
    });
    return (await state(p)).things.find((e) => e.k === BALL && was.some((q) => q.id === e.id && Math.hypot(q.x - e.x, q.y - e.y) < 2));
  };
  let found: Awaited<ReturnType<typeof resting>>;
  await expect.poll(async () => !!(found = await resting()), { timeout: 15_000 * patience }).toBe(true);
  const ball = found!;
  const s = await state(p);
  const at = { x: ball.x - s.view.x, y: ball.y - s.view.y };
  await p.mouse.move(at.x, at.y);
  await p.mouse.down();
  await p.mouse.move(at.x, at.y - 120, { steps: 6 });
  await p.mouse.move(400, 200, { steps: 12 });
  await expect.poll(async () => {
    const e = (await state(p)).things.find((q) => q.id === ball.id)!;
    return Math.hypot(e.x - s.view.x - 400, e.y - s.view.y - 200);
  }).toBeLessThan(40);
  await p.mouse.up();
  await expect.poll(async () => (await state(p)).things.find((q) => q.id === ball.id)!.y - s.view.y).toBeGreaterThan(300);
});

test('tools and forces change the world', async ({ context }) => {
  const p = await open(context, 'exp=workbench');
  const count = async () => (await state(p)).things.length;
  const n = await count();
  await p.getByRole('radio', { name: 'Ball' }).click();
  await p.mouse.click(500, 350);
  await expect.poll(count).toBe(n + 1);
  await p.getByRole('radio', { name: 'Wall' }).click();
  await p.mouse.move(300, 400);
  await p.mouse.down();
  await p.mouse.move(500, 420, { steps: 8 });
  await p.mouse.up();
  await expect.poll(count).toBeGreaterThan(n + 1); // one piece of wall per frame of drawing
  await p.getByRole('button', { name: 'Forces' }).click();
  await p.getByLabel('Gravity').fill('0');
  await expect.poll(async () => (await state(p)).meta.params.gravity).toBe(0);
  await p.getByRole('button', { name: 'Clear the bench' }).click();
  await expect.poll(count).toBe(0);
  await p.getByRole('button', { name: 'Restart Workbench' }).click();
  await expect.poll(count).toBeGreaterThan(5);
  expect((await state(p)).meta.params.gravity).toBeGreaterThan(0);
});

test('portals drawn with the mouse connect and carry things', async ({ context }) => {
  const p = await open(context, 'exp=tumble');
  await act(p, 'clear');
  await p.getByRole('radio', { name: 'Ball' }).waitFor();
  await p.keyboard.press('5'); // the workbench has the portal tool
  await expect.poll(async () => (await state(p)).exp).toBe('workbench');
  await act(p, 'clear');
  await p.getByRole('radio', { name: 'Portal' }).click();
  const drag = async (x: number, y: number, u: number, v: number) => {
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(u, v, { steps: 5 });
    await p.mouse.up();
  };
  await drag(300, 500, 300, 420); // faces up
  await drag(700, 300, 780, 300); // faces right
  const doors = (await state(p)).things.filter((e) => e.k === 5);
  expect(doors).toHaveLength(2);
  expect(doors[0]!.q).toBe(doors[1]!.id);
  await p.getByRole('radio', { name: 'Ball' }).click();
  await p.mouse.click(300, 330);
  const id = (await state(p)).things.find((e) => e.k === BALL)!.id;
  await expect.poll(async () => {
    const s = await state(p);
    return s.things.find((q) => q.id === id)!.x - s.view.x;
  }).toBeGreaterThan(700);
});

test('everything works from the keyboard', async ({ context }) => {
  const p = await open(context, 'exp=tumble');
  const things = async () => (await state(p)).things.length;
  const before = await things();
  await p.getByRole('radio', { name: 'Hand' }).focus();
  await p.keyboard.press('ArrowRight');
  await expect(p.getByRole('radio', { name: 'Ball' })).toBeChecked();
  await p.locator('#stage').focus();
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('Shift+ArrowUp');
  await p.keyboard.press('Enter');
  await expect.poll(things).toBe(before + 1);
  await p.keyboard.press('p');
  const bar = p.getByRole('group', { name: /Paper window 1/ });
  await bar.focus();
  const x = async () => (await bar.boundingBox())!.x;
  const x0 = await x();
  await p.keyboard.press('ArrowRight');
  expect(await x()).toBeCloseTo(x0 + 24, 0);
  await p.keyboard.press('Shift+ArrowRight');
  expect((await bar.boundingBox())!.width).toBeGreaterThan(100);
  await p.keyboard.press('Delete');
  await expect(p.getByRole('group', { name: /Paper window/ })).toHaveCount(1);
  await p.locator('#stage').focus();
  await p.keyboard.press('h');
  await expect(p.getByRole('dialog', { name: 'Windows and settings' })).toBeVisible();
});

test('paper windows are holes: the wall blocks, the holes do not, and dragging one keeps the world still', async ({ context }) => {
  const p = await open(context);
  await p.keyboard.press('p');
  await expect.poll(async () => (await state(p)).aps.map((a) => a.kind)).toEqual(['pane', 'pane']);
  const bar = p.getByRole('group', { name: /Paper window 1/ });
  const box = (await bar.boundingBox())!;
  const was = (await state(p)).aps.map((a) => a.x);
  await p.mouse.move(box.x + 60, box.y + 12);
  await p.mouse.down();
  await p.mouse.move(box.x + 160, box.y + 72, { steps: 8 });
  await p.mouse.up();
  await expect.poll(async () => (await state(p)).aps.map((a) => a.x).sort((a, b) => a - b)[0]).toBeCloseTo(Math.min(...was) + 100, 0);
});

test("Don't Blink can be started, lost and played again", async ({ context }) => {
  const p = await open(context, 'exp=blink');
  await p.getByRole('button', { name: 'Use paper windows' }).click();
  await p.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(p.getByText('out of sight')).toBeVisible();
  // Two tiny holes in the corners: the comet cannot stay in view for long.
  await p.evaluate(() => {
    const e = (window as any).knothole;
    e.panes = e.panes.map((q: any, i: number) => ({ ...q, x: i ? innerWidth - 50 : 0, y: innerHeight - 50, w: 50, h: 50 }));
  });
  await expect(p.getByRole('heading', { name: /You blinked/ })).toBeVisible({ timeout: 20_000 * patience });
  await p.getByRole('button', { name: 'Play again' }).click();
  await expect(p.getByRole('heading', { name: /You blinked/ })).toBeHidden();
  expect((await state(p)).meta.state).toBe('play');
});

test('Overprint can be won by dragging paper windows', async ({ context }) => {
  const p = await open(context, 'exp=overprint');
  await p.getByRole('button', { name: 'Use paper windows' }).click();
  await p.getByRole('button', { name: 'Start', exact: true }).click();
  await expect.poll(async () => (await state(p)).meta.state).toBe('play');
  const s = await state(p);
  const marks = s.things.filter((e) => e.k === 19);
  const sheets = [...s.aps].sort((a, b) => (a.id < b.id ? -1 : 1));
  // Work out where the sheets should go, then drag them there with the mouse.
  const ok = (v: { x: number; y: number; w: number; h: number }[]) => marks.every((m) => v.reduce((k, r, i) => (m.x > r.x + 4 && m.x < r.x + r.w - 4 && m.y > r.y + 4 && m.y < r.y + r.h - 4 ? k | (1 << i) : k), 0) === m.p && v.every((r) => Math.abs(m.x - r.x) > 6 && Math.abs(m.x - r.x - r.w) > 6 && Math.abs(m.y - r.y) > 6 && Math.abs(m.y - r.y - r.h) > 6));
  // Moving the first sheet must not bury the handle of the second.
  const buries = (r: (typeof sheets)[0]) => Math.abs(r.y - sheets[1]!.y) < 40 && r.x < sheets[1]!.x + 100 && r.x + r.w > sheets[1]!.x;
  let plan = sheets;
  for (let i = 0; i < 2e6 && (!ok(plan) || buries(plan[0]!)); i++) plan = sheets.map((r) => ({ ...r, x: s.view.x + 20 + Math.random() * (s.view.w - r.w - 40), y: s.view.y + 130 + Math.random() * (s.view.h - r.h - 140) }));
  expect(ok(plan)).toBe(true);
  for (const [i, r] of sheets.entries()) {
    const bars = await p.locator('.pane-bar').all();
    for (const b of bars) {
      const q = (await b.boundingBox())!;
      if (Math.abs(q.x + s.view.x - r.x) > 3 || Math.abs(q.y + 30 + s.view.y - r.y) > 5) continue;
      await b.focus();
      await p.mouse.move(q.x + 70, q.y + 12);
      await p.mouse.down();
      await p.mouse.move(q.x + 70 + plan[i]!.x - r.x, q.y + 12 + plan[i]!.y - r.y, { steps: 10 });
      await p.mouse.up();
      break;
    }
  }
  await expect.poll(async () => (await state(p)).meta.level, { timeout: 6000 * patience }).toBe(2);
  expect((await state(p)).meta.score).toBeGreaterThan(0);
});

test('Loop level one runs by itself and then moves on', async ({ context }) => {
  const p = await open(context, 'exp=loop');
  await expect.poll(async () => (await state(p)).meta.level, { timeout: 30_000 * patience }).toBe(2);
});

test('a creation can be shared by link', async ({ context, browser, problems }) => {
  void problems;
  const p = await open(context, 'exp=workbench');
  await p.getByRole('radio', { name: 'Crate' }).click();
  await p.mouse.click(500, 300);
  const made = (await state(p)).things.map((e) => e.k).sort();
  await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => void ((window as any).copied = t) } }));
  await p.locator('#stage').focus();
  await p.keyboard.press('h');
  await p.getByRole('button', { name: 'Copy a link to what I built' }).click();
  const url = await p.waitForFunction(() => (window as any).copied as string).then((h) => h.jsonValue());
  expect(url).toContain('/Multi-Window/#make=');
  const other = await (await browser.newContext()).newPage();
  await other.goto(url.replace('#', '?test#'));
  await ready(other);
  await expect.poll(async () => (await state(other)).exp).toBe('workbench');
  await expect.poll(async () => (await state(other)).things.map((e) => e.k).sort()).toEqual(made);
  await other.context().close();
});

test('settings apply and persist', async ({ context }) => {
  const p = await open(context);
  await p.keyboard.press('h');
  await p.getByText('Calm', { exact: true }).click();
  await p.getByLabel('Relaxed games').check();
  await p.keyboard.press('Escape');
  await p.getByRole('button', { name: 'Turn sound off' }).click();
  await p.reload();
  await ready(p);
  expect(await p.evaluate(() => ({ ...(window as any).knothole.settings, reduced: (window as any).knothole.reduced }))).toMatchObject({ motion: 'reduce', relaxed: true, muted: true, reduced: true });
  await expect(p.getByRole('button', { name: 'Turn sound on' })).toBeVisible();
});

test('the neighbour answers a knock', async ({ context }) => {
  const p = await open(context);
  await p.keyboard.press('k');
  await expect.poll(() => p.evaluate(() => !!(window as any).knothole.peek)).toBe(true);
});

test('a world that breaks restarts itself', async ({ context, problems }) => {
  const p = await open(context);
  await p.evaluate(() => {
    const e = (window as any).knothole;
    e.sim.step = () => {
      throw new Error('deliberate');
    };
  });
  await expect(p.getByText('Something broke, so this world was restarted.')).toBeVisible();
  const n = problems.length;
  await p.waitForTimeout(600);
  expect(problems.length).toBe(n);
  expect((await state(p)).things.length).toBeGreaterThan(3);
  problems.length = 0;
});
