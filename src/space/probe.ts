import { type Rect } from '../core/math';

/**
 * Where is this page on the desktop?
 *
 * Browsers expose the position of the *window*, not of the page inside it, and say nothing
 * about zoom. We start from an estimate (all chrome is at the top) and correct it with
 * pointer events, which report the same spot in both desktop and page coordinates.
 */
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];

export interface Geometry {
  view: Rect;
  frame: Rect;
  /** Page zoom: desktop units per page CSS pixel. */
  zoom: number;
}

export interface WindowLike {
  screenX: number;
  screenY: number;
  outerWidth: number;
  outerHeight: number;
  innerWidth: number;
  innerHeight: number;
  mozInnerScreenX?: number;
  mozInnerScreenY?: number;
}

export function guessZoom(w: WindowLike): number {
  const { outerWidth: o, innerWidth: i } = w;
  if (!o || !i || (o - i >= 0 && o - i <= 20)) return 1;
  // Side borders are 0 to 20 px wide on every desktop, so the right zoom leaves about that much over.
  for (const z of ZOOMS) {
    const rest = o - i * z;
    if (rest >= -2 && rest <= 20 && w.innerHeight * z <= w.outerHeight + 2) return z;
  }
  return 1; // A docked sidebar or devtools: zoom cannot be told from here.
}

export class Probe {
  private fix: { x: number; y: number; key: string } | null = null;
  /** Fixed geometry, for tests and for embedded pages. */
  override: Rect | null = null;

  constructor(private win: WindowLike = window) {}

  private key() {
    const w = this.win;
    return `${w.outerWidth - w.innerWidth}:${w.outerHeight - w.innerHeight}`;
  }

  sample(): Geometry {
    const w = this.win;
    if (this.override) {
      const v = this.override;
      return { view: { ...v }, frame: { x: v.x, y: v.y - 40, w: v.w, h: v.h + 40 }, zoom: v.w / Math.max(1, w.innerWidth) };
    }
    const zoom = guessZoom(w);
    const vw = w.innerWidth * zoom;
    const vh = w.innerHeight * zoom;
    // Some browsers report 0 for the outer size (embedded views, mobile).
    const frame: Rect = { x: w.screenX || 0, y: w.screenY || 0, w: Math.max(w.outerWidth || 0, vw), h: Math.max(w.outerHeight || 0, vh) };
    let ox = (frame.w - vw) / 2;
    let oy = frame.h - vh - (ox > 0 && ox <= 10 ? ox : 0);
    if (typeof w.mozInnerScreenX === 'number' && zoom === 1) {
      const mx = w.mozInnerScreenX - frame.x;
      const my = (w.mozInnerScreenY ?? 0) - frame.y;
      if (this.plausible(mx, my, frame, vw, vh)) {
        ox = mx;
        oy = my;
      }
    } else if (this.fix && this.fix.key === this.key()) {
      ox = this.fix.x;
      oy = this.fix.y;
    }
    return { view: { x: frame.x + ox, y: frame.y + Math.max(0, oy), w: vw, h: vh }, frame, zoom };
  }

  private plausible(ox: number, oy: number, frame: Rect, vw: number, vh: number) {
    return ox >= -1 && oy >= -1 && ox <= frame.w - vw + 1 && oy <= frame.h - vh + 1;
  }

  /** Feed any trusted mouse event. */
  calibrate(e: { screenX: number; screenY: number; clientX: number; clientY: number }): void {
    const w = this.win;
    const zoom = guessZoom(w);
    const ox = e.screenX - e.clientX * zoom - w.screenX;
    const oy = e.screenY - e.clientY * zoom - w.screenY;
    // While a window is moving the two readings can come from different moments.
    if (!this.plausible(ox, oy, { x: 0, y: 0, w: w.outerWidth, h: w.outerHeight }, w.innerWidth * zoom, w.innerHeight * zoom)) return;
    const key = this.key();
    // Pointer coordinates are rounded: only move the fix when it is clearly wrong.
    if (this.fix?.key === key && Math.abs(this.fix.x - ox) < 2 && Math.abs(this.fix.y - oy) < 2) return;
    this.fix = { x: ox, y: oy, key };
  }
}

/** All monitors, if the person allowed it; otherwise the one this window is on. */
export class Screens {
  rects: Rect[] = [];
  detailed = false;
  onchange: (() => void) | null = null;

  constructor() {
    this.single();
  }

  static get supported() {
    return typeof window !== 'undefined' && 'getScreenDetails' in window;
  }
  static get extended() {
    return !!(window.screen as Screen & { isExtended?: boolean }).isExtended;
  }

  private single() {
    const s = window.screen as Screen & { availLeft?: number; availTop?: number };
    this.rects = [{ x: s.availLeft ?? 0, y: s.availTop ?? 0, w: s.availWidth || innerWidth, h: s.availHeight || innerHeight }];
  }

  refresh() {
    if (!this.detailed) this.single();
  }

  /** Must run from a click: the browser shows a permission prompt. */
  async enable(): Promise<boolean> {
    if (!Screens.supported) return false;
    try {
      type Detail = { availLeft: number; availTop: number; availWidth: number; availHeight: number };
      const get = (window as unknown as { getScreenDetails(): Promise<EventTarget & { screens: Detail[] }> }).getScreenDetails;
      const details = await get.call(window);
      const read = () => {
        this.rects = details.screens.map((s) => ({ x: s.availLeft, y: s.availTop, w: s.availWidth, h: s.availHeight }));
        this.onchange?.();
      };
      this.detailed = true;
      details.addEventListener('screenschange', read);
      read();
      return true;
    } catch {
      return false; // Declined. One screen still works.
    }
  }

  /** The monitor containing most of a rect. */
  home(r: Rect): Rect {
    let best = this.rects[0]!;
    let area = -1;
    for (const s of this.rects) {
      const a =
        Math.max(0, Math.min(r.x + r.w, s.x + s.w) - Math.max(r.x, s.x)) * Math.max(0, Math.min(r.y + r.h, s.y + s.h) - Math.max(r.y, s.y));
      if (a > area) {
        area = a;
        best = s;
      }
    }
    return best;
  }
}
