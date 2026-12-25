import { cx, cy, clamp, sameRect, union, type Rect } from '../core/math';
import { uptime } from '../core/clock';
import { load, save } from '../core/store';
import { EXPERIENCES } from '../experiences';
import type { Hud } from '../experiences/types';
import { encodeCreation } from '../experiences/workbench';
import type { PointerPhase } from '../net/protocol';
import { PRINTS, WALL, WALL_INK } from '../render/prints';
import { Kind } from '../sim/world';
import { Screens } from '../space/probe';
import { h, icon, ICONS, svg } from './dom';
import type { Engine } from './engine';
import { Panes } from './panes';
import { poster } from './posters';
import type { Settings } from './settings';
import { Windows } from './windows';

const touchOnly = () => matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;

/** Everything made of HTML. Reads the engine, never the other way round. */
export class UI {
  private wins: Windows;
  private panes: Panes;
  private landing: HTMLElement | null = null;
  private tool = '';
  private bar = h('header', { class: 'bar' });
  private title = h('button', { class: 'title', 'aria-haspopup': 'dialog' });
  private soundBtn = h('button', { class: 'round' });
  private count = h('span', { class: 'count' });
  private hud = h('div', { class: 'hud', role: 'status', 'aria-live': 'off' });
  private card = h('section', { class: 'card', 'aria-live': 'polite' });
  private center = h('div', { class: 'center' });
  private under = h('div', { class: 'under' });
  private tools = h('div', { class: 'tools', role: 'radiogroup', 'aria-label': 'Tools' });
  private hint = h('p', { class: 'hint' });
  private acts = h('div', { class: 'acts' });
  private dials = h('section', { class: 'dials', 'aria-label': 'Forces', hidden: true });
  private toasts = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
  private live = h('div', { class: 'sr', role: 'status', 'aria-live': 'polite' });
  private reticle = h('div', { class: 'reticle', hidden: true, 'aria-hidden': 'true' });
  private index = h('dialog', { class: 'index', 'aria-label': 'Choose what to play with' });
  private sheet = h('dialog', { class: 'sheet', 'aria-label': 'Windows and settings' });
  private map = h('div', { class: 'map' });
  private hudKey = '';
  private cardKey = '';
  private mapKey = '';
  private nudge: { id: string; x: number; y: number; t: number } | null = null;
  private keys = { x: innerWidth / 2, y: innerHeight / 2, down: false };
  private quietAt = 0;
  private coach: { step: number; seen: Map<string, Rect> } | null = null;
  private following: boolean;

  constructor(
    private e: Engine,
    private stage: HTMLElement,
    private root: HTMLElement,
    private opts: { child: boolean; landing: boolean; follow: boolean },
  ) {
    this.wins = new Windows(e);
    this.panes = new Panes(e, () => this.paint());
    this.following = opts.follow;
    this.build();
    this.bind();
    if (opts.landing) this.showLanding();
    this.refresh();
    this.paint();
    setInterval(() => this.poll(), 100);
    if (opts.follow) this.follow();
  }

  // -------------------------------------------------------------------- build

  private build() {
    const { e } = this;
    this.title.addEventListener('click', () => this.openIndex());
    const open = h('button', { class: 'open', onclick: () => this.openWindow() }, h('span', { class: 'wide' }, touchOnly() ? 'Cut a hole' : 'Open a window'), h('span', { class: 'narrow', 'aria-hidden': 'true' }, '+'));
    open.setAttribute('aria-label', touchOnly() ? 'Cut a hole' : 'Open a window');
    this.soundBtn.addEventListener('click', () => {
      void e.unlockAudio();
      e.update({ muted: !e.settings.muted });
    });
    const menu = h('button', { class: 'round', 'aria-label': 'Windows, settings and help', 'aria-haspopup': 'dialog', onclick: () => this.openSheet() }, icon(ICONS.menu), this.count);
    this.center.append(this.tools, this.acts);
    this.bar.append(this.title, this.center, h('div', { class: 'right' }, open, this.soundBtn, menu));
    this.under.append(this.hud, this.hint);
    this.root.append(this.panes.root, h('div', { class: 'top' }, this.bar, this.under), this.card, this.dials, this.toasts, this.live, this.reticle, this.index, this.sheet);

    const group = (kind: 'world' | 'game', label: string) =>
      h(
        'section',
        {},
        h('h2', {}, label),
        h(
          'ul',
          {},
          ...EXPERIENCES.filter((x) => x.kind === kind).map((x) =>
            h(
              'li',
              {},
              h(
                'button',
                {
                  class: 'poster',
                  'data-exp': x.id,
                  onclick: (ev: MouseEvent) => {
                    this.index.close();
                    const at = ev.clientX || ev.clientY ? e.toWorld(ev.clientX, ev.clientY) : { x: cx(e.me.view), y: cy(e.me.view) };
                    e.go(x.id, at.x, at.y);
                  },
                },
                h('span', { class: 'art' }, svg(poster(x.id, e.printOf(0, x))) as unknown as Node),
                h('strong', {}, x.title),
                h('span', { class: 'blurb' }, x.blurb),
              ),
            ),
          ),
        ),
      );
    this.index.append(
      h('div', { class: 'index-in' }, h('button', { class: 'round dismiss', 'aria-label': 'Close', onclick: () => this.index.close() }, icon(ICONS.close)), group('world', 'Places to play'), group('game', 'Games to win')),
    );
    for (const d of [this.index, this.sheet]) {
      d.addEventListener('click', (ev) => {
        if (ev.target === d) d.close();
      });
      d.addEventListener('close', () => this.hostToasts());
    }
  }

