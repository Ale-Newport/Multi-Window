import type { Entity } from '../sim/world';

/**
 * A portal is a line segment: centre (x, y), half length h, and a facing angle a (its normal).
 * Things keep their speed; their direction turns by the difference between the two mouths.
 */
type Mouth = Pick<Entity, 'x' | 'y' | 'a' | 'h'>;

export interface Traveller {
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
}

/** Signed distance in front of the portal, and position along it. */
export function local(m: Mouth, x: number, y: number): { n: number; t: number } {
  const c = Math.cos(m.a);
  const s = Math.sin(m.a);
  const dx = x - m.x;
  const dy = y - m.y;
  return { n: dx * c + dy * s, t: -dx * s + dy * c };
}

/** Did a point moving from `from` to `to` pass through the mouth? Works at any speed. */
export function crossing(m: Mouth, from: { x: number; y: number }, to: { x: number; y: number }): boolean {
  const a = local(m, from.x, from.y);
  const b = local(m, to.x, to.y);
  if (a.n === 0 || a.n > 0 === b.n > 0) return false;
  const k = a.n / (a.n - b.n);
  return Math.abs(a.t + (b.t - a.t) * k) <= m.h;
}

/** Map a traveller from mouth a to mouth z. Going in the front of one comes out the front of the other. */
export function through(a: Mouth, z: Mouth, p: Traveller): Traveller & { side: number } {
  const turn = z.a - a.a + Math.PI;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const dx = p.x - a.x;
  const dy = p.y - a.y;
  // Turning by pi plus the angle difference takes "into a" to "out of z".
  const x = z.x + dx * c - dy * s;
  const y = z.y + dx * s + dy * c;
  return {
    x,
    y,
    vx: p.vx * c - p.vy * s,
    vy: p.vx * s + p.vy * c,
    a: p.a + turn,
    side: Math.sign(local(z, x, y).n) || 1,
  };
}
