import { describe, expect, it } from 'vitest';
import { cx, cy } from '../../src/core/math';
import { shoal } from '../../src/experiences/shoal';
import { tumble } from '../../src/experiences/tumble';
import { decodeCreation, encodeCreation, workbench } from '../../src/experiences/workbench';
import type { ToySim } from '../../src/experiences/toys';
import { crossing, through } from '../../src/physics/portal';
import { Kind, type Entity } from '../../src/sim/world';
import { inRegion } from '../../src/space/region';
import { Bench, win } from './harness';

const empty = (aps = [win('a', 100, 100, 600, 500)]) => {
  const b = new Bench(tumble, aps);
  (b.sim as ToySim).clear();
  return { b, toys: b.sim as ToySim };
};

describe('portals', () => {
  const door = (x: number, y: number, a: number) => ({ x, y, a, h: 58 });
  it('keep speed and turn direction', () => {
    const floor = door(0, 100, -Math.PI / 2); // faces up
    const side = door(500, 0, 0); // faces right
    const out = through(floor, side, { x: 10, y: 101, vx: 0, vy: 800, a: 0 });
    expect(out.vx).toBeCloseTo(800);
    expect(out.vy).toBeCloseTo(0);
    expect(out.x).toBeCloseTo(501);
    expect(Math.abs(out.y)).toBeCloseTo(10);
  });
  it('undo themselves', () => {
    const a = door(3, 4, 0.7);
    const z = door(-90, 40, 2.1);
    const p = { x: 5, y: 9, vx: 30, vy: -80, a: 1 };
    const back = through(z, a, through(a, z, p));
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
    expect(back.vx).toBeCloseTo(p.vx);
    expect(back.vy).toBeCloseTo(p.vy);
  });
  it('catch even very fast things, but only through the mouth', () => {
    const d = door(0, 0, 0);
    expect(crossing(d, { x: 900, y: 0 }, { x: -900, y: 0 })).toBe(true);
    expect(crossing(d, { x: 900, y: 80 }, { x: -900, y: 80 })).toBe(false);
    expect(crossing(d, { x: 900, y: 0 }, { x: 10, y: 0 })).toBe(false);
  });
});

