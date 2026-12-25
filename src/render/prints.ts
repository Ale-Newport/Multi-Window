/** Ink slots. Shapes name a slot, never a colour, so one object prints differently in every window. */
export const Ink = {
  Paper: 0,
  Line: 1,
  A: 2,
  B: 3,
  C: 4,
  Wall: 5,
  White: 6,
  Black: 7,
  /** Overprint inks: the same in every window, because the puzzle depends on them. */
  Pink: 8,
  Blue: 9,
  Yellow: 10,
} as const;

export interface Print {
  name: string;
  paper: string;
  line: string;
  a: string;
  b: string;
  c: string;
}

export const PRINTS: readonly Print[] = [
  { name: 'Cobalt', paper: '#1c33d1', line: '#f1efff', a: '#ff7d9c', b: '#ffd02e', c: '#0d1a7d' },
  { name: 'Flamingo', paper: '#ff93ad', line: '#23104f', a: '#1c33d1', b: '#fff3b8', c: '#ec3f63' },
  { name: 'Sodium', paper: '#ffc61a', line: '#23104f', a: '#f0386b', b: '#1c33d1', c: '#ff8f0f' },
  { name: 'Spearmint', paper: '#86dcbd', line: '#122553', a: '#ff5a63', b: '#fff6c4', c: '#23967f' },
  { name: 'Aubergine', paper: '#3c1361', line: '#ffe9f3', a: '#ff6d3f', b: '#86dcbd', c: '#6a2a9e' },
  { name: 'Tangerine', paper: '#ff6433', line: '#2b0c3d', a: '#ffe27a', b: '#2a1fa8', c: '#d6391a' },
];

/** White stock, used where every window has to show the same colours. */
export const NEWSPRINT: Print = { name: 'Newsprint', paper: '#f2f1f7', line: '#1d1740', a: '#ff4b5c', b: '#2f55ff', c: '#d5d2e6' };

export const WALL = '#e4e1ef';
export const WALL_INK = '#1d1740';

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

/** The three process inks: Ink.Pink, Ink.Blue, Ink.Yellow. */
export const PRESS = ['#ff5f8f', '#38b0ff', '#ffe13a'] as const;

const cache = new Map<Print, Float32Array>();
export function paletteOf(p: Print): Float32Array {
  let out = cache.get(p);
  if (!out) {
    const all = [p.paper, p.line, p.a, p.b, p.c, WALL, '#ffffff', '#160f33', ...PRESS];
    out = new Float32Array(all.flatMap(rgb));
    cache.set(p, out);
  }
  return out;
}
export const INK_COUNT = 11;
