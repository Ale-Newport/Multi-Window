import { clamp, contains, cx, cy, type Rect } from '../core/math';
import { local, through } from '../physics/portal';
import { Shape } from '../render/draw';
import { Ink } from '../render/prints';
import { Kind, type Entity } from '../sim/world';
import type { PointerState, ViewCtx } from './types';

/** Drawing shared by several experiences. */

const noise = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};

export function nearestPointer(v: Pick<ViewCtx, 'pointers'>, x: number, y: number, reach = 1400): PointerState | null {
  let best: PointerState | null = null;
  let bd = reach;
  for (const p of v.pointers.values()) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

/** Unit-ish vector toward whatever this thing is looking at: a cursor in any window, or a daydream. */
export function gaze(v: ViewCtx, x: number, y: number, id: number): [number, number] {
  const p = nearestPointer(v, x, y);
  const dx = p ? p.x - x : Math.sin(v.t * 0.5 + id * 2.1) * 80;
  const dy = p ? p.y - y : Math.cos(v.t * 0.37 + id * 1.3) * 60;
  const d = Math.hypot(dx, dy) || 1;
  const m = Math.min(1, d / 60) / d;
  return [dx * m, dy * m];
}

export function eyes(v: ViewCtx, x: number, y: number, a: number, size: number, gap: number, id: number, count = 2) {
  const [gx, gy] = gaze(v, x, y, id);
  const c = Math.cos(-a);
  const s = Math.sin(-a);
  const blink = (v.t * 0.19 + noise(id)) % 1 < 0.022 ? 1 : 0;
  for (let i = 0; i < count; i++) {
    const off = count === 1 ? 0 : (i ? 1 : -1) * gap;
    v.d.shape(Shape.Eye, x + Math.cos(a) * off, y + Math.sin(a) * off, size, size, { a, ink: Ink.White, ink2: Ink.Black, p0: gx * c - gy * s, p1: gx * s + gy * c, p2: blink });
  }
}

function body(v: ViewCtx, e: Entity, x: number, y: number, a: number) {
  const { d } = v;
  if (e.k === Kind.Crate) {
    d.shape(Shape.Box, x, y, e.r, e.h, { a, ink: e.c, ink2: Ink.Black, p0: 5, p1: 0.6 });
    if (Math.min(e.r, e.h) > 15) eyes(v, x, y, a, Math.min(e.r, e.h) * 0.26, Math.min(e.r, e.h) * 0.38, e.id);
    return;
  }
  if (e.k === Kind.Critter) {
    const hop = clamp(-e.vy / 700, -0.25, 0.3);
    const w = e.r * (1 - hop * 0.5);
    const h = e.r * (1 + hop);
    const c = Math.cos(a);
    const s = Math.sin(a);
    for (const k of [-1, 1]) {
      d.shape(Shape.Star, x + c * k * w * 0.62 + s * h * 0.8, y + s * k * w * 0.62 - c * h * 0.8, e.r * 0.5, e.r * 0.5, { a: a - Math.PI / 2 + k * 0.35, ink: e.c, p0: 3, p1: 0.5 });
      d.shape(Shape.Bar, x + c * k * w * 0.45 - s * h * 0.95, y + s * k * w * 0.45 + c * h * 0.95, e.r * 0.3, e.r * 0.16, { a, ink: Ink.Line });
    }
    d.shape(Shape.Disc, x, y, e.r, e.r, { a, ink: e.c, ink2: Ink.Black, p0: 0.65 });
    eyes(v, x + s * e.r * 0.12, y - c * e.r * 0.12, a, e.r * 0.44, 0, e.id, 1);
    return;
  }
  d.shape(Shape.Disc, x, y, e.r, e.r, { ink: e.c, ink2: Ink.Black, p0: 0.7 });
  if (e.r > 12) eyes(v, x, y, a, e.r * 0.27, e.r * 0.36, e.id, e.id % 5 === 0 ? 1 : 2);
}

/** Draws a body; if it is halfway through a portal, draws each half where it belongs. */
export function solid(v: ViewCtx, e: Entity, portals: Entity[]) {
  if (e.s & 1) {
    // On its way back to a window: streaking behind the desktop.
    const sp = Math.hypot(e.vx, e.vy) || 1;
    v.d.shape(Shape.Tail, e.rx - (e.vx / sp) * 60, e.ry - (e.vy / sp) * 60, 70, e.r, { a: Math.atan2(e.vy, e.vx), ink: e.c, p0: 1 });
  }
  for (const p of portals) {
    const z = p.q ? v.w.get(p.q) : undefined;
    if (!z) continue;
    const l = local({ x: p.rx, y: p.ry, a: p.a, h: p.h }, e.rx, e.ry);
    if (Math.abs(l.n) > e.r * 1.5 || Math.abs(l.t) > p.h) continue;
    const side = l.n >= 0 ? 1 : -1;
    const cut = (m: Entity) => {
      const nx = Math.cos(m.a) * side;
      const ny = Math.sin(m.a) * side;
      return { nx, ny, d: m.rx * nx + m.ry * ny };
    };
    v.d.clip = cut(p);
    body(v, e, e.rx, e.ry, e.ra);
    const o = through({ ...p, x: p.rx, y: p.ry }, { ...z, x: z.rx, y: z.ry }, { x: e.rx, y: e.ry, vx: 0, vy: 0, a: e.ra });
    v.d.clip = cut(z);
    body(v, e, o.x, o.y, o.a);
    v.d.clip = null;
    return;
  }
  body(v, e, e.rx, e.ry, e.ra);
}

export function portal(v: ViewCtx, e: Entity) {
  const { d } = v;
  const ink = e.c;
  const open = e.q ? 1 : 0.55 + 0.1 * Math.sin(v.t * 5);
  d.shape(Shape.Halo, e.rx, e.ry, 74, e.h * 1.5, { a: e.a, ink, p0: 0.55 * open });
  d.shape(Shape.Portal, e.rx, e.ry, 15 * open + 3, e.h, { a: e.a, ink, ink2: Ink.Black, p0: v.reduced ? 0 : (v.t % 60) * (e.id % 2 ? 1 : -1), p1: e.p });
  // Chevrons show which way is out.
  const nx = Math.cos(e.a);
  const ny = Math.sin(e.a);
  for (let i = 0; i < 2; i++) {
    const k = (v.t * 0.9 + i * 0.5) % 1;
    d.shape(Shape.Star, e.rx + nx * (24 + k * 26), e.ry + ny * (24 + k * 26), 6, 6, { a: e.a, ink, p0: 3, p1: 0.5, alpha: (1 - k) * open });
  }
}

export function spring(v: ViewCtx, e: Entity) {
  const a = v.w.get(e.p);
  const b = v.w.get(e.q);
  if (!a || !b) return;
  const dx = b.rx - a.rx;
  const dy = b.ry - a.ry;
  const len = Math.hypot(dx, dy) || 1;
  const n = 11;
  const amp = clamp(12 * (e.r / len), 3, 16);
  let px = a.rx;
  let py = a.ry;
  for (let i = 1; i <= n; i++) {
    const k = i / n;
    const s = i === n ? 0 : (i % 2 ? 1 : -1) * amp;
    const x = a.rx + dx * k - (dy / len) * s;
    const y = a.ry + dy * k + (dx / len) * s;
    v.d.line(px, py, x, y, 3.5, { ink: Ink.Line });
    px = x;
    py = y;
  }
}

export function well(v: ViewCtx, e: Entity) {
  const pull = e.p > 0;
  v.d.pull(e.rx, e.ry, e.p * 0.9, 90);
  const beat = v.reduced ? 0.5 : (v.t * 0.8) % 1;
  for (let i = 0; i < 3; i++) {
    const k = (beat + i / 3) % 1;
    const R = 18 + (pull ? 1 - k : k) * 80;
    v.d.shape(Shape.Ring, e.rx, e.ry, R, R, { ink: pull ? Ink.B : Ink.A, p0: 2.5, alpha: pull ? k : 1 - k });
  }
  v.d.shape(pull ? Shape.Disc : Shape.Star, e.rx, e.ry, 17, 17, { ink: pull ? Ink.Black : Ink.A, ink2: Ink.Line, p0: pull ? 0.5 : 9, p1: 0.6, a: v.t * 0.6 });
}

/** Room walls where the glass is shut, and marks where two windows have opened into each other. */
export function room(v: ViewCtx, ink: number = Ink.Line) {
  for (const e of v.region.edges) v.d.line(e.x1, e.y1, e.x2, e.y2, 9, { ink });
  for (let i = v.region.views; i < v.region.rects.length; i++) {
    const r = v.region.rects[i]!;
    const flat = v.aps.some((a) => Math.abs(a.view.x + a.view.w - r.x) < 1 && r.y >= a.view.y - 1 && r.y + r.h <= a.view.y + a.view.h + 1);
    const k = v.reduced ? 0 : Math.sin(v.t * 4) * 3;
    if (flat) for (const x of [r.x - 16 - k, r.x + r.w + 16 + k]) v.d.shape(Shape.Door, x, cy(r), 12, 11, { ink });
    else for (const y of [r.y - 16 - k, r.y + r.h + 16 + k]) v.d.shape(Shape.Door, cx(r), y, 12, 11, { a: Math.PI / 2, ink });
  }
}

/** At the edge of each hole that cannot see a thing, an arrow toward it. */
export function pointTo(v: ViewCtx, x: number, y: number, ink: number, progress = 0) {
  if (v.aps.some((a) => contains(a.view, x, y))) return;
  for (const a of v.aps) {
    if (a.win !== v.me) continue;
    const r = a.view;
    const dx = x - cx(r);
    const dy = y - cy(r);
    const pad = Math.min(34, r.w / 4, r.h / 4);
    const k = Math.min((r.w / 2 - pad) / Math.max(1, Math.abs(dx)), (r.h / 2 - pad) / Math.max(1, Math.abs(dy)));
    const px = cx(r) + dx * k;
    const py = cy(r) + dy * k;
    const bob = v.reduced ? 0 : Math.sin(v.t * 7) * 3;
    const ang = Math.atan2(dy, dx);
    v.d.shape(Shape.Disc, px, py, 19, 19, { ink: Ink.White, ink2: Ink.White });
    v.d.shape(Shape.Star, px + Math.cos(ang) * bob, py + Math.sin(ang) * bob, 13, 13, { a: ang, ink, p0: 3, p1: 0.5 });
    if (progress > 0) v.d.shape(Shape.Arc, px, py, 25, 25, { ink: Ink.Pink, p0: 1 - progress, p1: 5 });
  }
}

/** Share of the arena you can currently see, 0..1. */
export function coverage(arena: Rect, rects: readonly Rect[]): number {
  const nx = 48;
  const ny = 30;
  let n = 0;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const x = arena.x + ((i + 0.5) / nx) * arena.w;
      const y = arena.y + ((j + 0.5) / ny) * arena.h;
      if (rects.some((r) => contains(r, x, y))) n++;
    }
  return n / (nx * ny);
}
