import { angleTo } from '../core/math';
import { STRIDE, World, read, write, type Entity } from './world';

/** How far a follower's guess may drift before the host corrects it, in pixels. */
const EPS_POS = 0.35;
const EPS_ANGLE = 0.02;
/** Corrections larger than this are teleports (portals, respawns), not errors to smooth out. */
const SNAP = 90;
/** Without news from the host, followers keep things coasting for this long. */
const COAST = 220;

interface Sent {
  row: Float32Array;
  t: number;
}

/**
 * Host side. Followers coast every object along its last known velocity, so the host does the
 * same sum and only sends objects whose coasted position would now be wrong. Things at rest or
 * in free drift cost nothing.
 */
export class Sender {
  private sent = new Map<number, Sent>();

  encode(world: World, t: number, full: boolean): { data: Float32Array; gone: number[] } {
    const rows: Entity[] = [];
    const seen = new Set<number>();
    for (const e of world.list) {
      seen.add(e.id);
      if (full || this.stale(e, t)) rows.push(e);
    }
    const gone: number[] = [];
    for (const id of this.sent.keys()) if (!seen.has(id)) gone.push(id);
    gone.forEach((id) => this.sent.delete(id));
    const data = new Float32Array(rows.length * STRIDE);
    rows.forEach((e, i) => {
      write(e, data, i * STRIDE);
      this.sent.set(e.id, { row: data.slice(i * STRIDE, (i + 1) * STRIDE), t });
    });
    return { data, gone };
  }

  private stale(e: Entity, t: number): boolean {
    const s = this.sent.get(e.id);
    if (!s) return true;
    const dt = (t - s.t) / 1000;
    const r = s.row;
    if (Math.abs(r[2]! + r[4]! * dt - e.x) > EPS_POS || Math.abs(r[3]! + r[5]! * dt - e.y) > EPS_POS) return true;
    if (Math.abs(r[6]! + r[7]! * dt - e.a) > EPS_ANGLE) return true;
    // Velocity itself matters for drawing (tails, streaks), but only coarsely.
    if (Math.abs(r[4]! - e.vx) + Math.abs(r[5]! - e.vy) > 6) return true;
    return (
      Math.abs(r[8]! - e.r) > 0.05 ||
      Math.abs(r[9]! - e.h) > 0.05 ||
      r[10] !== Math.fround(e.c) ||
      r[11] !== Math.fround(e.s) ||
      Math.abs(r[12]! - e.p) > 0.01 ||
      Math.abs(r[13]! - e.q) > 0.01 ||
      Math.abs(r[14]! - e.u) > 0.01
    );
  }

  reset() {
    this.sent.clear();
  }
}

interface Track {
  t: number;
  ex: number;
  ey: number;
  ea: number;
}

/** Follower side: applies deltas and draws every object where it is *now*, not where it was. */
export class Receiver {
  private tracks = new Map<number, Track>();
  lastT = 0;

  apply(world: World, data: Float32Array, gone: readonly number[], t: number, full: boolean) {
    this.lastT = Math.max(this.lastT, t);
    const present = full ? new Set<number>() : null;
    for (let at = 0; at + STRIDE <= data.length; at += STRIDE) {
      const id = data[at]!;
      present?.add(id);
      let e = world.get(id);
      let tr = this.tracks.get(id);
      if (!e || !tr) {
        e = e ?? world.spawn(0, { id });
        read(data, at, e);
        e.rx = e.x;
        e.ry = e.y;
        e.ra = e.a;
        this.tracks.set(id, { t, ex: 0, ey: 0, ea: 0 });
        continue;
      }
      const { rx, ry, ra } = e;
      read(data, at, e);
      // Compare like with like: where the new facts say it is at the moment it was last drawn.
      const age = (this.drawnAt - t) / 1000;
      const ex = rx - (e.x + e.vx * age);
      const ey = ry - (e.y + e.vy * age);
      const jump = Math.hypot(ex, ey) > SNAP;
      tr = { t, ex: jump ? 0 : ex, ey: jump ? 0 : ey, ea: jump ? 0 : angleTo(e.a + e.w * age, ra) };
      this.tracks.set(id, tr);
    }
    for (const id of gone) {
      world.remove(id);
      this.tracks.delete(id);
    }
    if (present) {
      for (const e of [...world.list]) {
        if (present.has(e.id)) continue;
        world.remove(e.id);
        this.tracks.delete(e.id);
      }
    }
  }

  private drawnAt = 0;

  advance(world: World, t: number, dt: number) {
    const until = Math.min(t, this.lastT + COAST);
    const keep = Math.exp(-14 * dt);
    this.drawnAt = until;
    for (const e of world.list) {
      const tr = this.tracks.get(e.id);
      if (!tr) continue;
      const age = (until - tr.t) / 1000;
      tr.ex *= keep;
      tr.ey *= keep;
      tr.ea *= keep;
      e.rx = e.x + e.vx * age + tr.ex;
      e.ry = e.y + e.vy * age + tr.ey;
      e.ra = e.a + e.w * age + tr.ea;
    }
  }

  /** Turn what is on screen into real state: this window is about to become the host. */
  settle(world: World) {
    for (const e of world.list) {
      if (!this.tracks.has(e.id)) continue;
      e.x = e.rx;
      e.y = e.ry;
      e.a = e.ra;
    }
    this.reset();
  }

  reset() {
    this.tracks.clear();
    this.lastT = 0;
  }
}
