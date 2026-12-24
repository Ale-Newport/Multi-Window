import { TAU, clamp, cx, cy, damp, inset, nearestIn, union } from '../core/math';
import type { Input } from '../net/protocol';
import { Back, Shape } from '../render/draw';
import { Ink } from '../render/prints';
import { Kind, type Entity } from '../sim/world';
import { inRegion } from '../space/region';
import { eyes } from './parts';
import type { Experience, Sim, SimCtx, ViewCtx } from './types';

const SUN = 5.2e6;
const COURIER = 1;
const FREE = 2;
const HELD = 4;

class DriftSim implements Sim {
  private held = new Map<string, { id: number; at: number; px: number; py: number }>();
  private stop = 0;
  private lastBump = 0;

  constructor(
    private c: SimCtx,
    fresh: boolean,
  ) {
    if (fresh) this.populate();
    for (const e of c.w.list) e.s &= ~HELD;
    for (const e of c.w.of(Kind.Well)) c.w.remove(e.id);
  }

  private populate() {
    const { w, aps, arena } = this.c;
    const home = aps.length ? union(aps.map((a) => a.view)) : arena;
    const ox = cx(home);
    const oy = cy(home);
    w.spawn(Kind.Star, { x: ox, y: oy, r: 46, c: Ink.B });
    const reach = clamp(Math.min(home.w, home.h) * 0.5, 170, 460);
    const kinds: [number, number, number, number][] = [
      // orbit fraction, radius, ink, style (0 plain, 1 banded, 2 ringed, 3 looks at you)
      [0.52, 17, Ink.A, 0],
      [0.78, 27, Ink.Line, 1],
      [1.05, 20, Ink.B, 3],
      [1.4, 38, Ink.A, 2],
      [1.85, 24, Ink.C, 1],
      [2.3, 31, Ink.Line, 3],
      [2.7, 21, Ink.A, 1],
    ];
    kinds.forEach(([f, r, ink, style], i) => {
      const a = i * 2.4 + 0.6;
      const R = reach * f;
      const v = Math.sqrt((SUN * R * R) / Math.pow(R * R + 60 * 60, 1.5));
      w.spawn(Kind.Planet, { x: ox + Math.cos(a) * R, y: oy + Math.sin(a) * R * 0.8, vx: -Math.sin(a) * v, vy: Math.cos(a) * v, r, c: ink, p: style, q: i * 1.7, a: 0.3 });
    });
    w.spawn(Kind.Comet, { x: ox - reach, y: oy - reach * 0.5, vx: 300, vy: 0, r: 13, c: Ink.A, s: COURIER });
  }

  input(from: string, m: Input) {
    if (m.kind !== 'pointer') return;
    const { w, t } = this.c;
    const h = this.held.get(from);
    if (m.phase === 'down') {
      let best: Entity | null = null;
      let bd = 26;
      for (const e of w.list) {
        if (e.k !== Kind.Planet && e.k !== Kind.Star) continue;
        const d = Math.hypot(e.x - m.x, e.y - m.y) - e.r;
        if (d < bd) {
          bd = d;
          best = e;
        }
      }
      if (best) best.s |= HELD;
      else best = w.spawn(Kind.Well, { x: m.x, y: m.y, r: 20, p: 0.01 });
      this.held.set(from, { id: best.id, at: t, px: m.x, py: m.y });
    } else if (m.phase === 'move' && h) {
      h.px = m.x;
      h.py = m.y;
    } else if ((m.phase === 'up' || m.phase === 'leave') && h) this.letGo(from);
  }