describe('rigid bodies', () => {
  it('fall and rest on the window sill', () => {
    const { b, toys } = empty();
    const e = toys.make(Kind.Ball, 400, 200, { r: 20 });
    b.run(5);
    expect(e.y).toBeGreaterThan(570);
    expect(e.y).toBeLessThan(585);
    expect(Math.hypot(e.vx, e.vy)).toBeLessThan(5);
  });

  it('conserve momentum when they collide', () => {
    const { b, toys } = empty();
    b.meta.params.gravity = 0;
    b.meta.params.bounce = 1;
    b.run(0.05);
    const p = toys.make(Kind.Ball, 250, 350, { r: 20 });
    const q = toys.make(Kind.Ball, 450, 350, { r: 20 });
    toys.rigid.push(p, 300, 0);
    b.run(0.1);
    const before = p.vx + q.vx;
    b.run(0.7);
    expect(q.vx).toBeGreaterThan(200);
    // Air drag of 4 % a second is the only loss.
    expect((p.vx + q.vx) / (before * Math.exp(-0.04 * 0.7))).toBeCloseTo(1, 1);
  });

  it('pass from one window to the next through an open edge', () => {
    const { b, toys } = empty([win('a', 0, 100, 400, 400), win('b', 410, 100, 400, 400)]);
    b.meta.params.gravity = 0;
    const e = toys.make(Kind.Ball, 200, 300, { r: 16 });
    toys.rigid.push(e, 600, 0);
    const id = e.id;
    expect(b.run(1.5, () => e.x > 500)).toBe(true);
    expect(b.w.get(id)).toBe(e);
    expect(e.vx).toBeGreaterThan(400);
  });

  it('bounce back from a shut one', () => {
    const { b, toys } = empty([win('a', 0, 100, 400, 400), win('b', 600, 100, 400, 400)]);
    b.meta.params.gravity = 0;
    const e = toys.make(Kind.Ball, 200, 300, { r: 16 });
    toys.rigid.push(e, 600, 0);
    b.run(2);
    expect(e.x).toBeLessThan(400);
  });

  it('are knocked by a moving window', () => {
    const { b, toys } = empty([win('a', 100, 100, 600, 500)]);
    b.meta.params.gravity = 0;
    const e = toys.make(Kind.Ball, 150, 350, { r: 20 });
    for (let i = 1; i <= 12; i++) {
      b.windows([win('a', 100 + i * 12, 100, 600, 500, { vx: 720 })]);
      b.run(1 / 60);
    }
    b.windows([win('a', 244, 100, 600, 500)]);
    b.run(0.1);
    expect(e.vx).toBeGreaterThan(300);
    expect(e.x).toBeGreaterThan(244);
  });

  it('fly home when their window closes', () => {
    const { b, toys } = empty([win('a', 0, 100, 400, 400), win('b', 900, 100, 400, 400)]);
    const e = toys.make(Kind.Crate, 1100, 300);
    b.run(0.5);
    b.windows([win('a', 0, 100, 400, 400)]);
    b.run(4);
    expect(inRegion(b.c.region, e.x, e.y)).toBe(true);
  });

  it('stay put when every window vanishes, then come back', () => {
    const { b, toys } = empty();
    toys.make(Kind.Ball, 300, 300);
    b.windows([]);
    b.run(1);
    b.windows([win('z', 900, 100, 400, 400)]);
    b.run(4);
    const e = b.w.of(Kind.Ball)[0]!;
    expect(inRegion(b.c.region, e.x, e.y)).toBe(true);
  });

  it('never escape a window being thrown around', () => {
    const b = new Bench(tumble, [win('a', 100, 100, 700, 500)]);
    const n = b.w.list.length;
    let x = 100;
    for (let i = 0; i < 600; i++) {
      const v = Math.sin(i / 9) * 2400;
      x += v / 60;
      b.windows([win('a', x, 100, 700, 500, { vx: v })]);
      b.run(1 / 60);
    }
    b.windows([win('a', x, 100, 700, 500)]);
    b.run(5);
    expect(b.w.list.length).toBe(n);
    for (const e of b.w.list) {
      expect(Number.isFinite(e.x + e.y + e.a)).toBe(true);
      if ([Kind.Ball, Kind.Crate, Kind.Critter].includes(e.k as never)) expect(inRegion(b.c.region, e.x, e.y, 2)).toBe(true);
    }
  });

  it('springs pull things back together', () => {
    const { b, toys } = empty();
    b.meta.params.gravity = 0;
    const p = toys.make(Kind.Ball, 300, 350, { r: 16 });
    const q = toys.make(Kind.Ball, 400, 350, { r: 16 });
    toys.tie(p, q);
    toys.rigid.push(p, -500, 0);
    b.run(6);
    expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(70);
    expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(140);
  });

  it('attractors pull and repellers push', () => {
    const { b, toys } = empty();
    b.meta.params.gravity = 0;
    const e = toys.make(Kind.Ball, 300, 350, { r: 16 });
    b.drag('pull', 550, 350, 550, 350);
    b.run(0.4);
    expect(e.vx).toBeGreaterThan(20);
    toys.clear();
    const f = toys.make(Kind.Ball, 450, 350, { r: 16 });
    b.drag('push', 550, 350, 550, 350);
    b.run(0.2);
    expect(f.vx).toBeLessThan(-20);
  });

  it('are the same things after the host changes', () => {
    const b = new Bench(tumble, [win('a', 100, 100, 700, 500)]);
    b.run(3);
    const before = b.w.pack().map((r) => r.slice(0, 2));
    b.handover();
    b.run(1);
    expect(b.w.pack().map((r) => r.slice(0, 2))).toEqual(before);
  });
});

