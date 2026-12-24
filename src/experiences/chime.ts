import { TAU, clamp, cx, cy, type Rect } from '../core/math';
import type { Input } from '../net/protocol';
import { Back, Shape } from '../render/draw';
import { Ink } from '../render/prints';
import { Kind, type Entity } from '../sim/world';
import type { Aperture } from '../space/region';
import type { Experience, Sim, SimCtx } from './types';

/*
 * One rule makes all the music: every window sends out a wave, and any bell the wave touches
 * rings. Width sets how often a window sounds, height how low. So the arrangement of your
 * desktop is the score.
 */
const SCALE = [0, 3, 5, 7, 10];
export const NOTES = 15;
const WRAP = 1000; // wave birth times are stored modulo this, to survive float32
const MAX_BELLS = 40;

export const beatsFor = (w: number) => (w < 380 ? 1 : w < 620 ? 2 : w < 980 ? 3 : 4);
export const octaveFor = (h: number) => (h < 330 ? 1 : h < 640 ? 0 : -1);
export function noteAt(y: number, area: Rect): number {
  return clamp(Math.floor((1 - (y - area.y) / area.h) * NOTES), 0, NOTES - 1);
}
export function hertz(note: number, octave = 0): number {
  const semis = SCALE[note % 5]! + 12 * Math.floor(note / 5) + 12 * octave;
  return 146.83 * Math.pow(2, semis / 12);
}
const waveInk = (i: number) => [Ink.Line, Ink.A, Ink.B][i % 3]!;
const since = (t: number, then: number) => ((t % WRAP) - then + WRAP) % WRAP;

class ChimeSim implements Sim {
  private beat = -1;
  private queue: { at: number; id: number; octave: number; g: number }[] = [];
  private drag = new Map<string, { id: number; moved: number; fresh: boolean }>();
  private rung = new Map<string, true>();

  constructor(
    private c: SimCtx,
    fresh: boolean,
  ) {
    for (const e of c.w.of(Kind.Wave)) c.w.remove(e.id);
    if (!fresh) return;
    const home = c.aps.length ? c.aps.map((a) => a.view) : [c.arena];
    home.forEach((r, k) => {
      const n = home.length > 1 ? 8 : 15;
      for (let i = 0; i < n; i++) {
        const a = i * 2.399 + k;
        const R = 0.17 + 0.3 * Math.sqrt((i + 0.6) / n);
        this.bell(cx(r) + Math.cos(a) * R * r.w, cy(r) + Math.sin(a) * R * r.h * 0.92);
      }
    });
  }

  private bell(x: number, y: number): Entity {
    const { w } = this.c;
    const bells = w.of(Kind.Bell);
    if (bells.length >= MAX_BELLS) w.remove(bells[0]!.id);
    return w.spawn(Kind.Bell, { x, y, r: 23, c: [Ink.A, Ink.B, Ink.Line][w.nextId % 3]!, q: -100 });
  }

  input(from: string, m: Input) {
    const { w, fx, rand, aps, arena } = this.c;
    if (m.kind === 'act') {
      if (m.act === 'clear') w.of(Kind.Bell).forEach((e) => w.remove(e.id));
      if (m.act === 'shuffle') {
        const rooms = aps.length ? aps.map((a) => a.view) : [arena];
        for (const e of w.of(Kind.Bell)) {
          const r = rooms[(rand() * rooms.length) | 0]!;
          e.x = r.x + (0.08 + rand() * 0.84) * r.w;
          e.y = r.y + (0.1 + rand() * 0.8) * r.h;
        }
      }
      return;
    }
    if (m.phase === 'down') {
      const hit = w.of(Kind.Bell).find((e) => Math.hypot(e.x - m.x, e.y - m.y) < e.r + 9);
      if (m.tool === 'erase') {
        if (hit) {
          w.remove(hit.id);
          fx({ k: 'pop', x: hit.x, y: hit.y, c: hit.c, n: 8, snd: 'pop' });
        }
        return;
      }
      const e = hit ?? this.bell(m.x, m.y);
      this.drag.set(from, { id: e.id, moved: 0, fresh: !hit });
      this.ring(e, 0, 0.8);
    } else if (m.phase === 'move') {
      const d = this.drag.get(from);
      const e = d && w.get(d.id);
      if (!e) return;
      const was = noteAt(e.y, arena);
      d.moved += Math.hypot(m.x - e.x, m.y - e.y);
      e.x = m.x;
      e.y = m.y;
      if (noteAt(e.y, arena) !== was) this.ring(e, 0, 0.5);
    } else this.drag.delete(from);
  }

  private ring(e: Entity, octave: number, g: number) {
    const { fx, arena, t } = this.c;
    e.q = t % WRAP;
    fx({ k: 'star', x: e.x, y: e.y, c: e.c, n: 4, snd: 'note', f: hertz(noteAt(e.y, arena), octave), g });
  }

