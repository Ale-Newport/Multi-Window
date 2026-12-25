import { Body, Box, Circle, DistanceJoint, MouseJoint, Vec2, World as PlanckWorld, type Fixture, type Joint } from 'planck';
import { TAU, clamp } from '../core/math';
import type { SimCtx } from '../experiences/types';
import { Kind, type Entity } from '../sim/world';
import { inRegion, nearestPoint, type Edge } from '../space/region';
import { crossing, through } from './portal';

/** Planck likes objects around a metre across. */
const S = 1 / 50;
const WALL = 0x1;
const SOLID = 0x2;
const THICK = 30;
const MAX_WALL_SPEED = 2600;

/** Entity.s bits used by every rigid body. */
export const FLYING = 1;
export const HELD = 2;

export interface RigidOptions {
  gravity: number;
  /** Radians; 0 is down. */
  tilt: number;
  bounce: number;
  /** Off: things fall across the bare desktop between windows. */
  walls: boolean;
}

export const isRigid = (k: number) => k === Kind.Ball || k === Kind.Crate || k === Kind.Critter;

/** Rigid bodies inside a room whose walls are real, moving browser windows. */
export class Rigid {
  readonly opts: RigidOptions;
  private pw = new PlanckWorld({ gravity: new Vec2(0, 0) });
  private ground = this.pw.createBody();
  private bodies = new Map<number, Body>();
  private joints = new Map<number, Joint>();
  private wallBody: Body[] = [];
  private wallsKey = '';
  private held = new Map<string, { id: number; joint: MouseJoint }>();
  private last = new Map<number, { x: number; y: number }>();
  private hits: { x: number; y: number; power: number; c: number }[] = [];
  private lastHit = 0;
  onportal: ((e: Entity, from: Entity, to: Entity) => void) | null = null;

  constructor(
    private ctx: SimCtx,
    opts: Partial<RigidOptions> = {},
  ) {
    this.opts = { gravity: 1100, tilt: 0, bounce: 0.45, walls: true, ...opts };
    this.pw.on('post-solve', (contact, impulse) => {
      const n = impulse.normalImpulses[0] ?? 0;
      const id = (contact.getFixtureA().getBody().getUserData() ?? contact.getFixtureB().getBody().getUserData()) as number | null;
      const b = id != null ? this.bodies.get(id) : null;
      if (!b) return;
      const kick = n / Math.max(0.2, b.getMass());
      if (kick < 3.4) return;
      const p = b.getPosition();
      this.hits.push({ x: p.x / S, y: p.y / S, power: kick, c: ctx.w.get(id!)?.c ?? 1 });
    });
    this.rebuild();
  }

  private rebuild() {
    for (const e of this.ctx.w.list) if (isRigid(e.k) || e.k === Kind.Bar) this.adopt(e);
    for (const e of this.ctx.w.of(Kind.Spring)) this.link(e);
  }

  /** Give an entity a body. Safe to call for one that already has it. */
  adopt(e: Entity) {
    if (this.bodies.has(e.id)) return;
    e.s &= ~HELD;
    const still = e.k === Kind.Bar;
    const body = this.pw.createBody({
      type: still ? 'static' : 'dynamic',
      position: new Vec2(e.x * S, e.y * S),
      angle: e.a,
      linearVelocity: new Vec2(e.vx * S, e.vy * S),
      angularVelocity: e.w,
      linearDamping: 0.04,
      angularDamping: e.k === Kind.Critter ? 3 : 0.35,
      bullet: !still && e.r < 14,
      userData: e.id,
    });
    const shape = e.k === Kind.Crate || e.k === Kind.Bar ? new Box(e.r * S, e.h * S) : new Circle(e.r * S);
    body.createFixture({
      shape,
      density: 1,
      friction: 0.45,
      restitution: still ? 0.3 : this.opts.bounce,
      filterCategoryBits: SOLID,
      filterMaskBits: WALL | SOLID,
    });
    this.bodies.set(e.id, body);
    if (e.s & FLYING) this.ghost(body, true);
  }

  link(e: Entity) {
    const a = this.bodies.get(e.p);
    const b = this.bodies.get(e.q);
    if (!a || !b || this.joints.has(e.id)) return;
    const j = this.pw.createJoint(
      new DistanceJoint({ frequencyHz: 2.6, dampingRatio: 0.12, length: e.r * S, collideConnected: true }, a, b, a.getPosition(), b.getPosition()),
    );
    if (j) this.joints.set(e.id, j);
  }

