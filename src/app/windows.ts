import { clamp, type Rect } from '../core/math';
import type { Engine } from './engine';

/** Opening, placing and tidying real browser windows. Everything here starts from a click. */
export class Windows {
  private kids: Window[] = [];
  constructor(private e: Engine) {}

  url(extra: Record<string, string> = {}): string {
    const u = new URL(location.href);
    u.hash = '';
    u.searchParams.set('w', '1');
    for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
    return u.href;
  }

  /** Beside this window if there is room, otherwise on top of it. */
  private spot(w: number, h: number): { x: number; y: number } {
    const f = this.e.me.frame;
    const s = this.e.screens.home(f);
    const n = this.live().length;
    const step = (n % 4) * 46;
    const y = clamp(f.y + 70 + step, s.y, s.y + s.h - h - 40);
    const right = s.x + s.w - (f.x + f.w);
    const left = f.x - s.x;
    if (right > w + 24) return { x: f.x + f.w + 24 + (n % 2) * 20, y };
    if (left > w + 24) return { x: f.x - w - 24 - (n % 2) * 20, y };
    return { x: clamp(f.x + f.w - w - 60 - step, s.x, s.x + s.w - w), y: clamp(f.y + 130 + step, s.y, s.y + s.h - h - 40) };
  }

  open(extra: Record<string, string> = {}, w = 420, h = 400): boolean {
    const { x, y } = this.spot(w, h);
    // Popup blockers answer with null, or with a window that is already closed.
    const kid = window.open(this.url(extra), `knothole-${Date.now().toString(36)}`, `popup=yes,width=${w},height=${h},left=${Math.round(x)},top=${Math.round(y)}`);
    if (!kid || kid.closed) return false;
    this.kids.push(kid);
    return true;
  }

  live() {
    return (this.kids = this.kids.filter((k) => !k.closed));
  }

  /** Bring the windows we opened to the front and lay them out in a row. Browsers only allow this for our own. */
  tidy(): number {
    const kids = this.live();
    if (!kids.length) return 0;
    const s: Rect = this.e.screens.home(this.e.me.frame);
    const cols = Math.ceil(Math.sqrt(kids.length));
    const w = clamp(Math.floor(s.w / 2 / cols), 260, 460);
    const h = clamp(Math.floor(s.h / 2), 260, 420);
    kids.forEach((k, i) => {
      try {
        k.resizeTo(w, h);
        k.moveTo(Math.round(s.x + s.w - w * (cols - (i % cols)) - 20), Math.round(s.y + 60 + Math.floor(i / cols) * h));
        k.focus();
      } catch (err) {
        console.warn('[knothole] could not move a window', err);
      }
    });
    return kids.length;
  }

  closeAll() {
    this.live().forEach((k) => k.close());
    this.kids = [];
  }
}
