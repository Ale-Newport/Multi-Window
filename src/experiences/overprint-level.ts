import { contains, inset, type Rect, type Rng } from '../core/math';

/** A mark wants exactly these inks over it: bit 0 pink, bit 1 blue, bit 2 yellow. */
export interface Mark {
  x: number;
  y: number;
  mask: number;
}
export interface Level {
  marks: Mark[];
  /** One arrangement that works. Proof that the level can be solved. */
  solution: Rect[];
}

export const MARK_R = 30;

export const maskAt = (x: number, y: number, sheets: readonly Rect[]) => sheets.reduce((m, r, i) => (contains(r, x, y) ? m | (1 << i % 3) : m), 0);
export const solved = (marks: readonly Mark[], sheets: readonly Rect[]) => marks.every((q) => maskAt(q.x, q.y, sheets) === q.mask);

/**
 * Levels are made backwards: lay the windows down at random (keeping their real sizes), then
 * put marks where the overlaps fell. So every level has at least one answer.
 */
export function makeLevel(sizes: readonly { w: number; h: number }[], arena: Rect, level: number, now: readonly Rect[], rand: Rng): Level {
  const want = Math.min(7, 2 + Math.floor(level / 2));
  let best: Level | null = null;
  for (let attempt = 0; attempt < 60; attempt++) {
    const solution: Rect[] = [];
    for (const { w, h } of sizes.slice(0, 3)) {
      const prev = solution[solution.length - 1];
      let x: number;
      let y: number;
      if (prev && level > 1) {
        // Offset by 35 to 75 % so the sheets overlap without one hiding the other.
        x = prev.x + (rand() < 0.5 ? -1 : 1) * prev.w * (0.35 + rand() * 0.4);
        y = prev.y + (rand() < 0.5 ? -1 : 1) * prev.h * (0.1 + rand() * 0.55);
      } else {
        x = arena.x + rand() * Math.max(0, arena.w - w);
        y = arena.y + rand() * Math.max(0, arena.h - h);
      }
      const cw = Math.min(w, arena.w);
      const ch = Math.min(h, arena.h);
      solution.push({ x: Math.min(Math.max(x, arena.x), arena.x + arena.w - cw), y: Math.min(Math.max(y, arena.y), arena.y + arena.h - ch), w: cw, h: ch });
    }
    const field = inset(arena, MARK_R + 10);
    const byMask = new Map<number, Mark[]>();
    for (let i = 0; i < 420; i++) {
      const x = Math.round(field.x + rand() * field.w);
      const y = Math.round(field.y + rand() * field.h);
      // Stay clear of every edge, so a nearly right arrangement does not miss by a pixel.
      const near = solution.some((r) => contains(r, x, y, MARK_R) && !contains(inset(r, MARK_R), x, y));
      const mask = maskAt(x, y, solution);
      if (near || !mask) continue;
      const list = byMask.get(mask) ?? [];
      if (list.every((q) => Math.hypot(q.x - x, q.y - y) > MARK_R * 2.6)) list.push({ x, y, mask });
      byMask.set(mask, list);
    }
    // Overlaps first: they are the point of the game.
    const masks = [...byMask.keys()].sort((a, b) => bits(b) - bits(a) || rand() - 0.5);
    if (level > 1 && !masks.some((m) => bits(m) > 1)) continue;
    const marks: Mark[] = [];
    const clear = (q: Mark) => marks.every((o) => Math.hypot(o.x - q.x, o.y - q.y) > MARK_R * 2.6);
    for (let round = 0; marks.length < want && round < 6; round++)
      for (const m of masks) {
        const pick = byMask.get(m)!.find((q) => clear(q));
        if (pick && marks.length < want) marks.push(pick);
      }
    if (marks.length < Math.min(want, 2) || solved(marks, now)) continue;
    const made = { marks, solution };
    if (marks.length === want) return made;
    if (!best || marks.length > best.marks.length) best = made;
  }
  return best ?? { marks: [], solution: [] };
}

export const bits = (m: number) => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1);
