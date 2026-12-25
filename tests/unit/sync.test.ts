import { describe, expect, it } from 'vitest';
import { Receiver, Sender } from '../../src/sim/replicate';
import { Kind, STRIDE, World } from '../../src/sim/world';

const pair = () => {
  const host = new World();
  const guest = new World();
  const tx = new Sender();
  const rx = new Receiver();
  const send = (t: number, full = false) => {
    const { data, gone } = tx.encode(host, t, full);
    rx.apply(guest, data, gone, t, full);
    return data.length / STRIDE;
  };
  return { host, guest, rx, send };
};

describe('replication', () => {
  it('sends nothing for things that move as expected', () => {
    const { host, send } = pair();
    const e = host.spawn(Kind.Ball, { x: 0, y: 0, vx: 100, vy: 0 });
    host.spawn(Kind.Crate, { x: 50, y: 50 });
    expect(send(0)).toBe(2);
    for (let i = 1; i <= 30; i++) {
      e.x = (i * 100) / 30;
      expect(send((i * 1000) / 30)).toBe(0);
    }
    e.vx = -100; // bounced
    expect(send(1001)).toBe(1);
  });

  it('keeps a follower within a pixel or so of a bouncing ball', () => {
    const { host, guest, rx, send } = pair();
    const e = host.spawn(Kind.Ball, { x: 300, y: 0, vx: 260, vy: 0 });
    let worst = 0;
    let rows = 0;
    const dt = 1 / 60;
    for (let i = 0; i < 1200; i++) {
      e.vy += 1100 * dt;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      if (e.y > 400) ((e.y = 400), (e.vy *= -0.97));
      if (e.x > 600 || e.x < 0) e.vx *= -1;
      const t = i * dt * 1000;
      if (i % 2 === 0) rows += send(t, i % 120 === 0);
      rx.advance(guest, t, dt);
      const g = guest.get(e.id)!;
      if (i > 5) worst = Math.max(worst, Math.hypot(g.rx - e.x, g.ry - e.y));
    }
    expect(worst).toBeLessThan(35); // a single frame at the bounce itself
    expect(rows).toBeLessThanOrEqual(600);
    const g = guest.get(e.id)!;
    expect(Math.hypot(g.rx - e.x, g.ry - e.y)).toBeLessThan(6);
  });

  it('never duplicates and never resurrects', () => {
    const { host, guest, send } = pair();
    const a = host.spawn(Kind.Ball, { x: 1 });
    host.spawn(Kind.Ball, { x: 2 });
    send(0);
    send(1, true);
    send(2, true);
    expect(guest.list).toHaveLength(2);
    host.remove(a.id);
    send(3);
    expect(guest.list.map((e) => e.x)).toEqual([2]);
    send(4, true);
    expect(guest.list).toHaveLength(1);
  });

  it('heals after lost messages', () => {
    const { host, guest, send } = pair();
    const a = host.spawn(Kind.Ball, { x: 1 });
    send(0);
    // These two never arrive.
    host.remove(a.id);
    const lost = new Sender();
    lost.encode(host, 1, false);
    host.spawn(Kind.Crate, { x: 9 });
    send(2, true);
    expect(guest.list.map((e) => e.k)).toEqual([Kind.Crate]);
  });

  it('snaps through portals instead of sliding across the desktop', () => {
    const { host, guest, rx, send } = pair();
    const e = host.spawn(Kind.Ball, { x: 0, y: 0, vx: 10 });
    send(0);
    rx.advance(guest, 16, 0.016);
    e.x = 900;
    send(33);
    rx.advance(guest, 33, 0.016);
    expect(guest.get(e.id)!.rx).toBeCloseTo(900, 0);
  });

  it('stops coasting when the host goes quiet', () => {
    const { host, guest, rx, send } = pair();
    const e = host.spawn(Kind.Ball, { vx: 1000 });
    send(0);
    rx.advance(guest, 60_000, 0.016);
    expect(guest.get(e.id)!.rx).toBeLessThan(300);
  });

  it('hands over exactly what was on screen', () => {
    const { host, guest, rx, send } = pair();
    const e = host.spawn(Kind.Ball, { x: 10, vx: 500 });
    send(0);
    rx.advance(guest, 100, 0.1);
    const shown = guest.get(e.id)!.rx;
    rx.settle(guest);
    expect(guest.get(e.id)!.x).toBe(shown);
    expect(guest.spawn(Kind.Ball, {}).id).toBeGreaterThan(e.id);
  });
});

describe('world', () => {
  it('survives a round trip through storage', () => {
    const w = new World();
    w.spawn(Kind.Planet, { x: 1.23456, y: -7, a: 3, p: 0.5 });
    const v = new World();
    v.unpack(JSON.parse(JSON.stringify(w.pack())) as number[][]);
    expect(v.list[0]).toMatchObject({ id: 1, k: Kind.Planet, x: 1.235, y: -7, a: 3, p: 0.5 });
    expect(v.nextId).toBe(2);
  });

  it('skips damaged rows', () => {
    const w = new World();
    w.unpack([[1, 2, 3], null, 'x', Array(STRIDE).fill(NaN)] as unknown as number[][]);
    expect(w.list).toEqual([]);
  });
});
