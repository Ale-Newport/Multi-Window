import type { Rect } from '../core/math';

/** A draggable hole cut into a page that is acting as a wall. Coordinates are page CSS pixels. */
export interface Pane extends Rect {
  id: string;
  print: number;
  round?: boolean;
}

/** Everything a window tells the others about itself. */
export interface Presence {
  id: string;
  /** Shared-clock time it joined. Decides ties: older wins. */
  born: number;
  /** Which screen print this window shows the world in. */
  print: number;
  visible: boolean;
  /** Viewport in world units (desktop CSS pixels). */
  view: Rect;
  /** Whole window including its title bar and toolbars. */
  frame: Rect;
  /** The page is a wall and only its panes are holes. */
  wall: boolean;
  panes: Pane[];
  focusedAt: number;
  /** Has been clicked, so the browser lets it make sound. */
  audible: boolean;
}

export type PointerPhase = 'down' | 'move' | 'up' | 'leave' | 'double';

export interface PointerInput {
  kind: 'pointer';
  phase: PointerPhase;
  x: number;
  y: number;
  tool: string;
  alt: boolean;
}
export interface ActInput {
  kind: 'act';
  act: string;
  value?: number | string;
}
export type Input = PointerInput | ActInput;

export interface FxEvent {
  /** What to draw. */
  k: string;
  x: number;
  y: number;
  /** Ink slot. */
  c?: number;
  n?: number;
  power?: number;
  /** Sound to play, if any, with its pitch and loudness. */
  snd?: string;
  f?: number;
  g?: number;
  id?: number;
}

export interface Peek {
  t: number;
}

export interface Snapshot {
  type: 'snap';
  from: string;
  to?: string;
  term: number;
  epoch: number;
  exp: string;
  /** Shared-clock time this state is true at. */
  t: number;
  /** Complete state rather than a delta. */
  full: boolean;
  data: Float32Array;
  gone: number[];
  meta?: string;
  wipe?: { x: number; y: number; t: number };
  peek?: Peek;
}

export type Message =
  | { type: 'hello'; from: string; to?: string; p: Presence }
  | { type: 'here'; from: string; to?: string; p: Presence }
  | { type: 'bye'; from: string; to?: string }
  | { type: 'want'; from: string; to?: string }
  | { type: 'input'; from: string; to?: string; input: Input }
  | { type: 'switch'; from: string; to?: string; exp: string; x: number; y: number; restart: boolean; seed?: string }
  | { type: 'fx'; from: string; to?: string; list: FxEvent[] }
  | { type: 'place'; from: string; to?: string; x: number; y: number }
  | { type: 'settings'; from: string; to?: string; json: string }
  | { type: 'reset'; from: string; to?: string }
  | { type: 'knock'; from: string; to?: string; x: number; y: number }
  | Snapshot;
