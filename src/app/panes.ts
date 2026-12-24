import { clamp } from '../core/math';
import type { Pane } from '../net/protocol';
import { PRINTS } from '../render/prints';
import { h, icon, ICONS } from './dom';
import type { Engine } from './engine';

export const MIN_PANE = 110;
export const MAX_PANES = 6;
const BAR = 26;

/** Handles for paper windows: draggable, resizable, and fully usable from the keyboard. */
export class Panes {
  readonly root = h('div', { class: 'panes' });
  private els = new Map<string, HTMLElement>();
  private n = 0;
  private top = 0;

  constructor(
    private e: Engine,
    private changed: () => void,
  ) {}

  get active() {
    return this.e.wall && !this.e.panes.some((p) => p.round);
  }

  /** Turn this page into a wall with `count` holes. */
  cut(count = 2) {
    const e = this.e;
    if (this.active) {
      if (e.panes.length < MAX_PANES) e.panes = [...e.panes, this.make(e.panes.length)];
    } else {
      e.panes = [];
      for (let i = 0; i < count; i++) e.panes = [...e.panes, this.make(i, count)];
      e.wall = true;
    }
    this.sync();
    this.changed();
  }

  private make(i: number, of = 0): Pane {
    const W = innerWidth;
    const H = innerHeight;
    const tall = W < 640;
    const w = clamp(W * (tall ? 0.6 : 0.36), MIN_PANE + 40, 520);
    const hh = clamp(H * (tall ? 0.28 : 0.46), MIN_PANE + 30, 440);
    const used = new Set(this.e.panes.map((p) => p.print));
    const print = [0, 1, 2, 3, 4, 5].map((k) => (k + this.e.me.print) % PRINTS.length).find((k) => !used.has(k)) ?? i % PRINTS.length;
    const x = of ? (i ? W - w - W * 0.1 : W * 0.1) : W * 0.5 - w / 2 + ((i * 47) % 120) - 60;
    const y = of ? (tall ? 170 + i * (hh + 40) : H * 0.55 - hh / 2 + (i ? 40 : -40)) : H * 0.4 - hh / 2 + ((i * 31) % 80);
    return { id: `${this.e.me.id}-${Date.now().toString(36)}${this.n++}`, x, y: Math.max(BAR + 60, y), w, h: hh, print };
  }

  close(id: string) {
    this.e.panes = this.e.panes.filter((p) => p.id !== id);
    if (!this.e.panes.length) {
      this.e.wall = false;
    }
    this.sync();
    this.changed();
  }

  private set(id: string, next: Partial<Pane>) {
    this.e.panes = this.e.panes.map((p) => {
      if (p.id !== id) return p;
      const q = { ...p, ...next };
      q.w = clamp(q.w, MIN_PANE, innerWidth);
      q.h = clamp(q.h, MIN_PANE, innerHeight);
      q.x = clamp(q.x, 60 - q.w, innerWidth - 60);
      q.y = clamp(q.y, BAR, innerHeight - 40);
      return q;
    });
    this.place(id);
  }

  private place(id: string) {
    const p = this.e.panes.find((q) => q.id === id);
    const el = this.els.get(id);
    if (!p || !el) return;
    el.style.transform = `translate(${p.x}px, ${p.y}px)`;
    el.style.width = `${p.w}px`;
    el.style.height = `${p.h}px`;
  }

  /** Match the handles to the panes. */
  sync() {
    const list = this.active ? this.e.panes : [];
    for (const [id, el] of this.els)
      if (!list.some((p) => p.id === id)) {
        el.remove();
        this.els.delete(id);
      }
    list.forEach((p, i) => {
      if (!this.els.has(p.id)) {
        const el = this.build(p, i);
        this.els.set(p.id, el);
        this.root.append(el);
      }
      const print = this.e.printOf(p.print);
      const el = this.els.get(p.id)!;
      el.style.setProperty('--p', this.e.exp.bar?.(this.e.aps, p.id) ?? print.paper);
      el.style.setProperty('--pl', print.line);
      this.place(p.id);
    });
  }

  private build(p: Pane, i: number) {
    const id = p.id;
    const now = () => this.e.panes.find((q) => q.id === id)!;
    const drag = (ev: PointerEvent, apply: (dx: number, dy: number, from: Pane) => Partial<Pane>) => {
      if (ev.button) return;
      ev.preventDefault();
      const from = { ...now() };
      const el = ev.currentTarget as HTMLElement;
      el.setPointerCapture(ev.pointerId);
      // The last one touched goes on top, like a real window. Re-inserting the element would do
      // that too, but it silently ends the pointer capture and drops fast drags.
      this.els.get(id)!.style.zIndex = String(++this.top);
      this.e.panes = [...this.e.panes.filter((q) => q.id !== id), now()];
      const move = (m: PointerEvent) => this.set(id, apply(m.clientX - ev.clientX, m.clientY - ev.clientY, from));
      const up = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
    };
    const bar = h(
      'div',
      {
        class: 'pane-bar',
        tabindex: 0,
        role: 'group',
        'aria-label': `Paper window ${i + 1}. Arrow keys move it, Shift and arrow keys resize it, Delete closes it.`,
        onpointerdown: (ev: PointerEvent) => drag(ev, (dx, dy, f) => ({ x: f.x + dx, y: f.y + dy })),
        onkeydown: (ev: KeyboardEvent) => {
          const step = ev.altKey ? 4 : 24;
          const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
          if (ev.key === 'Delete' || ev.key === 'Backspace') this.close(id);
          else if (d) {
            const q = now();
            this.set(id, ev.shiftKey ? { w: q.w + d[0]! * step, h: q.h + d[1]! * step } : { x: q.x + d[0]! * step, y: q.y + d[1]! * step });
          } else return;
          ev.preventDefault();
          ev.stopPropagation();
        },
      },
      h('span', { class: 'grip', 'aria-hidden': 'true' }),
      h('button', { class: 'pane-close', 'aria-label': `Close paper window ${i + 1}`, onpointerdown: (ev: Event) => ev.stopPropagation(), onclick: () => this.close(id) }, icon(ICONS.close)),
    );
    const size = h('div', { class: 'pane-size', 'aria-hidden': 'true', onpointerdown: (ev: PointerEvent) => drag(ev, (dx, dy, f) => ({ w: f.w + dx, h: f.h + dy })) });
    return h('div', { class: 'pane' }, bar, size);
  }
}
