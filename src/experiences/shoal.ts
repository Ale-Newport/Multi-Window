import { TAU, angleTo, clamp, contains, cx, cy, damp, nearestIn } from '../core/math';
import type { Input } from '../net/protocol';
import { Back, Shape } from '../render/draw';
import { Ink } from '../render/prints';
import { Kind, type Entity } from '../sim/world';
import { inRegion, nearestPoint } from '../space/region';
import { eyes } from './parts';
import type { Experience, Sim, SimCtx, ViewCtx } from './types';

/*
 * A closed little food web. Jellies shed motes, minnows eat motes, eels eat minnows, and
 * whatever dies becomes motes again. Nobody is told where to go; light (your windows) and
 * hunger do that.
 */
const MAX_MINNOWS = 78;
const MIN_MINNOWS = 22;
const MAX_MOTES = 60;

class ShoalSim implements Sim {
  private tour = 0;
  private tourAt = 0;
  private lastGulp = 0;
  constructor(
    private c: SimCtx,
    fresh: boolean,
  ) {
    if (!fresh) return;
    for (let i = 0; i < 44; i++) this.minnow();
    for (let i = 0; i < 5; i++) this.at((x, y) => c.w.spawn(Kind.Jelly, { x, y, r: 24 + c.rand() * 22, c: [Ink.A, Ink.B, Ink.Line][i % 3]!, p: c.rand() * TAU, u: 4 + c.rand() * 6 }));
    this.at((x, y) => c.w.spawn(Kind.Eel, { x, y, vx: 60, r: 15, c: Ink.Line, q: 0.4 }));
    for (let i = 0; i < 24; i++) this.at((x, y) => this.mote(x, y));
  }

  private at(fn: (x: number, y: number) => void) {
    const { aps, arena, rand } = this.c;
    const r = aps.length ? aps[(rand() * aps.length) | 0]!.view : arena;
    fn(r.x + (0.1 + 0.8 * rand()) * r.w, r.y + (0.1 + 0.8 * rand()) * r.h);
  }
  private minnow(from?: Entity) {
    const { w, rand } = this.c;
    const make = (x: number, y: number) => {
      const a = rand() * TAU;
      w.spawn(Kind.Minnow, { x, y, vx: Math.cos(a) * 80, vy: Math.sin(a) * 80, r: 9 + rand() * 6, c: from ? from.c : [Ink.A, Ink.B, Ink.Line, Ink.A][(rand() * 4) | 0]!, p: rand() * 6, q: rand() < 0.35 ? 1 : 0, u: 0.4 + rand() * 0.3 });
    };
    if (from) make(from.x, from.y);
    else this.at(make);
  }
  private mote(x: number, y: number) {
    const { w, rand } = this.c;
    if (w.of(Kind.Mote).length >= MAX_MOTES) return;
    w.spawn(Kind.Mote, { x, y, vx: (rand() - 0.5) * 14, vy: 4 + rand() * 9, r: 3 + rand() * 2.5, c: Ink.B });
  }

  input(_: string, m: Input) {
    if (m.kind === 'act' && m.act === 'feed') {
      for (let i = 0; i < 14; i++) this.at((x, y) => this.mote(x, y));
      return;
    }
    if (m.kind !== 'pointer' || m.phase !== 'down') return;
    for (let i = 0; i < 6; i++) this.mote(m.x + (this.c.rand() - 0.5) * 60, m.y + (this.c.rand() - 0.5) * 60);
    this.c.fx({ k: 'pop', x: m.x, y: m.y, c: Ink.B, n: 6, snd: 'pop', f: 0.8, g: 0.6 });
  }

