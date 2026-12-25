import type { Rect, Rng } from '../core/math';
import type { FxEvent, Input } from '../net/protocol';
import type { Draw } from '../render/draw';
import type { Print } from '../render/prints';
import type { World } from '../sim/world';
import type { Aperture, Region } from '../space/region';

export interface PointerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  down: boolean;
  /** Shared-clock ms of the last report. */
  t: number;
}

/** What a simulation can see and touch. Exists only in the host window. */
export interface SimCtx {
  w: World;
  /** Shared time in seconds. */
  t: number;
  region: Region;
  aps: Aperture[];
  /** The stretch of desktop a game is played on. */
  arena: Rect;
  /** Arena plus every window, wherever it is. */
  bounds: Rect;
  pointers: Map<string, PointerState>;
  rand: Rng;
  /** Longer clocks and slower things in games. */
  relaxed: boolean;
  fx(e: FxEvent): void;
}

export interface Sim {
  /** Called at a fixed 60 Hz. */
  step(dt: number): void;
  input?(from: string, input: Input): void;
  /** Apertures appeared, vanished, moved or joined up. */
  reshape?(): void;
  dispose?(): void;
}

/** What drawing code can see. Runs in every window. */
export interface ViewCtx {
  d: Draw;
  w: World;
  t: number;
  dt: number;
  view: Rect;
  me: string;
  aps: Aperture[];
  region: Region;
  arena: Rect;
  pointers: Map<string, PointerState>;
  reduced: boolean;
  /** Scratch space that lives as long as this experience stays on screen here. */
  local: Record<string, unknown>;
}

export interface Param {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  /** Words for the ends of the scale. */
  ends?: [string, string];
}

export interface Tool {
  id: string;
  label: string;
  /** One line shown while the tool is selected. */
  hint: string;
  /** SVG path data on a 24 px grid. */
  icon: string;
}

export interface HudStat {
  label: string;
  value: string;
  /** 0..1 draws a meter. */
  meter?: number;
  alarm?: boolean;
}
export interface Hud {
  stats?: HudStat[];
  card?: { title: string; body: string; actions: { label: string; act: string }[] };
}

export interface Experience {
  id: string;
  title: string;
  blurb: string;
  /** What to try first, shown when the experience opens. */
  hint: string;
  how: string[];
  kind: 'world' | 'game';
  /** How many holes it needs to make sense. */
  needs: 1 | 2;
  /** Shifts which print each window gets, so every experience has its own look. */
  tint: number;
  /** Same stock in every window, ignoring tint. */
  print?: Print;
  tools?: Tool[];
  params?: Param[];
  buttons?: { act: string; label: string }[];
  /** `fresh` is false when taking over or restoring: the world already has its contents. */
  create(ctx: SimCtx, fresh: boolean): Sim;
  view(v: ViewCtx): void;
  hud?(w: World): Hud | null;
  /** Colour for a paper window's bar, when the print alone does not say enough. */
  bar?(aps: readonly Aperture[], id: string): string | undefined;
  /** Pinpricks to leave in a paper wall, so hidden goals can be hunted. */
  pins?(w: World): { x: number; y: number; r: number }[];
}
