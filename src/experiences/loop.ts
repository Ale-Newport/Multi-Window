import { clamp, contains, type Rect } from '../core/math';
import type { Input } from '../net/protocol';
import { Shape } from '../render/draw';
import { Ink } from '../render/prints';
import { Kind, type Entity } from '../sim/world';
import { local } from '../physics/portal';
import { HIDDEN, TOOLS, ToySim, drawToys } from './toys';
import type { Experience, SimCtx } from './types';

const NEED = 12;
const CUP_R = 52;
const CUP_H = 46;

interface Meta {
  level: number;
  caught: number;
  best: number;
  /** Where the hopper and the cup are attached: [aperture id, x fraction, y fraction]. */
  hop: [string, number, number];
  cup: [string, number, number];
}

/** Cup poses by level: angle its mouth points, measured from straight up. */
const POSES: [number, number, number][] = [
  // angle, x fraction, y fraction
  [0, 0.78, 0.8],
  [0, 0.76, 0.3],
  [Math.PI / 2, 0.16, 0.42],
  [0, 0.5, 0.22],
  [Math.PI, 0.72, 0.2],
  [-Math.PI / 2, 0.86, 0.3],
  [Math.PI, 0.3, 0.16],
];

class LoopSim extends ToySim {
  private nextBall = 0;
  private rest = new Map<number, number>();
  private poseKey = '';
  /** Where each portal sits in its window, and where that last put it. */
  private seats = new Map<number, { ap: string; fx: number; fy: number; x: number; y: number }>();

  constructor(c: SimCtx, fresh: boolean) {
    super(c, { gravity: 900, bounce: 0.35 });
    this.maxPairs = 2;
    if (fresh) {
      const meta = c.w.meta as unknown as Meta;
      meta.level = 1;
      meta.caught = 0;
      meta.best = 1;
      c.w.spawn(Kind.Source, { r: 30, h: 30, c: Ink.A });
      c.w.spawn(Kind.Goal, { r: CUP_R, h: CUP_H, c: Ink.Line });
      this.layout(true);
    }
  }
  private get meta() {
    return this.c.w.meta as unknown as Meta;
  }

  private layout(first = false) {
    const { aps, w, rand } = this.c;
    const m = this.meta;
    const big = [...aps].sort((a, b) => b.view.w * b.view.h - a.view.w * a.view.h);
    const home = big[0];
    // With two windows, the cup is always in the other one.
    const away = big.length > 1 ? big[1 + ((m.level - 1) % (big.length - 1))]! : home;
    const pose = POSES[(m.level - 1) % POSES.length]!;
    m.hop = [home?.id ?? '', 0.24, 0.1];
    m.cup = [away?.id ?? '', away === home ? pose[1] : clamp(pose[1], 0.3, 0.7), clamp(pose[2], 0.24, 0.78)];
    const cup = w.of(Kind.Goal)[0]!;
    cup.a = pose[0];
    cup.q = 0;
    for (const e of w.of(Kind.Bar)) if (!(e.s & HIDDEN)) this.rigid.drop(e.id);
    this.attach();
    // From level three, something is in the way.
    if (m.level > 2 && home) {
      const n = Math.min(3, m.level - 2);
      for (let i = 0; i < n; i++) {
        const v = home.view;
        const x = v.x + (0.35 + 0.45 * rand()) * v.w;
        const y = v.y + (0.35 + 0.35 * rand()) * v.h;
        const a = (rand() - 0.5) * 1.4;
        if (Math.hypot(x - cup.x, y - cup.y) < 150) continue;
        this.bar(x - Math.cos(a) * 60, y - Math.sin(a) * 60, x + Math.cos(a) * 60, y + Math.sin(a) * 60);
      }
    }
    if (first && home) {
      // One pair is already set up. Seeing it work teaches the mechanic faster than words.
      const hop = w.of(Kind.Source)[0]!;
      this.openPortal(hop.x, home.view.y + home.view.h * 0.62, -Math.PI / 2);
      this.openPortal(cup.x, cup.y - Math.min(150, away!.view.h * 0.4), Math.PI / 2);
    }
  }

