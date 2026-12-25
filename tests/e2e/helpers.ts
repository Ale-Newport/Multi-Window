import { expect, test as base, type BrowserContext, type Page } from '@playwright/test';

export interface State {
  id: string;
  host: boolean;
  term: number;
  exp: string;
  epoch: number;
  aps: { id: string; win: string; kind: string; x: number; y: number; w: number; h: number }[];
  view: { x: number; y: number; w: number; h: number };
  meta: Record<string, any>;
  things: { id: number; k: number; x: number; y: number; vx: number; vy: number; p: number; q: number; s: number }[];
}

/** Every page is watched: an uncaught error or console error anywhere fails the test. */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ context }, use) => {
      const problems: string[] = [];
      context.on('page', (p) => {
        p.on('pageerror', (e) => problems.push(`${e.message}\n${e.stack}`));
        p.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
      });
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** CI draws without a graphics card, at about five frames a second: the same things happen, later. */
export const patience = process.env.CI ? 4 : 1;

export const ready = (p: Page) => p.waitForFunction(() => (window as any).knothole?.epoch > 0);

export async function open(ctx: BrowserContext, query = 'exp=drift'): Promise<Page> {
  const p = await ctx.newPage();
  await p.goto(`./?test&${query}`);
  await ready(p);
  return p;
}

/** A second real window, through the button a person would use, then placed. */
export async function openWindow(from: Page, box?: { x: number; y: number; w: number; h: number }): Promise<Page> {
  const [kid] = await Promise.all([from.context().waitForEvent('page'), from.getByRole('button', { name: 'Open a window', exact: true }).first().click()]);
  await ready(kid);
  if (box) await place(kid, box);
  return kid;
}

/** Through the browser itself: pages may only move windows that a script opened. */
export async function place(p: Page, b: { x: number; y: number; w: number; h: number }) {
  const cdp = await p.context().newCDPSession(p);
  const { windowId } = await cdp.send('Browser.getWindowForTarget');
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { left: b.x, top: b.y, width: b.w, height: b.h } });
  await cdp.detach();
  await expect.poll(() => p.evaluate(() => [screenX, screenY, outerWidth, outerHeight])).toEqual([b.x, b.y, b.w, b.h]);
  await p.waitForTimeout(100);
}

export const state = (p: Page): Promise<State> =>
  p.evaluate(() => {
    const e = (window as any).knothole;
    return {
      id: e.me.id,
      host: e.isHost,
      term: e.term,
      exp: e.exp.id,
      epoch: e.epoch,
      aps: e.aps.map((a: any) => ({ id: a.id, win: a.win, kind: a.kind, ...a.view })),
      view: { ...e.me.view },
      meta: structuredClone(e.world.meta),
      things: e.world.list.map((q: any) => ({ id: q.id, k: q.k, x: q.rx, y: q.ry, vx: q.vx, vy: q.vy, p: q.p, q: q.q, s: q.s })),
    };
  });

/** Look at several windows at the same instant of the shared clock. */
export async function together(pages: Page[]) {
  const at = (await pages[0]!.evaluate(() => performance.timeOrigin + performance.now())) + 250;
  return Promise.all(
    pages.map((p) =>
      p.evaluate(
        (at) =>
          new Promise<{ lag: number; at: Record<number, [number, number, number]> }>((done) => {
            const look = () => {
              const t = performance.timeOrigin + performance.now();
              if (t < at) return requestAnimationFrame(look);
              const e = (window as any).knothole;
              done({ lag: e.frameDt, at: Object.fromEntries(e.world.list.map((q: any) => [q.id, [q.rx, q.ry, Math.hypot(q.vx, q.vy)]])) });
            };
            look();
          }),
        at,
      ),
    ),
  );
}

/** Bounces reach the other windows a couple of frames late, so allow a second look. */
export const agree = (pages: Page[], slack = 4) => expect(() => compare(pages, slack)).toPass({ timeout: 6000 * patience });

async function compare(pages: Page[], slack: number) {
  const [a, ...rest] = await together(pages);
  const ids = Object.keys(a!.at);
  expect(ids.length).toBeGreaterThan(0);
  for (const b of rest) {
    expect(Object.keys(b.at)).toEqual(ids);
    // Each window shows its latest frame, which on a slow machine can be old.
    const late = 0.04 + (a!.lag + b.lag - 2 / 60) * 1.5;
    for (const id of ids) {
      const [x, y, v] = a!.at[Number(id)]!;
      const [u, w] = b.at[Number(id)]!;
      expect(Math.hypot(x - u, y - w), `thing ${id}`).toBeLessThan(slack + v * late);
    }
  }
}

export const hosts = async (pages: Page[]) => (await Promise.all(pages.map(state))).filter((s) => s.host).length;
export const act = (p: Page, act: string, value?: number | string) => p.evaluate(([a, v]) => (window as any).knothole.input({ kind: 'act', act: a, value: v }), [act, value] as const);
