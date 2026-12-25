import { cx, cy } from '../core/math';
import { load, save } from '../core/store';
import type { Input } from '../net/protocol';
import { Back, Shape } from '../render/draw';
import { Ink, NEWSPRINT, PRESS } from '../render/prints';
import { Kind, type World } from '../sim/world';
import type { Aperture } from '../space/region';
import { MARK_R, makeLevel, maskAt } from './overprint-level';
import { pointTo } from './parts';
import type { Experience, Sim, SimCtx } from './types';

/*
 * Overprint. Every window is a sheet of coloured ink. Lay one over another and the colours
 * multiply, the way they do on a press. Marks hidden on the desktop want exact mixtures.
 */
interface Meta {
  state: 'ready' | 'play' | 'won' | 'over';
  level: number;
  score: number;
  best: number;
  left: number;
  total: number;
  hold: number;
  /** World is stuck until there are two sheets. */
  sheets: number;
}
const INKS = [Ink.Pink, Ink.Blue, Ink.Yellow];
const HOLD = 1.2;

/** Paper windows change order when one is lifted to the top. Inks must not change hands with them. */
export const sheetsOf = (aps: readonly Aperture[]): Aperture[] => {
  const wins = [...new Set(aps.map((a) => a.win))];
  return wins.flatMap((w) => aps.filter((a) => a.win === w).sort((a, b) => (a.id < b.id ? -1 : 1)));
};

class OverprintSim implements Sim {
  private wonAt = 0;
  constructor(
    private c: SimCtx,
    fresh: boolean,
  ) {
    if (!fresh) return;
    Object.assign(c.w.meta, { state: 'ready', level: 1, score: 0, best: load('best:overprint', 0), left: 0, total: 1, hold: 0, sheets: c.aps.length });
  }
  private get m() {
    return this.c.w.meta as unknown as Meta;
  }
  private views() {
    return sheetsOf(this.c.aps).map((a) => a.view);
  }

  private deal() {
    const { w, arena, rand, relaxed } = this.c;
    const views = this.views();
    for (const e of w.of(Kind.Mark)) w.remove(e.id);
    // A sheet that fills the arena cannot be a puzzle piece; imagine it smaller and let the player resize.
    const sizes = views.map((v) => ({ w: Math.min(v.w, arena.w * 0.62), h: Math.min(v.h, arena.h * 0.66) }));
    const { marks } = makeLevel(sizes, arena, this.m.level, views, rand);
    for (const q of marks) w.spawn(Kind.Mark, { x: q.x, y: q.y, r: MARK_R, h: MARK_R, p: q.mask, c: Ink.Line });
    this.m.total = this.m.left = (60 + marks.length * 12) * (relaxed ? 4 : 1);
    this.m.hold = 0;
    this.m.state = 'play';
  }

  input(_: string, m: Input) {
    if (m.kind !== 'act') return;
    if (m.act === 'start') {
      this.m.level = 1;
      this.m.score = 0;
      this.deal();
    }
    if (m.act === 'deal' && this.m.state === 'play') this.deal();
  }

  step(dt: number) {
    const { w, fx, t } = this.c;
    const m = this.m;
    m.sheets = this.c.aps.length;
    if (m.state === 'won') {
      if (t - this.wonAt > 1.7) this.deal();
      return;
    }
    if (m.state !== 'play') return;
    const views = this.views();
    const marks = w.of(Kind.Mark);
    let all = marks.length > 0;
    for (const e of marks) {
      const have = maskAt(e.x, e.y, views);
      if (have) e.s |= 1; // discovered
      const ok = have === e.p;
      if (ok && !(e.s & 2)) fx({ k: 'ring', x: e.x, y: e.y, c: Ink.Line, n: 6, snd: 'pluck', f: 1.25 });
      e.s = ok ? e.s | 2 : e.s & ~2;
      e.q = ok ? Math.min(1, e.q + dt * 3) : Math.max(0, e.q - dt * 4);
      all &&= ok;
    }
    m.hold = all ? m.hold + dt / HOLD : 0;
    if (m.hold >= 1) {
      m.score += 100 * m.level + Math.floor((m.left / m.total) * 100);
      if (m.score > m.best) {
        m.best = m.score;
        save('best:overprint', m.best);
      }
      m.level++;
      m.state = 'won';
      this.wonAt = t;
      for (const e of marks) fx({ k: 'win', x: e.x, y: e.y, c: Ink.A, n: 24 });
      fx({ k: '', x: cx(this.c.arena), y: cy(this.c.arena), snd: 'win' });
      return;
    }
    m.left -= dt;
    if (m.left <= 0) {
      m.state = 'over';
      fx({ k: '', x: cx(this.c.arena), y: cy(this.c.arena), snd: 'lose' });
    }
  }
}

