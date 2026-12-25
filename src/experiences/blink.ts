import { TAU, clamp, contains, cx, cy } from '../core/math';
import { load, save } from '../core/store';
import type { Input } from '../net/protocol';
import { Back, Shape } from '../render/draw';
import { Ink } from '../render/prints';
import { Kind, type Entity, type World } from '../sim/world';
import { comet } from './drift';
import { coverage, eyes, pointTo } from './parts';
import type { Experience, Sim, SimCtx } from './types';

/*
 * Don't Blink. The comet is only real while somebody is watching it. It crosses the whole
 * desktop; you keep it inside your windows by moving them. Less glass means more points.
 */
interface Meta {
  state: 'ready' | 'play' | 'over';
  score: number;
  best: number;
  record: boolean;
  combo: number;
  top: number;
  blind: number;
  cover: number;
  embers: number;
}

const START = 5.6; // seconds to cross the arena corner to corner
const COMBO_KEEP = 0.45;

/** Points are worth more the less of the desktop you can see. */
export const glassBonus = (cover: number) => clamp(3.2 - cover * 4.4, 0, 3);

export function steer(e: { x: number; y: number; vx: number; vy: number }, moons: readonly { x: number; y: number; r: number }[], speed: number, dt: number) {
  for (const m of moons) {
    const dx = m.x - e.x;
    const dy = m.y - e.y;
    const d2 = dx * dx + dy * dy + 3600;
    const f = (m.r * 62_000) / (d2 * Math.sqrt(d2));
    e.vx += dx * f * dt * speed * 0.016;
    e.vy += dy * f * dt * speed * 0.016;
  }
  const v = Math.hypot(e.vx, e.vy) || 1;
  e.vx *= speed / v;
  e.vy *= speed / v;
  e.x += e.vx * dt;
  e.y += e.vy * dt;
}

class BlinkSim implements Sim {
  private seenIn = '';
  private coverAt = 0;
  private age = 0; // seconds into the round
  private tick = 0;

  constructor(
    private c: SimCtx,
    fresh: boolean,
  ) {
    if (fresh) this.reset('ready');
  }
  private get m() {
    return this.c.w.meta as unknown as Meta;
  }