describe('shared creations', () => {
  it('round-trip through a link', () => {
    const a = new Bench(workbench, [win('a', 100, 100, 900, 600)]);
    a.meta.params.gravity = 400;
    const link = encodeCreation(a.w);
    expect(link).toMatch(/^[\w-]+$/);
    const b = new Bench(workbench, [win('b', 300, 80, 900, 600)]);
    b.act('seed', link);
    const census = (w: { list: Entity[] }) => w.list.map((e) => e.k).sort((p, q) => p - q);
    expect(census(b.w)).toEqual(census(a.w));
    expect(b.meta.params.gravity).toBe(400);
    const [p, q] = b.w.of(Kind.Portal);
    expect(p!.q).toBe(q!.id);
  });

  it('refuse rubbish and clamp extremes', () => {
    expect(decodeCreation('not a link')).toBeNull();
    expect(decodeCreation('a'.repeat(70_000))).toBeNull();
    expect(decodeCreation(btoa('[2,[],{}]'))).toBeNull();
    const evil = btoa(JSON.stringify([1, [[1, 1, 1e9, 0, 0, 1e9, 1e9, 99, 0, 0], [2, 99, 0, 0, 0, 1, 1, 1, 1, 1], ['x']], { gravity: 1e12, tilt: 'down', nope: 1 }]));
    const got = decodeCreation(evil)!;
    expect(got.rows).toHaveLength(1);
    expect(got.params.gravity).toBe(2400);
    expect(got.params.tilt).toBe(0);
    expect(got.params).not.toHaveProperty('nope');
    const b = new Bench(workbench, [win('b', 300, 80, 900, 600)]);
    b.act('seed', evil);
    b.run(2);
    for (const e of b.w.list) {
      expect(Number.isFinite(e.x + e.y)).toBe(true);
      expect(e.r).toBeLessThanOrEqual(60);
    }
  });
});

describe('shoal', () => {
  it('keeps a living balance for five minutes', () => {
    const b = new Bench(shoal, [win('a', 0, 100, 700, 500), win('b', 900, 100, 500, 500)]);
    const seen = new Set(b.w.of(Kind.Minnow).map((e) => e.id));
    let eaten = 0;
    for (let s = 0; s < 300; s++) {
      b.run(1);
      const now = new Set(b.w.of(Kind.Minnow).map((e) => e.id));
      for (const id of seen) if (!now.has(id)) (eaten++, seen.delete(id));
      now.forEach((id) => seen.add(id));
      expect(now.size).toBeGreaterThanOrEqual(12);
      expect(now.size).toBeLessThanOrEqual(78);
      expect(b.w.of(Kind.Jelly)).toHaveLength(5);
      expect(b.w.of(Kind.Eel)).toHaveLength(1);
      expect(b.w.of(Kind.Mote).length).toBeLessThanOrEqual(60);
    }
    expect(eaten).toBeGreaterThan(0);
    for (const e of b.w.list) expect(Number.isFinite(e.x + e.y + e.vx + e.vy)).toBe(true);
  });

  it('schools: neighbours swim the same way', () => {
    const b = new Bench(shoal, [win('a', 0, 100, 1200, 700)]);
    b.run(20);
    const fish = b.w.of(Kind.Minnow);
    let agree = 0;
    let pairs = 0;
    for (const p of fish)
      for (const q of fish) {
        if (p === q || Math.hypot(p.x - q.x, p.y - q.y) > 70) continue;
        const s = Math.hypot(p.vx, p.vy) * Math.hypot(q.vx, q.vy) || 1;
        agree += (p.vx * q.vx + p.vy * q.vy) / s;
        pairs++;
      }
    expect(pairs).toBeGreaterThan(20);
    expect(agree / pairs).toBeGreaterThan(0.4);
  });

  it('visits every window', () => {
    const aps = [win('a', 0, 100, 500, 400), win('b', 900, 100, 500, 400)];
    const b = new Bench(shoal, aps);
    const been = new Set<string>();
    b.run(90, () => {
      for (const a of aps) if (b.w.of(Kind.Minnow).some((e) => Math.hypot(e.x - cx(a.view), e.y - cy(a.view)) < 250)) been.add(a.id);
      return been.size === 2;
    });
    expect(been.size).toBe(2);
  });
});
