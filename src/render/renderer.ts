import type { Rect } from '../core/math';
import { FLOATS, Shape, type Draw } from './draw';
import { INK_COUNT, PRINTS, WALL, paletteOf, type Print } from './prints';
import { BACK_FS, MAX_FIELD, MAX_HOLES, QUAD_VS, SHAPE_FS, SHAPE_VS, WALL_FS, WIPE_FS } from './shaders';

export interface Hole {
  /** World coordinates. */
  rect: Rect;
  print: Print;
  round: boolean;
}

export interface FrameSpec {
  /** World rect the whole canvas shows. */
  view: Rect;
  time: number;
  holes: Hole[];
  wall: boolean;
  /** Holes to cut in the wall when they differ from the ones being printed. */
  cut?: Hole[];
  /** Opening iris when a landing page turns into a window. */
  iris?: { x: number; y: number; r: number } | null;
  wipe?: { x: number; y: number; r: number } | null;
}

export interface Backend {
  readonly kind: 'webgl2' | 'canvas2d';
  resize(w: number, h: number, scale: number): void;
  render(draw: Draw, f: FrameSpec): void;
  /** Remember what is on screen, so the next world can wipe over it. */
  capture(): void;
  dispose(): void;
}

type Uniforms = Record<string, WebGLUniformLocation | null>;
interface Program {
  p: WebGLProgram;
  u: Uniforms;
}

