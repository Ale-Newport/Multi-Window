import { clamp } from '../core/math';
import type { Input } from '../net/protocol';
import { Rigid, isRigid, type RigidOptions } from '../physics/rigid';
import { Back, Shape } from '../render/draw';
import { Ink } from '../render/prints';
import { Kind, type Entity } from '../sim/world';
import { nearestPoint } from '../space/region';
import { nearestPointer, portal, room, solid, spring, well } from './parts';
import type { Param, Sim, SimCtx, Tool, ViewCtx } from './types';

/** The toy box: every physics experience is this simulation with different contents and rules. */

export const TOOLS: Record<string, Tool> = {
  hand: { id: 'hand', label: 'Hand', hint: 'Grab things and throw them, even into another window. Tap empty space to push.', icon: 'M8 12V6a1.5 1.5 0 0 1 3 0v5m0-6V4a1.5 1.5 0 0 1 3 0v7m0-5a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-3l-2-4a1.5 1.5 0 0 1 2.6-1.5L8 14' },
  ball: { id: 'ball', label: 'Ball', hint: 'Press to make a ball, flick to throw it.', icon: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm-2.5 6v2m5-2v2' },
  crate: { id: 'crate', label: 'Crate', hint: 'Press to make a crate. They stack.', icon: 'M5 5h14v14H5zM9.500 10v2m5-2v2' },
  critter: { id: 'critter', label: 'Critter', hint: 'Lively. Hops toward your cursor.', icon: 'M6 5l3 4h6l3-4v9a6 6 0 0 1-12 0V5Zm6 6v2' },
  spring: { id: 'spring', label: 'Spring', hint: 'Drag from one thing to another to tie them together.', icon: 'M4 18l3-3 1 3 3-6 1 3 3-6 1 3 4-6' },
  pull: { id: 'pull', label: 'Attractor', hint: 'Place a point that pulls everything in.', icon: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM12 2v4m0 12v4M2 12h4m12 0h4M9 4l3 3 3-3M9 20l3-3 3 3' },
  push: { id: 'push', label: 'Repeller', hint: 'Place a point that pushes everything away.', icon: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM12 7V2m0 20v-5M7 12H2m20 0h-5M9 5l3-3 3 3M9 19l3 3 3-3' },
  portal: { id: 'portal', label: 'Portal', hint: 'Drag to place a portal facing that way. Every second one connects. Double-tap to turn it.', icon: 'M8 3c3 0 5 4 5 9s-2 9-5 9-5-4-5-9 2-9 5-9Zm7 9h6m-3-3 3 3-3 3' },
  wall: { id: 'wall', label: 'Wall', hint: 'Draw a wall. Things land on it.', icon: 'M4 17c4-1 4-9 8-9s4 6 8 5' },
  erase: { id: 'erase', label: 'Remove', hint: 'Drag across things to remove them.', icon: 'M5 19h14M8 15l7-9 4 3-6 7H9l-1-1Z' },
};

export const PHYSICS_PARAMS: Param[] = [
  { id: 'gravity', label: 'Gravity', min: 0, max: 2400, step: 50, value: 1100, ends: ['none', 'heavy'] },
  { id: 'tilt', label: 'Which way is down', min: -180, max: 180, step: 5, value: 0, ends: ['left', 'right'] },
  { id: 'bounce', label: 'Bounce', min: 0, max: 1, step: 0.05, value: 0.5, ends: ['dead', 'rubber'] },
  { id: 'speed', label: 'Time', min: 0.1, max: 1, step: 0.05, value: 1, ends: ['slow', 'normal'] },
  { id: 'walls', label: 'Window edges are walls', min: 0, max: 1, step: 1, value: 1, ends: ['open', 'solid'] },
];

export const MAX_BODIES = 90;
const MAX_BARS = 140;
const MAX_WELLS = 8;
const PORTAL_INKS = [Ink.A, Ink.B, Ink.Line];
/** Bars that belong to something else and should not be drawn. */
export const HIDDEN = 8;

interface Stroke {
  tool: string;
  id?: number;
  x: number;
  y: number;
  moved: number;
}

export class ToySim implements Sim {
  readonly rigid: Rigid;
  protected strokes = new Map<string, Stroke>();
  protected maxPairs = 3;

  constructor(
    protected c: SimCtx,
    opts: Partial<RigidOptions> = {},
  ) {
    for (const e of c.w.list) if (e.k === Kind.Portal) e.p = 0;
    this.rigid = new Rigid(c, opts);
    this.rigid.onportal = (e, a, z) => {
      c.fx({ k: 'pop', x: a.x, y: a.y, c: a.c, n: 5, snd: 'warp', f: clamp(26 / e.r, 0.6, 1.6), g: 0.5 });
      c.fx({ k: 'ring', x: z.x, y: z.y, c: z.c, n: 7 });
      this.warped(e);
    };
  }
  protected warped(_e: Entity) {}

  // -- making things

  make(k: number, x: number, y: number, init: Partial<Entity> = {}): Entity {
    const { w, rand } = this.c;
    const bodies = w.list.filter((e) => isRigid(e.k));
    if (bodies.length >= MAX_BODIES) this.rigid.drop(bodies[0]!.id);
    const r = 18 + rand() * rand() * 30;
    const c = [Ink.A, Ink.B, Ink.Line, Ink.A, Ink.B][(rand() * 5) | 0]!;
    const e = w.spawn(k, { x, y, r: k === Kind.Critter ? 22 + rand() * 10 : r, h: k === Kind.Crate ? 16 + rand() * 26 : r, c, u: rand() * 2, ...init });
    this.rigid.adopt(e);
    return e;
  }

  tie(a: Entity, b: Entity) {
    if (a === b) return;
    const s = this.c.w.spawn(Kind.Spring, { p: a.id, q: b.id, r: clamp(Math.hypot(a.x - b.x, a.y - b.y), 50, 260) });
    this.rigid.link(s);
  }

  bar(x1: number, y1: number, x2: number, y2: number, thick = 6, s = 0): Entity {
    const { w } = this.c;
    const bars = w.of(Kind.Bar).filter((e) => !(e.s & HIDDEN));
    if (bars.length >= MAX_BARS) this.rigid.drop(bars[0]!.id);
    const e = w.spawn(Kind.Bar, { x: (x1 + x2) / 2, y: (y1 + y2) / 2, a: Math.atan2(y2 - y1, x2 - x1), r: Math.hypot(x2 - x1, y2 - y1) / 2 + thick / 2, h: thick, c: Ink.Line, s });
    this.rigid.adopt(e);
    return e;
  }

  openPortal(x: number, y: number, a: number): Entity {
    const { w, fx } = this.c;
    const all = w.of(Kind.Portal);
    const lone = all.find((p) => !p.q);
    if (!lone && all.length >= this.maxPairs * 2) {
      // Out of portals: recycle the oldest pair.
      const old = all[0]!;
      const z = w.get(old.q);
      w.remove(old.id);
      if (z) w.remove(z.id);
    }
    const used = new Set(w.of(Kind.Portal).map((p) => p.c));
    const ink = lone ? lone.c : (PORTAL_INKS.find((i) => !used.has(i)) ?? Ink.A);
    const e = w.spawn(Kind.Portal, { x, y, a, r: 15, h: 58, c: ink });
    if (lone) {
      lone.q = e.id;
      e.q = lone.id;
    }
    fx({ k: 'ring', x, y, c: ink, n: 12, snd: 'warp', f: lone ? 1.5 : 1 });
    return e;
  }

  remove(e: Entity) {
    const { w, fx } = this.c;
    fx({ k: 'pop', x: e.x, y: e.y, c: e.c, n: 8, snd: 'pop', f: 1.3, g: 0.6 });
    if (e.k === Kind.Portal) {
      const z = w.get(e.q);
      if (z) z.q = 0;
      w.remove(e.id);
    } else if (isRigid(e.k) || e.k === Kind.Bar) this.rigid.drop(e.id);
    else w.remove(e.id);
  }

  clear() {
    for (const e of [...this.c.w.list]) if (!(e.s & HIDDEN)) this.remove(e);
  }

  // -- hands

  /** Anything fixed that can be picked up and moved. */
  private fixture(x: number, y: number): Entity | null {
    let best: Entity | null = null;
    let bd = 34;
    for (const e of this.c.w.list) {
      if (e.k !== Kind.Portal && e.k !== Kind.Well) continue;
      const c = Math.cos(e.a);
      const s = Math.sin(e.a);
      const n = Math.abs((x - e.x) * c + (y - e.y) * s);
      const t = Math.abs(-(x - e.x) * s + (y - e.y) * c);
      const d = e.k === Kind.Portal ? Math.max(n, t - e.h + 10) : Math.hypot(x - e.x, y - e.y);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  input(from: string, m: Input) {
    if (m.kind === 'act') return this.act(m.act, m.value);
    const { w, fx } = this.c;
    const st = this.strokes.get(from);
    if (m.phase === 'double') {
      const p = this.fixture(m.x, m.y);
      if (p?.k === Kind.Portal) {
        p.a += Math.PI / 4;
        fx({ k: 'ring', x: p.x, y: p.y, c: p.c, n: 4, snd: 'pluck', f: 1.4 });
      }
      return;
    }
    if (m.phase === 'down') {
      const s: Stroke = { tool: m.tool, x: m.x, y: m.y, moved: 0 };
      this.strokes.set(from, s);
      const under = this.rigid.pick(m.x, m.y);
      const fixed = this.fixture(m.x, m.y);
      switch (m.tool) {
        case 'ball':
        case 'crate':
        case 'critter': {
          const k = m.tool === 'ball' ? Kind.Ball : m.tool === 'crate' ? Kind.Crate : Kind.Critter;
          const e = this.make(k, m.x, m.y);
          fx({ k: 'pop', x: m.x, y: m.y, c: e.c, n: 6, snd: 'pop', f: 24 / e.r });
          this.rigid.grab(from, e, m.x, m.y);
          s.tool = 'hand';
          break;
        }
        case 'spring':
          s.id = under?.id;
          break;
        case 'pull':
        case 'push': {
          const wells = w.of(Kind.Well);
          if (fixed?.k === Kind.Well) s.id = fixed.id;
          else {
            if (wells.length >= MAX_WELLS) w.remove(wells[0]!.id);
            s.id = w.spawn(Kind.Well, { x: m.x, y: m.y, r: 17, p: m.tool === 'pull' ? 1 : -1, c: m.tool === 'pull' ? Ink.B : Ink.A }).id;
            fx({ k: 'ring', x: m.x, y: m.y, c: Ink.B, n: 4, snd: 'pluck', f: m.tool === 'pull' ? 0.7 : 1.3 });
          }
          s.tool = 'carry';
          break;
        }
        case 'portal':
          if (fixed?.k === Kind.Portal) {
            s.id = fixed.id;
            s.tool = 'carry';
          }
          break;
        case 'erase':
          this.rub(m.x, m.y);
          break;
        case 'wall':
          break;
        default:
          if (under) this.rigid.grab(from, under, m.x, m.y);
          else if (fixed) {
            s.id = fixed.id;
            s.tool = 'carry';
          } else this.shove(m.x, m.y);
      }
      return;
    }
    if (!st) return;
    if (m.phase === 'move') {
      const d = Math.hypot(m.x - st.x, m.y - st.y);
      st.moved = Math.max(st.moved, d);
      if (st.tool === 'hand') this.rigid.move(from, m.x, m.y);
      else if (st.tool === 'carry') {
        const e = st.id != null ? w.get(st.id) : null;
        if (e) {
          e.x = m.x;
          e.y = m.y;
        }
      } else if (st.tool === 'erase') this.rub(m.x, m.y);
      else if (st.tool === 'wall' && d > 24) {
        this.bar(st.x, st.y, m.x, m.y);
        st.x = m.x;
        st.y = m.y;
      } else if (st.tool === 'portal' || st.tool === 'spring') this.draft(from, st, m.x, m.y);
      return;
    }
    // up or leave
    this.strokes.delete(from);
    this.draft(from, null);
    if (st.tool === 'hand') this.rigid.release(from);
    if (m.phase === 'leave') return;
    if (st.tool === 'portal') {
      const d = Math.hypot(m.x - st.x, m.y - st.y);
      this.openPortal(st.x, st.y, d > 14 ? Math.atan2(m.y - st.y, m.x - st.x) : -Math.PI / 2);
    }
    if (st.tool === 'spring') {
      const a = (st.id != null && w.get(st.id)) || this.make(Kind.Ball, st.x, st.y);
      const under = this.rigid.pick(m.x, m.y);
      const far = Math.hypot(m.x - st.x, m.y - st.y) > 40;
      const b = under && under !== a ? under : far ? this.make(Kind.Ball, m.x, m.y) : null;
      if (b) {
        this.tie(a, b);
        fx({ k: 'ring', x: b.x, y: b.y, c: Ink.Line, n: 4, snd: 'pluck', f: 1 });
      }
    }
  }

  private draft(who: string, st: Stroke | null, x = 0, y = 0) {
    const drafts = { ...((this.c.w.meta.drafts as Record<string, number[]>) ?? {}) };
    if (st) drafts[who] = [st.tool === 'portal' ? 1 : 0, st.x, st.y, x, y].map(Math.round);
    else delete drafts[who];
    this.c.w.meta.drafts = drafts;
  }

  private rub(x: number, y: number) {
    const e = this.rigid.pick(x, y, 6) ?? this.fixture(x, y);
    if (e) return this.remove(e);
    for (const b of this.c.w.of(Kind.Bar)) {
      if (b.s & HIDDEN) continue;
      const c = Math.cos(b.a);
      const s = Math.sin(b.a);
      const t = (x - b.x) * c + (y - b.y) * s;
      const n = -(x - b.x) * s + (y - b.y) * c;
      if (Math.abs(t) < b.r + 8 && Math.abs(n) < 16) return this.remove(b);
    }
  }

  shove(x: number, y: number) {
    for (const e of this.c.w.list) {
      if (!isRigid(e.k)) continue;
      const dx = e.x - x;
      const dy = e.y - y;
      const d = Math.hypot(dx, dy) || 1;
      if (d < 260) this.rigid.push(e, (dx / d) * (260 - d) * 3.2, (dy / d) * (260 - d) * 3.2 - 80);
    }
    this.c.fx({ k: 'ring', x, y, c: Ink.Line, n: 4, snd: 'knock', g: 0.6 });
  }

  act(act: string, _value?: number | string) {
    const { aps, rand, w } = this.c;
    if (act === 'clear') this.clear();
    if (act === 'drop' && aps.length) {
      for (let i = 0; i < 10; i++) {
        const v = aps[i % aps.length]!.view;
        const k = rand() < 0.5 ? Kind.Ball : rand() < 0.75 ? Kind.Crate : Kind.Critter;
        this.make(k, v.x + (0.15 + rand() * 0.7) * v.w, v.y + 30 + rand() * v.h * 0.25);
      }
    }
    if (act === 'flip') {
      const p = w.meta.params as Record<string, number>;
      p.tilt = p.tilt! > 0 ? p.tilt! - 180 : p.tilt! + 180;
    }
  }

  private pace = 0;
  step(dt: number) {
    const p = (this.c.w.meta.params ?? {}) as Record<string, number>;
    const o = this.rigid.opts;
    o.gravity = p.gravity ?? o.gravity;
    o.tilt = ((p.tilt ?? 0) * Math.PI) / 180;
    o.walls = (p.walls ?? 1) > 0.5;
    if (p.bounce != null && p.bounce !== o.bounce) this.rigid.setBounce(p.bounce);
    for (const e of this.c.w.of(Kind.Portal)) if (e.p) e.p = Math.max(0, e.p - dt * 3.5);
    // Slow motion: run fewer fixed steps rather than shorter ones, so stacks stay stable.
    this.pace += p.speed ?? 1;
    if (this.pace < 1) return;
    this.pace -= 1;
    this.critters();
    this.rigid.step(dt);
    // Observers coast objects along their velocity, so report the speed they appear to move at.
    const pace = p.speed ?? 1;
    if (pace < 1)
      for (const e of this.c.w.list) {
        if (!isRigid(e.k)) continue;
        e.vx *= pace;
        e.vy *= pace;
        e.w *= pace;
      }
  }

  private critters() {
    const { w, t, rand } = this.c;
    const { gravity, tilt } = this.rigid.opts;
    const ux = Math.sin(tilt);
    const uy = -Math.cos(tilt);
    for (const e of w.of(Kind.Critter)) {
      if (e.s & 3) continue;
      if (e.u > t % 1e4 && e.u - (t % 1e4) < 20) continue;
      e.u = (t % 1e4) + 0.7 + rand() * 1.6;
      if (!this.rigid.grounded(e)) continue;
      const p = nearestPointer(this.c, e.x, e.y, 700);
      const dir = p ? Math.sign((p.x - e.x) * -uy + (p.y - e.y) * ux) || 1 : rand() < 0.5 ? -1 : 1;
      const up = Math.sqrt(Math.max(gravity, 200)) * (9 + rand() * 6);
      const side = dir * (60 + rand() * 170);
      this.rigid.push(e, ux * up - uy * side, uy * up + ux * side);
    }
  }

  reshape() {}

  /** Keep a fixed object attached to its window when the window moves. */
  protected ride(e: Entity, apId: string | undefined, fx: number, fy: number): string | undefined {
    const { aps, region } = this.c;
    const a = aps.find((q) => q.id === apId) ?? aps[nearestPoint(region, e.x, e.y).ap] ?? aps[0];
    if (!a) return apId;
    e.x = a.view.x + fx * a.view.w;
    e.y = a.view.y + fy * a.view.h;
    return a.id;
  }

  dispose() {
    this.rigid.dispose();
  }
}

/** Starting pile, scaled to the room there is. */
export function pile(sim: ToySim, c: SimCtx, density = 1) {
  const rooms = c.aps.length ? c.aps.map((a) => a.view) : [c.arena];
  for (const r of rooms) {
    const n = clamp(Math.round(((r.w * r.h) / 30_000) * density), 5, 30);
    const made: Entity[] = [];
    for (let i = 0; i < n; i++) {
      const k = i % 7 === 3 ? Kind.Critter : i % 2 ? Kind.Ball : Kind.Crate;
      made.push(sim.make(k, r.x + (0.12 + 0.76 * c.rand()) * r.w, r.y + (0.15 + 0.6 * c.rand()) * r.h));
    }
    if (n > 7) {
      sim.tie(made[0]!, made[1]!);
      sim.tie(made[2]!, made[4]!);
      sim.tie(made[4]!, made[5]!);
    }
  }
}

export function drawToys(v: ViewCtx) {
  const { d, w } = v;
  d.back = Back.Room;
  const params = (w.meta.params ?? {}) as Record<string, number>;
  const portals = w.of(Kind.Portal);
  for (const e of w.list) if (e.k === Kind.Well) well(v, e);
  for (const e of portals) d.pull(e.rx, e.ry, 0.35, 40);
  if ((params.walls ?? 1) > 0.5) room(v);
  for (const e of w.list) if (e.k === Kind.Bar && !(e.s & HIDDEN)) d.shape(Shape.Bar, e.rx, e.ry, e.r, e.h, { a: e.ra, ink: e.c });
  for (const e of w.list) if (e.k === Kind.Spring) spring(v, e);
  for (const e of w.list) if (isRigid(e.k)) solid(v, e, portals);
  for (const e of portals) portal(v, e);
  for (const [kind, x, y, tx, ty] of Object.values((w.meta.drafts ?? {}) as Record<string, number[]>)) {
    d.dashed(x!, y!, tx!, ty!, 4, 10, 8, v.t * 40, { ink: Ink.Line });
    if (kind) {
      const a = Math.atan2(ty! - y!, tx! - x!);
      d.line(x! + Math.sin(a) * 58, y! - Math.cos(a) * 58, x! - Math.sin(a) * 58, y! + Math.cos(a) * 58, 6, { ink: Ink.A });
    }
  }
}

