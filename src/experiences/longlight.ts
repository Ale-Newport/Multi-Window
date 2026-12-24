import { angleTo, damp } from '../core/math';
import { load, save } from '../core/store';
import type { Input } from '../net/protocol';
import { Back, Shape } from '../render/draw';
import { Ink } from '../render/prints';
import { Kind, type World } from '../sim/world';
import { inRegion } from '../space/region';
import { BOUNCES, LAMP_R, lit, makeLight, trace } from './light-level';
import { eyes, pointTo, room } from './parts';
import type { Experience, Sim, SimCtx } from './types';

/*
 * Long Light. A lantern shines inside your windows and the edges are mirrors. Join two windows
 * and the beam passes through. Every lamp has to be lit by the same beam.
 */
interface Meta {
  state: 'ready' | 'play' | 'won';
  level: number;
  best: number;
  score: number;
  since: number;
  hold: number;
  dark: boolean;
}

class LongLightSim implements Sim {
  private aim: number | null = null;
  private wonAt = 0;
  constructor(
    private c: SimCtx,
    fresh: boolean,
  ) {
    if (!fresh) return;
    Object.assign(c.w.meta, { state: 'ready', level: 1, best: load('best:longlight', 1), score: 0, since: 0, hold: 0, dark: false } satisfies Meta);
    this.deal();
    this.m.state = 'ready';
  }
  private get m() {
    return this.c.w.meta as unknown as Meta;
  }

  private deal() {
    const { w, aps, arena, rand } = this.c;
    const made = makeLight(aps, arena, this.m.level, rand);
    for (const e of [...w.list]) w.remove(e.id);
    this.aim = null;
    this.m.hold = 0;
    this.m.since = 0;
    this.m.state = 'play';
    if (!made) return;
    w.spawn(Kind.Source, { x: made.source.x, y: made.source.y, a: made.source.a, r: 26, h: 26, c: Ink.B });
    for (const l of made.lamps) w.spawn(Kind.Lamp, { x: l.x, y: l.y, r: LAMP_R, h: LAMP_R, c: Ink.A });
  }

  input(_: string, m: Input) {
    const { w } = this.c;
    const src = w.of(Kind.Source)[0];
    if (m.kind === 'act') {
      if (m.act === 'start') {
        this.m.level = 1;
        this.m.score = 0;
        this.deal();
      }
      if (m.act === 'deal') this.deal();
      if (m.act === 'nudge' && src) this.aim = (this.aim ?? src.a) + Number(m.value) * 0.0087;
      return;
    }
    if (!src || this.m.state !== 'play') return;
    if (m.phase === 'down' || (m.phase === 'move' && [...this.c.pointers.values()].some((p) => p.down))) {
      if (Math.hypot(m.x - src.x, m.y - src.y) > 12) this.aim = Math.atan2(m.y - src.y, m.x - src.x);
    }
  }

  step(dt: number) {
    const { w, region, fx, t } = this.c;
    const m = this.m;
    const src = w.of(Kind.Source)[0];
    if (m.state === 'won') {
      if (t - this.wonAt > 1.9) this.deal();
      return;
    }
    // Windows changed so much that no level could be made: try again now.
    if (!src) return this.c.aps.length ? this.deal() : undefined;
    if (this.aim != null) src.a += angleTo(src.a, this.aim) * damp(16, dt);
    m.dark = !inRegion(region, src.x, src.y);
    const path = m.dark ? null : trace(region.edges, src.x, src.y, src.a, BOUNCES);
    const lamps = w.of(Kind.Lamp);
    let all = lamps.length > 0;
    for (const e of lamps) {
      const on = !!path && lit(path, e.x, e.y, e.r);
      if (on && !e.s) fx({ k: 'ring', x: e.x, y: e.y, c: Ink.B, n: 6, snd: 'note', f: 330 * Math.pow(1.25, lamps.indexOf(e)), g: 0.7 });
      e.s = on ? 1 : 0;
      e.q += ((on ? 1 : 0) - e.q) * damp(9, dt);
      all &&= on;
    }
    if (m.state !== 'play') return;
    m.since += dt;
    m.hold = all ? m.hold + dt : 0;
    if (m.hold > 0.7) {
      m.score += lamps.length * 50 + Math.max(0, Math.round(90 - m.since));
      m.level++;
      m.best = Math.max(m.best, m.level);
      save('best:longlight', m.best);
      m.state = 'won';
      this.wonAt = t;
      for (const e of lamps) fx({ k: 'win', x: e.x, y: e.y, c: Ink.B, n: 26 });
      fx({ k: '', x: src.x, y: src.y, snd: 'win' });
    }
  }
}

const read = (w: World) => w.meta as unknown as Meta;