  /** Portals ride too, so a loop that works keeps working when a window moves. */
  private seat() {
    const { w, aps } = this.c;
    const doors = w.of(Kind.Portal);
    for (const id of this.seats.keys()) if (!doors.some((p) => p.id === id)) this.seats.delete(id);
    for (const p of doors) {
      const was = this.seats.get(p.id);
      const home = was && aps.find((a) => a.id === was.ap);
      if (was && home && was.x === p.x && was.y === p.y) {
        p.x = was.x = home.view.x + was.fx * home.view.w;
        p.y = was.y = home.view.y + was.fy * home.view.h;
        continue;
      }
      // New, dragged somewhere else, or its window is gone.
      const near = aps.find((a) => contains(a.view, p.x, p.y));
      if (near) this.seats.set(p.id, { ap: near.id, fx: (p.x - near.view.x) / near.view.w, fy: (p.y - near.view.y) / near.view.h, x: p.x, y: p.y });
    }
  }

  /** The hopper and cup ride on their windows. */
  private attach() {
    const { w } = this.c;
    const hop = w.of(Kind.Source)[0];
    const cup = w.of(Kind.Goal)[0];
    const m = this.meta;
    if (!hop || !cup) return;
    m.hop[0] = this.ride(hop, m.hop[0], m.hop[1], m.hop[2]) ?? '';
    m.cup[0] = this.ride(cup, m.cup[0], m.cup[1], m.cup[2]) ?? '';
    const key = `${cup.x | 0},${cup.y | 0},${cup.a}`;
    if (key === this.poseKey) return;
    this.poseKey = key;
    for (const e of w.of(Kind.Bar)) if (e.s & HIDDEN) this.rigid.drop(e.id);
    const c = Math.cos(cup.a);
    const s = Math.sin(cup.a);
    const pt = (x: number, y: number) => [cup.x + x * c - y * s, cup.y + x * s + y * c] as const;
    const side = (x1: number, y1: number, x2: number, y2: number) => this.bar(...pt(x1, y1), ...pt(x2, y2), 5, HIDDEN);
    side(-CUP_R + 5, -CUP_H, -CUP_R + 5, CUP_H);
    side(CUP_R - 5, -CUP_H, CUP_R - 5, CUP_H);
    side(-CUP_R, CUP_H - 5, CUP_R, CUP_H - 5);
  }

  override input(from: string, m: Input) {
    if (m.kind === 'act' && m.act === 'skip') return this.levelUp(false);
    super.input(from, m);
  }

  private levelUp(won: boolean) {
    const m = this.meta;
    m.level++;
    m.caught = 0;
    m.best = Math.max(m.best, m.level);
    if (won) {
      const cup = this.c.w.of(Kind.Goal)[0]!;
      this.c.fx({ k: 'win', x: cup.x, y: cup.y, c: Ink.B, snd: 'win' });
    }
    this.layout();
  }