  private letGo(from: string) {
    const h = this.held.get(from)!;
    this.held.delete(from);
    const { w, t, fx, pointers } = this.c;
    const e = w.get(h.id);
    if (!e) return;
    const p = pointers.get(from);
    const vx = clamp(p?.vx ?? 0, -1400, 1400);
    const vy = clamp(p?.vy ?? 0, -1400, 1400);
    if (e.k !== Kind.Well) {
      e.s &= ~HELD;
      e.vx = vx * 0.6;
      e.vy = vy * 0.6;
      fx({ k: '', x: e.x, y: e.y, snd: 'pluck', f: 30 / e.r });
      return;
    }
    w.remove(e.id);
    const held = t - h.at;
    if (held < 0.32) {
      // A tap, or a flick: launch a comet.
      const slow = Math.hypot(vx, vy) < 120;
      const a = Math.random() * TAU;
      const comets = w.of(Kind.Comet).filter((q) => q.s & FREE);
      if (comets.length >= 14) w.remove(comets[0]!.id);
      w.spawn(Kind.Comet, { x: h.px, y: h.py, vx: slow ? Math.cos(a) * 260 : vx * 0.7, vy: slow ? Math.sin(a) * 260 : vy * 0.7, r: 7 + Math.random() * 5, c: [Ink.A, Ink.B, Ink.Line][(Math.random() * 3) | 0]!, s: FREE, u: t % 1e4 });
      fx({ k: 'star', x: h.px, y: h.py, c: Ink.B, n: 8, snd: 'pluck', f: 1.5 });
    } else {
      // A long press gathers gravity; letting go lets it all out.
      const power = Math.min(1, e.p);
      for (const q of w.list) {
        if (q.k !== Kind.Planet && q.k !== Kind.Comet) continue;
        const dx = q.x - e.x;
        const dy = q.y - e.y;
        const d = Math.hypot(dx, dy) || 1;
        const f = (power * 620 * 200) / (d + 200);
        q.vx += (dx / d) * f;
        q.vy += (dy / d) * f;
      }
      fx({ k: 'join', x: e.x, y: e.y, c: Ink.A, n: Math.round(20 + power * 40), snd: 'drum', f: 0.8, g: 1 });
    }
  }

  step(dt: number) {
    const { w, aps, bounds, t, region, pointers } = this.c;
    const suns = w.of(Kind.Star);
    const wells = w.of(Kind.Well);
    const planets = w.of(Kind.Planet);
    for (const [who, h] of this.held) {
      if (!pointers.has(who)) {
        this.letGo(who);
        continue;
      }
      const e = w.get(h.id);
      if (!e) {
        this.held.delete(who);
        continue;
      }
      const k = damp(20, dt);
      const nx = e.x + (h.px - e.x) * k;
      const ny = e.y + (h.py - e.y) * k;
      e.vx = (nx - e.x) / dt;
      e.vy = (ny - e.y) / dt;
      e.x = nx;
      e.y = ny;
      if (e.k === Kind.Well) e.p = Math.min(1.6, (t - h.at) * 0.9);
    }
    const room = inset(bounds, 30);
    for (const e of w.list) {
      if (e.s & HELD || e.k === Kind.Well) continue;
      if (e.k === Kind.Star) {
        // The sun drifts to the middle of whatever you have open.
        const mid = aps.length ? union(aps.map((a) => a.view)) : bounds;
        const k = damp(0.12, dt);
        e.vx = ((cx(mid) - e.x) * k) / dt;
        e.vy = ((cy(mid) - e.y) * k) / dt;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        continue;
      }
      if (e.k !== Kind.Planet && e.k !== Kind.Comet) continue;
      let ax = 0;
      let ay = 0;
      const pull = (x: number, y: number, gm: number, soft: number) => {
        const dx = x - e.x;
        const dy = y - e.y;
        const f = gm / Math.pow(dx * dx + dy * dy + soft * soft, 1.5);
        ax += dx * f;
        ay += dy * f;
      };
      const courier = e.s === COURIER;
      if (!courier) for (const s of suns) pull(s.x, s.y, SUN, 60);
      for (const s of wells) pull(s.x, s.y, s.p * SUN * 2.4, 70);
      // Windows have mass: the bigger the window, the harder it pulls.
      if (!courier && aps.length > 1) for (const a of aps) pull(cx(a.view), cy(a.view), SUN * 0.3 * Math.min(1.4, (a.view.w * a.view.h) / 480_000), 130);
      if (courier) this.tour(e, dt);
      else {
        // Orbits that decay or run away are dull: nudge the speed back toward a lively one.
        const sp = Math.hypot(e.vx, e.vy) || 1;
        const sun = suns[0];
        const R = sun ? Math.hypot(sun.x - e.x, sun.y - e.y) : 300;
        const want = clamp(Math.sqrt(SUN / Math.max(R, 90)), 60, 260);
        const lim = e.k === Kind.Comet ? 0.15 : 0.35;
        const f = 1 + ((want - sp) / sp) * damp(lim, dt);
        e.vx *= f;
        e.vy *= f;
      }
      const n = nearestIn(room, e.x, e.y);
      ax += (n.x - e.x) * 3;
      ay += (n.y - e.y) * 3;
      e.vx += ax * dt;
      e.vy += ay * dt;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      if (e.k === Kind.Comet && e.s & FREE && ((t % 1e4) - e.u + 1e4) % 1e4 > 40) w.remove(e.id);
    }
    this.bump(planets, suns);
    void region;
  }

