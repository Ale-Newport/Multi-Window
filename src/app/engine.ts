import { Audio } from '../audio/audio';
import { now, uptime } from '../core/clock';
import { clamp, contains, cx, cy, damp, inset, sameRect, smooth, union, type Rect } from '../core/math';
import { clearAll, load, save } from '../core/store';
import { EXPERIENCES, byId } from '../experiences';
import type { Experience, PointerState, Sim, SimCtx, ViewCtx } from '../experiences/types';
import { Bus } from '../net/bus';
import { createElection, type Election } from '../net/election';
import type { FxEvent, Input, Pane, Presence, Snapshot } from '../net/protocol';
import { Registry, claimId } from '../net/registry';
import { Draw, Shape } from '../render/draw';
import { Fx } from '../render/fx';
import { Ink, PRINTS, type Print } from '../render/prints';
import { Quality, createBackend, type Backend, type Hole } from '../render/renderer';
import { Receiver, Sender } from '../sim/replicate';
import { World } from '../sim/world';
import { Probe, Screens } from '../space/probe';
import { buildRegion, type Aperture, type Region } from '../space/region';
import { loadSettings, reducedMotion, saveSettings, type Settings } from './settings';

const STEP = 1 / 60;
const SNAP_MS = 33;
const FULL_MS = 2000;
const SAVE_MS = 3000;
const WIPE_SPEED = 2300;
const PEEK_S = 5.4;
const SAVE_VERSION = 1;

interface Saved {
  v: number;
  at: number;
  meta: Record<string, unknown>;
  rows: number[][];
}

export type EngineEvent =
  | { type: 'windows' }
  | { type: 'exp'; fresh: boolean }
  | { type: 'host' }
  | { type: 'settings' }
  | { type: 'joined'; p: Presence }
  | { type: 'left'; p: Presence }
  | { type: 'linked' }
  | { type: 'blind' }
  | { type: 'error'; error: unknown };

export interface BootOptions {
  canvas: HTMLCanvasElement;
  force2d?: boolean;
  /** Start in this experience when no universe is running yet. */
  start?: string;
  /** Start as a wall with these holes (page pixels). */
  panes?: Pane[];
}

const emptyRegion: Region = { rects: [], views: 0, edges: [], group: [], links: [] };

/** One per page. Owns the loop, and decides whether this window simulates or follows. */
export class Engine {
  readonly world = new World();
  readonly fx = new Fx();
  readonly audio = new Audio();
  readonly screens = new Screens();
  readonly probe = new Probe();
  readonly quality = new Quality();
  readonly pointers = new Map<string, PointerState>();
  settings: Settings = loadSettings();
  exp: Experience = EXPERIENCES[0]!;
  epoch = 0;
  term = 0;
  aps: Aperture[] = [];
  region: Region = emptyRegion;
  arena: Rect = { x: 0, y: 0, w: 1, h: 1 };
  bounds: Rect = { x: 0, y: 0, w: 1, h: 1 };
  /** Panes in page pixels, the way the UI thinks of them. */
  panes: Pane[] = [];
  wall = false;
  stats = { sim: 0, paint: 0, snaps: 0, rows: 0 };

  private sim: Sim | null = null;
  private ctx!: SimCtx;
  private sender = new Sender();
  private receiver = new Receiver();
  private draw = new Draw();
  private local: Record<string, unknown> = {};
  private listeners = new Set<(e: EngineEvent) => void>();
  private outbox: FxEvent[] = [];
  private acc = 0;
  private last = 0;
  private lastSnap = 0;
  private lastFull = 0;
  private lastSave = 0;
  private lastHeard = 0;
  private lastPointer = uptime();
  private lastMeta = '';
  private apKey = '';
  private known = new Set<string>();
  private links = new Set<string>();
  private wipe: { x: number; y: number; t: number } | null = null;
  private iris: { x: number; y: number; t: number; holes: Hole[] } | null = null;
  private peek: { t: number } | null = null;
  private peeked = false;
  private blindFor = 0;
  private raf = 0;
  private started = false;
  private failures = 0;
  private place: { x: number; y: number } | null = load<{ x: number; y: number } | null>('place', null, 'session');

  private constructor(
    readonly bus: Bus,
    readonly reg: Registry,
    readonly election: Election,
    private backend: Backend,
    private opts: BootOptions,
  ) {}