class GlBackend implements Backend {
  readonly kind = 'webgl2';
  private gl: WebGL2RenderingContext;
  private back!: Program;
  private shape!: Program;
  private wall!: Program;
  private wipe!: Program;
  private quad!: WebGLVertexArrayObject;
  private vao!: WebGLVertexArrayObject;
  private buf!: WebGLBuffer;
  private bufSize = 0;
  private old: WebGLTexture | null = null;
  private lost = false;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 unavailable');
    this.gl = gl;
    this.setup();
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.setup();
      this.lost = false;
    });
  }

  private program(vs: string, fs: string): Program {
    const gl = this.gl;
    const p = gl.createProgram()!;
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader failed');
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? 'link failed');
    const u: Uniforms = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(p, i)!.name.replace('[0]', '');
      u[name] = gl.getUniformLocation(p, name);
    }
    return { p, u };
  }

  private setup() {
    const gl = this.gl;
    this.back = this.program(QUAD_VS, BACK_FS);
    this.shape = this.program(SHAPE_VS, SHAPE_FS);
    this.wall = this.program(QUAD_VS, WALL_FS);
    this.wipe = this.program(QUAD_VS, WIPE_FS);
    // A real corner attribute: desktop GL drivers emulate a missing attribute 0, slowly.
    this.quad = gl.createVertexArray()!;
    gl.bindVertexArray(this.quad);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.vao = gl.createVertexArray()!;
    this.buf = gl.createBuffer()!;
    this.bufSize = 0;
    this.old = null;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.enable(gl.BLEND);
  }

  resize(w: number, h: number, scale: number) {
    const pw = Math.max(1, Math.round(w * scale));
    const ph = Math.max(1, Math.round(h * scale));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
  }

  private common(prog: Program, f: FrameSpec, print: Print) {
    const gl = this.gl;
    gl.useProgram(prog.p);
    gl.uniform4f(prog.u.uView!, f.view.x, f.view.y, f.view.w, f.view.h);
    if (prog.u.uPx) gl.uniform1f(prog.u.uPx, f.view.w / this.canvas.width);
    if (prog.u.uTime) gl.uniform1f(prog.u.uTime, f.time);
    if (prog.u.uPal) gl.uniform3fv(prog.u.uPal, paletteOf(print), 0, INK_COUNT * 3);
  }

  render(d: Draw, f: FrameSpec) {
    const gl = this.gl;
    if (this.lost || gl.isContextLost()) return;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const k = W / f.view.w;
    gl.viewport(0, 0, W, H);

    if (d.count) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      const need = d.count * FLOATS;
      if (need > this.bufSize) {
        this.bufSize = d.data.length;
        gl.bufferData(gl.ARRAY_BUFFER, this.bufSize * 4, gl.DYNAMIC_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, d.data, 0, need);
    }

    gl.enable(gl.SCISSOR_TEST);
    // Each hole prints the same world with its own inks.
    for (const hole of f.holes) {
      const r = hole.rect;
      const x0 = Math.max(0, Math.floor((r.x - f.view.x) * k));
      const x1 = Math.min(W, Math.ceil((r.x + r.w - f.view.x) * k));
      const y0 = Math.max(0, Math.floor((r.y - f.view.y) * k));
      const y1 = Math.min(H, Math.ceil((r.y + r.h - f.view.y) * k));
      if (x1 <= x0 || y1 <= y0) continue;
      gl.scissor(x0, H - y1, x1 - x0, y1 - y0);

      gl.blendFunc(gl.ONE, gl.ZERO);
      gl.bindVertexArray(this.quad);
      this.common(this.back, f, hole.print);
      gl.uniform1i(this.back.u.uMode!, d.back);
      gl.uniform1i(this.back.u.uFieldN!, d.fieldCount);
      if (d.fieldCount) gl.uniform4fv(this.back.u.uField!, d.field, 0, Math.min(MAX_FIELD, d.fieldCount) * 4);
      gl.uniform4f(this.back.u.uExtra!, ...d.extra);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      if (d.count) {
        this.common(this.shape, f, hole.print);
        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
        for (const b of d.batches) {
          if (b.to === b.from) continue;
          // Colours are premultiplied: this is a true ink multiply for the second case.
          if (b.multiply) gl.blendFunc(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA);
          else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          for (let i = 0; i < 4; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, b.from * FLOATS * 4 + i * 16);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.to - b.from);
        }
      }
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(this.quad);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (f.wipe && this.old) {
      this.common(this.wipe, f, PRINTS[0]!);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.old);
      gl.uniform1i(this.wipe.u.uOld!, 0);
      gl.uniform4f(this.wipe.u.uWipe!, f.wipe.x, f.wipe.y, f.wipe.r, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (f.wall) {
      this.common(this.wall, f, PRINTS[0]!);
      const cut = f.cut ?? f.holes;
      const n = Math.min(MAX_HOLES, cut.length);
      const holes = new Float32Array(MAX_HOLES * 4);
      const round = new Float32Array(MAX_HOLES);
      for (let i = 0; i < n; i++) {
        const { rect: r, round: o } = cut[i]!;
        holes.set([r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2], i * 4);
        round[i] = o ? Math.min(r.w, r.h) / 2 : 10;
      }
      gl.uniform1i(this.wall.u.uHoleN!, n);
      gl.uniform4fv(this.wall.u.uHole!, holes);
      gl.uniform1fv(this.wall.u.uRound!, round);
      gl.uniform1f(this.wall.u.uIris!, f.iris ? 1 : 0);
      gl.uniform4f(this.wall.u.uIrisAt!, f.iris?.x ?? 0, f.iris?.y ?? 0, f.iris?.r ?? 0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  capture() {
    const gl = this.gl;
    if (this.lost) return;
    this.old ??= gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.old);
    gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGB, 0, 0, this.canvas.width, this.canvas.height, 0);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
  }

  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** Flat, honest fallback: same world, same rules, no halftone. */
class CanvasBackend implements Backend {
  readonly kind = 'canvas2d';
  private g: CanvasRenderingContext2D;
  private scale = 1;
  constructor(private canvas: HTMLCanvasElement) {
    const g = canvas.getContext('2d');
    if (!g) throw new Error('No canvas support');
    this.g = g;
  }
  resize(w: number, h: number, scale: number) {
    this.scale = Math.min(scale, 1.5);
    this.canvas.width = Math.round(w * this.scale);
    this.canvas.height = Math.round(h * this.scale);
  }
  render(d: Draw, f: FrameSpec) {
    const g = this.g;
    const k = this.canvas.width / f.view.w;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = WALL;
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    for (const hole of f.holes) {
      const pal = [hole.print.paper, hole.print.line, hole.print.a, hole.print.b, hole.print.c, WALL, '#fff', '#160f33', '#ff5f8f', '#38b0ff', '#ffe13a'];
      g.save();
      g.setTransform(k, 0, 0, k, -f.view.x * k, -f.view.y * k);
      g.beginPath();
      const r = hole.rect;
      if (hole.round) g.arc(r.x + r.w / 2, r.y + r.h / 2, Math.min(r.w, r.h) / 2, 0, 7);
      else g.rect(r.x, r.y, r.w, r.h);
      g.clip();
      g.fillStyle = pal[0]!;
      g.fillRect(r.x, r.y, r.w, r.h);
      for (const b of d.batches) {
        g.globalCompositeOperation = b.multiply ? 'multiply' : 'source-over';
        for (let i = b.from; i < b.to; i++) this.one(g, d.data, i * FLOATS, pal);
      }
      g.restore();
    }
  }
  private one(g: CanvasRenderingContext2D, a: Float32Array, i: number, pal: string[]) {
    const [x, y, hw, hh, ang, shape, p0, p1, ia, ib, alpha] = a.subarray(i, i + 11) as unknown as number[] & { length: 11 };
    if (shape === Shape.Halo || shape === Shape.Tail) return;
    g.save();
    g.translate(x!, y!);
    g.rotate(ang!);
    g.globalAlpha = alpha!;
    g.fillStyle = g.strokeStyle = pal[ia!] ?? '#fff';
    const boxy = shape === Shape.Box || shape === Shape.Bar || shape === Shape.Rect;
    g.beginPath();
    if (boxy) g.roundRect(-hw!, -hh!, hw! * 2, hh! * 2, shape === Shape.Bar ? hh! : shape === Shape.Box ? p0! : 0);
    else if (shape === Shape.Arc) g.arc(0, 0, hw!, -Math.PI / 2, -Math.PI / 2 + p0! * Math.PI * 2);
    else g.ellipse(0, 0, hw!, hh!, 0, 0, 7);
    if (shape === Shape.Ring || shape === Shape.Wave || shape === Shape.Orbit || shape === Shape.Arc) {
      g.lineWidth = shape === Shape.Arc ? p1! : shape === Shape.Wave ? 2 : p0!;
      g.stroke();
    } else if (shape === Shape.Cup) {
      g.lineWidth = p0!;
      g.strokeRect(-hw!, -hh!, hw! * 2, hh! * 2);
    } else g.fill();
    if (shape === Shape.Eye || shape === Shape.BigEye) {
      g.fillStyle = pal[shape === Shape.Eye ? ib! : 7]!;
      g.beginPath();
      g.arc(p0! * hw! * 0.4, p1! * hh! * 0.4, hh! * 0.5, 0, 7);
      g.fill();
    }
    g.restore();
  }
  capture() {}
  dispose() {}
}

/** `force2d` exists so the fallback can be tested on machines that do have WebGL. */
export function createBackend(canvas: HTMLCanvasElement, force2d = false): Backend {
  if (!force2d) {
    try {
      return new GlBackend(canvas);
    } catch (err) {
      console.warn('[knothole] WebGL2 renderer unavailable, using flat 2D', err);
      // A canvas that has handed out one context type can never give another.
      const fresh = canvas.cloneNode() as HTMLCanvasElement;
      canvas.replaceWith(fresh);
      return new CanvasBackend(fresh);
    }
  }
  return new CanvasBackend(canvas);
}

/** Trades resolution for frame rate, and gives it back when there is headroom. */
export class Quality {
  scale: number;
  fps = 60;
  private avg = 16;
  private slow = 0;
  private fast = 0;
  private level = 0;
  private levels: number[];
  constructor(dpr = window.devicePixelRatio || 1) {
    const top = Math.min(dpr, 2);
    this.levels = [top, top * 0.75, Math.min(1, top * 0.6), 0.66];
    this.scale = top;
  }
  force(mode: 'auto' | 'low' | 'high') {
    this.mode = mode;
    if (mode === 'low') this.level = 2;
    if (mode === 'high') this.level = 0;
    this.scale = this.levels[this.level]!;
  }
  private mode: 'auto' | 'low' | 'high' = 'auto';
  frame(ms: number) {
    if (ms > 250) return; // a paused tab, not a slow one
    this.avg += (ms - this.avg) * 0.05;
    this.fps = 1000 / this.avg;
    if (this.mode !== 'auto') return;
    this.slow = this.avg > 21 ? this.slow + 1 : 0;
    this.fast = this.avg < 17.5 ? this.fast + 1 : 0;
    if (this.slow > 50 && this.level < this.levels.length - 1) this.set(this.level + 1);
    else if (this.fast > 900 && this.level > 0) this.set(this.level - 1);
  }
  private set(level: number) {
    this.level = level;
    this.scale = this.levels[level]!;
    this.slow = this.fast = 0;
  }
}