  drop(id: number) {
    const b = this.bodies.get(id);
    for (const s of this.ctx.w.of(Kind.Spring)) {
      if (s.id !== id && s.p !== id && s.q !== id) continue;
      const j = this.joints.get(s.id);
      if (j) this.pw.destroyJoint(j);
      this.joints.delete(s.id);
      this.ctx.w.remove(s.id);
    }
    for (const [who, h] of this.held) if (h.id === id) this.release(who);
    if (b) this.pw.destroyBody(b);
    this.bodies.delete(id);
    this.last.delete(id);
    this.ctx.w.remove(id);
  }

  setBounce(v: number) {
    this.opts.bounce = v;
    for (const b of this.bodies.values()) if (b.isDynamic()) this.each(b, (f) => f.setRestitution(v));
  }

  private each(b: Body, fn: (f: Fixture) => void) {
    for (let f = b.getFixtureList(); f; f = f.getNext()) fn(f);
  }

  /** A ghost passes through everything: it is on its way back to a window. */
  private ghost(b: Body, on: boolean) {
    this.each(b, (f) => f.setSensor(on));
    b.setGravityScale(on ? 0 : 1);
  }

  pick(x: number, y: number, reach = 14): Entity | null {
    let best: Entity | null = null;
    let bd = Infinity;
    for (const e of this.ctx.w.list) {
      if (!isRigid(e.k)) continue;
      const d = Math.hypot(e.x - x, e.y - y) - Math.max(e.r, e.k === Kind.Crate ? e.h : 0);
      if (d < reach && d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  grab(who: string, e: Entity, x: number, y: number) {
    this.release(who);
    const b = this.bodies.get(e.id);
    if (!b) return;
    if (e.s & FLYING) {
      e.s &= ~FLYING;
      this.ghost(b, false);
    }
    e.s |= HELD;
    // In the hand, an object ignores window walls so it can be carried across the desktop.
    this.each(b, (f) => f.setFilterData({ groupIndex: 0, categoryBits: SOLID, maskBits: SOLID }));
    b.setAwake(true);
    const joint = this.pw.createJoint(
      new MouseJoint({ maxForce: 900 * b.getMass(), frequencyHz: 7, dampingRatio: 0.8 }, this.ground, b, new Vec2(x * S, y * S)),
    ) as MouseJoint;
    this.held.set(who, { id: e.id, joint });
  }

  move(who: string, x: number, y: number) {
    this.held.get(who)?.joint.setTarget(new Vec2(x * S, y * S));
  }

  holding(who: string): number | null {
    return this.held.get(who)?.id ?? null;
  }

  release(who: string) {
    const h = this.held.get(who);
    if (!h) return;
    this.held.delete(who);
    this.pw.destroyJoint(h.joint);
    const b = this.bodies.get(h.id);
    const e = this.ctx.w.get(h.id);
    if (e) e.s &= ~HELD;
    if (b) this.each(b, (f) => f.setFilterData({ groupIndex: 0, categoryBits: SOLID, maskBits: WALL | SOLID }));
  }

  /** Hold on to pointers only while their window is still reporting. */
  private expire() {
    for (const who of [...this.held.keys()]) if (!this.ctx.pointers.get(who)?.down) this.release(who);
  }

  private walls(dt: number) {
    const { region, aps, bounds } = this.ctx;
    const open = !this.opts.walls;
    const edges: Edge[] = open
      ? [
          { x1: bounds.x, y1: bounds.y + bounds.h, x2: bounds.x + bounds.w, y2: bounds.y + bounds.h, nx: 0, ny: -1, ap: -1 },
          { x1: bounds.x, y1: bounds.y - 2000, x2: bounds.x, y2: bounds.y + bounds.h, nx: 1, ny: 0, ap: -1 },
          { x1: bounds.x + bounds.w, y1: bounds.y - 2000, x2: bounds.x + bounds.w, y2: bounds.y + bounds.h, nx: -1, ny: 0, ap: -1 },
        ]
      : region.edges;
    let key = open ? 'o' : '';
    for (const e of edges) key += `${e.x1 | 0},${e.y1 | 0},${e.x2 | 0},${e.y2 | 0};`;
    for (const a of aps) if (a.vx || a.vy) key += `${a.vx | 0}/${a.vy | 0}`;
    if (key === this.wallsKey) return;
    this.wallsKey = key;
    this.wallBody.forEach((b) => this.pw.destroyBody(b));
    this.wallBody = edges.map((e) => {
      const ap = e.ap >= 0 ? aps[e.ap] : undefined;
      const vx = clamp(ap?.vx ?? 0, -MAX_WALL_SPEED, MAX_WALL_SPEED);
      const vy = clamp(ap?.vy ?? 0, -MAX_WALL_SPEED, MAX_WALL_SPEED);
      const mx = (e.x1 + e.x2) / 2 - e.nx * (THICK / 2);
      const my = (e.y1 + e.y2) / 2 - e.ny * (THICK / 2);
      // Start one step back so that, moving at the window's speed, the wall lands exactly on the glass.
      const b = this.pw.createBody({ type: 'kinematic', position: new Vec2((mx - vx * dt) * S, (my - vy * dt) * S), linearVelocity: new Vec2(vx * S, vy * S) });
      const half = Math.hypot(e.x2 - e.x1, e.y2 - e.y1) / 2;
      b.createFixture({
        shape: e.nx ? new Box((THICK / 2) * S, half * S) : new Box(half * S, (THICK / 2) * S),
        friction: 0.6,
        restitution: 0.2,
        filterCategoryBits: WALL,
        filterMaskBits: SOLID,
      });
      return b;
    });
    for (const b of this.bodies.values()) if (b.isDynamic()) b.setAwake(true);
  }

  step(dt: number) {
    const { opts } = this;
    this.expire();
    const g = opts.gravity * S;
    this.pw.setGravity(new Vec2(-Math.sin(opts.tilt) * g, Math.cos(opts.tilt) * g));
    this.walls(dt);
    this.forces();
    for (const [id, b] of this.bodies) {
      if (!b.isDynamic()) continue;
      const p = b.getPosition();
      this.last.set(id, { x: p.x / S, y: p.y / S });
    }
    this.pw.step(dt, 8, 4);
    this.portals();
    this.contain();
    this.readback();
    this.sound();
  }

  private forces() {
    const wells = this.ctx.w.of(Kind.Well);
    if (!wells.length) return;
    for (const b of this.bodies.values()) {
      if (!b.isDynamic()) continue;
      const p = b.getPosition();
      let fx = 0;
      let fy = 0;
      for (const w of wells) {
        const dx = w.x - p.x / S;
        const dy = w.y - p.y / S;
        const R = 130;
        const d2 = dx * dx + dy * dy;
        const d = Math.sqrt(d2) || 1;
        const f = (w.p * 3400 * R * d) / (d2 + R * R) / d;
        fx += dx * f;
        fy += dy * f;
      }
      if (!fx && !fy) continue;
      const m = b.getMass() * S;
      b.applyForceToCenter(new Vec2(fx * m, fy * m), true);
    }
  }

  private portals() {
    const doors = this.ctx.w.of(Kind.Portal).filter((p) => p.q);
    if (!doors.length) return;
    for (const [id, b] of this.bodies) {
      if (!b.isDynamic()) continue;
      const e = this.ctx.w.get(id);
      const from = this.last.get(id);
      if (!e || !from || e.s & FLYING) continue;
      const p = b.getPosition();
      const to = { x: p.x / S, y: p.y / S };
      for (const a of doors) {
        const z = this.ctx.w.get(a.q);
        if (!z || !crossing(a, from, to)) continue;
        const v = b.getLinearVelocity();
        const out = through(a, z, { x: to.x, y: to.y, vx: v.x / S, vy: v.y / S, a: b.getAngle() });
        // Never let gravity park something in the mouth of a portal.
        const speed = Math.hypot(out.vx, out.vy);
        if (speed < 60) {
          out.vx += Math.cos(z.a) * 60 * out.side;
          out.vy += Math.sin(z.a) * 60 * out.side;
        }
        b.setTransform(new Vec2(out.x * S, out.y * S), out.a);
        b.setLinearVelocity(new Vec2(out.vx * S, out.vy * S));
        for (const who of [...this.held.keys()]) if (this.held.get(who)!.id === id) this.release(who);
        a.p = z.p = 1;
        this.onportal?.(e, a, z);
        break;
      }
    }
  }

  private contain() {
    const { region, aps, w, bounds } = this.ctx;
    if (!region.views) return;
    for (const [id, b] of this.bodies) {
      if (!b.isDynamic()) continue;
      const e = w.get(id)!;
      if (e.s & HELD) continue;
      const pos = b.getPosition();
      const x = pos.x / S;
      const y = pos.y / S;
      const pad = Math.min(e.r, 40);
      if (!this.opts.walls) {
        if (e.s & FLYING) {
          e.s &= ~FLYING;
          this.ghost(b, false);
        }
        if (y > bounds.y + bounds.h + 60 || x < bounds.x - 60 || x > bounds.x + bounds.w + 60) {
          const n = nearestPoint(region, x, y, pad);
          b.setTransform(new Vec2(n.x * S, n.y * S), b.getAngle());
          b.setLinearVelocity(new Vec2(0, 0));
        }
        continue;
      }
      if (e.s & FLYING) {
        const n = nearestPoint(region, x, y, pad + 4);
        if (n.d < 26) {
          e.s &= ~FLYING;
          this.ghost(b, false);
          const v = b.getLinearVelocity();
          b.setLinearVelocity(new Vec2(v.x * 0.25, v.y * 0.25));
          this.ctx.fx({ k: 'pop', x: n.x, y: n.y, c: e.c, n: 6, snd: 'pop', f: 1 });
          continue;
        }
        const speed = clamp(n.d * 5, 700, 2600);
        b.setLinearVelocity(new Vec2(((n.x - x) / n.d) * speed * S, ((n.y - y) / n.d) * speed * S));
        continue;
      }
      if (inRegion(region, x, y)) continue;
      const n = nearestPoint(region, x, y, pad);
      if (n.ap < 0) continue;
      if (n.d > 90 + pad) {
        // Its window is gone or far away: fly home instead of blinking there.
        e.s |= FLYING;
        this.ghost(b, true);
        continue;
      }
      const ap = aps[n.ap];
      const v = b.getLinearVelocity();
      const keepX = Math.abs(n.x - x) > 0.5 ? (ap?.vx ?? 0) * S : v.x;
      const keepY = Math.abs(n.y - y) > 0.5 ? (ap?.vy ?? 0) * S : v.y;
      b.setTransform(new Vec2(n.x * S, n.y * S), b.getAngle());
      b.setLinearVelocity(new Vec2(keepX, keepY));
    }
  }

  private readback() {
    for (const [id, b] of this.bodies) {
      if (!b.isDynamic()) continue;
      const e = this.ctx.w.get(id)!;
      const p = b.getPosition();
      const v = b.getLinearVelocity();
      e.x = p.x / S;
      e.y = p.y / S;
      e.vx = b.isAwake() ? v.x / S : 0;
      e.vy = b.isAwake() ? v.y / S : 0;
      e.a = b.getAngle() % TAU;
      e.w = b.isAwake() ? b.getAngularVelocity() : 0;
    }
  }

  private sound() {
    if (!this.hits.length) return;
    const best = this.hits.reduce((a, b) => (a.power > b.power ? a : b));
    this.hits.length = 0;
    if (this.ctx.t - this.lastHit < 0.05) return;
    this.lastHit = this.ctx.t;
    const g = clamp((best.power - 3) / 18, 0.05, 1);
    this.ctx.fx({ k: g > 0.4 ? 'hit' : '', x: best.x, y: best.y, c: best.c, n: Math.round(3 + g * 5), power: g, snd: 'thud', f: 1 - g * 0.3, g });
  }

  push(e: Entity, vx: number, vy: number) {
    const b = this.bodies.get(e.id);
    if (!b) return;
    const v = b.getLinearVelocity();
    b.setLinearVelocity(new Vec2(v.x + vx * S, v.y + vy * S));
    b.setAwake(true);
  }

  /** Is it resting on something? Critters may only jump when it is. */
  grounded(e: Entity): boolean {
    const b = this.bodies.get(e.id);
    for (let c = b?.getContactList(); c; c = c.next ?? null) if (c.contact.isTouching()) return true;
    return false;
  }

  dispose() {
    this.bodies.clear();
    this.joints.clear();
    this.held.clear();
    this.wallBody = [];
  }
}
