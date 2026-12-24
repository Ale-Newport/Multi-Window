import { contains, inset, type Rect, type Rng } from '../core/math';
import { buildRegion, castRay, type Aperture, type Edge, type Region } from '../space/region';

export interface Path {
  points: { x: number; y: number }[];
  length: number;
}

/** Follow light from a point, bouncing off every wall that is shut and passing every door that is open. */
export function trace(edges: readonly Edge[], x: number, y: number, a: number, bounces: number, maxLen = 9000): Path {
  const points = [{ x, y }];
  let dx = Math.cos(a);
  let dy = Math.sin(a);
  let length = 0;
  for (let i = 0; i <= bounces && length < maxLen; i++) {
    const h = castRay(edges, x, y, dx, dy);
    if (!h) break;
    length += h.t;
    x = h.x;
    y = h.y;
    points.push({ x, y });
    if (h.nx) dx = -dx;
    else dy = -dy;
  }
  return { points, length };
}

export function lit(path: Path, x: number, y: number, r: number): boolean {
  for (let i = 1; i < path.points.length; i++) {
    const a = path.points[i - 1]!;
    const b = path.points[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const k = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(a.x + dx * k - x, a.y + dy * k - y) < r) return true;
  }
  return false;
}

export const BOUNCES = 9;
export const LAMP_R = 21;

export interface LightLevel {
  source: { x: number; y: number; a: number };
  lamps: { x: number; y: number }[];
  /** An arrangement and an angle that light every lamp. */
  solution: { views: Rect[]; region: Region; angle: number };
}

/** Works backwards like Overprint: arrange the windows, shine a light, and leave lamps along the beam. */
export function makeLight(aps: readonly Aperture[], arena: Rect, level: number, rand: Rng): LightLevel | null {
  const want = Math.min(6, 1 + Math.ceil(level / 2));
  let best: LightLevel | null = null;
  for (let attempt = 0; attempt < 160; attempt++) {
    const moved: Aperture[] = [];
    for (const a of aps.slice(0, 4)) {
      const w = Math.min(a.view.w, arena.w * 0.6);
      const h = Math.min(a.view.h, arena.h * 0.7);
      const pad = { l: a.view.x - a.frame.x, t: a.view.y - a.frame.y, r: a.frame.x + a.frame.w - a.view.x - a.view.w, b: a.frame.y + a.frame.h - a.view.y - a.view.h };
      const prev = moved[moved.length - 1];
      let x: number;
      let y: number;
      if (prev) {
        // Side by side or stacked, touching, and slid along each other.
        const p = prev.frame;
        if (rand() < 0.6) {
          x = rand() < 0.5 ? p.x + p.w + pad.l : p.x - w - pad.r;
          y = prev.view.y + (rand() - 0.5) * h;
        } else {
          x = prev.view.x + (rand() - 0.5) * w;
          y = rand() < 0.5 ? p.y + p.h + pad.t : p.y - h - pad.b;
        }
      } else {
        x = arena.x + pad.l + rand() * Math.max(0, arena.w - w - pad.l);
        y = arena.y + pad.t + rand() * Math.max(0, arena.h - h - pad.t);
      }
      const view = { x: Math.round(x), y: Math.round(y), w, h };
      moved.push({ ...a, view, frame: { x: view.x - pad.l, y: view.y - pad.t, w: w + pad.l + pad.r, h: h + pad.t + pad.b }, vx: 0, vy: 0 });
    }
    const inside = moved.every((a) => a.frame.x >= arena.x - 2 && a.frame.y >= arena.y - 2 && a.frame.x + a.frame.w <= arena.x + arena.w + 2 && a.frame.y + a.frame.h <= arena.y + arena.h + 2);
    if (!inside && attempt < 130) continue;
    const region = buildRegion(moved);
    if (moved.length > 1 && !region.links.length) continue;
    const home = inset(moved[0]!.view, 70);
    const source = { x: Math.round(home.x + rand() * home.w), y: Math.round(home.y + rand() * home.h), a: rand() * Math.PI * 2 };
    const angle = rand() * Math.PI * 2;
    const path = trace(region.edges, source.x, source.y, angle, BOUNCES);
    // Candidate lamps: evenly along the beam, after the first bounce, clear of walls and each other.
    const spots: { x: number; y: number; far: boolean }[] = [];
    for (let i = 1; i < path.points.length; i++) {
      const p = path.points[i - 1]!;
      const q = path.points[i]!;
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      for (let s = 40; s < len - 40; s += 36) {
        const x = Math.round(p.x + ((q.x - p.x) * s) / len);
        const y = Math.round(p.y + ((q.y - p.y) * s) / len);
        const roomy = moved.some((a) => contains(inset(a.view, 40), x, y)) && contains(inset(arena, 20), x, y);
        const far = !contains(moved[0]!.view, x, y);
        if (!roomy || (i < 2 && !far) || Math.hypot(x - source.x, y - source.y) < 130) continue;
        spots.push({ x, y, far });
      }
    }
    const lamps: { x: number; y: number }[] = [];
    const take = (list: typeof spots) => {
      for (const s of list.sort(() => rand() - 0.5)) if (lamps.length < want && lamps.every((l) => Math.hypot(l.x - s.x, l.y - s.y) > 110)) lamps.push({ x: s.x, y: s.y });
    };
    // At least one lamp needs a second window to reach it.
    const far = spots.filter((s) => s.far);
    if (moved.length > 1 && !far.length) continue;
    if (far.length) take([far[(rand() * far.length) | 0]!]);
    take(spots);
    if (!lamps.length) continue;
    const made: LightLevel = { source, lamps, solution: { views: moved.map((a) => a.view), region, angle } };
    if (lamps.length === want) return made;
    if (!best || lamps.length > best.lamps.length) best = made;
  }
  return best;
}

