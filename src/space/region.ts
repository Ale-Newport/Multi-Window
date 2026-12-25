import { contains, nearestIn, type Rect } from '../core/math';

/** One hole in the wall: a browser window's viewport, or a paper window cut into a page. */
export interface Aperture {
  id: string;
  /** Owning browser window. */
  win: string;
  kind: 'window' | 'pane';
  view: Rect;
  /** Including the title bar. */
  frame: Rect;
  print: number;
  round: boolean;
  vx: number;
  vy: number;
}

export interface Edge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Unit normal pointing into the region. */
  nx: number;
  ny: number;
  /** Aperture this wall belongs to, or -1 for the sides of a passage. */
  ap: number;
}

export interface Region {
  /** Viewports followed by the passages joining them. */
  rects: Rect[];
  views: number;
  edges: Edge[];
  /** Connected-room number for each aperture. */
  group: number[];
  /** Pairs of apertures with an open passage. */
  links: [number, number][];
}

/** Frames closer than this snap open into one room. */
export const JOIN = 44;
const MIN_DOOR = 44;

function passage(a: Aperture, b: Aperture): Rect | null {
  const axis = (av: Rect, bv: Rect, af: Rect, bf: Rect, horizontal: boolean): Rect | null => {
    // a is before b along the axis
    const gap = horizontal ? bv.x - (av.x + av.w) : bv.y - (av.y + av.h);
    const frameGap = horizontal ? bf.x - (af.x + af.w) : bf.y - (af.y + af.h);
    if (gap < 0 || frameGap > JOIN) return null;
    const lo = horizontal ? Math.max(av.y, bv.y) : Math.max(av.x, bv.x);
    const hi = horizontal ? Math.min(av.y + av.h, bv.y + bv.h) : Math.min(av.x + av.w, bv.x + bv.w);
    if (hi - lo < MIN_DOOR) return null;
    return horizontal ? { x: av.x + av.w, y: lo, w: gap, h: hi - lo } : { x: lo, y: av.y + av.h, w: hi - lo, h: gap };
  };
  return (
    axis(a.view, b.view, a.frame, b.frame, true) ??
    axis(b.view, a.view, b.frame, a.frame, true) ??
    axis(a.view, b.view, a.frame, b.frame, false) ??
    axis(b.view, a.view, b.frame, a.frame, false)
  );
}

const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function buildRegion(aps: readonly Aperture[]): Region {
  const rects: Rect[] = aps.map((a) => a.view);
  const parent = aps.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  const links: [number, number][] = [];
  for (let i = 0; i < aps.length; i++) {
    for (let j = i + 1; j < aps.length; j++) {
      const a = aps[i]!;
      const b = aps[j]!;
      let open = meets(a.view, b.view);
      if (!open) {
        const p = passage(a, b);
        if (p) {
          open = true;
          if (p.w > 0 && p.h > 0) rects.push(p);
        }
      }
      if (open) {
        links.push([i, j]);
        parent[find(i)] = find(j);
      }
    }
  }
  const group = aps.map((_, i) => find(i));
  return { rects, views: aps.length, edges: outline(rects, aps), group, links };
}

/** Walls around a union of rectangles, found on the grid their sides form. */
function outline(rects: readonly Rect[], aps: readonly Aperture[]): Edge[] {
  const uniq = (v: number[]) => [...new Set(v)].sort((a, b) => a - b);
  const xs = uniq(rects.flatMap((r) => [r.x, r.x + r.w]));
  const ys = uniq(rects.flatMap((r) => [r.y, r.y + r.h]));
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  if (nx < 1 || ny < 1) return [];
  const solid = new Uint8Array(nx * ny);
  for (const r of rects) {
    const x0 = xs.indexOf(r.x);
    const x1 = xs.indexOf(r.x + r.w);
    const y0 = ys.indexOf(r.y);
    const y1 = ys.indexOf(r.y + r.h);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) solid[y * nx + x] = 1;
  }
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= nx || y >= ny ? 0 : solid[y * nx + x]!);
  const owner = (vertical: boolean, pos: number, lo: number, hi: number) =>
    aps.findIndex((a) => {
      const v = a.view;
      return vertical
        ? (v.x === pos || v.x + v.w === pos) && v.y <= lo && v.y + v.h >= hi
        : (v.y === pos || v.y + v.h === pos) && v.x <= lo && v.x + v.w >= hi;
    });
  const edges: Edge[] = [];
  const scan = (vertical: boolean) => {
    const lines = vertical ? xs : ys;
    const steps = vertical ? ys : xs;
    for (let i = 0; i < lines.length; i++) {
      let start = -1;
      let dir = 0;
      let ap = -1;
      const flush = (end: number) => {
        if (dir === 0) return;
        const p = lines[i]!;
        const a = steps[start]!;
        const b = steps[end]!;
        edges.push(
          vertical ? { x1: p, y1: a, x2: p, y2: b, nx: dir, ny: 0, ap } : { x1: a, y1: p, x2: b, y2: p, nx: 0, ny: dir, ap },
        );
      };
      for (let j = 0; j < steps.length - 1; j++) {
        const before = vertical ? at(i - 1, j) : at(j, i - 1);
        const after = vertical ? at(i, j) : at(j, i);
        const d = after - before; // +1: inside lies in the positive direction
        const o = d ? owner(vertical, lines[i]!, steps[j]!, steps[j + 1]!) : -1;
        if (d !== dir || o !== ap) {
          flush(j);
          start = j;
          dir = d;
          ap = o;
        }
      }
      flush(steps.length - 1);
    }
  };
  scan(true);
  scan(false);
  return edges;
}

export const inRegion = (r: Region, x: number, y: number, pad = 0) => r.rects.some((q) => contains(q, x, y, pad));

/** Closest point inside any viewport, kept `pad` away from its sides. */
export function nearestPoint(r: Region, x: number, y: number, pad = 0): { x: number; y: number; ap: number; d: number } {
  let best = { x, y, ap: -1, d: Infinity };
  for (let i = 0; i < r.views; i++) {
    const p = nearestIn(r.rects[i]!, x, y, pad);
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < best.d) best = { ...p, ap: i, d };
  }
  return best;
}

export interface Hit {
  x: number;
  y: number;
  t: number;
  nx: number;
  ny: number;
}

/** First wall a ray meets from the inside. */
export function castRay(edges: readonly Edge[], ox: number, oy: number, dx: number, dy: number): Hit | null {
  let best: Hit | null = null;
  for (const e of edges) {
    if (dx * e.nx + dy * e.ny >= 0) continue;
    const t = e.nx ? (e.x1 - ox) / dx : (e.y1 - oy) / dy;
    if (!(t > 1e-4) || (best && t >= best.t)) continue;
    const x = ox + dx * t;
    const y = oy + dy * t;
    if (e.nx ? y < e.y1 - 1e-6 || y > e.y2 + 1e-6 : x < e.x1 - 1e-6 || x > e.x2 + 1e-6) continue;
    best = { x, y, t, nx: e.nx, ny: e.ny };
  }
  return best;
}
