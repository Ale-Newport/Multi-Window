import { clamp, contains, rng, type Rect } from '../core/math';
import type { FxEvent } from '../net/protocol';
import { Shape, type Draw } from './draw';
import { Ink } from './prints';

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  w: number;
  r: number;
  ink: number;
  shape: number;
  born: number;
  life: number;
  drag: number;
  fall: number;
}
interface Ripple {
  x: number;
  y: number;
  born: number;
  life: number;
  speed: number;
  ink: number;
  thick: number;
}

const MAX_BITS = 700;

/**
 * Cosmetic bursts. The host announces "a pop happened here" once; every window grows the same
 * particles from the same seed, so debris crosses window borders without being synchronised.
 */
export class Fx {
  private bits: Bit[] = [];
  private pool: Bit[] = [];
  private ripples: Ripple[] = [];
  reduced = false;

  add(e: FxEvent, t: number, view: Rect) {
    if (!e.k) return;
    const near = contains(view, e.x, e.y, 700);
    const c = e.c ?? Ink.Line;
    if (e.k === 'ring' || e.k === 'join' || e.k === 'win') {
      this.ripples.push({ x: e.x, y: e.y, born: t, life: e.k === 'ring' ? 0.9 : 1.9, speed: e.k === 'ring' ? 420 : 1100, ink: c, thick: e.k === 'ring' ? 40 : 120 });
      if (this.ripples.length > 24) this.ripples.shift();
    }
    if (!near) return;
    const rand = rng(((e.x * 73856093) ^ (e.y * 19349663) ^ ((e.n ?? 0) * 83492791)) >>> 0);
    const n = Math.round((e.n ?? (e.k === 'win' ? 60 : 10)) * (this.reduced ? 0.3 : 1));
    const power = e.power ?? 1;
    for (let i = 0; i < n && this.bits.length < MAX_BITS; i++) {
      const b = this.pool.pop() ?? ({} as Bit);
      const a = rand() * Math.PI * 2;
      const v = (60 + rand() * 260) * (e.k === 'win' ? 2.4 : e.k === 'hit' ? 0.6 + power * 0.6 : 1);
      b.x = e.x;
      b.y = e.y;
      b.vx = Math.cos(a) * v;
      b.vy = Math.sin(a) * v;
      b.a = a;
      b.w = (rand() - 0.5) * 10;
      b.r = 2 + rand() * (e.k === 'win' ? 9 : 4.5);
      b.ink = e.k === 'win' ? [Ink.A, Ink.B, Ink.Line, Ink.C][(rand() * 4) | 0]! : rand() < 0.7 ? c : Ink.Line;
      b.shape = e.k === 'win' ? [Shape.Star, Shape.Disc, Shape.Box][(rand() * 3) | 0]! : e.k === 'star' ? Shape.Star : Shape.Disc;
      b.born = t;
      b.life = 0.35 + rand() * (e.k === 'win' ? 1.6 : 0.5);
      b.drag = 3.2;
      b.fall = e.k === 'win' ? 420 : 0;
      this.bits.push(b);
    }
  }

  draw(d: Draw, t: number, dt: number) {
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i]!;
      const k = (t - r.born) / r.life;
      if (k >= 1 || k < 0) {
        this.ripples.splice(i, 1);
        continue;
      }
      const R = 12 + r.speed * r.life * (1 - (1 - k) * (1 - k)) * 0.6;
      d.shape(Shape.Wave, r.x, r.y, R, R, { ink: r.ink, p0: r.thick, p1: (1 - k) * 0.8 });
    }
    const drag = Math.exp(-3.2 * dt);
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i]!;
      const k = (t - b.born) / b.life;
      if (k >= 1) {
        this.pool.push(b);
        this.bits[i] = this.bits[this.bits.length - 1]!;
        this.bits.pop();
        continue;
      }
      b.vx *= drag;
      b.vy = b.vy * drag + b.fall * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.a += b.w * dt;
      const r = b.r * clamp(2.4 * (1 - k), 0, 1);
      d.shape(b.shape, b.x, b.y, r, r, { ink: b.ink, a: b.a, p0: b.shape === Shape.Star ? 5 : 0, p1: b.shape === Shape.Star ? 0.45 : 0 });
    }
  }

  clear() {
    this.pool.push(...this.bits);
    this.bits.length = 0;
    this.ripples.length = 0;
  }
  get size() {
    return this.bits.length;
  }
}