  static async boot(opts: BootOptions): Promise<Engine> {
    const was = load<string | null>('id', null, 'session');
    const id = await claimId(was);
    save('id', id, 'session');
    // Pop-ups start with a copy of their opener's session: do not take its place on the map too.
    if (id !== was) save('place', null, 'session');
    const bus = new Bus(id);
    const zero = { x: 0, y: 0, w: 1, h: 1 };
    const me: Presence = {
      id,
      born: now(),
      print: load<number>('print', 0, 'session'),
      visible: document.visibilityState === 'visible',
      view: zero,
      frame: zero,
      wall: false,
      panes: [],
      focusedAt: document.hasFocus() ? now() : 0,
      audible: false,
    };
    const reg = new Registry(bus, me);
    const engine = new Engine(bus, reg, createElection(reg), createBackend(opts.canvas, opts.force2d), opts);
    await engine.start();
    return engine;
  }

  get me() {
    return this.reg.me;
  }
  get isHost() {
    return this.election.isHost;
  }
  get reduced() {
    return reducedMotion(this.settings);
  }
  /** The inks a window or pane prints this experience in. */
  printOf(base: number, exp = this.exp): Print {
    return exp.print ?? PRINTS[(base + exp.tint) % PRINTS.length]!;
  }
  get backendKind() {
    return this.backend.kind;
  }