  step(dt: number) {
    const { w, aps, t, rand, pointers, region, bounds, fx } = this.c;
    if (t > this.tourAt) {
      this.tourAt = t + 8 + rand() * 7;
      this.tour++;
    }
    const minnows = w.of(Kind.Minnow);
    const motes = w.of(Kind.Mote);
    const eels = w.of(Kind.Eel);
    const goal = aps.length ? aps[this.tour % aps.length]!.view : null;
    const curious = [...pointers.values()].map((p) => ({ p, sp: Math.hypot(p.vx, p.vy) * Math.exp(-(t - p.t / 1000) * 5) }));

    for (const e of minnows) {
      let ax = 0;
      let ay = 0;
      let nx = 0;
      let ny = 0;
      let mx = 0;
      let my = 0;
      let n = 0;
      for (const o of minnows) {
        if (o === e) continue;
        const dx = o.x - e.x;
        const dy = o.y - e.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > 8100) continue;
        const d = Math.sqrt(d2) || 1;
        if (d < 26) {
          ax -= (dx / d) * (26 - d) * 26;
          ay -= (dy / d) * (26 - d) * 26;
        }
        nx += o.vx;
        ny += o.vy;
        mx += dx;
        my += dy;
        n++;
      }
      if (n) {
        ax += (nx / n - e.vx) * 2.6 + (mx / n) * 1.5;
        ay += (ny / n - e.vy) * 2.6 + (my / n) * 1.5;
      }
      let food: Entity | null = null;
      let fd = 150;
      for (const m of motes) {
        const d = Math.hypot(m.x - e.x, m.y - e.y);
        if (d < fd) {
          fd = d;
          food = m;
        }
      }
      if (food) {
        ax += ((food.x - e.x) / fd) * 300;
        ay += ((food.y - e.y) / fd) * 300;
        if (fd < e.r + food.r && w.remove(food.id)) {
          motes.splice(motes.indexOf(food), 1);
          e.u += 0.16;
        }
      }
      let panic = 0;
      for (const { p, sp } of curious) {
        const dx = p.x - e.x;
        const dy = p.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d > 230) continue;
        // A still hand is interesting. A fast one is a predator.
        if (sp > 520) {
          panic = 1;
          ax -= (dx / d) * 1500;
          ay -= (dy / d) * 1500;
        } else if (sp < 60 && d > 46) {
          ax += (dx / d) * 170;
          ay += (dy / d) * 170;
        }
      }
      for (const q of eels) {
        const dx = q.x - e.x;
        const dy = q.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < 150) {
          panic = 1;
          ax -= (dx / d) * (150 - d) * 13;
          ay -= (dy / d) * (150 - d) * 13;
        }
      }
      for (const a of aps) {
        const s = Math.hypot(a.vx, a.vy);
        if (s > 1100 && contains(a.view, e.x, e.y)) {
          panic = 1;
          ax += (rand() - 0.5) * 5000;
          ay += (rand() - 0.5) * 5000;
        }
      }
      this.seekLight(e, goal, e.id % 5 < 3 ? 90 : 0, (x, y) => {
        ax += x;
        ay += y;
      });
      e.vx += ax * dt;
      e.vy += ay * dt;
      const sp = Math.hypot(e.vx, e.vy) || 1;
      const top = panic ? 330 : 135;
      const want = clamp(sp, 62, top);
      const k = 1 + (want / sp - 1) * damp(panic ? 12 : 4, dt);
      e.vx *= k;
      e.vy *= k;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.a = Math.atan2(e.vy, e.vx);
      e.u -= dt * 0.009;
      if (e.u > 1.1 && minnows.length < MAX_MINNOWS) {
        e.u = 0.5;
        this.minnow(e);
        if (inRegion(region, e.x, e.y)) fx({ k: 'star', x: e.x, y: e.y, c: e.c, n: 5, snd: 'pop', f: 1.5, g: 0.4 });
      } else if (e.u <= 0) {
        w.remove(e.id);
        for (let i = 0; i < 2; i++) this.mote(e.x, e.y);
      }
    }
    if (minnows.length < MIN_MINNOWS && rand() < dt) this.minnow();

    for (const e of w.of(Kind.Jelly)) {
      const before = Math.sin(e.p);
      e.p = (e.p + dt * 2.1) % TAU;
      if (before <= 0 && Math.sin(e.p) > 0) {
        e.vy -= 46;
        e.vx += (rand() - 0.5) * 34;
      }
      e.vy += 21 * dt;
      e.vx *= Math.exp(-0.7 * dt);
      e.vy *= Math.exp(-0.7 * dt);
      this.seekLight(e, null, 0, (x, y) => {
        e.vx += x * dt * 0.3;
        e.vy += y * dt * 0.3;
      });
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      let touched = 0;
      for (const { p } of curious) if (Math.hypot(p.x - e.x, p.y - e.y) < e.r * 1.5) touched = 1;
      if (touched && e.q < 0.1) fx({ k: '', x: e.x, y: e.y, snd: 'pluck', f: 40 / e.r, g: 0.5 });
      e.q += (touched - e.q) * damp(touched ? 9 : 1.4, dt);
      e.u -= dt * (1 + e.q * 5);
      if (e.u <= 0) {
        e.u = 5 + rand() * 5;
        this.mote(e.x, e.y + e.r);
      }
    }

    for (const e of eels) {
      e.q = Math.min(1, e.q + dt * 0.055); // hunger
      let tx = goal ? cx(goal) + Math.sin(t * 0.31 + e.id) * goal.w * 0.4 : e.x;
      let ty = goal ? cy(goal) + Math.sin(t * 0.43) * goal.h * 0.34 : e.y;
      let speed = 95;
      if (e.q > 0.75) {
        let bd = 420;
        for (const m of minnows) {
          const d = Math.hypot(m.x - e.x, m.y - e.y);
          if (d < bd) {
            bd = d;
            tx = m.x;
            ty = m.y;
            speed = 235;
            if (d < 24 && w.remove(m.id)) {
              e.q = 0;
              if (t - this.lastGulp > 0.2) fx({ k: 'pop', x: m.x, y: m.y, c: m.c, n: 9, snd: 'warp', f: 0.5, g: 0.5 });
              this.lastGulp = t;
              for (let i = 0; i < 2; i++) this.mote(m.x, m.y);
            }
          }
        }
      }
      const want = Math.atan2(ty - e.y, tx - e.x);
      const now = Math.atan2(e.vy, e.vx);
      const turn = clamp(angleTo(now, want), -2.4 * dt, 2.4 * dt) + Math.sin(t * 3 + e.id) * 0.5 * dt;
      const sp = Math.hypot(e.vx, e.vy);
      const ns = sp + (speed - sp) * damp(2, dt);
      e.vx = Math.cos(now + turn) * ns;
      e.vy = Math.sin(now + turn) * ns;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.a = now + turn;
    }

    for (const e of motes) {
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      if (!contains(bounds, e.x, e.y, 60) || (!inRegion(region, e.x, e.y, 140) && rand() < dt * 0.2)) w.remove(e.id);
    }
    if (motes.length < 8 && rand() < dt * 0.6) this.at((x, y) => this.mote(x, y));
  }

  /** Windows are the only light down here. */
  private seekLight(e: Entity, goal: { x: number; y: number; w: number; h: number } | null, urge: number, push: (x: number, y: number) => void) {
    const { region } = this.c;
    if (goal && urge) {
      const n = nearestIn(goal, e.x, e.y, 60);
      const d = Math.hypot(n.x - e.x, n.y - e.y);
      if (d > 1) return push(((n.x - e.x) / d) * urge * 2.2, ((n.y - e.y) / d) * urge * 2.2);
    }
    const n = nearestPoint(region, e.x, e.y, 46);
    if (n.ap >= 0 && n.d > 1) {
      const f = Math.min(420, n.d * 6);
      push(((n.x - e.x) / n.d) * f, ((n.y - e.y) / n.d) * f);
    }
  }
}

