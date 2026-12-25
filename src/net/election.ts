import { uptime } from '../core/clock';
import type { Registry } from './registry';

/**
 * Exactly one window runs the simulation. Two strategies share this interface:
 *
 * - LockElection: whoever holds the Web Lock is host. The browser guarantees one holder and
 *   hands the lock on the moment a page closes or crashes, so there is no split brain and
 *   no timeout to tune.
 * - ElderElection: where Web Locks are missing, the oldest visible window hosts.
 */
export interface Election {
  readonly isHost: boolean;
  /** Only visible windows compete: hidden ones do not get animation frames. */
  setEligible(eligible: boolean): void;
  onchange: ((host: boolean) => void) | null;
  /** Take over from a host that is alive but frozen. */
  usurp(): void;
}

const HOST_LOCK = 'knothole:host';

export class LockElection implements Election {
  isHost = false;
  onchange: ((host: boolean) => void) | null = null;
  private eligible = false;
  private release: (() => void) | null = null;
  private waiting: AbortController | null = null;

  constructor(private lock = HOST_LOCK) {}

  setEligible(eligible: boolean) {
    if (eligible === this.eligible) return;
    this.eligible = eligible;
    if (eligible) this.queue(false);
    else {
      this.waiting?.abort();
      this.waiting = null;
      this.release?.();
    }
  }

  usurp() {
    if (this.isHost || !this.eligible) return;
    this.waiting?.abort();
    this.queue(true);
  }

  private queue(steal: boolean) {
    const ctl = new AbortController();
    this.waiting = ctl;
    const hold = () => {
      this.waiting = null;
      if (!this.eligible) return;
      return new Promise<void>((resolve) => {
        this.release = () => {
          this.release = null;
          this.set(false);
          resolve();
        };
        this.set(true);
      });
    };
    // `steal` and `signal` cannot be combined.
    navigator.locks.request(this.lock, steal ? { steal: true } : { signal: ctl.signal }, hold).catch((err: Error) => {
      if (err.name !== 'AbortError') console.warn('[knothole] host lock failed', err);
      // An AbortError while hosting means another window stole the lock: step down and requeue.
      if (this.release) {
        this.release = null;
        this.set(false);
        if (this.eligible) this.queue(false);
      }
    });
  }

  private set(host: boolean) {
    if (host === this.isHost) return;
    this.isHost = host;
    this.onchange?.(host);
  }
}

export class ElderElection implements Election {
  isHost = false;
  onchange: ((host: boolean) => void) | null = null;
  private eligible = false;
  private since = uptime();
  constructor(
    private reg: Registry,
    tick = 250,
  ) {
    setInterval(() => this.check(), tick);
    reg.on(() => this.check());
  }
  setEligible(eligible: boolean) {
    this.eligible = eligible;
    this.since = uptime();
    this.check();
  }
  usurp() {
    this.check();
  }
  private check() {
    // Give existing windows a moment to answer "hello" before assuming we are alone.
    if (this.eligible && !this.isHost && uptime() - this.since < 200) return;
    const elder = this.reg.all().find((q) => q.p.visible);
    const host = this.eligible && elder?.p.id === this.reg.me.id;
    if (host === this.isHost) return;
    this.isHost = host;
    this.onchange?.(host);
  }
}

export const createElection = (reg: Registry): Election =>
  typeof navigator !== 'undefined' && navigator.locks ? new LockElection() : new ElderElection(reg);
