/**
 * A clock every window on this machine agrees on.
 *
 * performance.now() is smooth but private to a page; Date.now() is shared but coarse.
 * We take the smooth one and pin it to the shared one, re-pinning only when they drift
 * apart (laptop sleep, NTP step).
 */
let offset = Date.now() - performance.now();
let lastCheck = 0;

export function now(): number {
  const p = performance.now();
  if (p - lastCheck > 1000) {
    lastCheck = p;
    const drift = Date.now() - (p + offset);
    if (Math.abs(drift) > 12) offset += drift;
  }
  return p + offset;
}

/**
 * Milliseconds that only ever go forward, for "how long since…" inside one page.
 *
 * now() follows the system clock, which can be set back or jump ahead (time sync, waking from
 * sleep). Measured with that, a silence can look hours long, or like it has not begun yet.
 */
export const uptime = (): number => performance.now();