/** Eel bodies are grown locally in each window by following the head. */
function eel(v: ViewCtx, e: Entity) {
  const chains = (v.local.eels ??= new Map<number, { x: number; y: number }[]>()) as Map<number, { x: number; y: number }[]>;
  let c = chains.get(e.id);
  const N = 22;
  const gap = 11;
  if (!c) {
    c = Array.from({ length: N }, (_, i) => ({ x: e.rx - Math.cos(e.a) * gap * i, y: e.ry - Math.sin(e.a) * gap * i }));
    chains.set(e.id, c);
  }
  if (Math.hypot(c[0]!.x - e.rx, c[0]!.y - e.ry) > 300) c.forEach((q, i) => ((q.x = e.rx - i), (q.y = e.ry)));
  c[0] = { x: e.rx, y: e.ry };
  for (let i = 1; i < N; i++) {
    const a = c[i - 1]!;
    const b = c[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 1;
    b.x = a.x + (dx / d) * gap;
    b.y = a.y + (dy / d) * gap;
  }
  for (let i = N - 1; i > 0; i--) {
    const k = i / N;
    const r = e.r * (0.35 + 0.75 * Math.sin(Math.min(1, 1.15 - k) * Math.PI * 0.62));
    const q = c[i]!;
    const n = c[i - 1]!;
    v.d.shape(Shape.Disc, q.x, q.y, r, r, { ink: i % 4 < 2 ? Ink.Line : Ink.A, ink2: Ink.C, p0: 0.5 });
    if (i % 4 === 2) v.d.shape(Shape.Bar, q.x, q.y, 3, r * 1.5, { a: Math.atan2(n.y - q.y, n.x - q.x), ink: Ink.A });
  }
  v.d.shape(Shape.Disc, e.rx, e.ry, e.r * 1.1, e.r * 1.1, { ink: Ink.Line, ink2: Ink.C, p0: 0.4 });
  eyes(v, e.rx, e.ry, e.a + Math.PI / 2, e.r * 0.36, e.r * 0.6, e.id);
}

function jelly(v: ViewCtx, e: Entity) {
  const lean = clamp(e.vx / 90, -0.5, 0.5);
  if (e.q > 0.05) v.d.shape(Shape.Halo, e.rx, e.ry, e.r * 2.8, e.r * 2.8, { ink: Ink.B, p0: e.q });
  for (let i = -2; i <= 2; i++) {
    let px = e.rx + i * e.r * 0.3;
    let py = e.ry + e.r * 0.2;
    for (let j = 1; j <= 5; j++) {
      const x = e.rx + i * e.r * (0.3 + j * 0.02) + Math.sin(v.t * 2.2 - j * 0.8 + i + e.id) * j * 1.7 - lean * j * 8;
      const y = e.ry + e.r * 0.2 + j * e.r * 0.27 * (1 - 0.1 * Math.sin(e.p)) - Math.abs(i) * j;
      v.d.line(px, py, x, y, 3.4 - j * 0.4, { ink: e.c });
      px = x;
      py = y;
    }
  }
  v.d.shape(Shape.Jelly, e.rx, e.ry, e.r, e.r, { a: lean * 0.6, ink: e.c, ink2: Ink.C, p0: e.p });
  eyes(v, e.rx, e.ry - e.r * 0.12, lean * 0.6, e.r * 0.15, e.r * 0.26, e.id);
}

export const shoal: Experience = {
  id: 'shoal',
  title: 'Shoal',
  blurb: 'Things live behind your desktop. Your windows are their only light.',
  hint: 'Hold your cursor still and they come to look. Tap to scatter food.',
  how: [
    'Keep still and the minnows get curious. Move fast and they bolt.',
    'Tap to drop food. Well-fed minnows multiply.',
    'Jellies glow when you touch them, and shed more food.',
    'The eel hunts when it is hungry. Shake a window and everyone panics.',
    'Follow any window over to where they are heading: they cross the dark to reach the light.',
  ],
  kind: 'world',
  needs: 1,
  tint: 3,
  buttons: [{ act: 'feed', label: 'Scatter food' }],
  create: (c, fresh) => new ShoalSim(c, fresh),
  view(v) {
    const { d, w } = v;
    d.back = Back.Water;
    for (const p of v.pointers.values()) d.pull(p.x, p.y, 0.35, 60);
    for (const e of w.list) if (e.k === Kind.Mote) d.shape(Shape.Star, e.rx, e.ry, e.r * 1.4, e.r * 1.4, { a: v.t + e.id, ink: e.c, p0: 4, p1: 0.5 });
    for (const e of w.list) if (e.k === Kind.Jelly) jelly(v, e);
    for (const e of w.list) {
      if (e.k !== Kind.Minnow) continue;
      const sp = Math.hypot(e.vx, e.vy);
      d.shape(Shape.Fish, e.rx, e.ry, e.r * 1.6, e.r, { a: e.ra, ink: e.c, ink2: e.c === Ink.Line ? Ink.A : Ink.Line, p0: (v.t * (sp > 180 ? 22 : 11) + e.id) % TAU, p1: e.q });
      const ex = Math.cos(e.ra) * e.r * 0.72;
      const ey = Math.sin(e.ra) * e.r * 0.72;
      d.shape(Shape.Disc, e.rx + ex, e.ry + ey, 1.9, 1.9, { ink: Ink.Black });
    }
    for (const e of w.list) if (e.k === Kind.Eel) eel(v, e);
  },
  hud(w) {
    const n = (k: number) => String(w.of(k).length);
    return { stats: [{ label: 'minnows', value: n(Kind.Minnow) }, { label: 'jellies', value: n(Kind.Jelly) }, { label: 'food', value: n(Kind.Mote) }] };
  },
};