  // ------------------------------------------------------------------ landing

  private showLanding() {
    const hole = () => h('span', { class: 'o', 'aria-hidden': 'true' });
    const o1 = hole();
    const o2 = hole();
    const touch = touchOnly();
    const enter = (ev: MouseEvent, open: boolean) => {
      const b = o1.getBoundingClientRect();
      const w = open ? this.openWindow(true) : true;
      this.leaveLanding(b.left + b.width / 2, b.top + b.height / 2);
      if (open && w) this.startCoach();
      ev.preventDefault();
    };
    this.landing = h(
      'main',
      { class: 'landing' },
      h('h1', { 'aria-label': 'Knothole' }, h('span', { class: 'word', 'aria-hidden': 'true' }, 'KN', o1, 'T'), h('span', { class: 'word', 'aria-hidden': 'true' }, 'H', o2, 'LE')),
      h(
        'div',
        { class: 'pitch' },
        h('p', { class: 'lead' }, 'There is a universe behind your ', touch ? 'screen' : 'desktop', '. Every window is a hole in the wall.'),
        h(
          'div',
          { class: 'cta' },
          touch
            ? h('button', { class: 'go', onclick: (ev: MouseEvent) => enter(ev, false) }, 'Step through')
            : h('button', { class: 'go', onclick: (ev: MouseEvent) => enter(ev, true) }, 'Open a window'),
          touch
            ? h('button', { class: 'soft', onclick: (ev: MouseEvent) => (enter(ev, false), this.panes.cut(2)) }, 'Cut two holes')
            : h('button', { class: 'soft', onclick: (ev: MouseEvent) => enter(ev, false) }, 'Just look through this one'),
        ),
      ),
    );
    this.root.append(this.landing);
    const measure = () => {
      if (!this.landing) return;
      this.e.panes = [o1, o2].map((o, i) => {
        const b = o.getBoundingClientRect();
        const s = Math.min(b.width, b.height);
        const p = this.e.panes[i];
        return { id: p?.id ?? `${this.e.me.id}-o${i}`, x: b.left + (b.width - s) / 2, y: b.top + (b.height - s) / 2, w: s, h: s, print: [0, 4][i]!, round: true };
      });
      this.e.wall = true;
    };
    measure();
    void document.fonts.ready.then(measure);
    window.addEventListener('resize', measure);
    [o1, o2].forEach((o, i) => {
      o.addEventListener('pointerdown', (ev) => {
        // Drag an O and the world behind it stays put. That is the whole idea.
        ev.preventDefault();
        o.setPointerCapture(ev.pointerId);
        const p = { ...this.e.panes[i]! };
        o.classList.add('lifted');
        const move = (m: PointerEvent) => {
          this.e.panes = this.e.panes.map((q, k) => (k === i ? { ...q, x: p.x + m.clientX - ev.clientX, y: p.y + m.clientY - ev.clientY } : q));
          o.style.transform = `translate(${m.clientX - ev.clientX}px, ${m.clientY - ev.clientY}px)`;
        };
        const up = () => {
          o.removeEventListener('pointermove', move);
          o.classList.remove('lifted');
          o.style.transform = '';
          const from = this.e.panes[i]!;
          const t0 = performance.now();
          const back = () => {
            if (!this.landing) return;
            const k = Math.min(1, (performance.now() - t0) / 420);
            const s = 1 - Math.pow(1 - k, 3) * Math.cos(k * 7);
            this.e.panes = this.e.panes.map((q, j) => (j === i ? { ...q, x: from.x + (p.x - from.x) * s, y: from.y + (p.y - from.y) * s } : q));
            if (k < 1) requestAnimationFrame(back);
            else measure();
          };
          back();
        };
        o.addEventListener('pointermove', move);
        o.addEventListener('pointerup', up, { once: true });
        o.addEventListener('pointercancel', up, { once: true });
      });
    });
  }

  private leaveLanding(x: number, y: number) {
    if (!this.landing) return;
    const el = this.landing;
    this.landing = null;
    el.inert = true;
    el.classList.add('gone');
    setTimeout(() => el.remove(), 700);
    this.e.openWall(x, y);
    save('visited', true);
    this.refresh();
    this.paint();
    this.stage.focus();
  }

  // ------------------------------------------------------------------ windows

  private openWindow(first = false): boolean {
    if (touchOnly()) {
      this.panes.cut(2);
      return true;
    }
    void this.e.unlockAudio();
    if (this.wins.open()) {
      if (first || !load('coached', false)) this.startCoach();
      return true;
    }
    this.toast('Your browser blocked the new window. Allow pop-ups for this site, or copy the link and open it in a window yourself.', [
      { label: 'Copy link', run: () => this.copy(this.wins.url(), 'Link copied. Open it in a new window.') },
      { label: 'Use paper windows', run: () => this.panes.cut(2) },
    ]);
    return false;
  }

  private startCoach() {
    if (load('coached', false) || this.coach) return;
    this.coach = { step: 0, seen: new Map() };
  }

