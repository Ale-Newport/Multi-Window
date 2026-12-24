import { TAU, type Rect } from '../core/math';
import { MAX_FIELD } from './shaders';

export const Shape = {
  Disc: 0,
  Ring: 1,
  Box: 2,
  Star: 3,
  Bar: 4,
  Eye: 5,
  Jelly: 6,
  Fish: 7,
  Portal: 8,
  Halo: 9,
  Flower: 10,
  Arc: 11,
  Wave: 12,
  Orbit: 13,
  BigEye: 14,
  Rect: 15,
  Gas: 16,
  Tail: 17,
  Cup: 18,
  Door: 19,
} as const;

export const Back = { Topo: 0, Room: 1, Water: 2, Plain: 3, Stave: 4 } as const;

export interface Style {
  a?: number;
  ink?: number;
  ink2?: number;
  alpha?: number;
  p0?: number;
  p1?: number;
  p2?: number;
  p3?: number;
}
export interface Clip {
  nx: number;
  ny: number;
  d: number;
}

export const FLOATS = 16;

/** Collects one frame of shapes in world coordinates. Backends turn it into pixels. */
export class Draw {
  data = new Float32Array(2048 * FLOATS);
  count = 0;
  /** Runs of instances sharing a blend mode. */
  batches: { multiply: boolean; from: number; to: number }[] = [];
  field = new Float32Array(MAX_FIELD * 4);
  fieldCount = 0;
  back: number = Back.Topo;
  extra: [number, number, number, number] = [0, 0, 0, 0];
  /** Half-plane clip applied to everything drawn while set. */
  clip: Clip | null = null;
  /** Shapes entirely outside this are skipped. */
  cull: Rect = { x: 0, y: 0, w: 0, h: 0 };

  begin(cull: Rect) {
    this.count = 0;
    this.batches.length = 0;
    this.fieldCount = 0;
    this.clip = null;
    this.back = Back.Topo;
    this.cull = cull;
    this.blend(false);
  }

  blend(multiply: boolean) {
    const last = this.batches[this.batches.length - 1];
    if (last && last.multiply === multiply) return;
    this.batches.push({ multiply, from: this.count, to: this.count });
  }

  pull(x: number, y: number, strength: number, radius: number) {
    if (this.fieldCount >= MAX_FIELD) return;
    this.field.set([x, y, strength, radius], this.fieldCount++ * 4);
  }

  shape(shape: number, x: number, y: number, hw: number, hh: number, s: Style = {}) {
    const reach = hw + hh + 4;
    const c = this.cull;
    if (x + reach < c.x || x - reach > c.x + c.w || y + reach < c.y || y - reach > c.y + c.h) return;
    if (!(hw > 0) || !(hh > 0)) return;
    if ((this.count + 1) * FLOATS > this.data.length) {
      const bigger = new Float32Array(this.data.length * 2);
      bigger.set(this.data);
      this.data = bigger;
    }
    const d = this.data;
    let i = this.count++ * FLOATS;
    d[i++] = x;
    d[i++] = y;
    d[i++] = hw;
    d[i++] = hh;
    d[i++] = (s.a ?? 0) % TAU; // clock-driven angles would overflow float precision
    d[i++] = shape;
    d[i++] = s.p0 ?? 0;
    d[i++] = s.p1 ?? 0;
    d[i++] = s.ink ?? 1;
    d[i++] = s.ink2 ?? 0;
    d[i++] = s.alpha ?? 1;
    d[i++] = s.p2 ?? 0;
    const k = this.clip;
    d[i++] = k ? k.nx : 0;
    d[i++] = k ? k.ny : 0;
    d[i++] = k ? k.d : 0;
    d[i++] = s.p3 ?? 0;
    this.batches[this.batches.length - 1]!.to = this.count;
  }

  line(x1: number, y1: number, x2: number, y2: number, width: number, s: Style = {}) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    this.shape(Shape.Bar, (x1 + x2) / 2, (y1 + y2) / 2, len / 2 + width / 2, width / 2, { ...s, a: Math.atan2(dy, dx) });
  }

  dashed(x1: number, y1: number, x2: number, y2: number, width: number, on: number, off: number, phase: number, s: Style = {}) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 1) return;
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    const step = on + off;
    for (let t = -(((phase % step) + step) % step); t < len; t += step) {
      const a = Math.max(0, t);
      const b = Math.min(len, t + on);
      if (b > a) this.line(x1 + ux * a, y1 + uy * a, x1 + ux * b, y1 + uy * b, width, s);
    }
  }
}
