// Measures the production build in a real browser with real windows. Run `npm run build` first.
//   npm run bench            all experiences, about a minute
//   npm run bench -- drift   one of them
import { chromium } from '@playwright/test';
import { preview } from 'vite';

const only = process.argv.slice(2);
const ids = ['drift', 'tumble', 'shoal', 'chime', 'workbench', 'loop', 'blink', 'overprint', 'longlight'].filter((id) => !only.length || only.includes(id));
const SECONDS = 2.5;
const BOXES = [[20, 40, 760, 560], [820, 40, 760, 480], [20, 640, 500, 340], [560, 640, 480, 340], [1080, 600, 480, 380]];

const server = await preview({ base: '/Multi-Window/', preview: { port: 0 }, logLevel: 'warn' });
const url = server.resolvedUrls.local[0];
const gl = process.platform === 'darwin' ? '--use-angle=metal' : '--use-gl=angle';
const browser = await chromium.launch({ channel: 'chromium', args: [gl, '--enable-gpu', '--screen-info={1600x1000 devicePixelRatio=2}', '--enable-precise-memory-info'] });
const ctx = await browser.newContext({ viewport: null });

const ready = (p) => p.waitForFunction(() => globalThis.knothole?.epoch > 0);
const main = await ctx.newPage();
await main.goto(`${url}?test&exp=drift`);
await ready(main);
const pages = [main];
for (const [x, y, w, h] of BOXES.slice(1)) {
  const [kid] = await Promise.all([ctx.waitForEvent('page'), main.evaluate(([x, y, w, h]) => void open(`${location.pathname}?w=1&test`, '_blank', `popup,left=${x},top=${y},width=${w},height=${h}`), [x, y, w, h])]);
  await ready(kid);
  pages.push(kid);
}
const cdp = await Promise.all(pages.map((p) => ctx.newCDPSession(p)));
{
  const { windowId } = await cdp[0].send('Browser.getWindowForTarget');
  const [left, top, width, height] = BOXES[0];
  await cdp[0].send('Browser.setWindowBounds', { windowId, bounds: { left, top, width, height } });
  await cdp[0].send('Performance.enable');
}

// Pop-ups share their opener's process, so its main-thread time covers all of them.
/** Frame times and traffic seen by one window. */
const watch = (p, ms) =>
  p.evaluate(
    (ms) =>
      new Promise((done) => {
        const e = globalThis.knothole;
        const gaps = [];
        const from = { sent: e.bus.sent, rows: e.stats.rows };
        const t0 = performance.now();
        let last = t0;
        const tick = (t) => {
          if (t > last) gaps.push(t - last);
          last = t;
          if (performance.now() - t0 < ms) return requestAnimationFrame(tick);
          gaps.sort((a, b) => a - b);
          const s = (performance.now() - t0) / 1000;
          done({ fps: gaps.length / s, p95: gaps[Math.floor(gaps.length * 0.95)], sim: e.stats.sim, paint: e.stats.paint, sent: (e.bus.sent - from.sent) / s, kb: ((e.stats.rows - from.rows) * 4) / 1024 / s, things: e.world.list.length, scale: e.quality.scale, host: e.isHost });
        };
        requestAnimationFrame(tick);
      }),
    ms,
  );

const busy = async () => Object.fromEntries((await cdp[0].send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const table = [];
for (const id of ids) {
  await main.evaluate((id) => globalThis.knothole.go(id, 0, 0, true), id);
  await main.evaluate(() => globalThis.knothole.input({ kind: 'act', act: 'start' }));
  await main.waitForTimeout(1500);
  const b0 = await busy();
  const seen = await Promise.all(pages.map((p) => watch(p, SECONDS * 1000)));
  const b1 = await busy();
  const host = seen.find((s) => s.host) ?? seen[0];
  table.push({
    experience: id,
    things: host.things,
    'fps (slowest window)': Math.round(Math.min(...seen.map((s) => s.fps))),
    'p95 frame ms': +Math.max(...seen.map((s) => s.p95)).toFixed(1),
    'sim ms/step (host)': +host.sim.toFixed(2),
    'paint ms/frame': +Math.max(...seen.map((s) => s.paint)).toFixed(2),
    'main thread busy %': Math.round(((b1.TaskDuration - b0.TaskDuration) / (b1.Timestamp - b0.Timestamp)) * 100),
    'host sends/s': Math.round(host.sent),
    'state KB/s': +host.kb.toFixed(1),
    'pixel ratio': Math.min(...seen.map((s) => s.scale)),
  });
}
console.log(`${pages.length} windows, 1600 × 1000 desktop at 2×, ${await main.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); const x = g.getExtension('WEBGL_debug_renderer_info'); return x ? g.getParameter(x.UNMASKED_RENDERER_WEBGL) : 'unknown GPU'; })}`);
console.table(table);

// Leaks: go round every world many times and see whether memory comes back.
const heap = async () => {
  await cdp[0].send('HeapProfiler.collectGarbage');
  return (await cdp[0].send('Runtime.getHeapUsage')).usedSize / 1e6;
};
const lap = async (n) => {
  for (let i = 0; i < n; i++) {
    await main.evaluate((id) => globalThis.knothole.go(id, 0, 0, true), ids[i % ids.length]);
    await main.waitForTimeout(120);
  }
};
await lap(ids.length * 2);
const h0 = await heap();
await lap(ids.length * 5);
const h1 = await heap();
console.log(`heap after warm-up ${h0.toFixed(1)} MB, after ${ids.length * 5} more switches ${h1.toFixed(1)} MB`);
await browser.close();
await server.close();