export const longlight: Experience = {
  id: 'longlight',
  title: 'Long Light',
  blurb: 'Window edges are mirrors. Bounce one beam to every lamp.',
  hint: 'Drag anywhere to aim the lantern. Push windows together to let the light through.',
  how: [
    'Drag inside any window to aim. Scroll, or press Q and E, for tiny turns.',
    'The beam bounces off window edges, so moving or resizing a window bends it.',
    'Touch two windows together and the edge between them opens.',
    `Light every lamp with the same beam. It fades after ${BOUNCES} bounces.`,
    'There is no clock to beat. Quicker is worth a little more.',
  ],
  kind: 'game',
  needs: 2,
  tint: 0,
  buttons: [{ act: 'deal', label: 'Different layout' }],
  create: (c, fresh) => new LongLightSim(c, fresh),
  pins: (w) => w.list.filter((e) => e.k === Kind.Lamp || e.k === Kind.Source).map((e) => ({ x: e.rx, y: e.ry, r: 12 })),
  view(v) {
    const { d, w, t, region } = v;
    d.back = Back.Room;
    const src = w.of(Kind.Source)[0];
    if (!src) return;
    d.pull(src.rx, src.ry, 0.8, 60);
    if (inRegion(region, src.rx, src.ry)) {
      const p = trace(region.edges, src.rx, src.ry, src.ra, BOUNCES).points;
      let run = 0;
      for (let i = 1; i < p.length; i++) {
        const a = p[i - 1]!;
        const b = p[i]!;
        const k = 1 - (i - 1) / (BOUNCES + 1.5);
        d.line(a.x, a.y, b.x, b.y, 15 * k + 3, { ink: Ink.B, alpha: 0.38 });
        d.line(a.x, a.y, b.x, b.y, 6 * k + 1.5, { ink: Ink.B });
        d.dashed(a.x, a.y, b.x, b.y, 2.6, 16, 46, (v.reduced ? 0 : -t * 420) + run, { ink: Ink.White });
        run += Math.hypot(b.x - a.x, b.y - a.y);
        if (i < p.length - 1) d.shape(Shape.Star, b.x, b.y, 13 * k + 4, 13 * k + 4, { a: t * 2, ink: Ink.B, p0: 8, p1: 0.4 });
      }
    }
    room(v);
    for (const e of w.of(Kind.Lamp)) {
      if (e.q > 0.03) d.shape(Shape.Halo, e.rx, e.ry, 74, 74, { ink: Ink.B, p0: e.q });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + e.q * 0.4;
        const R = e.r + 9 + e.q * 6;
        d.shape(Shape.Bar, e.rx + Math.cos(a) * R, e.ry + Math.sin(a) * R, 2 + e.q * 5, 2, { a, ink: Ink.Line });
      }
      d.shape(Shape.Disc, e.rx, e.ry, e.r, e.r, { ink: e.s ? Ink.B : Ink.C, ink2: e.s ? Ink.White : Ink.Black, p0: 0.6 });
      d.shape(Shape.Ring, e.rx, e.ry, e.r + 2, e.r + 2, { ink: Ink.Line, p0: 4 });
      if (e.s) eyes(v, e.rx, e.ry, 0, 5, 7, e.id);
      else for (const s of [-7, 7]) d.shape(Shape.Bar, e.rx + s, e.ry, 4, 1.4, { ink: Ink.Line });
      pointTo(v, e.rx, e.ry, Ink.Black);
    }
    const c = Math.cos(src.ra);
    const s = Math.sin(src.ra);
    d.shape(Shape.Box, src.rx + c * 22, src.ry + s * 22, 15, 11, { a: src.ra, ink: Ink.Line, p0: 3 });
    d.shape(Shape.Disc, src.rx, src.ry, src.r, src.r, { ink: Ink.B, ink2: Ink.A, p0: 0.7 });
    d.shape(Shape.Ring, src.rx, src.ry, src.r + 2, src.r + 2, { ink: Ink.Line, p0: 4 });
    eyes(v, src.rx, src.ry, 0, 7, 9, src.id);
    pointTo(v, src.rx, src.ry, Ink.Pink);
  },
  hud(w) {
    const m = read(w);
    if (!m.state) return null;
    const lamps = w.of(Kind.Lamp);
    if (m.state === 'ready')
      return {
        card: {
          title: 'Long Light',
          body: 'The edges of your windows are mirrors. Aim the lantern, then move, resize and join windows until one beam lights every lamp.',
          actions: [{ label: 'Start', act: 'start' }],
        },
      };
    const stats = [
      { label: 'level', value: String(m.state === 'won' ? m.level - 1 : m.level) },
      { label: 'lamps', value: `${lamps.filter((e) => e.s).length} of ${lamps.length}` },
      { label: 'score', value: String(m.score) },
    ];
    if (m.dark && m.state === 'play') stats.push({ label: 'the lantern is behind the desktop', value: 'Follow the pink arrow' });
    return { stats };
  },
};