  step() {
    const { w, aps, t, fx } = this.c;
    const { tempo = 104, speed = 520 } = w.meta.params as Record<string, number>;
    const spb = 60 / tempo;
    const beat = Math.floor(t / spb);
    if (beat !== this.beat) {
      this.beat = beat;
      aps.forEach((a, i) => {
        const every = beatsFor(a.view.w);
        if ((beat + i) % every) return;
        w.spawn(Kind.Wave, { x: cx(a.view), y: cy(a.view), r: 1, p: t % WRAP, q: octaveFor(a.view.h), u: speed, c: waveInk(i) });
        fx({ k: '', x: cx(a.view), y: cy(a.view), snd: 'drum', f: 1 + i * 0.22, g: 0.5 });
      });
    }
    const bells = w.of(Kind.Bell);
    const grid = spb / 4;
    for (const v of w.of(Kind.Wave)) {
      const age = since(t, v.p);
      const R = age * v.u;
      if (R > 1500) {
        w.remove(v.id);
        for (const b of bells) this.rung.delete(`${v.id}:${b.id}`);
        continue;
      }
      for (const b of bells) {
        const key = `${v.id}:${b.id}`;
        if (this.rung.has(key) || Math.hypot(b.x - v.x, b.y - v.y) > R) continue;
        this.rung.set(key, true);
        // Snap to sixteenths: whatever you arrange, it grooves.
        this.queue.push({ at: Math.ceil(t / grid) * grid, id: b.id, octave: v.q, g: clamp(1 - R / 1700, 0.25, 1) * 0.8 });
      }
    }
    if (this.rung.size > 4000) this.rung.clear();
    this.queue = this.queue.filter((q) => {
      if (q.at > t) return true;
      const b = w.get(q.id);
      if (b) this.ring(b, q.octave, q.g);
      return false;
    });
  }
}

export const chime: Experience = {
  id: 'chime',
  title: 'Chime',
  blurb: 'Every window beats like a drum. Arrange them to write the music.',
  hint: 'Tap to hang a bell. Drag it up for higher notes. Then move a window and listen.',
  how: [
    'Every window sends out a wave. Any bell the wave touches rings.',
    'Wide windows beat less often. Tall windows ring the bells lower.',
    'Higher on the screen means a higher note.',
    'The distance between windows is the rhythm: drag one and the pattern changes.',
    'With the sound off, watch the flowers: they open on every note.',
  ],
  kind: 'world',
  needs: 1,
  tint: 4,
  tools: [
    { id: 'bell', label: 'Bell', hint: 'Tap to hang a bell, drag to move it.', icon: 'M12 3v2M6 17h12l-1.5-3V10a4.5 4.5 0 0 0-9 0v4L6 17Zm4 3h4' },
    { id: 'erase', label: 'Remove', hint: 'Tap a bell to take it down.', icon: 'M5 19h14M8 15l7-9 4 3-6 7H9l-1-1Z' },
  ],
  params: [
    { id: 'tempo', label: 'Tempo', min: 60, max: 160, step: 1, value: 104, ends: ['slow', 'fast'] },
    { id: 'speed', label: 'Wave speed', min: 200, max: 1100, step: 10, value: 520, ends: ['lazy', 'quick'] },
  ],
  buttons: [
    { act: 'shuffle', label: 'Shuffle bells' },
    { act: 'clear', label: 'Clear' },
  ],
  create: (c, fresh) => new ChimeSim(c, fresh),
  view(v) {
    const { d, w, t, aps, arena } = v;
    d.back = Back.Stave;
    d.extra = [arena.y, arena.h / NOTES, NOTES, 0];
    const { tempo = 104 } = (w.meta.params ?? {}) as Record<string, number>;
    const spb = 60 / tempo;
    for (const e of w.of(Kind.Wave)) {
      const age = since(t, e.p);
      if (age > 100) continue;
      const R = age * e.u;
      d.shape(Shape.Wave, e.x, e.y, R, R, { ink: e.c, p0: Math.min(R, 90), p1: clamp(1 - R / 1500, 0, 1) * 0.75 });
    }
    aps.forEach((a: Aperture, i) => {
      const x = cx(a.view);
      const y = cy(a.view);
      const every = beatsFor(a.view.w);
      const pos = ((((t / spb + i) % every) + every) % every) / every;
      const hit = Math.exp(-pos * every * 5);
      d.pull(x, y, 0.9 + hit * 0.7, 90);
      const R = 30 + hit * 9;
      d.shape(Shape.Disc, x, y, R, R, { ink: Ink.C, ink2: Ink.Black, p0: 0.7 });
      d.shape(Shape.Ring, x, y, R + 8, R + 8, { ink: waveInk(i), p0: 2, alpha: 0.5 });
      d.shape(Shape.Arc, x, y, R + 9, R + 9, { ink: waveInk(i), p0: pos, p1: 5 });
      for (let k = 0; k < every; k++) {
        const b = (k / every) * TAU - Math.PI / 2;
        d.shape(Shape.Disc, x + Math.cos(b) * (R - 12), y + Math.sin(b) * (R - 12), 3.4, 3.4, { ink: Ink.Line });
      }
    });
    for (const e of w.of(Kind.Bell)) {
      const k = Math.exp(-clamp(since(t, e.q), 0, 50) * 3.2);
      const n = 5 + (noteAt(e.ry, arena) % 5);
      const R = e.r * (1 + k * 0.75);
      if (k > 0.05) d.shape(Shape.Halo, e.rx, e.ry, R * 2.4, R * 2.4, { ink: e.c, p0: k });
      d.shape(Shape.Flower, e.rx, e.ry, R, R, { a: e.id + k * 1.2, ink: e.c, ink2: Ink.Black, p0: n, p1: 0.35 + k * 0.65 });
    }
  },
};