  private reset(state: Meta['state']) {
    const { w, arena, rand, aps } = this.c;
    for (const e of [...w.list]) w.remove(e.id);
    Object.assign(w.meta, { state, score: 0, best: load('best:blink', 0), record: false, combo: 1, top: 1, blind: 0, embers: 0 } satisfies Omit<Meta, 'cover'>);
    this.age = 0;
    this.seenIn = '';
    this.measure();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + rand();
      w.spawn(Kind.Planet, { x: cx(arena) + Math.cos(a) * arena.w * 0.27, y: cy(arena) + Math.sin(a) * arena.h * 0.27, r: 26 + rand() * 20, c: [Ink.A, Ink.B, Ink.Line][i]!, p: i, q: i });
    }
    // Always begins inside a window, so nobody loses before they have seen it.
    const home = aps.length ? [...aps].sort((a, b) => b.view.w * b.view.h - a.view.w * a.view.h)[0]!.view : arena;
    const a = rand() * TAU;
    w.spawn(Kind.Comet, { x: cx(home), y: cy(home), vx: Math.cos(a), vy: Math.sin(a), r: 17, c: Ink.A });
    for (let i = 0; i < 4; i++) this.ember();
  }

  private ember() {
    const { w, arena, rand } = this.c;
    w.spawn(Kind.Ember, { x: arena.x + 50 + rand() * (arena.w - 100), y: arena.y + 50 + rand() * (arena.h - 100), r: 11, c: Ink.B, a: rand() * TAU });
  }

  input(_: string, m: Input) {
    if (m.kind === 'act' && m.act === 'start') {
      this.reset('play');
      this.c.fx({ k: 'ring', x: cx(this.c.arena), y: cy(this.c.arena), c: Ink.B, n: 0, snd: 'pluck', f: 1.5 });
    }
  }

  reshape() {
    if (Math.abs(this.c.t - this.coverAt) > 0.25) this.measure();
  }
  private measure() {
    this.coverAt = this.c.t;
    this.m.cover = coverage(this.c.arena, this.c.region.rects);
  }

  private speed() {
    const { arena, relaxed } = this.c;
    const base = Math.hypot(arena.w, arena.h) / START;
    const age = this.m.state === 'play' ? this.age : 0;
    return base * (relaxed ? 0.55 : 0.8) * Math.min(2.4, 1 + age * (relaxed ? 0.004 : 0.011));
  }

  step(dt: number) {
    this.age += dt;
    const { w, aps, arena, pointers, fx, t, relaxed } = this.c;
    const m = this.m;
    const e = w.of(Kind.Comet)[0];
    if (!e) return;
    if (m.state === 'over') {
      e.vx = e.vy = 0;
      return;
    }
    if (t - this.coverAt > 1) this.measure();
    // Hold the pointer to pull the comet your way.
    for (const p of pointers.values()) {
      if (!p.down) continue;
      const dx = p.x - e.x;
      const dy = p.y - e.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > 520) continue;
      e.vx += (dx / d) * 900 * dt;
      e.vy += (dy / d) * 900 * dt;
    }
    steer(e, w.of(Kind.Planet), this.speed(), dt);
    if ((e.x < arena.x + e.r && e.vx < 0) || (e.x > arena.x + arena.w - e.r && e.vx > 0)) {
      e.vx *= -1;
      fx({ k: '', x: e.x, y: e.y, snd: 'thud', g: 0.4 });
    }
    if ((e.y < arena.y + e.r && e.vy < 0) || (e.y > arena.y + arena.h - e.r && e.vy > 0)) {
      e.vy *= -1;
      fx({ k: '', x: e.x, y: e.y, snd: 'thud', g: 0.4 });
    }
    e.x = clamp(e.x, arena.x, arena.x + arena.w);
    e.y = clamp(e.y, arena.y, arena.y + arena.h);
    if (m.state !== 'play') return;

    const here = aps.filter((a) => contains(a.view, e.x, e.y));
    const limit = relaxed ? 5 : 2.2;
    if (here.length) {
      if (!here.some((a) => a.id === this.seenIn)) {
        if (this.seenIn && m.blind < COMBO_KEEP) {
          // Handed from one window to another without a gap.
          m.combo = Math.min(12, m.combo + 1);
          m.top = Math.max(m.top, m.combo);
          fx({ k: 'ring', x: e.x, y: e.y, c: Ink.B, n: 10, snd: 'pluck', f: Math.pow(2, m.combo / 6) });
        }
        this.seenIn = here[0]!.id;
      }
      m.blind = Math.max(0, m.blind - dt / limit);
      m.score += dt * 10 * glassBonus(m.cover) * m.combo;
    } else {
      m.blind += dt / limit;
      if (m.blind > COMBO_KEEP) m.combo = 1;
      const beat = Math.floor(t * (3 + m.blind * 8));
      if (beat !== this.tick) {
        this.tick = beat;
        fx({ k: '', x: e.x, y: e.y, snd: 'tick', f: 0.6 + m.blind, g: 0.5 + m.blind });
      }
    }
    for (const q of w.of(Kind.Ember)) {
      if (Math.hypot(q.x - e.x, q.y - e.y) > e.r + q.r + 6) continue;
      w.remove(q.id);
      this.ember();
      m.embers++;
      m.score += 50 * m.combo;
      fx({ k: 'star', x: q.x, y: q.y, c: Ink.B, n: 14, snd: 'pluck', f: 2 });
    }
    if (m.blind >= 1) {
      m.state = 'over';
      m.score = Math.floor(m.score);
      m.record = m.score > m.best;
      if (m.record) {
        m.best = m.score;
        save('best:blink', m.score);
      }
      fx({ k: 'join', x: e.x, y: e.y, c: Ink.A, n: 40, snd: 'lose' });
    }
  }
}

const read = (w: World) => w.meta as unknown as Meta;