  private runCoach() {
    const c = this.coach;
    if (!c) return;
    const others = this.e.aps.filter((a) => a.id !== this.e.me.id);
    const say = (text: string, actions: { label: string; run: () => void }[] = []) => this.toast(text, actions, 0, 'coach');
    if (c.step === 0 && others.length) {
      c.step = 1;
      others.forEach((a) => c.seen.set(a.id, a.view));
      say('Two windows, one world. Now drag the small window around and watch what stays still.');
    } else if (c.step === 1) {
      const moved = others.some((a) => {
        const was = c.seen.get(a.id);
        if (!was) c.seen.set(a.id, a.view);
        return was && Math.hypot(was.x - a.view.x, was.y - a.view.y) > 110;
      });
      if (!moved) return;
      c.step = 2;
      save('coached', true);
      this.coach = null;
      say('That is all there is to it. There are eight more worlds and games behind this one.', [{ label: 'Show me', run: () => this.openIndex() }]);
    }
  }

  /** A small window that chases one creature across the desktop. */
  private follow() {
    const { e } = this;
    this.root.classList.add('follow');
    let target = 0;
    let last = 0;
    const kinds = [Kind.Eel, Kind.Critter, Kind.Planet, Kind.Ball, Kind.Jelly, Kind.Minnow];
    const tick = (t: number) => {
      if (!this.following) return;
      requestAnimationFrame(tick);
      if (t - last < 28) return;
      last = t;
      let q = e.world.get(target);
      if (!q) {
        const k = kinds.find((kind) => e.world.of(kind).length);
        const found = k ? e.world.of(k).sort((a, b) => Math.hypot(a.x - cx(e.me.view), a.y - cy(e.me.view)) - Math.hypot(b.x - cx(e.me.view), b.y - cy(e.me.view)))[0] : undefined;
        if (!found) return;
        q = found;
        target = q.id;
      }
      const v = e.me.view;
      const s = e.screens.home(e.me.frame);
      const dx = q.rx - cx(v);
      const dy = q.ry - cy(v);
      if (Math.hypot(dx, dy) < 2) return;
      const f = e.me.frame;
      const x = clamp(Math.round(window.screenX + dx * 0.55), s.x, s.x + s.w - f.w);
      const y = clamp(Math.round(window.screenY + dy * 0.55), s.y, s.y + s.h - f.h);
      window.moveTo(x, y);
    };
    requestAnimationFrame(tick);
    const stop = h('button', { class: 'open still', onclick: () => ((this.following = false), stop.remove(), this.root.classList.remove('follow')) }, 'Hold still');
    this.bar.append(stop);
  }

  // -------------------------------------------------------------------- input

  private pointer(phase: PointerPhase, px: number, py: number, alt = false) {
    const { x, y } = this.e.toWorld(px, py);
    if ((phase === 'down' || phase === 'double') && !this.e.isOpen(x, y)) return false;
    this.e.input({ kind: 'pointer', phase, x, y, tool: this.tool, alt });
    return true;
  }

  private act(act: string, value?: number | string) {
    this.e.input({ kind: 'act', act, value });
  }