  private bump(planets: Entity[], suns: Entity[]) {
    const { t, fx, region } = this.c;
    const all = [...suns, ...planets];
    for (let i = 0; i < all.length; i++)
      for (let j = Math.max(i + 1, suns.length); j < all.length; j++) {
        const a = all[i]!;
        const b = all[j]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        const min = a.r + b.r + 4;
        if (d >= min) continue;
        const nx = dx / d;
        const ny = dy / d;
        const v = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        const ma = a.k === Kind.Star ? 1e6 : a.r * a.r;
        const mb = b.r * b.r;
        const push = min - d;
        b.x += nx * push * (ma / (ma + mb));
        b.y += ny * push * (ma / (ma + mb));
        if (v < 0) {
          const imp = (-1.7 * v) / (1 / ma + 1 / mb);
          a.vx -= (nx * imp) / ma;
          a.vy -= (ny * imp) / ma;
          b.vx += (nx * imp) / mb;
          b.vy += (ny * imp) / mb;
          if (v < -30 && t - this.lastBump > 0.12) {
            this.lastBump = t;
            const px = a.x + nx * a.r;
            const py = a.y + ny * a.r;
            if (inRegion(region, px, py)) fx({ k: 'pop', x: px, y: py, c: b.c, n: 9, snd: 'pluck', f: clamp(26 / b.r, 0.5, 2), g: 0.6 });
          }
        }
      }
  }

  /** The courier visits every window in turn. It is how you know they share one sky. */
  private tour(e: Entity, dt: number) {
    const { aps, t } = this.c;
    if (!aps.length) return;
    let tx: number;
    let ty: number;
    if (aps.length === 1) {
      const v = aps[0]!.view;
      tx = cx(v) + Math.sin(t * 0.7) * v.w * 0.42;
      ty = cy(v) + Math.sin(t * 1.13) * v.h * 0.36;
    } else {
      const v = aps[this.stop % aps.length]!.view;
      const side = this.stop % 2 ? 1 : -1;
      tx = cx(v) + side * v.w * 0.12;
      ty = cy(v) - side * v.h * 0.16;
      if (Math.hypot(tx - e.x, ty - e.y) < Math.max(40, Math.min(v.w, v.h) * 0.2)) this.stop = (this.stop + 1) % aps.length;
    }
    const dx = tx - e.x;
    const dy = ty - e.y;
    const d = Math.hypot(dx, dy) || 1;
    const speed = clamp(d * 1.6, 210, 620);
    const k = damp(2.6, dt);
    e.vx += ((dx / d) * speed - e.vx) * k;
    e.vy += ((dy / d) * speed - e.vy) * k;
  }
}

export function comet(v: ViewCtx, e: Entity, looks = true) {
  const sp = Math.hypot(e.vx, e.vy);
  const a = Math.atan2(e.vy, e.vx);
  const len = clamp(sp * 0.42, 26, 230);
  v.d.shape(Shape.Tail, e.rx - Math.cos(a) * len, e.ry - Math.sin(a) * len, len, e.r * 1.25, { a, ink: e.c, p0: 1 });
  v.d.shape(Shape.Star, e.rx, e.ry, e.r * 1.5, e.r * 1.5, { a: v.t * 1.5, ink: e.c, p0: 8, p1: 0.62 });
  v.d.shape(Shape.Disc, e.rx, e.ry, e.r, e.r, { ink: Ink.White, ink2: e.c, p0: 0.4 });
  if (looks && e.r > 9) eyes(v, e.rx, e.ry, 0, e.r * 0.34, e.r * 0.38, e.id);
}

