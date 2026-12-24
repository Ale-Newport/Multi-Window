import { describe, expect, it } from 'vitest';
import { contains, cx, cy, inset, rng } from '../../src/core/math';
import { blink, glassBonus } from '../../src/experiences/blink';
import { beatsFor, chime, hertz, noteAt } from '../../src/experiences/chime';
import { drift } from '../../src/experiences/drift';
import { EXPERIENCES } from '../../src/experiences';
import { lit, makeLight, trace, BOUNCES, LAMP_R } from '../../src/experiences/light-level';
import { longlight } from '../../src/experiences/longlight';
import { loop } from '../../src/experiences/loop';
import { overprint, sheetsOf } from '../../src/experiences/overprint';
import { bits, makeLevel, solved } from '../../src/experiences/overprint-level';
import { Kind } from '../../src/sim/world';
import { Bench, SCREEN, rect, win } from './harness';

const three = () => [win('a', 40, 147, 860, 613), win('b', 930, 157, 560, 380), win('c', 800, 627, 520, 299)];

describe('every experience', () => {
  it.each(EXPERIENCES.map((e) => [e.id, e] as const))('%s runs, hands over, and copes with windows coming and going', (_, exp) => {
    const b = new Bench(exp, three());
    b.act('start');
    b.run(3);
    b.windows([]);
    b.run(0.5);
    b.windows([win('q', 200, 200, 300, 200)]);
    b.run(2);
    b.handover();
    b.run(2);
    b.windows(three());
    b.run(2);
    const ids = b.w.list.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of b.w.list) for (const v of [e.x, e.y, e.vx, e.vy, e.a, e.r]) expect(Number.isFinite(v)).toBe(true);
    expect(() => JSON.stringify(b.w.meta)).not.toThrow();
    exp.hud?.(b.w);
  });
});

describe('overprint', () => {
  const arena = inset(SCREEN, 8);
  it('only makes levels that can be solved, and never already solved', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const level = 1 + (seed % 9);
      const n = 2 + (seed % 2);
      const now = three().slice(0, n).map((a) => a.view);
      const made = makeLevel(now.map((v) => ({ w: v.w, h: v.h })), arena, level, now, rng(seed));
      expect(made.marks.length, `seed ${seed}`).toBeGreaterThanOrEqual(2);
      expect(solved(made.marks, made.solution)).toBe(true);
      expect(solved(made.marks, now)).toBe(false);
      if (level > 1) expect(made.marks.some((m) => bits(m.mask) > 1)).toBe(true);
    }
  });

  it('can be won, scored, lost and replayed', () => {
    const aps = three().slice(0, 2);
    const b = new Bench(overprint, aps);
    expect(b.meta.state).toBe('ready');
    b.act('start');
    expect(b.meta.state).toBe('play');
    // Try placements until the marks agree, as a player would.
    const marks = b.w.of(Kind.Mark).map((e) => ({ x: e.x, y: e.y, mask: e.p }));
    const r = rng(5);
    let views = aps.map((a) => a.view);
    for (let i = 0; i < 400_000 && !solved(marks, views); i++) views = aps.map(({ view: v }) => rect(8 + r() * (1584 - v.w), 8 + r() * (984 - v.h), v.w, v.h));
    expect(solved(marks, views)).toBe(true);
    b.windows(aps.map((a, i) => ({ ...a, view: views[i]! })));
    expect(b.run(3, () => b.meta.state === 'won')).toBe(true);
    expect(b.meta.score).toBeGreaterThan(100);
    expect(b.run(3, () => b.meta.state === 'play')).toBe(true);
    expect(b.meta.level).toBe(2);
    expect(b.run(200, () => b.meta.state === 'over')).toBe(true);
    b.act('start');
    expect(b.meta).toMatchObject({ state: 'play', level: 1, score: 0 });
  });

  it('keeps inks when a paper window is lifted to the top', () => {
    const pane = (id: string) => win(id, 0, 0, 100, 100, { win: 'w', kind: 'pane' });
    const order = (ids: string[]) => sheetsOf(ids.map(pane)).map((a) => a.id);
    expect(order(['p2', 'p1', 'p3'])).toEqual(order(['p1', 'p3', 'p2']));
  });
});

