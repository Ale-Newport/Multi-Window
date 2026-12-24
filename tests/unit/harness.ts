import { inset, rng, union, type Rect } from '../../src/core/math';
import type { Experience, Sim, SimCtx } from '../../src/experiences/types';
import type { FxEvent } from '../../src/net/protocol';
import { World } from '../../src/sim/world';
import { buildRegion, type Aperture } from '../../src/space/region';

export const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });

/** A window whose title bar is 30 px tall. */
export const win = (id: string, x: number, y: number, w: number, h: number, more: Partial<Aperture> = {}): Aperture => ({
  id,
  win: id,
  kind: 'window',
  view: rect(x, y, w, h),
  frame: rect(x, y - 30, w, h + 30),
  print: 0,
  round: false,
  vx: 0,
  vy: 0,
  ...more,
});

export const SCREEN = rect(0, 0, 1600, 1000);
export const STEP = 1 / 60;

/** Runs an experience the way the engine does, without a browser. */
export class Bench {
  readonly w = new World();
  readonly fx: FxEvent[] = [];
  readonly c: SimCtx;
  sim: Sim;

  constructor(
    private exp: Experience,
    aps: Aperture[],
    { seed = 1, arena = inset(SCREEN, 8), relaxed = false } = {},
  ) {
    this.w.meta.params = Object.fromEntries((exp.params ?? []).map((p) => [p.id, p.value]));
    this.c = { w: this.w, t: 1000, region: buildRegion(aps), aps, arena, bounds: union([arena, ...aps.map((a) => a.view)]), pointers: new Map(), rand: rng(seed), relaxed, fx: (e) => this.fx.push(e) };
    this.sim = exp.create(this.c, true);
  }

  get meta() {
    return this.w.meta as Record<string, any>;
  }

  /** Hand the running world to a new host, as when the host window closes. */
  handover() {
    this.sim.dispose?.();
    const rows = this.w.pack();
    const meta = structuredClone(this.w.meta);
    this.w.unpack(rows);
    this.w.meta = meta;
    this.sim = this.exp.create(this.c, false);
  }

  windows(aps: Aperture[]) {
    Object.assign(this.c, { aps, region: buildRegion(aps), bounds: union([this.c.arena, ...aps.map((a) => a.view)]) });
    this.sim.reshape?.();
  }

  run(seconds: number, until?: () => boolean): boolean {
    for (let i = 0; i < seconds * 60; i++) {
      this.c.t += STEP;
      this.sim.step(STEP);
      if (until?.()) return true;
    }
    return false;
  }

  act(act: string, value?: number | string) {
    this.sim.input?.('me', { kind: 'act', act, value });
  }

  drag(tool: string, x1: number, y1: number, x2: number, y2: number) {
    const at = (phase: 'down' | 'move' | 'up', x: number, y: number) => {
      this.c.pointers.set('me', { x, y, vx: 0, vy: 0, down: phase !== 'up', t: this.c.t * 1000 });
      this.sim.input?.('me', { kind: 'pointer', phase, x, y, tool, alt: false });
    };
    at('down', x1, y1);
    at('move', x2, y2);
    at('up', x2, y2);
  }
}