  on(fn: (e: EngineEvent) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit(e: EngineEvent) {
    this.listeners.forEach((fn) => fn(e));
  }

  // ---------------------------------------------------------------- lifecycle

  private async start() {
    const { bus, reg } = this;
    if (this.opts.panes) {
      this.wall = true;
      this.panes = this.opts.panes;
    }
    this.sample();
    this.applySettings(false);

    bus.on('snap', (m) => this.receive(m));
    bus.on('want', (m) => this.isHost && this.snapshot(true, m.from));
    bus.on('input', (m) => this.accept(m.from, m.input));
    bus.on('switch', (m) => this.isHost && this.become(m.exp, m.x, m.y, m.restart, m.seed));
    bus.on('fx', (m) => this.show(m.list));
    bus.on('place', (m) => this.moveTo(m.x, m.y));
    bus.on('knock', (m) => this.isHost && this.knocked(m.x, m.y));
    bus.on('settings', (m) => {
      this.settings = { ...this.settings, ...(JSON.parse(m.json) as Settings) };
      this.applySettings(false);
    });
    bus.on('reset', () => {
      this.panes = [];
      this.wall = false;
      if (this.isHost) this.become('drift', cx(this.me.view), cy(this.me.view), true);
    });
    reg.on((e, p) => {
      if (e === 'leave') this.pointers.delete(p.id);
      if (e === 'join') {
        this.emit({ type: 'joined', p });
        // A newcomer needs the whole picture straight away.
        if (this.isHost) this.snapshot(true, p.id);
      }
      if (e === 'join' && this.guessed && p.born < this.me.born) this.place = this.besideOthers();
      if (e === 'leave') this.emit({ type: 'left', p });
      this.emit({ type: 'windows' });
    });

    reg.start();
    bus.send({ type: 'want', from: this.me.id });
    this.lastHeard = uptime();
    this.election.onchange = (host) => this.hostChanged(host);

    // Others answer within a few milliseconds; wait so the print we pick is free.
    await new Promise((r) => setTimeout(r, 60));
    this.me.print = this.uniquePrint();
    save('print', this.me.print, 'session');
    if (this.settings.manual && !this.place) {
      this.place = this.besideOthers();
      this.guessed = true;
    }
    reg.announce();
    this.election.setEligible(this.me.visible);

    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('pagehide', this.onHide);
    window.addEventListener('pageshow', this.onShow);
    window.addEventListener('focus', this.onFocus);
    this.started = true;
    this.screens.onchange = () => this.rebuildSpace(true);
    this.raf = requestAnimationFrame(this.frame);
  }

  private uniquePrint(): number {
    const mine = this.me.print;
    const taken = this.reg.all().some((q) => q.p.id !== this.me.id && q.p.print === mine);
    return taken ? this.reg.freePrint() : mine;
  }

  private onVisibility = () => {
    const visible = document.visibilityState === 'visible';
    this.me.visible = visible;
    if (!visible && this.isHost) {
      this.snapshot(true);
      this.persist();
    }
    this.reg.announce();
    this.election.setEligible(visible);
    this.last = 0;
    this.lastHeard = uptime();
    this.emit({ type: 'windows' });
  };
  private onHide = () => {
    if (this.isHost) {
      this.snapshot(true);
      this.persist();
    }
    this.reg.stop();
  };
  private onShow = (e: PageTransitionEvent) => {
    // Restored from the back/forward cache with dead locks and channels: start clean.
    if (e.persisted) location.reload();
  };
  private onFocus = () => {
    this.me.focusedAt = now();
    this.reg.announce();
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pagehide', this.onHide);
    window.removeEventListener('pageshow', this.onShow);
    window.removeEventListener('focus', this.onFocus);
    this.onHide();
    this.election.setEligible(false);
    this.sim?.dispose?.();
    this.audio.dispose();
    this.backend.dispose();
    this.bus.close();
  }

  private hostChanged(host: boolean) {
    if (host) {
      this.term++;
      this.receiver.settle(this.world);
      let fresh = false;
      if (this.epoch === 0) {
        const start = this.opts.start;
        const lastExp = load<string>('last', 'drift');
        this.exp = byId(start ?? lastExp) ?? EXPERIENCES[0]!;
        this.epoch = 1;
        fresh = !this.restore(this.exp, this.exp.kind === 'game' ? 60_000 : Infinity);
      }
      this.rebuildSpace(true);
      this.startSim(fresh);
      this.snapshot(true);
      this.emit({ type: 'exp', fresh: true });
    } else {
      this.sim?.dispose?.();
      this.sim = null;
      this.sender.reset();
      this.lastHeard = uptime();
      this.bus.send({ type: 'want', from: this.me.id });
    }
    this.emit({ type: 'host' });
  }

  private startSim(fresh: boolean) {
    this.sim?.dispose?.();
    if (fresh) {
      this.world.clear();
      this.world.meta.params = Object.fromEntries((this.exp.params ?? []).map((p) => [p.id, p.value]));
    }
    this.ctx = {
      w: this.world,
      t: now() / 1000,
      region: this.region,
      aps: this.aps,
      arena: this.arena,
      bounds: this.bounds,
      pointers: this.pointers,
      rand: Math.random,
      relaxed: this.settings.relaxed,
      fx: (e) => this.outbox.push(e),
    };
    this.sim = this.exp.create(this.ctx, fresh);
    this.acc = 0;
    this.sender.reset();
  }

  // -------------------------------------------------------------- experiences

  /** Ask for another experience. The change spreads from (x, y) through every window. */
  go(exp: string, x = cx(this.me.view), y = cy(this.me.view), restart = false, seed?: string) {
    if (this.isHost) this.become(exp, x, y, restart, seed);
    else this.bus.send({ type: 'switch', from: this.me.id, exp, x, y, restart, seed });
  }

  private become(id: string, x: number, y: number, restart: boolean, seed?: string) {
    const next = byId(id);
    if (!next) return;
    this.persist();
    this.freeze({ x, y, t: now() });
    this.exp = next;
    this.epoch++;
    this.world.clear();
    const fresh = restart || !!seed || next.kind === 'game' || !this.restore(next, Infinity);
    this.rebuildSpace(true);
    this.startSim(fresh);
    if (seed) this.sim?.input?.(this.me.id, { kind: 'act', act: 'seed', value: seed });
    save('last', id);
    this.snapshot(true);
    this.emit({ type: 'exp', fresh: true });
  }

  /** Keep a picture of the old world for the new one to spread across. */
  private freeze(wipe: { x: number; y: number; t: number } | null) {
    this.fx.clear();
    this.local = {};
    if (!wipe || now() - wipe.t > 1500 || this.reduced || document.visibilityState !== 'visible') {
      this.wipe = null;
      return;
    }
    this.wipe = null;
    this.paint(0);
    this.backend.capture();
    this.wipe = wipe;
  }

  private persist() {
    if (!this.isHost || this.epoch === 0) return;
    const s: Saved = { v: SAVE_VERSION, at: now(), meta: this.world.meta, rows: this.world.pack() };
    save(`world:${this.exp.id}`, s);
    save('last', this.exp.id);
    this.lastSave = uptime();
  }

  private restore(exp: Experience, maxAge: number): boolean {
    const s = load<Saved | null>(`world:${exp.id}`, null);
    if (!s || s.v !== SAVE_VERSION || !Array.isArray(s.rows) || !s.rows.length || now() - s.at > maxAge) return false;
    this.world.unpack(s.rows);
    this.world.meta = s.meta && typeof s.meta === 'object' ? s.meta : {};
    const params = { ...(this.world.meta.params as Record<string, number> | undefined) };
    for (const p of exp.params ?? []) if (!Number.isFinite(params[p.id])) params[p.id] = p.value;
    this.world.meta.params = params;
    return this.world.list.length > 0;
  }

  // -------------------------------------------------------------------- input

  /** Pointer and button input from this window. */
  input(input: Input) {
    if (input.kind === 'pointer') this.lastPointer = uptime();
    this.accept(this.me.id, input);
    // Pointer positions go to everyone: things in every window look at the cursor.
    this.bus.send({ type: 'input', from: this.me.id, input });
  }

  private accept(from: string, input: Input) {
    if (input.kind === 'pointer') {
      const t = now();
      const p = this.pointers.get(from) ?? { x: input.x, y: input.y, vx: 0, vy: 0, down: false, t };
      const dt = Math.max(4, t - p.t) / 1000;
      const k = damp(22, dt);
      p.vx += ((input.x - p.x) / dt - p.vx) * k;
      p.vy += ((input.y - p.y) / dt - p.vy) * k;
      p.x = input.x;
      p.y = input.y;
      p.t = t;
      if (input.phase === 'down') p.down = true;
      if (input.phase === 'up' || input.phase === 'leave') p.down = false;
      this.pointers.set(from, p);
      if (input.phase === 'leave') this.pointers.delete(from);
      this.lastPointer = uptime();
      this.peeked = this.peeked && t - (this.peek?.t ?? 0) < 60_000;
    }
    if (this.isHost) {
      if (input.kind === 'act' && input.act.startsWith('param:')) {
        const params = this.world.meta.params as Record<string, number>;
        const spec = this.exp.params?.find((p) => p.id === input.act.slice(6));
        const v = Number(input.value);
        if (spec && params && Number.isFinite(v)) params[spec.id] = clamp(v, spec.min, spec.max);
      }
      this.sim?.input?.(from, input);
    }
  }

  knock(x = cx(this.me.view), y = cy(this.me.view)) {
    if (this.isHost) this.knocked(x, y);
    else this.bus.send({ type: 'knock', from: this.me.id, x, y });
  }

  private knocked(x: number, y: number) {
    this.outbox.push({ k: 'ring', x, y, c: Ink.Line, n: 0, snd: 'knock' });
    if (this.peek && Math.abs(now() - this.peek.t) < PEEK_S * 1000) return;
    this.peek = { t: now() + 350 };
    this.peeked = true;
  }

  // ----------------------------------------------------------------- settings

  update(patch: Partial<Settings>) {
    this.settings = { ...this.settings, ...patch };
    saveSettings(this.settings);
    this.applySettings(true);
  }

  private applySettings(share: boolean) {
    const s = this.settings;
    this.audio.set(s.volume, s.muted);
    this.quality.force(s.quality);
    this.fx.reduced = this.reduced;
    if (this.ctx) this.ctx.relaxed = s.relaxed;
    if (s.manual && this.started) this.place ??= this.inLine();
    if (share) this.bus.send({ type: 'settings', from: this.me.id, json: JSON.stringify(s) });
    this.emit({ type: 'settings' });
  }

  resetAll() {
    clearAll();
    save('id', this.me.id, 'session');
    this.panes = [];
    this.wall = false;
    this.bus.send({ type: 'reset', from: this.me.id });
    if (this.isHost) this.become('drift', cx(this.me.view), cy(this.me.view), true);
  }

  async unlockAudio() {
    const ok = await this.audio.unlock();
    if (ok && !this.me.audible) {
      this.me.audible = true;
      this.reg.announce();
      this.chooseSpeaker();
    }
  }

  private chooseSpeaker() {
    const s = this.reg.all().find((q) => q.p.audible && q.p.visible);
    const mine = s?.p.id === this.me.id;
    if (mine === this.audio.speaker) return;
    this.audio.speaker = mine;
    this.audio.ambience(mine ? [65.4, 98, 146.8] : []);
  }

  // -------------------------------------------------------------------- space

  /** Manual arrangement: put a window somewhere on the map. */
  arrange(id: string, x: number, y: number) {
    if (id === this.me.id) this.moveTo(x, y);
    else this.bus.send({ type: 'place', from: this.me.id, to: id, x, y });
  }
  private moveTo(x: number, y: number) {
    this.guessed = false;
    this.place = { x, y };
    save('place', this.place, 'session');
  }
  /** Everybody switches to manual at once, so everybody has to reach the same answer alone. */
  private inLine() {
    let x = 0;
    for (const { p } of this.reg.all()) {
      if (p.id === this.me.id) break;
      if (p.visible) x += p.view.w + 16;
    }
    return { x, y: 0 };
  }
  /** My spot was picked before everybody had answered, so it may still be on top of someone. */
  private guessed = false;
  private besideOthers() {
    const others = this.reg.all().filter((q) => q.p.id !== this.me.id && q.p.visible);
    if (!others.length) return { x: 0, y: 0 };
    const u = union(others.map((q) => q.p.view));
    return { x: u.x + u.w + 16, y: u.y };
  }

  private sample(): boolean {
    const g = this.probe.sample();
    const me = this.me;
    let { view, frame } = g;
    if (this.settings.manual && this.place) {
      view = { ...view, x: this.place.x, y: this.place.y };
      frame = { x: view.x - 1, y: view.y - 24, w: view.w + 2, h: view.h + 25 };
    }
    const z = g.zoom;
    const panes = this.wall ? this.panes.map((p) => ({ ...p, x: view.x + p.x * z, y: view.y + p.y * z, w: p.w * z, h: p.h * z })) : [];
    const same =
      sameRect(me.view, view, 0.01) &&
      sameRect(me.frame, frame, 0.01) &&
      me.wall === this.wall &&
      me.panes.length === panes.length &&
      panes.every((p, i) => sameRect(p, me.panes[i]!, 0.01) && p.print === me.panes[i]!.print);
    if (same) return false;
    me.view = view;
    me.frame = frame;
    me.wall = this.wall;
    me.panes = panes;
    return true;
  }

  private rebuildSpace(force = false) {
    const aps: Aperture[] = [];
    let key = '';
    for (const { p } of this.reg.all()) {
      if (!p.visible) continue;
      const v = this.reg.velocity(p.id);
      if (p.wall) {
        for (const q of p.panes) {
          const was = this.aps.find((a) => a.id === q.id);
          // Panes report no velocity of their own: take it from their last position.
          const dt = this.frameDt || STEP;
          const vx = was ? was.vx + ((q.x - was.view.x) / dt - was.vx) * 0.4 : 0;
          const vy = was ? was.vy + ((q.y - was.view.y) / dt - was.vy) * 0.4 : 0;
          const slow = Math.hypot(vx, vy) < 4;
          const rect = { x: q.x, y: q.y, w: q.w, h: q.h };
          aps.push({ id: q.id, win: p.id, kind: 'pane', view: rect, frame: rect, print: q.print, round: !!q.round, vx: slow ? 0 : vx, vy: slow ? 0 : vy });
        }
      } else aps.push({ id: p.id, win: p.id, kind: 'window', view: p.view, frame: p.frame, print: p.print, round: false, ...v });
    }
    for (const a of aps) key += `${a.id}:${a.view.x},${a.view.y},${a.view.w},${a.view.h},${a.print},${a.vx | 0},${a.vy | 0};`;
    if (key === this.apKey && !force) return;
    this.apKey = key;
    this.aps = aps;
    this.region = buildRegion(aps);
    this.arena = this.findArena();
    this.bounds = union([this.arena, ...aps.map((a) => a.view)]);
    if (this.ctx) Object.assign(this.ctx, { aps, region: this.region, arena: this.arena, bounds: this.bounds });
    this.announceChanges();
    this.sim?.reshape?.();
  }

  private findArena(): Rect {
    const mine = this.me;
    const all = this.reg.all().filter((q) => q.p.visible);
    // One page full of paper windows: the page is the playing field.
    if (all.length === 1 && mine.wall) {
      const v = mine.view;
      const compact = v.w < 640;
      return { x: v.x + 12, y: v.y + 112, w: v.w - 24, h: v.h - (compact ? 150 : 134) };
    }
    if (this.settings.manual) return union(all.map((q) => q.p.view));
    return inset(this.screens.home(mine.frame), 8);
  }

  /** Celebrate windows appearing and joining, once, from the host. */
  private announceChanges() {
    const ids = new Set(this.aps.map((a) => a.id));
    const links = new Set(this.region.links.map(([i, j]) => [this.aps[i]!.id, this.aps[j]!.id].sort().join('|')));
    if (this.isHost && this.known.size) {
      for (const a of this.aps) {
        if (this.known.has(a.id)) continue;
        this.outbox.push({ k: 'join', x: cx(a.view), y: cy(a.view), c: Ink.A, n: 24, snd: 'join' });
      }
      for (const l of links) {
        if (this.links.has(l)) continue;
        const [p, q] = l.split('|').map((id) => this.aps.find((a) => a.id === id)!);
        if (!p || !q || !this.known.has(p.id) || !this.known.has(q.id)) continue;
        this.outbox.push({ k: 'ring', x: (cx(p.view) + cx(q.view)) / 2, y: (cy(p.view) + cy(q.view)) / 2, c: Ink.B, n: 14, snd: 'pluck', f: 0.75 });
        this.emit({ type: 'linked' });
      }
    }
    this.known = ids;
    this.links = links;
  }

  /** Two windows cannot share one spot: if they claim to, the browser is hiding positions. */
  private checkBlind(dt: number) {
    if (this.settings.manual) return;
    const mine = this.me;
    const twin = this.reg.all().some((q) => q.p.id !== mine.id && q.p.visible && sameRect(q.p.frame, mine.frame, 1));
    const zero = mine.frame.x === 0 && mine.frame.y === 0;
    this.blindFor = twin && zero ? this.blindFor + dt : 0;
    if (this.blindFor > 2) {
      this.blindFor = -Infinity;
      this.emit({ type: 'blind' });
    }
  }

  // ------------------------------------------------------------------ syncing

  private snapshot(full: boolean, to?: string) {
    const t = now() - this.acc * 1000;
    const { data, gone } = this.sender.encode(this.world, t, full);
    const meta = JSON.stringify({ m: this.world.meta, a: this.arena });
    const msg: Snapshot = { type: 'snap', from: this.me.id, term: this.term, epoch: this.epoch, exp: this.exp.id, t, full, data, gone };
    if (to && !full) msg.to = to;
    if (full || meta !== this.lastMeta) msg.meta = meta;
    if (full && this.wipe) msg.wipe = this.wipe;
    if (this.peek) msg.peek = this.peek;
    this.lastMeta = meta;
    this.bus.send(msg);
    this.stats.snaps++;
    this.stats.rows += data.length;
  }

  private receive(m: Snapshot) {
    if (m.term < this.term || (this.isHost && m.term === this.term)) return;
    this.lastHeard = uptime();
    const isNew = m.epoch !== this.epoch || m.exp !== this.exp.id;
    if ((isNew || m.term > this.term) && !m.full) {
      // Joined mid-stream: a delta means nothing without the picture it changes.
      this.bus.send({ type: 'want', from: this.me.id, to: m.from });
      return;
    }
    this.term = m.term;
    if (isNew) {
      const first = this.epoch === 0;
      const next = byId(m.exp);
      if (!next) return;
      this.freeze(first ? null : (m.wipe ?? null));
      this.world.clear();
      this.receiver.reset();
      this.exp = next;
      this.epoch = m.epoch;
    }
    this.receiver.apply(this.world, m.data, m.gone, m.t, m.full);
    if (m.meta) {
      const { m: meta, a } = JSON.parse(m.meta) as { m: Record<string, unknown>; a: Rect };
      this.world.meta = meta;
      this.arena = a;
    }
    this.peek = m.peek ?? null;
    if (isNew) this.emit({ type: 'exp', fresh: true });
  }

  private show(list: FxEvent[]) {
    const t = now() / 1000;
    for (const e of list) {
      this.fx.add(e, t, this.me.view);
      if (e.snd) this.audio.play(e.snd, e.f, e.g ?? 0.8, ((e.x - cx(this.bounds)) / Math.max(1, this.bounds.w)) * 1.6);
    }
  }

  // --------------------------------------------------------------------- loop

  private frameDt = STEP;

  private frame = (ts: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const ms = this.last ? ts - this.last : 16;
    this.last = ts;
    this.quality.frame(ms);
    // This page was itself asleep: it cannot say whether the host was silent.
    if (ms > 1000) this.lastHeard = uptime();
    const dt = Math.min(0.1, Math.max(0.001, ms / 1000));
    this.frameDt = dt;
    try {
      this.tick(dt);
      // Fade rather than reset: on fast displays only every other frame runs the simulation.
      this.failures = Math.max(0, this.failures - 0.25);
    } catch (error) {
      console.error('[knothole] frame failed', error);
      // One bad frame is survivable; a stuck world is not.
      if (++this.failures >= 30) {
        this.failures = 0;
        this.emit({ type: 'error', error });
        if (this.isHost) this.become(this.exp.id, cx(this.me.view), cy(this.me.view), true);
      }
    }
  };

  private tick(dt: number) {
    const t = now();
    const up = uptime();
    if (this.sample()) this.reg.announce();
    this.rebuildSpace();
    this.chooseSpeaker();
    this.checkBlind(dt);

    if (this.isHost && this.sim) {
      const t0 = performance.now();
      this.acc += dt;
      let n = 0;
      while (this.acc >= STEP && n++ < 6) {
        this.acc -= STEP;
        this.ctx.t = (t - this.acc * 1000) / 1000;
        this.sim.step(STEP);
      }
      if (this.acc >= STEP) this.acc = 0; // too far behind to catch up: drop the debt
      this.stats.sim += (performance.now() - t0 - this.stats.sim) * 0.05;
      for (const e of this.world.list) {
        e.rx = e.x + e.vx * this.acc;
        e.ry = e.y + e.vy * this.acc;
        e.ra = e.a + e.w * this.acc;
      }
      // Nobody has touched anything for a while. Somebody gets curious.
      if (!this.peeked && this.exp.kind === 'world' && up - this.lastPointer > 45_000 && !this.reduced) this.knocked(cx(this.bounds), cy(this.bounds));
      if (this.outbox.length) {
        const list = this.outbox;
        this.outbox = [];
        this.show(list);
        if (this.reg.peers.size > 1) this.bus.send({ type: 'fx', from: this.me.id, list });
      }
      if (this.reg.peers.size > 1 && up - this.lastSnap >= SNAP_MS - 4) {
        const full = up - this.lastFull > FULL_MS;
        if (full) this.lastFull = up;
        this.snapshot(full);
        this.lastSnap = up;
      }
      if (up - this.lastSave > SAVE_MS) this.persist();
    } else {
      this.receiver.advance(this.world, t, dt);
      // The host is alive (it still holds the lock) but silent: a frozen or suspended page.
      if (this.me.visible && up - this.lastHeard > 2600) {
        this.lastHeard = up + Math.random() * 900;
        this.election.usurp();
      }
    }
    if (this.epoch > 0) this.paint(dt);
  }

  private paint(dt: number) {
    const t0 = performance.now();
    const v = this.me.view;
    this.backend.resize(window.innerWidth, window.innerHeight, this.quality.scale);
    const t = now() / 1000;
    const d = this.draw;
    d.begin(v);
    const ctx: ViewCtx = {
      d,
      w: this.world,
      t,
      dt,
      view: v,
      me: this.me.id,
      aps: this.aps,
      region: this.region,
      arena: this.arena,
      pointers: this.pointers,
      reduced: this.reduced,
      local: this.local,
    };
    this.exp.view(ctx);
    this.fx.draw(d, t, dt);
    this.drawPeek(d, t);

    const page: Hole = { rect: v, print: this.printOf(this.me.print), round: false };
    let holes: Hole[] = [page];
    let wall = this.wall;
    if (wall) holes = this.me.panes.map((p) => ({ rect: p, print: this.printOf(p.print), round: !!p.round }));
    if (wall && this.exp.pins && holes.length)
      for (const p of this.exp.pins(this.world)) holes.push({ rect: { x: p.x - p.r, y: p.y - p.r, w: p.r * 2, h: p.r * 2 }, print: holes[0]!.print, round: true });
    let iris = null;
    let cut: Hole[] | undefined;
    if (this.iris) {
      const k = (t - this.iris.t) / 1.1;
      const far = Math.hypot(v.w, v.h) + 60;
      if (k >= 1 || this.wall) this.iris = null;
      else {
        wall = true;
        cut = this.iris.holes;
        iris = { x: v.x + this.iris.x, y: v.y + this.iris.y, r: smooth(0, 1, k) * smooth(0, 1, k) * far };
      }
    }
    let wipe = null;
    if (this.wipe) {
      const r = ((now() - this.wipe.t) / 1000) * WIPE_SPEED;
      const far = Math.max(
        ...[
          [v.x, v.y],
          [v.x + v.w, v.y],
          [v.x, v.y + v.h],
          [v.x + v.w, v.y + v.h],
        ].map(([x, y]) => Math.hypot(x! - this.wipe!.x, y! - this.wipe!.y)),
      );
      if (r > far + 160) this.wipe = null;
      else wipe = { x: this.wipe.x, y: this.wipe.y, r };
    }
    // Wrapped hourly so shader floats keep their precision.
    this.backend.render(d, { view: v, time: this.reduced ? (t % 3600) * 0.25 : t % 3600, holes, wall, cut, iris, wipe });
    this.stats.paint += (performance.now() - t0 - this.stats.paint) * 0.05;
  }

  /** Turn the wall into an ordinary window, opening outward from a point on the page. */
  openWall(x: number, y: number) {
    if (!this.wall) return;
    const v = this.me.view;
    if (!this.reduced) {
      this.iris = { x, y, t: now() / 1000, holes: this.me.panes.map((p) => ({ rect: { ...p }, print: PRINTS[p.print % PRINTS.length]!, round: !!p.round })) };
      this.iris.x = x * (v.w / innerWidth);
      this.iris.y = y * (v.h / innerHeight);
    }
    this.wall = false;
    this.panes = [];
  }

  private drawPeek(d: Draw, t: number) {
    if (!this.peek) return;
    const k = t - this.peek.t / 1000;
    if (k < 0 || k > PEEK_S) return;
    const spots = [...this.aps].sort((a, b) => b.view.w * b.view.h - a.view.w * a.view.h).slice(0, 2);
    if (!spots.length) return;
    const eyes: { x: number; y: number; w: number }[] = [];
    if (spots.length === 1) {
      const v = spots[0]!.view;
      if (v.w > 760) for (const s of [-1, 1]) eyes.push({ x: cx(v) + s * v.w * 0.21, y: cy(v), w: Math.min(v.w * 0.17, v.h * 0.55) });
      else eyes.push({ x: cx(v), y: cy(v), w: Math.min(v.w * 0.4, v.h * 0.6) });
    } else for (const s of spots) eyes.push({ x: cx(s.view), y: cy(s.view), w: Math.min(s.view.w * 0.38, s.view.h * 0.6) });
    const blink = Math.abs(k - 2.5) < 0.11 || Math.abs(k - 2.85) < 0.09 ? 1 : 0;
    const lid = Math.max(blink, 1 - smooth(0, 0.35, k), smooth(PEEK_S - 0.4, PEEK_S, k));
    let near: PointerState | null = null;
    for (const p of this.pointers.values()) if (!near || p.t > near.t) near = p;
    for (const e of eyes) {
      const tx = near && now() - near.t < 8000 ? near.x : e.x + Math.sin(k * 1.9) * 400;
      const ty = near && now() - near.t < 8000 ? near.y : e.y + Math.cos(k * 1.3) * 120;
      const dd = Math.hypot(tx - e.x, ty - e.y) || 1;
      const m = Math.min(1, dd / (e.w * 1.2)) / dd;
      d.shape(Shape.BigEye, e.x, e.y, e.w, e.w * 0.58, { ink: Ink.A, ink2: Ink.B, p0: (tx - e.x) * m, p1: (ty - e.y) * m, p2: lid });
    }
  }

  /** World position for a point on this page. */
  toWorld(px: number, py: number) {
    const v = this.me.view;
    return { x: v.x + (px / innerWidth) * v.w, y: v.y + (py / innerHeight) * v.h };
  }
  /** Is this spot open to the world, or solid wall? */
  isOpen(x: number, y: number) {
    if (!this.wall) return true;
    return this.me.panes.some((p) =>
      p.round ? Math.hypot(x - cx(p), y - cy(p)) <= Math.min(p.w, p.h) / 2 : contains(p, x, y),
    );
  }
}