describe('long light', () => {
  it('only makes levels that one beam can solve', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const made = makeLight(three().slice(0, 2 + (seed % 2)), inset(SCREEN, 8), 1 + (seed % 8), rng(seed))!;
      expect(made, `seed ${seed}`).not.toBeNull();
      const { region, angle } = made.solution;
      const path = trace(region.edges, made.source.x, made.source.y, angle, BOUNCES);
      for (const l of made.lamps) expect(lit(path, l.x, l.y, LAMP_R)).toBe(true);
      expect(made.lamps.some((l) => !contains(made.solution.views[0]!, l.x, l.y))).toBe(true);
    }
  });

  it('is won by arranging the windows and aiming', () => {
    const aps = three().slice(0, 2);
    const b = new Bench(longlight, aps, { seed: 3 });
    b.act('start');
    // The level came from the same generator, so ask it for the answer.
    const src = b.w.of(Kind.Source)[0]!;
    const lamps = b.w.of(Kind.Lamp);
    let answer = null;
    for (let s = 1; s < 4000 && !answer; s++) {
      const r = rng(s);
      const x = r() * 900;
      const y = 30 + r() * 250;
      const slide = (r() - 0.5) * 500;
      const moved = [win('a', x, y, 860, 613), r() < 0.5 ? win('b', x + 865, y + slide, 560, 380) : win('b', x + slide, y + 650, 560, 380)];
      const t = new Bench(longlight, moved);
      for (let a = 0; a < 720 && !answer; a++) {
        const p = trace(t.c.region.edges, src.x, src.y, (a * Math.PI) / 360, BOUNCES);
        if (contains(moved[0]!.view, src.x, src.y) && lamps.every((l) => lit(p, l.x, l.y, LAMP_R))) answer = { moved, a: (a * Math.PI) / 360 };
      }
    }
    expect(answer).not.toBeNull();
    b.windows(answer!.moved);
    b.drag('', src.x + Math.cos(answer!.a) * 50, src.y + Math.sin(answer!.a) * 50, src.x + Math.cos(answer!.a) * 80, src.y + Math.sin(answer!.a) * 80);
    expect(b.run(5, () => b.meta.state === 'won')).toBe(true);
    expect(b.meta.score).toBeGreaterThan(0);
    expect(b.run(5, () => b.meta.state === 'play' && b.meta.level === 2)).toBe(true);
  });
});

describe("don't blink", () => {
  it('ends after about two seconds out of sight', () => {
    const b = new Bench(blink, three());
    b.act('start');
    b.run(0.2);
    b.windows([win('z', -5000, 0, 200, 200)]);
    const t = b.c.t;
    expect(b.run(6, () => b.meta.state === 'over')).toBe(true);
    expect(b.c.t - t).toBeGreaterThan(1.5);
    expect(b.c.t - t).toBeLessThan(3);
    b.act('start');
    expect(b.meta).toMatchObject({ state: 'play', score: 0 });
  });

  it('can be survived by following, and pays a multiplier for hand-overs', () => {
    const b = new Bench(blink, [win('a', 100, 100, 400, 300), win('b', 700, 100, 400, 300)]);
    b.act('start');
    for (let i = 0; i < 60 * 40; i++) {
      const e = b.w.of(Kind.Comet)[0]!;
      const on = Math.floor(i / 120) % 2;
      const box = (id: string, me: boolean) => (me ? win(id, e.x - 200, e.y - 150, 400, 300) : win(id, e.x + 600, e.y - 150, 400, 300));
      b.windows([box('a', on === 0), box('b', on === 1)]);
      b.run(1 / 60);
    }
    expect(b.meta.state).toBe('play');
    expect(b.meta.combo).toBe(12);
    expect(b.meta.score).toBeGreaterThan(1000);
  });

  it('pays more for less glass', () => {
    expect(glassBonus(0.05)).toBeGreaterThan(glassBonus(0.4));
    expect(glassBonus(1)).toBe(0);
  });
});

