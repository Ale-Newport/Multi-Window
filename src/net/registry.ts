import { uptime } from '../core/clock';
import { sameRect } from '../core/math';
import type { Bus } from './bus';
import type { Presence } from './protocol';

const HEARTBEAT = 700;
/** A visible window beats every 700 ms, so three seconds of silence means it is gone. */
const STALE_VISIBLE = 3200;
/** Browsers throttle hidden pages to as little as one timer a minute. */
const STALE_HIDDEN = 95_000;
export const PRINT_COUNT = 6;

export const lockName = (id: string) => `knothole:win:${id}`;
const hasLocks = () => typeof navigator !== 'undefined' && !!navigator.locks;

/**
 * Claim a window id. Reloading keeps the id (so the window keeps its colour), but
 * window.open() and "Duplicate tab" copy sessionStorage, so the id must be proved unique:
 * each live window holds a Web Lock named after its id, and the browser frees that lock
 * the instant the page dies, even if it crashes.
 */
export async function claimId(previous: string | null): Promise<string> {
  const fresh = () => Math.random().toString(36).slice(2, 8) + Math.random().toString(36).slice(2, 5);
  if (!hasLocks()) return fresh();
  for (const id of previous ? [previous, fresh()] : [fresh()]) {
    const ok = await new Promise<boolean>((resolve) => {
      navigator.locks
        .request(lockName(id), { ifAvailable: true }, (lock) => {
          resolve(!!lock);
          return lock ? new Promise<void>(() => {}) : undefined; // held for the life of the page
        })
        .catch(() => resolve(false));
    });
    if (ok) return id;
  }
  return fresh();
}

export interface Peer {
  p: Presence;
  seen: number;
  /** Smoothed window velocity in world units per second. */
  vx: number;
  vy: number;
  movedAt: number;
}

export type RegistryEvent = 'join' | 'leave' | 'change';

/** Who is out there. Every window keeps its own copy; none is in charge of it. */
export class Registry {
  readonly peers = new Map<string, Peer>();
  private listeners = new Set<(e: RegistryEvent, p: Presence) => void>();
  private lastSent = 0;
  private sweeping = false;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private bus: Bus,
    readonly me: Presence,
  ) {
    this.touch(me);
    bus.on('hello', (m) => {
      this.accept(m.p);
      this.bus.send({ type: 'here', from: this.me.id, to: m.from, p: this.me });
    });
    bus.on('here', (m) => this.accept(m.p));
    bus.on('bye', (m) => this.drop(m.from));
  }

  start() {
    this.bus.send({ type: 'hello', from: this.me.id, p: this.me });
    this.lastSent = uptime();
    this.timer = setInterval(() => this.beat(), HEARTBEAT);
  }

  stop() {
    clearInterval(this.timer);
    this.bus.send({ type: 'bye', from: this.me.id });
  }

  on(fn: (e: RegistryEvent, p: Presence) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Publish my presence now. Callers coalesce to at most once per frame. */
  announce() {
    this.touch(this.me);
    this.lastSent = uptime();
    this.bus.send({ type: 'here', from: this.me.id, p: this.me });
  }

  private beat() {
    if (uptime() - this.lastSent > HEARTBEAT * 0.8) this.announce();
    void this.sweep();
  }

  private touch(p: Presence) {
    const t = uptime();
    const prev = this.peers.get(p.id);
    if (!prev) {
      this.peers.set(p.id, { p: structuredClone(p), seen: t, vx: 0, vy: 0, movedAt: 0 });
      return;
    }
    const dt = Math.max(1, t - prev.seen) / 1000;
    const dx = p.view.x - prev.p.view.x;
    const dy = p.view.y - prev.p.view.y;
    if (dt < 0.25) {
      const k = 0.45;
      prev.vx += (dx / dt - prev.vx) * k;
      prev.vy += (dy / dt - prev.vy) * k;
    } else {
      prev.vx = prev.vy = 0;
    }
    if (dx || dy) prev.movedAt = t;
    prev.seen = t;
    prev.p = structuredClone(p);
  }

  private accept(p: Presence) {
    const known = this.peers.get(p.id);
    const before = known?.p;
    this.touch(p);
    // Two windows opened in the same instant can pick the same print. The younger one moves on.
    const clash = p.print === this.me.print && (p.born < this.me.born || (p.born === this.me.born && p.id < this.me.id));
    if (clash && this.peers.size <= PRINT_COUNT) {
      const free = this.freePrint();
      if (free !== this.me.print) {
        this.me.print = free;
        this.announce();
      }
    }
    if (!before) this.emit('join', p);
    else if (
      before.visible !== p.visible ||
      before.wall !== p.wall ||
      before.print !== p.print ||
      before.panes.length !== p.panes.length ||
      !sameRect(before.view, p.view)
    )
      this.emit('change', p);
  }

  freePrint(): number {
    const used = new Set([...this.peers.values()].filter((q) => q.p.id !== this.me.id).map((q) => q.p.print));
    for (let i = 0; i < PRINT_COUNT; i++) if (!used.has(i)) return i;
    return this.peers.size % PRINT_COUNT;
  }

  drop(id: string) {
    const peer = this.peers.get(id);
    if (!peer || id === this.me.id) return;
    this.peers.delete(id);
    this.emit('leave', peer.p);
  }

  /** Remove windows that died without saying goodbye. */
  async sweep(t = uptime()) {
    if (this.sweeping) return;
    const quiet = [...this.peers.values()].filter((q) => q.p.id !== this.me.id && t - q.seen > STALE_VISIBLE);
    if (!quiet.length) return;
    this.sweeping = true;
    try {
      // Silence can also mean "throttled". The lock table knows the difference.
      const held = hasLocks() ? new Set((await navigator.locks.query()).held?.map((l) => l.name)) : null;
      for (const q of quiet) {
        if (held ? !held.has(lockName(q.p.id)) : t - q.seen > (q.p.visible ? STALE_VISIBLE : STALE_HIDDEN)) this.drop(q.p.id);
      }
    } catch (err) {
      console.warn('[knothole] stale-window sweep failed', err);
    } finally {
      this.sweeping = false;
    }
  }

  private emit(e: RegistryEvent, p: Presence) {
    this.listeners.forEach((fn) => fn(e, p));
  }

  /** Oldest first, so every window lists them in the same order. */
  all(): Peer[] {
    return [...this.peers.values()].sort((a, b) => a.p.born - b.p.born || (a.p.id < b.p.id ? -1 : 1));
  }

  velocity(id: string): { vx: number; vy: number } {
    const q = this.peers.get(id);
    return q && uptime() - q.movedAt < 90 ? { vx: q.vx, vy: q.vy } : { vx: 0, vy: 0 };
  }
}