const read = (w: World) => w.meta as unknown as Meta;

export const overprint: Experience = {
  id: 'overprint',
  title: 'Overprint',
  blurb: 'Each window is a sheet of ink. Overlap them to mix the colour each mark wants.',
  hint: 'Cover each mark with exactly the inks shown on it, all at the same time.',
  how: [
    'Every window is one ink: pink, blue or yellow.',
    'Lay one window over another and the inks multiply.',
    'Each mark shows the inks it wants. It has to have those and no others.',
    'Satisfy every mark at once and hold for a moment.',
    'Marks hide behind the desktop. Arrows at the window edge point to the ones you have not found.',
  ],
  kind: 'game',
  needs: 2,
  tint: 0,
  print: NEWSPRINT,
  buttons: [{ act: 'deal', label: 'Different layout' }],
  create: (c, fresh) => new OverprintSim(c, fresh),
  bar: (aps, id) => PRESS[sheetsOf(aps).findIndex((a) => a.id === id) % 3],
  pins: (w) => w.of(Kind.Mark).map((e) => ({ x: e.rx, y: e.ry, r: 15 })),
  view(v) {
    const { d, w, t, aps } = v;
    d.back = Back.Plain;
    d.blend(true);
    sheetsOf(aps).forEach((a, i) => d.shape(Shape.Rect, cx(a.view), cy(a.view), a.view.w / 2, a.view.h / 2, { ink: INKS[i % 3]! }));
    d.blend(false);
    for (const e of w.of(Kind.Mark)) {
      const done = !!(e.s & 2);
      const wob = v.reduced ? 0 : Math.sin(t * 3 + e.id) * 2;
      const R = e.r + e.q * 6 + wob;
      d.shape(Shape.Disc, e.rx, e.ry, R, R, { ink: Ink.White, ink2: Ink.White });
      const need = INKS.filter((_, i) => e.p & (1 << i));
      d.blend(true);
      need.forEach((ink, i) => {
        const a = (i / need.length) * Math.PI * 2 - Math.PI / 2;
        const off = need.length === 1 ? 0 : 7;
        d.shape(Shape.Disc, e.rx + Math.cos(a) * off, e.ry + Math.sin(a) * off, 14, 14, { ink, ink2: ink });
      });
      d.blend(false);
      d.shape(Shape.Ring, e.rx, e.ry, R, R, { ink: Ink.Line, p0: done ? 7 : 3 });
      if (!done) {
        // The ring turns until it is satisfied.
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + (v.reduced ? 0 : t * 0.7);
          d.shape(Shape.Disc, e.rx + Math.cos(a) * (R + 9), e.ry + Math.sin(a) * (R + 9), 2.4, 2.4, { ink: Ink.Line });
        }
      } else {
        const m = read(w);
        d.shape(Shape.Arc, e.rx, e.ry, R + 11, R + 11, { ink: Ink.Line, p0: Math.min(1, m.hold), p1: 6 });
      }
      pointTo(v, e.rx, e.ry, Ink.Black);
    }
  },
  hud(w) {
    const m = read(w);
    if (!m.state) return null;
    if (m.state === 'ready')
      return {
        card: {
          title: 'Overprint',
          body: 'Your windows are sheets of coloured ink. Overlap them so every mark gets exactly the inks shown on it.',
          actions: [{ label: 'Start', act: 'start' }],
        },
      };
    if (m.state === 'over')
      return {
        card: {
          title: 'The ink dried',
          body: `You printed ${m.level - 1} ${m.level === 2 ? 'sheet' : 'sheets'} for ${m.score} points. Your record is ${m.best}.`,
          actions: [{ label: 'Play again', act: 'start' }],
        },
      };
    const marks = w.of(Kind.Mark);
    return {
      stats: [
        { label: 'level', value: String(m.state === 'won' ? m.level - 1 : m.level) },
        { label: 'marks', value: `${marks.filter((e) => e.s & 2).length} of ${marks.length}` },
        { label: 'drying', value: `${Math.max(0, Math.ceil(m.left))}s`, meter: Math.max(0, m.left / m.total), alarm: m.left < 12 },
        { label: 'score', value: String(m.score) },
      ],
    };
  },
};

