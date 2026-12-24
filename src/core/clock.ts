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