describe('loop', () => {
  /** Put one portal under the hopper and one facing the cup, using nothing but drags. */
  const solve = (b: Bench) => {
    const hop = b.w.of(Kind.Source)[0]!;
    const cup = b.w.of(Kind.Goal)[0]!;
    const home = b.c.aps.find((a) => contains(a.view, hop.x, hop.y))!.view;
    for (const p of b.w.of(Kind.Portal)) b.w.remove(p.id);
    for (const e of b.w.of(Kind.Bar)) if (!(e.s & 8)) b.drag('erase', e.x, e.y, e.x, e.y);
    const fall = home.y + home.h * 0.72;
    b.drag('portal', hop.x, fall, hop.x, fall - 60);
    const ux = Math.sin(cup.a);
    const uy = -Math.cos(cup.a);
    const x = cup.x + ux * 112;
    const y = cup.y + uy * 112;
    b.drag('portal', x, y, x - ux * 60, y - uy * 60);
  };

  it.each([
    ['one window', () => [win('a', 60, 110, 1300, 820)]],
    ['two windows far apart', () => [win('a', 40, 147, 760, 613), win('b', 930, 157, 600, 560)]],
  ])('every cup can be filled with %s', (_, make) => {
    const b = new Bench(loop, make());
    for (let level = 1; level <= 7; level++) {
      expect(b.meta.level).toBe(level);
      if (level > 1) solve(b);
      expect(b.run(60, () => b.meta.level > level), `level ${level}`).toBe(true);
    }
  });

  it('keeps working while its windows move and resize', () => {
    const b = new Bench(loop, [win('a', 40, 147, 760, 613), win('b', 930, 157, 600, 560)]);
    b.run(1);
    b.windows([win('a', 300, 60, 500, 760), win('b', 950, 300, 480, 600)]);
    expect(b.run(30, () => b.meta.level > 1)).toBe(true);
  });

  it('lets portals be dragged to another window', () => {
    const b = new Bench(loop, [win('a', 0, 100, 600, 600), win('b', 900, 100, 600, 600)]);
    b.run(0.1);
    const p = b.w.of(Kind.Portal)[0]!;
    b.drag('portal', p.x, p.y, 1000, 300);
    b.run(0.1);
    expect(p.x).toBe(1000);
    b.windows([win('a', 0, 100, 600, 600), win('b', 950, 100, 600, 600)]);
    b.run(0.1);
    expect(p.x).toBeCloseTo(1050);
  });

  it('does not play itself after level one', () => {
    const b = new Bench(loop, [win('a', 60, 110, 1300, 820)]);
    b.act('skip');
    for (const p of b.w.of(Kind.Portal)) b.w.remove(p.id);
    expect(b.run(30, () => b.meta.level > 2)).toBe(false);
  });
});

describe('chime', () => {
  it('maps the desktop to music', () => {
    expect(beatsFor(300)).toBe(1);
    expect(beatsFor(1200)).toBe(4);
    expect(noteAt(0, SCREEN)).toBe(14);
    expect(noteAt(999, SCREEN)).toBe(0);
    expect(hertz(5) / hertz(0)).toBeCloseTo(2);
  });

  it('changes its tune when a window moves', () => {
    const tune = (x: number) => {
      const b = new Bench(chime, [win('a', 0, 100, 500, 400), win('b', x, 100, 700, 700)], { seed: 2 });
      for (const e of b.w.of(Kind.Bell)) b.w.remove(e.id);
      for (let i = 0; i < 5; i++) b.w.spawn(Kind.Bell, { x: 200 + i * 220, y: 200 + i * 90, r: 23, q: -100 });
      b.fx.length = 0;
      b.c.t = 1000;
      const notes: string[] = [];
      for (let i = 0; i < 600; i++) {
        b.run(1 / 60);
        for (const f of b.fx.splice(0)) if (f.snd === 'note') notes.push(`${i}:${f.f!.toFixed(0)}`);
      }
      return notes;
    };
    const here = tune(600);
    expect(here.length).toBeGreaterThan(10);
    expect(tune(600)).toEqual(here);
    expect(tune(850)).not.toEqual(here);
  });

  it('does not pile up waves', () => {
    const b = new Bench(chime, three());
    b.run(60);
    expect(b.w.of(Kind.Wave).length).toBeLessThan(40);
  });
});

describe('drift', () => {
  it('keeps its planets for two minutes and pulls them toward windows', () => {
    const b = new Bench(drift, three());
    const n = b.w.of(Kind.Planet).length;
    b.run(120);
    expect(b.w.of(Kind.Planet).length).toBe(n);
    for (const e of b.w.of(Kind.Planet)) expect(contains(SCREEN, e.x, e.y, 500), `${cx(SCREEN)},${cy(SCREEN)} ${e.x | 0},${e.y | 0}`).toBe(true);
  });
});
