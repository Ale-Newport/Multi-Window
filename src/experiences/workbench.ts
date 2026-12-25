import { cx, cy } from '../core/math';
import { Kind, type Entity, type World } from '../sim/world';
import { MAX_BODIES, PHYSICS_PARAMS, TOOLS, ToySim, drawToys } from './toys';
import type { Experience, SimCtx } from './types';
import { Ink } from '../render/prints';

/** Things that may travel in a shared link. */
const ALLOWED = new Set<number>([Kind.Ball, Kind.Crate, Kind.Critter, Kind.Spring, Kind.Well, Kind.Portal, Kind.Bar]);
const MAX_SHARED = 260;

/** A creation as a URL-safe string: positions are kept relative to its own middle. */
export function encodeCreation(w: World): string {
  const items = w.list.filter((e) => ALLOWED.has(e.k)).slice(0, MAX_SHARED);
  const placed = items.filter((e) => e.k !== Kind.Spring);
  const mx = placed.length ? placed.reduce((s, e) => s + e.x, 0) / placed.length : 0;
  const my = placed.length ? placed.reduce((s, e) => s + e.y, 0) / placed.length : 0;
  const rows = items.map((e) => [e.id, e.k, Math.round(e.x - mx), Math.round(e.y - my), Math.round(e.a * 100) / 100, Math.round(e.r), Math.round(e.h), e.c, e.p, e.q]);
  const params = (w.meta.params ?? {}) as Record<string, number>;
  return btoa(JSON.stringify([1, rows, params])).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Links come from strangers: everything is checked and clamped before it touches the world. */
export function decodeCreation(s: string): { rows: number[][]; params: Record<string, number> } | null {
  try {
    if (s.length > 60_000) return null;
    const [v, rows, params] = JSON.parse(atob(s.replace(/-/g, '+').replace(/_/g, '/'))) as [number, unknown, unknown];
    if (v !== 1 || !Array.isArray(rows)) return null;
    const ok = rows.filter((r): r is number[] => Array.isArray(r) && r.length === 10 && r.every(Number.isFinite) && ALLOWED.has(r[1])).slice(0, MAX_SHARED);
    const clean: Record<string, number> = {};
    for (const p of PHYSICS_PARAMS) {
      const n = (params as Record<string, unknown> | null)?.[p.id];
      clean[p.id] = typeof n === 'number' && Number.isFinite(n) ? Math.min(p.max, Math.max(p.min, n)) : p.value;
    }
    return { rows: ok, params: clean };
  } catch {
    return null;
  }
}

class BenchSim extends ToySim {
  constructor(c: SimCtx, fresh: boolean) {
    super(c);
    if (fresh) this.starter();
  }

  /** A small contraption, so the bench is never bare: a critter, a ramp, and a loop through two portals. */
  private starter() {
    const r = this.c.aps[0]?.view ?? this.c.arena;
    const at = (fx: number, fy: number) => [r.x + fx * r.w, r.y + fy * r.h] as const;
    const [ax, ay] = at(0.12, 0.42);
    const [bx, by] = at(0.4, 0.56);
    this.bar(ax, ay, bx, by);
    const [px, py] = at(0.52, 0.82);
    const [qx, qy] = at(0.16, 0.2);
    this.openPortal(px, py, -Math.PI / 2);
    this.openPortal(qx, qy, 0.2);
    for (let i = 0; i < 4; i++) this.make(Kind.Ball, qx + 60 + i * 34, qy + 10, { r: 14 + i * 2 });
    const [cxx, cyy] = at(0.78, 0.6);
    this.make(Kind.Critter, cxx, cyy);
    const a = this.make(Kind.Crate, cxx - 60, cyy - 120, { r: 20, h: 20 });
    const b = this.make(Kind.Ball, cxx + 40, cyy - 130, { r: 18 });
    this.tie(a, b);
  }

  override act(act: string, value?: number | string) {
    if (act !== 'seed') return super.act(act, value);
    const made = decodeCreation(String(value));
    if (!made) return;
    this.clear();
    const { w, aps, arena } = this.c;
    w.meta.params = made.params;
    const home = aps[0]?.view ?? arena;
    const ids = new Map<number, Entity>();
    let bodies = 0;
    for (const [id, k, x, y, a, r, h, c, p] of made.rows as [number, number, number, number, number, number, number, number, number, number][]) {
      const px = cx(home) + x;
      const py = cy(home) + y;
      const ink = Math.min(Ink.C, Math.max(Ink.Line, Math.round(c)));
      if (k === Kind.Ball || k === Kind.Crate || k === Kind.Critter) {
        if (bodies++ >= MAX_BODIES) continue;
        ids.set(id, this.make(k, px, py, { a, r: Math.min(60, Math.max(6, r)), h: Math.min(60, Math.max(6, h)), c: ink }));
      } else if (k === Kind.Bar) {
        const len = Math.min(400, Math.max(6, r)) - 3;
        this.bar(px - Math.cos(a) * len, py - Math.sin(a) * len, px + Math.cos(a) * len, py + Math.sin(a) * len);
      } else if (k === Kind.Well) w.spawn(k, { x: px, y: py, r: 17, p: p < 0 ? -1 : 1, c: p < 0 ? Ink.A : Ink.B });
      else if (k === Kind.Portal && w.of(Kind.Portal).length < 6) ids.set(id, w.spawn(k, { x: px, y: py, a, r: 15, h: 58, c: ink }));
    }
    for (const row of made.rows) {
      const [id, k, , , , , , , p, q] = row as [number, number, number, number, number, number, number, number, number, number];
      if (k === Kind.Spring && ids.has(p) && ids.has(q)) this.tie(ids.get(p)!, ids.get(q)!);
      if (k === Kind.Portal && ids.has(id) && ids.get(q)?.k === Kind.Portal) ids.get(id)!.q = ids.get(q)!.id;
    }
  }
}

export const workbench: Experience = {
  id: 'workbench',
  title: 'Workbench',
  blurb: 'Every part, no rules. Build something and send it to someone.',
  hint: 'Pick a part and tap to place it. Everything works together.',
  how: [
    'Draw walls, hang springs, open portals, add attractors.',
    'Your creation is saved as you go.',
    'Copy a link from the menu to share exactly what you built.',
    'Turn off solid window edges and things fall across the whole desktop.',
  ],
  kind: 'world',
  needs: 1,
  tint: 1,
  tools: [TOOLS.hand!, TOOLS.ball!, TOOLS.crate!, TOOLS.critter!, TOOLS.spring!, TOOLS.wall!, TOOLS.portal!, TOOLS.pull!, TOOLS.push!, TOOLS.erase!],
  params: PHYSICS_PARAMS,
  buttons: [
    { act: 'drop', label: 'Drop ten things' },
    { act: 'flip', label: 'Flip gravity' },
    { act: 'clear', label: 'Clear the bench' },
  ],
  create: (c, fresh) => new BenchSim(c, fresh),
  view: drawToys,
};