function planet(v: ViewCtx, e: Entity) {
  const { d } = v;
  const { rx: x, ry: y, r } = e;
  if (e.p === 2) d.shape(Shape.Orbit, x, y, r * 1.95, r * 0.62, { a: -0.35, ink: Ink.Line, p0: 7, p1: 2 });
  if (e.p === 1) d.shape(Shape.Gas, x, y, r, r, { a: 0.3, ink: e.c, ink2: e.c === Ink.Line ? Ink.A : Ink.B, p0: e.q, p1: 0.8 });
  else d.shape(Shape.Disc, x, y, r, r, { ink: e.c, ink2: Ink.Black, p0: 0.72 });
  if (e.p === 3) eyes(v, x, y, 0, r * 0.3, r * 0.4, e.id);
  if (e.p === 2) d.shape(Shape.Orbit, x, y, r * 1.95, r * 0.62, { a: -0.35, ink: Ink.Line, p0: 7, p1: 1 });
  // One moon each for the big ones.
  if (r > 25) {
    const a = v.t * (0.9 + (e.id % 3) * 0.2) + e.id;
    d.shape(Shape.Disc, x + Math.cos(a) * r * 1.9, y + Math.sin(a) * r * 1.2, r * 0.17, r * 0.17, { ink: Ink.Line, ink2: Ink.Black, p0: 0.5 });
  }
}

export const drift: Experience = {
  id: 'drift',
  title: 'Drift',
  blurb: 'A small solar system. Every window you open has gravity.',
  hint: 'Drag a planet and throw it. Tap for a comet. Press and hold to gather gravity.',
  how: [
    'Drag any planet, even from one window into another.',
    'Tap empty space to launch a comet, or flick to aim it.',
    'Press and hold to gather gravity, then let go.',
    'Windows pull too. A bigger window pulls harder, and the contour lines show it.',
  ],
  kind: 'world',
  needs: 1,
  tint: 0,
  create: (c, fresh) => new DriftSim(c, fresh),
  view(v) {
    const { d, w, aps } = v;
    d.back = Back.Topo;
    const many = aps.length > 1;
    for (const a of aps) d.pull(cx(a.view), cy(a.view), many ? 0.55 : 0.2, Math.min(a.view.w, a.view.h) * 0.32);
    for (const e of w.list) {
      if (e.k === Kind.Star) d.pull(e.rx, e.ry, 1.1, 120);
      else if (e.k === Kind.Planet) d.pull(e.rx, e.ry, e.r / 80, e.r * 1.6);
      else if (e.k === Kind.Well) d.pull(e.rx, e.ry, e.p * 1.7, 70);
    }
    for (const e of w.of(Kind.Star)) {
      d.shape(Shape.Halo, e.rx, e.ry, e.r * 3.1, e.r * 3.1, { ink: e.c, p0: 0.8 });
      d.shape(Shape.Star, e.rx, e.ry, e.r * 1.32, e.r * 1.32, { a: v.t * 0.12, ink: Ink.A, p0: 14, p1: 0.8 });
      d.shape(Shape.Disc, e.rx, e.ry, e.r, e.r, { ink: e.c, ink2: Ink.A, p0: 0.6 });
      eyes(v, e.rx, e.ry, 0, e.r * 0.23, e.r * 0.36, e.id);
    }
    for (const e of w.of(Kind.Comet)) comet(v, e);
    for (const e of w.of(Kind.Planet)) planet(v, e);
    for (const e of w.of(Kind.Well)) {
      const R = 10 + e.p * 26;
      d.shape(Shape.Disc, e.rx, e.ry, R, R, { ink: Ink.Black, ink2: Ink.Black });
      d.shape(Shape.Ring, e.rx, e.ry, R + 7, R + 7, { ink: Ink.A, p0: 3 });
    }
  },
};