export const blink: Experience = {
  id: 'blink',
  title: "Don't Blink",
  blurb: 'This comet only exists while you are looking at it.',
  hint: 'Drag your windows to stay ahead of the comet.',
  how: [
    'The comet flies across your whole desktop. Keep it inside a window.',
    'Out of sight for about two seconds and it is gone.',
    'Pass it straight from one window to another to build a multiplier.',
    'The smaller your windows, the more each second is worth.',
    'Hold the pointer down near the comet to pull it, and collect the stars.',
  ],
  kind: 'game',
  needs: 2,
  tint: 4,
  create: (c, fresh) => new BlinkSim(c, fresh),
  view(v) {
    const { d, w, t } = v;
    const m = read(w);
    d.back = Back.Topo;
    const moons = w.of(Kind.Planet);
    for (const e of moons) {
      d.pull(e.rx, e.ry, e.r / 40, e.r * 2);
      d.shape(e.p === 1 ? Shape.Gas : Shape.Disc, e.rx, e.ry, e.r, e.r, { ink: e.c, ink2: e.p === 1 ? Ink.A : Ink.C, p0: e.p === 1 ? 1.3 : 0.9, p1: 0.8 });
      eyes(v, e.rx, e.ry, 0, e.r * 0.26, e.r * 0.36, e.id);
    }
    for (const e of w.of(Kind.Ember)) {
      const s = 1 + 0.14 * Math.sin(t * 4 + e.id);
      d.shape(Shape.Halo, e.rx, e.ry, 30, 30, { ink: e.c, p0: 0.8 });
      d.shape(Shape.Star, e.rx, e.ry, e.r * 1.4 * s, e.r * 1.4 * s, { a: e.a + t * 0.6, ink: e.c, p0: 5, p1: 0.5 });
    }
    const e = w.of(Kind.Comet)[0];
    if (!e) return;
    d.pull(e.rx, e.ry, 0.5, 50);
    if (m.state !== 'over') {
      // Where it is about to be: the same sum the host does.
      const p: Pick<Entity, 'x' | 'y' | 'vx' | 'vy'> = { x: e.rx, y: e.ry, vx: e.vx, vy: e.vy };
      const speed = Math.hypot(e.vx, e.vy);
      const A = v.arena;
      for (let i = 1; i <= 60; i++) {
        steer(p, moons, speed, 1 / 40);
        if ((p.x < A.x + e.r && p.vx < 0) || (p.x > A.x + A.w - e.r && p.vx > 0)) p.vx *= -1;
        if ((p.y < A.y + e.r && p.vy < 0) || (p.y > A.y + A.h - e.r && p.vy > 0)) p.vy *= -1;
        if (i % 4 === 0) d.shape(Shape.Disc, p.x, p.y, 4.4 - i * 0.04, 4.4 - i * 0.04, { ink: Ink.Line, ink2: Ink.Line, alpha: 1 - i / 75 });
      }
      comet(v, e);
      if (m.state === 'play') pointTo(v, e.rx, e.ry, Ink.Pink, m.blind);
    } else {
      eyes(v, e.rx, e.ry, 0, 9, 11, 3);
    }
  },
  hud(w) {
    const m = read(w);
    if (!m.state) return null;
    if (m.state === 'ready')
      return {
        card: {
          title: "Don't blink",
          body: 'The comet only exists while you are looking at it. Move your windows to keep it in view, and hand it from one to the next for a multiplier.',
          actions: [{ label: 'Start', act: 'start' }],
        },
      };
    const stats = [
      { label: 'score', value: String(Math.floor(m.score)) },
      { label: 'multiplier', value: `×${m.combo}` },
      { label: m.cover > 0.6 ? 'too much glass' : 'glass bonus', value: `×${glassBonus(m.cover).toFixed(1)}`, alarm: m.cover > 0.6 },
      { label: 'out of sight', value: '', meter: clamp(m.blind, 0, 1), alarm: m.blind > 0.4 },
    ];
    if (m.state === 'play') return { stats };
    return {
      stats: stats.slice(0, 1),
      card: {
        title: m.record && m.score > 0 ? 'You blinked. Best score yet!' : 'You blinked',
        body: `${m.score} points, ${m.embers} ${m.embers === 1 ? 'star' : 'stars'}, best multiplier ×${m.top}. Your record is ${m.best}.`,
        actions: [{ label: 'Play again', act: 'start' }],
      },
    };
  },
};