  override step(dt: number) {
    const { w, t, fx, rand } = this.c;
    this.attach();
    this.seat();
    super.step(dt);
    const hop = w.of(Kind.Source)[0];
    const cup = w.of(Kind.Goal)[0];
    if (!hop || !cup) return;
    if (t > this.nextBall) {
      this.nextBall = t + 0.55;
      if (w.of(Kind.Ball).length < 34) this.make(Kind.Ball, hop.x + (rand() - 0.5) * 6, hop.y + 34, { r: 11 + rand() * 4, u: 0, vy: 60 });
      hop.p = t % 1000;
    }
    const m = this.meta;
    for (const e of w.of(Kind.Ball)) {
      const l = local({ x: cup.x, y: cup.y, a: cup.a, h: 0 }, e.x, e.y); // n across the mouth, t down into it
      if (Math.abs(l.n) < CUP_R - 8 && l.t > -CUP_H * 0.35 && l.t < CUP_H) {
        this.rigid.drop(e.id);
        this.rest.delete(e.id);
        m.caught++;
        cup.q = m.caught / NEED;
        fx({ k: 'pop', x: e.x, y: e.y, c: e.c, n: 6, snd: 'note', f: 220 * Math.pow(2, ([0, 2, 4, 7, 9][m.caught % 5]! + 12 * Math.floor(m.caught / 5)) / 12), g: 0.7 });
        if (m.caught >= NEED) return this.levelUp(true);
        continue;
      }
      // Balls that stop moving are cleared, so the stream never clogs.
      const still = Math.hypot(e.vx, e.vy) < 16 && !(e.s & 2);
      const idle = still ? (this.rest.get(e.id) ?? 0) + dt : 0;
      this.rest.set(e.id, idle);
      if (idle > 2.5) {
        this.rest.delete(e.id);
        fx({ k: 'pop', x: e.x, y: e.y, c: e.c, n: 3 });
        this.rigid.drop(e.id);
      }
    }
  }
}

const seen = (r: Rect, e: Entity) => contains(r, e.rx, e.ry, 90);

export const loop: Experience = {
  id: 'loop',
  title: 'Loop',
  blurb: 'Balls pour from one window. The cup is in another. Bend space between them.',
  hint: 'Drag to open a portal facing that way, then drag another. What goes in one comes out of the other.',
  how: [
    `Get ${NEED} balls into the cup and it moves somewhere harder.`,
    'A portal keeps speed but turns direction: fall fast into one and you shoot out of the next.',
    'Drag a portal to move it. Double-tap to turn it.',
    'With several windows, the cup sits in a different one. You can also stack the windows and skip the portals.',
    'Everything rides along when you move a window.',
  ],
  kind: 'game',
  needs: 1,
  tint: 5,
  tools: [TOOLS.portal!, TOOLS.hand!, TOOLS.wall!, TOOLS.erase!],
  buttons: [{ act: 'skip', label: 'Skip this one' }],
  create: (c, fresh) => new LoopSim(c, fresh),
  view(v) {
    drawToys(v);
    const { d, w, t } = v;
    for (const e of w.of(Kind.Goal)) {
      if (!seen(v.view, e)) continue;
      const near = 0.5 + 0.5 * Math.sin(t * 4);
      const ux = Math.sin(e.a);
      const uy = -Math.cos(e.a);
      for (let i = 0; i < 2; i++) {
        const k = (t * 0.7 + i * 0.5) % 1;
        d.shape(Shape.Star, e.rx + ux * (100 - k * 40), e.ry + uy * (100 - k * 40), 9, 9, { a: e.a + Math.PI / 2, ink: Ink.B, p0: 3, p1: 0.5, alpha: near });
      }
      d.shape(Shape.Cup, e.rx, e.ry, e.r, CUP_H, { a: e.ra, ink: Ink.Line, ink2: Ink.B, p0: 10, p1: clamp(e.q, 0, 1) });
    }
    for (const e of w.of(Kind.Source)) {
      const k = Math.exp(-(((t % 1000) - e.p + 1000) % 1000) * 7);
      d.shape(Shape.Box, e.rx, e.ry - k * 4, 34, 24, { ink: Ink.Line, p0: 7 });
      d.shape(Shape.Box, e.rx, e.ry + 24, 20 + k * 3, 9, { ink: Ink.A, p0: 3 });
    }
  },
  hud(w) {
    const m = w.meta as unknown as Meta;
    return { stats: [{ label: 'level', value: String(m.level ?? 1) }, { label: 'caught', value: `${m.caught ?? 0} of ${NEED}`, meter: (m.caught ?? 0) / NEED }] };
  },
};