  private bind() {
    const { e, stage } = this;
    stage.tabIndex = 0;
    stage.setAttribute('role', 'application');
    stage.setAttribute('aria-label', 'The world. Arrow keys move a pointer; hold Enter to press.');
    let active: number | null = null;
    let queued: PointerEvent | null = null;
    let lastTap = { t: 0, x: 0, y: 0 };
    const flush = () => {
      if (queued) this.pointer('move', queued.clientX, queued.clientY, queued.altKey);
      queued = null;
    };
    window.addEventListener(
      'pointermove',
      (ev) => {
        if (ev.isTrusted && ev.pointerType === 'mouse' && !ev.buttons) e.probe.calibrate(ev);
        this.wake();
        if (active != null && ev.pointerId !== active) return;
        // At most one position per frame, however fast the mouse reports.
        if (!queued) requestAnimationFrame(flush);
        queued = ev;
      },
      { passive: true },
    );
    stage.addEventListener('pointerdown', (ev) => {
      if (ev.button || active != null) return;
      void e.unlockAudio();
      this.reticle.hidden = true;
      if (!this.pointer('down', ev.clientX, ev.clientY, ev.altKey)) return;
      active = ev.pointerId;
      stage.setPointerCapture(ev.pointerId); // keeps reporting even over other windows
      this.dials.contains(document.activeElement) || stage.focus({ preventScroll: true });
    });
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== active) return;
      active = null;
      flush();
      this.pointer('up', ev.clientX, ev.clientY);
      const t = performance.now();
      if (t - lastTap.t < 330 && Math.hypot(ev.clientX - lastTap.x, ev.clientY - lastTap.y) < 14) this.pointer('double', ev.clientX, ev.clientY);
      lastTap = { t, x: ev.clientX, y: ev.clientY };
      if (ev.pointerType === 'touch') this.pointer('leave', ev.clientX, ev.clientY);
    };
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    stage.addEventListener('contextmenu', (ev) => ev.preventDefault());
    document.documentElement.addEventListener('pointerleave', (ev) => {
      if (active == null) this.pointer('leave', ev.clientX, ev.clientY);
    });
    stage.addEventListener('wheel', (ev) => e.exp.id === 'longlight' && this.act('nudge', Math.sign(ev.deltaY)), { passive: true });
    window.addEventListener('pointerdown', () => void e.unlockAudio(), { capture: true });

    window.addEventListener('keydown', (ev) => this.key(ev));
    window.addEventListener('keyup', (ev) => {
      if (!this.keys.down || (ev.key !== 'Enter' && ev.key !== ' ')) return;
      this.keys.down = false;
      this.pointer('up', this.keys.x, this.keys.y);
      this.reticle.classList.remove('down');
    });
    window.addEventListener('resize', () => this.paint());

    e.on((ev) => {
      switch (ev.type) {
        case 'exp':
          this.refresh();
          this.paint();
          this.say(`${e.exp.title}. ${e.exp.hint}`);
          break;
        case 'windows':
          this.paint();
          break;
        case 'settings':
          this.paint();
          break;
        case 'joined':
          this.say('Another window joined.');
          setTimeout(() => this.checkTab(), 500);
          break;
        case 'left':
          this.say('A window closed.');
          break;
        case 'blind':
          this.toast('This browser will not say where its windows are. You can lay them out by hand instead.', [
            {
              label: 'Arrange by hand',
              run: () => {
                e.update({ manual: true });
                this.openSheet();
              },
            },
          ]);
          break;
        case 'error':
          this.toast('Something broke, so this world was restarted. If it keeps happening, reload the page.');
          break;
      }
    });
  }

  private key(ev: KeyboardEvent) {
    void this.e.unlockAudio();
    const t = ev.target instanceof HTMLElement ? ev.target : document.body;
    if (ev.metaKey || ev.ctrlKey || this.index.open || this.sheet.open) return;
    if (t.matches('input, select, textarea')) return;
    const onStage = t === this.stage || t === document.body;
    const step = ev.shiftKey ? 48 : 16;
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
    if (onStage && dir) {
      this.keys.x = clamp(this.keys.x + dir[0]! * step, 0, innerWidth);
      this.keys.y = clamp(this.keys.y + dir[1]! * step, 0, innerHeight);
      this.reticle.hidden = false;
      this.reticle.style.transform = `translate(${this.keys.x}px, ${this.keys.y}px)`;
      this.pointer('move', this.keys.x, this.keys.y);
      ev.preventDefault();
      return;
    }
    if (onStage && (ev.key === 'Enter' || ev.key === ' ') && !this.landing) {
      if (!this.keys.down && this.pointer('down', this.keys.x, this.keys.y)) {
        this.keys.down = true;
        this.reticle.hidden = false;
        this.reticle.classList.add('down');
        this.reticle.style.transform = `translate(${this.keys.x}px, ${this.keys.y}px)`;
      }
      ev.preventDefault();
      return;
    }
    if (this.landing || ev.altKey) return;
    const n = Number(ev.key);
    if (n >= 1 && n <= EXPERIENCES.length) return this.e.go(EXPERIENCES[n - 1]!.id);
    switch (ev.key.toLowerCase()) {
      case 'n':
        return void this.openWindow();
      case 'p':
        return this.panes.cut();
      case 'm':
        return this.e.update({ muted: !this.e.settings.muted });
      case 'k':
        return this.e.knock();
      case 'r':
        return this.restart();
      case 'f':
        return this.fullscreen();
      case 'i':
        return this.openIndex();
      case 'h':
      case '?':
        return this.openSheet();
      case 'q':
        return this.act('nudge', -1);
      case 'e':
        return this.act('nudge', 1);
    }
  }

  private restart() {
    this.e.go(this.e.exp.id, cx(this.e.me.view), cy(this.e.me.view), true);
  }

  private fullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => this.toast('Fullscreen is not available here.'));
  }

  // --------------------------------------------------------------- painting UI

  /** Rebuild the parts that depend on which experience is open. */
  private refresh() {
    const { exp } = this.e;
    this.title.replaceChildren(h('span', { class: 'name' }, exp.title));
    this.title.setAttribute('aria-label', `${exp.title}. Choose something else`);
    this.hint.textContent = exp.hint;
    this.hint.classList.remove('faded');
    this.quietAt = performance.now() + 9000;
    this.tool = exp.tools?.[0]?.id ?? '';
    this.tools.replaceChildren(
      ...(exp.tools ?? []).map((t, i, all) =>
        h(
          'button',
          {
            class: 'tool',
            role: 'radio',
            'aria-checked': String(i === 0),
            tabindex: i ? -1 : 0,
            title: t.label,
            'aria-label': t.label,
            'data-tool': t.id,
            onclick: () => this.pick(t.id),
            onkeydown: (ev: KeyboardEvent) => {
              const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key];
              if (!d) return;
              ev.preventDefault();
              ev.stopPropagation();
              this.pick(all[(i + d + all.length) % all.length]!.id, true);
            },
          },
          icon(t.icon),
        ),
      ),
    );
    this.tools.hidden = !exp.tools;
    this.acts.replaceChildren(
      ...(exp.params ? [h('button', { class: 'round', 'aria-label': 'Forces', title: 'Forces', 'aria-expanded': String(!this.dials.hidden), onclick: () => this.toggleDials() }, icon(ICONS.dials))] : []),
      h('button', { class: 'round', 'aria-label': `Restart ${exp.title}`, title: 'Restart', onclick: () => this.restart() }, icon(ICONS.restart)),
    );
    if (!exp.params) this.dials.hidden = true;
    const params = (this.e.world.meta.params ?? {}) as Record<string, number>;
    this.dials.replaceChildren(
      ...(exp.params ?? []).map((p) => {
        const range = h('input', {
          type: 'range',
          id: `dial-${p.id}`,
          'data-param': p.id,
          min: p.min,
          max: p.max,
          step: p.step,
          value: params[p.id] ?? p.value,
          oninput: (ev: Event) => this.act(`param:${p.id}`, Number((ev.target as HTMLInputElement).value)),
        });
        return h('div', { class: 'dial' }, h('label', { for: `dial-${p.id}` }, p.label), range, p.ends ? h('div', { class: 'ends', 'aria-hidden': 'true' }, h('span', {}, p.ends[0]), h('span', {}, p.ends[1])) : null);
      }),
    );
    if (exp.buttons?.length) this.dials.append(h('div', { class: 'dial-acts' }, ...exp.buttons.map((b) => h('button', { class: 'soft', 'data-act': b.act, onclick: () => this.act(b.act) }, b.label))));
    if (!exp.params && exp.buttons) this.acts.prepend(...exp.buttons.map((b) => h('button', { class: 'soft', 'data-act': b.act, onclick: () => this.act(b.act) }, b.label)));
    this.hudKey = this.cardKey = '';
    document.title = document.hidden ? document.title : exp.title;
  }

  private pick(id: string, focus = false) {
    this.tool = id;
    const t = this.e.exp.tools?.find((q) => q.id === id);
    if (t) this.hint.textContent = t.hint;
    this.hint.classList.remove('faded');
    this.quietAt = performance.now() + 7000;
    for (const b of this.tools.querySelectorAll<HTMLElement>('.tool')) {
      const on = b.dataset.tool === id;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && focus) b.focus();
    }
  }

  private toggleDials() {
    this.dials.hidden = !this.dials.hidden;
    this.acts.querySelector('[aria-expanded]')?.setAttribute('aria-expanded', String(!this.dials.hidden));
  }

  /** Colours, counts and visibility. */
  private paint() {
    const { e } = this;
    const p = e.printOf(e.me.print);
    const wall = e.wall && !this.landing;
    const css = this.root.style;
    css.setProperty('--paper', wall ? WALL : p.paper);
    css.setProperty('--line', wall ? WALL_INK : p.line);
    css.setProperty('--a', p.a);
    css.setProperty('--b', p.b);
    css.setProperty('--deep', wall ? '#c9c4dc' : p.c);
    this.root.classList.toggle('wall', wall);
    this.root.classList.toggle('on-landing', !!this.landing);
    this.root.classList.toggle('mid', innerWidth < (this.e.exp.tools || this.e.exp.buttons ? 1080 : 700));
    this.root.classList.toggle('small', innerWidth < 560);
    this.root.classList.toggle('tiny', innerWidth < 340 || innerHeight < 330);
    this.root.classList.toggle('child', this.opts.child);
    const n = e.reg.all().filter((q) => q.p.visible).length;
    this.count.textContent = n > 1 ? String(n) : '';
    const muted = e.settings.muted;
    this.soundBtn.replaceChildren(icon(muted ? ICONS.mute : ICONS.sound));
    this.soundBtn.setAttribute('aria-label', muted ? 'Turn sound on' : 'Turn sound off');
    this.panes.sync();
    this.cardKey = '';
    if (this.sheet.open) this.fillSheet();
    this.favicon();
  }

  private favicon() {
    const p = this.e.printOf(this.e.me.print);
    const s = document.hidden
      ? `<circle cx="32" cy="32" r="22" fill="${p.line}"/><path d="M18 32q14 12 28 0" stroke="${p.paper}" stroke-width="5" fill="none" stroke-linecap="round"/>`
      : `<circle cx="32" cy="32" r="22" fill="${p.paper}"/><circle cx="38" cy="29" r="9" fill="${p.b}"/><circle cx="20" cy="42" r="4" fill="${p.a}"/>`;
    const link = document.querySelector<HTMLLinkElement>('link[rel=icon]');
    if (link) link.href = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${WALL}"/>${s}</svg>`)}`;
    document.title = document.hidden ? 'asleep' : this.landing ? 'Knothole' : this.e.exp.title;
  }

  /** Ten times a second: scores, cards, map. Only touches the DOM when something changed. */
  private poll() {
    const { e } = this;
    if (document.hidden) return;
    this.runCoach();
    if (this.quietAt && performance.now() > this.quietAt) {
      this.quietAt = 0;
      this.hint.classList.add('faded');
    }
    const hud = this.landing ? null : (e.exp.hud?.(e.world) ?? null);
    this.drawHud(hud);
    this.drawCard(hud);
    if (this.panes.active) this.panes.sync();
    if (this.sheet.open) this.drawMap();
    if (!this.dials.hidden) {
      const params = (e.world.meta.params ?? {}) as Record<string, number>;
      for (const r of this.dials.querySelectorAll<HTMLInputElement>('input[type=range]')) {
        const v = params[r.dataset.param!];
        if (v != null && document.activeElement !== r && Number(r.value) !== v) r.value = String(v);
      }
    }
  }

  private drawHud(hud: Hud | null) {
    const stats = hud?.stats ?? [];
    const key = JSON.stringify(stats);
    if (key === this.hudKey) return;
    this.hudKey = key;
    this.hud.hidden = !stats.length;
    this.hud.replaceChildren(
      ...stats.map((s) =>
        h('div', { class: s.alarm ? 'stat alarm' : 'stat' }, h('span', { class: 'label' }, s.label), s.value ? h('span', { class: 'value' }, s.value) : null, s.meter != null ? h('span', { class: 'meter', style: `--m:${clamp(s.meter, 0, 1).toFixed(3)}` }) : null),
      ),
    );
  }

  /** The window everyone should read: the oldest visible one that is big enough. */
  private get leads() {
    const q = this.e.reg.all().filter((k) => k.p.visible);
    return (q.find((k) => k.p.view.w >= 420 && k.p.view.h >= 320) ?? q[0])?.p.id === this.e.me.id;
  }

  private drawCard(hud: Hud | null) {
    const { e } = this;
    let c = this.leads ? (hud?.card ?? null) : null;
    let extra: { label: string; run: () => void }[] = [];
    const paper = { label: 'Use paper windows', run: () => this.panes.cut(2) };
    if (c && e.exp.needs > e.aps.length) {
      c = { ...c, body: `${c.body} This needs at least two windows.`, actions: [] };
      extra = [...(touchOnly() ? [] : [{ label: 'Open a window', run: () => void this.openWindow() }]), paper];
    } else if (c && e.exp.needs > 1 && !this.panes.active && e.me.view.w * e.me.view.h > e.arena.w * e.arena.h * 0.45) {
      c = { ...c, body: `${c.body} This window covers most of your screen, so it will work better as a wall with paper windows cut into it.` };
      extra = [paper];
    }
    const key = JSON.stringify([c, extra.length]);
    if (key === this.cardKey) return;
    this.cardKey = key;
    this.card.hidden = !c;
    if (!c) return this.card.replaceChildren();
    this.card.replaceChildren(
      h('h2', {}, c.title),
      h('p', {}, c.body),
      h('div', { class: 'row' }, ...c.actions.map((a) => h('button', { class: 'go', 'data-act': a.act, onclick: () => this.act(a.act) }, a.label)), ...extra.map((a, i) => h('button', { class: c!.actions.length || i ? 'soft' : 'go', onclick: a.run }, a.label))),
    );
  }

  private openIndex() {
    this.index.querySelectorAll<HTMLElement>('.poster').forEach((b) => {
      if (b.dataset.exp === this.e.exp.id) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
    this.index.showModal();
    this.index.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true });
    this.index.scrollTop = 0;
  }

  // -------------------------------------------------------------------- sheet

  private openSheet() {
    this.fillSheet();
    if (!this.sheet.open) this.sheet.showModal();
    this.hostToasts();
  }

  private fillSheet() {
    const { e } = this;
    const s = e.settings;
    const n = e.reg.all().filter((q) => q.p.visible).length;
    const asleep = e.reg.all().length - n;
    const touch = touchOnly();
    const keep = (document.activeElement as HTMLElement | null)?.dataset.k;
    const btn = (label: string, run: () => void, cls = 'soft') => h('button', { class: cls, 'data-k': label, onclick: run }, label);
    const seg = <K extends keyof Settings>(key: K, label: string, choices: [Settings[K], string][]) =>
      h(
        'fieldset',
        { class: 'seg' },
        h('legend', {}, label),
        ...choices.map(([v, text]) => {
          const id = `set-${key}-${String(v)}`;
          return h('span', {}, h('input', { type: 'radio', name: `set-${key}`, id, 'data-k': id, checked: s[key] === v, onchange: () => e.update({ [key]: v } as Partial<Settings>) }), h('label', { for: id }, text));
        }),
      );
    const check = (key: 'relaxed' | 'manual', label: string, note: string) =>
      h('div', { class: 'check' }, h('input', { type: 'checkbox', id: `set-${key}`, 'data-k': key, checked: s[key], onchange: (ev: Event) => e.update({ [key]: (ev.target as HTMLInputElement).checked }) }), h('label', { for: `set-${key}` }, label, h('small', {}, note)));

    const kids = this.wins.live().length;
    this.sheet.replaceChildren(
      h(
        'div',
        { class: 'sheet-in' },
        h('button', { class: 'round dismiss', 'data-k': 'close', 'aria-label': 'Close', onclick: () => this.sheet.close() }, icon(ICONS.close)),
        h(
          'section',
          {},
          h('h2', {}, n > 1 ? `${n} windows` : 'One window'),
          this.map,
          asleep ? h('p', { class: 'note' }, `${asleep} more ${asleep === 1 ? 'is' : 'are'} asleep: a background tab, or a window that is minimised or fully covered.`) : null,
          h(
            'div',
            { class: 'row' },
            touch ? null : btn('Open a window', () => this.openWindow(), 'go'),
            btn(this.panes.active ? 'Cut another paper window' : 'Cut paper windows here', () => this.panes.cut()),
            this.panes.active ? btn('Take down the wall', () => (e.panes.length ? [...e.panes].forEach((p) => this.panes.close(p.id)) : (e.wall = false), this.paint())) : null,
            kids ? btn('Tidy them up', () => this.wins.tidy()) : null,
            kids ? btn('Close them all', () => (this.wins.closeAll(), this.paint())) : null,
            touch ? null : btn('Send one after a creature', () => this.sendFollower()),
          ),
          touch ? null : check('manual', 'Arrange windows by hand', 'For browsers that hide window positions. Drag them on the map above.'),
          Screens.supported && Screens.extended && !e.screens.detailed ? btn('Use all my screens', async () => this.toast((await e.screens.enable()) ? 'Every screen is now part of the desktop.' : 'No permission, so only this screen counts.')) : null,
        ),
        e.exp.print ? null : h(
          'section',
          {},
          h('h2', {}, 'This window’s print'),
          h(
            'div',
            { class: 'swatches', role: 'group', 'aria-label': 'Print' },
            ...PRINTS.map((p, i) =>
              h('button', {
                class: 'swatch',
                'data-k': `print${i}`,
                'aria-label': p.name,
                title: p.name,
                'aria-pressed': String(p === e.printOf(e.me.print)),
                style: `background:linear-gradient(90deg, ${p.paper} 0 46%, ${p.a} 46% 64%, ${p.b} 64% 82%, ${p.line} 82%)`,
                onclick: () => {
                  // Prints rotate from one experience to the next; store the choice independent of that.
                  e.me.print = (i - e.exp.tint + PRINTS.length) % PRINTS.length;
                  save('print', e.me.print, 'session');
                  e.reg.announce();
                  this.paint();
                },
              }),
            ),
          ),
        ),
        h('section', {}, h('h2', {}, `How ${e.exp.title} works`), h('ul', { class: 'how' }, ...e.exp.how.map((t) => h('li', {}, t)))),
        h(
          'section',
          {},
          h('h2', {}, 'Sound and comfort'),
          h(
            'div',
            { class: 'dial' },
            h('label', { for: 'set-volume' }, 'Volume'),
            h('input', { type: 'range', id: 'set-volume', 'data-k': 'volume', min: 0, max: 1, step: 0.05, value: s.volume, onchange: (ev: Event) => e.update({ volume: Number((ev.target as HTMLInputElement).value), muted: false }) }),
          ),
          seg('motion', 'Motion', [
            ['auto', 'Follow my system'],
            ['reduce', 'Calm'],
            ['full', 'Full'],
          ]),
          seg('quality', 'Picture', [
            ['auto', 'Automatic'],
            ['high', 'Sharp'],
            ['low', 'Light'],
          ]),
          check('relaxed', 'Relaxed games', 'Slower comets and longer clocks.'),
        ),
        h(
          'section',
          {},
          h('h2', {}, 'If something looks off'),
          h(
            'ul',
            { class: 'how' },
            h('li', {}, 'Tabs in one window take turns, so only the front one is a hole. Drag a tab out to make it a window.'),
            h('li', {}, 'A window that is minimised or completely covered falls asleep until you uncover it.'),
            h('li', {}, 'If the picture does not line up between windows, move the mouse across each one once. Page zoom other than 100% can also shift it.'),
          ),
          h('h3', {}, 'Keys'),
          h(
            'dl',
            { class: 'keys' },
            ...[
              ['1 to 9', 'switch world'],
              ['N', 'open a window'],
              ['P', 'cut a paper window'],
              ['I', 'see everything'],
              ['R', 'restart'],
              ['K', 'knock'],
              ['M', 'sound'],
              ['F', 'fullscreen'],
              ['Arrows, Enter', 'move and press without a mouse'],
            ].flatMap(([k, t]) => [h('dt', {}, k!), h('dd', {}, t!)]),
          ),
        ),
        h(
          'section',
          { class: 'last' },
          h(
            'div',
            { class: 'row' },
            btn('Share Knothole', () => this.share()),
            e.exp.id === 'workbench' ? btn('Copy a link to what I built', () => this.copy(`${this.home()}#make=${encodeCreation(e.world)}`, 'Link copied. Whoever opens it gets your creation.')) : null,
            document.fullscreenEnabled ? btn('Fullscreen', () => this.fullscreen()) : null,
            btn('Knock on the wall', () => (this.sheet.close(), e.knock())),
            btn('Forget everything', () => {
              if (!confirm('Erase saved worlds, scores and settings in this browser?')) return;
              e.resetAll();
              e.update({ ...e.settings, manual: false });
              this.sheet.close();
              this.toast('All clear. A new universe has started.');
            }),
          ),
        ),
      ),
    );
    this.hostToasts();
    this.mapKey = '';
    this.drawMap();
    if (keep) this.sheet.querySelector<HTMLElement>(`[data-k="${CSS.escape(keep)}"]`)?.focus();
  }

  private sendFollower() {
    this.sheet.close();
    if (!this.wins.open({ follow: '1' }, 300, 300)) this.toast('Your browser blocked the new window. Allow pop-ups for this site to send one out.');
  }

  /** The desktop from above. In manual mode the windows can be dragged. */
  private drawMap() {
    const { e } = this;
    const manual = e.settings.manual;
    const key = JSON.stringify([e.aps.map((a) => [a.id, a.view, a.print]), manual, e.screens.rects]);
    if (key === this.mapKey || this.map.dataset.busy) return;
    this.mapKey = key;
    const views = e.aps.map((a) => a.view);
    const all = manual ? views : [...e.screens.rects, ...views];
    if (!all.length) return;
    const u = union(all);
    const pad = manual ? 160 : 20;
    const box = { x: u.x - pad, y: u.y - pad, w: u.w + pad * 2, h: u.h + pad * 2 };
    const css = (r: Rect) => `left:${(((r.x - box.x) / box.w) * 100).toFixed(2)}%;top:${(((r.y - box.y) / box.h) * 100).toFixed(2)}%;width:${((r.w / box.w) * 100).toFixed(2)}%;height:${((r.h / box.h) * 100).toFixed(2)}%`;
    this.map.style.aspectRatio = `${box.w} / ${box.h}`;
    this.map.classList.toggle('manual', manual);
    const focused = this.map.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.k : undefined;
    this.map.replaceChildren(
      ...(manual ? [] : e.screens.rects.map((r) => h('div', { class: 'screen', style: css(r) }))),
      ...e.aps.map((a, i) => {
        const p = e.printOf(a.print);
        const mine = a.win === e.me.id;
        const el = h(
          'div',
          {
            class: 'win',
            'data-k': `map-${a.id}`,
            style: `${css(a.view)};background:${p.paper};color:${p.line}`,
            ...(manual ? { tabindex: 0, role: 'group', 'aria-label': `Window ${i + 1}${mine ? ', this one' : ''}. Arrow keys move it.` } : {}),
          },
          mine ? 'this one' : '',
        );
        if (manual && a.kind === 'window') {
          // The map redraws ten times a second; the window may have moved since.
          const here = () => e.aps.find((q) => q.id === a.id)?.view ?? a.view;
          el.addEventListener('pointerdown', (ev) => {
            el.setPointerCapture(ev.pointerId);
            this.map.dataset.busy = '1';
            const scale = box.w / this.map.clientWidth;
            const from = { ...here() };
            const move = (m: PointerEvent) => {
              const r = { ...from, x: from.x + (m.clientX - ev.clientX) * scale, y: from.y + (m.clientY - ev.clientY) * scale };
              el.style.cssText = `${css(r)};background:${p.paper};color:${p.line}`;
              e.arrange(a.win, r.x, r.y);
            };
            el.addEventListener('pointermove', move);
            const done = () => {
              delete this.map.dataset.busy;
              this.mapKey = '';
              el.removeEventListener('pointermove', move);
            };
            el.addEventListener('pointerup', done, { once: true });
            el.addEventListener('pointercancel', done, { once: true });
          });
          el.addEventListener('keydown', (ev) => {
            const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
            if (!d) return;
            ev.preventDefault();
            // Count from the last step asked for: a held key repeats faster than windows report back.
            const last = this.nudge?.id === a.id && performance.now() - this.nudge.t < 600 ? this.nudge : here();
            this.nudge = { id: a.id, x: last.x + d[0]! * 24, y: last.y + d[1]! * 24, t: performance.now() };
            e.arrange(a.win, this.nudge.x, this.nudge.y);
          });
        }
        return el;
      }),
    );
    if (focused) this.map.querySelector<HTMLElement>(`[data-k="${CSS.escape(focused)}"]`)?.focus();
  }

  // ----------------------------------------------------------------- messages

  /** If this page sits on top of a sibling that just went to sleep, it is a tab, not a window. */
  private checkTab() {
    const { e } = this;
    const twin = e.reg.all().find((q) => q.p.id !== e.me.id && !q.p.visible && sameRect(q.p.frame, e.me.frame, 1) && uptime() - q.seen < 5000);
    if (twin && !load('tabhint', false, 'session')) {
      save('tabhint', true, 'session');
      this.toast('This is a tab, so it shares one hole with the tab next to it. Drag it out of the tab strip and it becomes a window of its own.');
    }
  }

  private toast(text: string, actions: { label: string; run: () => void }[] = [], ms = 9000, cls = '') {
    const el = h(
      'div',
      { class: `toast ${cls}` },
      h('p', {}, text),
      ...actions.map((a) =>
        h(
          'button',
          {
            class: 'soft',
            onclick: () => {
              el.remove();
              a.run();
            },
          },
          a.label,
        ),
      ),
      h('button', { class: 'x', 'aria-label': 'Dismiss', onclick: () => el.remove() }, icon(ICONS.close)),
    );
    this.toasts.replaceChildren(el);
    this.hostToasts();
    if (ms || actions.length) setTimeout(() => el.remove(), ms || 14_000);
  }

  /** An open dialog makes the rest of the page inert, so messages have to move inside it. */
  private hostToasts() {
    const host = this.sheet.open ? this.sheet : this.index.open ? this.index : this.root;
    if (this.toasts.parentElement !== host) host.append(this.toasts);
  }

  private say(text: string) {
    this.live.textContent = text;
  }

  private home() {
    return `${location.origin}${location.pathname}`;
  }

  private async copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      this.toast(done, [], 4000);
    } catch {
      this.toast('Copying is blocked here. This is the link:');
      this.toasts.querySelector('p')?.append(h('input', { class: 'link', readonly: true, value: text, onfocus: (ev: Event) => (ev.target as HTMLInputElement).select() }));
    }
  }

  private async share() {
    const data = { title: 'Knothole', text: 'There is a universe behind your desktop. Open two windows and see.', url: this.home() };
    if (touchOnly() && navigator.share) {
      try {
        await navigator.share(data);
        return;
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      }
    }
    await this.copy(data.url, 'Link copied.');
  }

  /** Small windows keep their controls out of the way until the mouse is there. */
  private wakeTimer = 0;
  private wake() {
    this.root.classList.add('awake');
    clearTimeout(this.wakeTimer);
    this.wakeTimer = window.setTimeout(() => this.root.classList.remove('awake'), 2600);
  }

  loadCreation(seed: string) {
    this.e.go('workbench', cx(this.e.me.view), cy(this.e.me.view), true, seed);
    this.toast('Someone built this for you. Play with it, or take it apart.');
  }
}
