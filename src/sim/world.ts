/** Every kind of thing that can exist in the shared world. Order is part of the wire format. */
export const Kind = {
  Ball: 1,
  Crate: 2,
  Spring: 3,
  Well: 4,
  Portal: 5,
  Bar: 6,
  Critter: 7,
  Planet: 8,
  Comet: 9,
  Star: 10,
  Minnow: 11,
  Jelly: 12,
  Eel: 13,
  Mote: 14,
  Bell: 15,
  Wave: 16,
  Goal: 17,
  Source: 18,
  Mark: 19,
  Lamp: 20,
  Ember: 21,
} as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

/** One flat shape for everything, so syncing, saving and handing over never need per-game code. */
export interface Entity {
  id: number;
  k: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  w: number;
  /** Radius, or half width. */
  r: number;
  /** Half height. */
  h: number;
  /** Ink slot. */
  c: number;
  /** State; meaning depends on the kind. */
  s: number;
  p: number;
  q: number;
  u: number;
  /** Where to draw it this frame. Set by the engine; never sent. */
  rx: number;
  ry: number;
  ra: number;
}

export const STRIDE = 15;
const FIELDS = ['id', 'k', 'x', 'y', 'vx', 'vy', 'a', 'w', 'r', 'h', 'c', 's', 'p', 'q', 'u'] as const;

export class World {
  private map = new Map<number, Entity>();
  /** Stable iteration order; rebuilt only when the population changes. */
  list: Entity[] = [];
  nextId = 1;
  /** Everything else the current experience needs to remember. Must stay JSON-safe. */
  meta: Record<string, unknown> = {};

  spawn(k: number, init: Partial<Entity>): Entity {
    const e: Entity = { id: this.nextId++, k, x: 0, y: 0, vx: 0, vy: 0, a: 0, w: 0, r: 10, h: 10, c: 1, s: 0, p: 0, q: 0, u: 0, rx: 0, ry: 0, ra: 0, ...init };
    e.rx = e.x;
    e.ry = e.y;
    e.ra = e.a;
    this.add(e);
    return e;
  }

  add(e: Entity) {
    if (this.map.has(e.id)) this.remove(e.id);
    this.map.set(e.id, e);
    this.list.push(e);
    if (e.id >= this.nextId) this.nextId = e.id + 1;
  }

  get(id: number) {
    return this.map.get(id);
  }

  remove(id: number): boolean {
    const e = this.map.get(id);
    if (!e) return false;
    this.map.delete(id);
    this.list = this.list.filter((q) => q !== e);
    return true;
  }

  of(k: number): Entity[] {
    return this.list.filter((e) => e.k === k);
  }

  clear() {
    this.map.clear();
    this.list = [];
    this.meta = {};
  }

  pack(): number[][] {
    return this.list.map((e) => FIELDS.map((f) => Math.round(e[f] * 1000) / 1000));
  }

  unpack(rows: number[][]) {
    this.clear();
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== STRIDE || !row.every(Number.isFinite)) continue;
      const e = { rx: row[2], ry: row[3], ra: row[6] } as unknown as Entity;
      FIELDS.forEach((f, i) => (e[f] = row[i]!));
      this.add(e);
    }
  }
}

export function write(e: Entity, out: Float32Array, at: number) {
  for (let i = 0; i < STRIDE; i++) out[at + i] = e[FIELDS[i]!];
}
export function read(src: Float32Array, at: number, e: Entity) {
  for (let i = 0; i < STRIDE; i++) e[FIELDS[i]!] = src[at + i]!;
}
