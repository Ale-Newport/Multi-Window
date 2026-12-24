import { describe, expect, it } from 'vitest';
import { Probe, guessZoom, type WindowLike } from '../../src/space/probe';
import { buildRegion, castRay, inRegion, nearestPoint } from '../../src/space/region';
import { rect, win } from './harness';

describe('region', () => {
  it('is four walls for one window', () => {
    const r = buildRegion([win('a', 0, 0, 400, 300)]);
    expect(r.edges).toHaveLength(4);
    expect(r.links).toEqual([]);
    for (const e of r.edges) expect(inRegion(r, (e.x1 + e.x2) / 2 + e.nx, (e.y1 + e.y2) / 2 + e.ny)).toBe(true);
  });

  it('opens a passage between neighbours and leaves the rest solid', () => {
    const r = buildRegion([win('a', 0, 0, 400, 300), win('b', 420, 100, 400, 300)]);
    expect(r.links).toEqual([[0, 1]]);
    expect(r.group[0]).toBe(r.group[1]);
    expect(inRegion(r, 410, 200)).toBe(true); // in the doorway
    expect(inRegion(r, 410, 50)).toBe(false); // beside it
    // A ball flying right at doorway height reaches the far wall of the second window.
    expect(castRay(r.edges, 200, 200, 1, 0)?.x).toBe(820);
    // Above the doorway it hits the near wall.
    expect(castRay(r.edges, 200, 50, 1, 0)?.x).toBe(400);
  });

  it('keeps distant windows apart', () => {
    const r = buildRegion([win('a', 0, 0, 400, 300), win('b', 500, 0, 400, 300)]);
    expect(r.links).toEqual([]);
    expect(r.group[0]).not.toBe(r.group[1]);
    expect(castRay(r.edges, 200, 150, 1, 0)?.x).toBe(400);
  });

  it('looks past title bars when windows are stacked', () => {
    // 300 to 335 is a 30 px title bar plus a 5 px gap.
    const r = buildRegion([win('a', 0, 0, 400, 300), win('b', 0, 335, 400, 300)]);
    expect(r.links).toEqual([[0, 1]]);
    expect(castRay(r.edges, 200, 150, 0, 1)?.y).toBe(635);
  });

  it('has no doorway narrower than a ball', () => {
    expect(buildRegion([win('a', 0, 0, 400, 300), win('b', 410, 270, 400, 300)]).links).toEqual([]);
  });

  it('merges overlapping windows into one outline', () => {
    const r = buildRegion([win('a', 0, 0, 400, 300), win('b', 200, 150, 400, 300)]);
    expect(r.links).toEqual([[0, 1]]);
    expect(castRay(r.edges, 100, 200, 1, 0)?.x).toBe(600);
    const area = r.edges.reduce((s, e) => s + (e.nx ? -e.nx * e.x1 * (e.y2 - e.y1) : 0), 0);
    expect(area).toBe(400 * 300 * 2 - 200 * 150);
  });

  it('copes with no windows at all', () => {
    const r = buildRegion([]);
    expect(r.edges).toEqual([]);
    expect(castRay(r.edges, 0, 0, 1, 0)).toBeNull();
    expect(nearestPoint(r, 5, 5).ap).toBe(-1);
  });

  it('finds the nearest window', () => {
    const r = buildRegion([win('a', 0, 0, 100, 100), win('b', 500, 0, 100, 100)]);
    expect(nearestPoint(r, 450, 50, 10)).toMatchObject({ x: 510, y: 50, ap: 1 });
  });
});

describe('probe', () => {
  const base: WindowLike = { screenX: 100, screenY: 50, outerWidth: 1000, outerHeight: 800, innerWidth: 1000, innerHeight: 715 };

  it('assumes the browser chrome is on top', () => {
    expect(new Probe(base).sample()).toEqual({ view: rect(100, 135, 1000, 715), frame: rect(100, 50, 1000, 800), zoom: 1 });
  });

  it.each([0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3])('recognises %d zoom', (z) => {
    expect(guessZoom({ ...base, innerWidth: Math.floor(1000 / z), innerHeight: Math.floor(715 / z) })).toBe(z);
  });

  it('does not mistake a docked sidebar for zoom', () => {
    expect(guessZoom({ ...base, innerWidth: 640 })).toBe(1);
  });

  it('keeps world size when the page is zoomed', () => {
    const { view } = new Probe({ ...base, innerWidth: 500, innerHeight: 357 }).sample();
    expect(view.w).toBe(1000);
    expect(view.h).toBeCloseTo(714);
  });

  it('corrects itself from one mouse event', () => {
    const w = { ...base, innerHeight: 600 }; // 85 px of toolbar, and a 115 px panel at the bottom
    const p = new Probe(w);
    expect(p.sample().view.y).toBe(250);
    p.calibrate({ screenX: 400, screenY: 335, clientX: 300, clientY: 200 });
    expect(p.sample().view).toMatchObject({ x: 100, y: 135 });
    // Still right after the window moves.
    w.screenX = 700;
    expect(p.sample().view).toMatchObject({ x: 700, y: 135 });
  });

  it('ignores readings that cannot be true', () => {
    const p = new Probe(base);
    p.calibrate({ screenX: 4000, screenY: 9, clientX: 3, clientY: 700 });
    expect(p.sample().view.x).toBe(100);
  });

  it("uses Firefox's exact position", () => {
    expect(new Probe({ ...base, mozInnerScreenX: 100, mozInnerScreenY: 122 }).sample().view.y).toBe(122);
  });
});
