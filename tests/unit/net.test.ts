import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Bus, type Transport } from '../../src/net/bus';
import { ElderElection } from '../../src/net/election';
import type { Message, Presence } from '../../src/net/protocol';
import { Registry } from '../../src/net/registry';

/** Every bus on this wire hears every other one, like BroadcastChannel. */
class Wire {
  ends = new Set<Transport>();
  join(): Transport {
    const wire = this;
    const end: Transport = {
      name: 'test',
      onmessage: null,
      post(m: Message) {
        for (const o of wire.ends) if (o !== end) o.onmessage?.(structuredClone(m));
      },
      close: () => void wire.ends.delete(end),
    };
    this.ends.add(end);
    return end;
  }
}

const presence = (id: string, born: number): Presence => ({ id, born, print: 0, visible: true, view: { x: 0, y: 0, w: 1, h: 1 }, frame: { x: 0, y: 0, w: 1, h: 1 }, wall: false, panes: [], focusedAt: 0, audible: false });
const node = (wire: Wire, id: string, born: number) => {
  const bus = new Bus(id, 'test', wire.join());
  const reg = new Registry(bus, presence(id, born));
  return { bus, reg };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('navigator', {}); // no Web Locks: the slow path is the one with logic in it
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('registry', () => {
  it('discovers, agrees on order, and hands out different prints', () => {
    const wire = new Wire();
    const all = ['c', 'a', 'b'].map((id, i) => node(wire, id, i));
    all.forEach((n) => n.reg.start());
    for (const n of all) expect(n.reg.all().map((q) => q.p.id)).toEqual(['c', 'a', 'b']);
    expect(new Set(all.map((n) => n.reg.me.print)).size).toBe(3);
  });

  it('notices a goodbye at once and a crash within seconds', async () => {
    const wire = new Wire();
    const [a, b, c] = ['a', 'b', 'c'].map((id, i) => node(wire, id, i)) as [ReturnType<typeof node>, ReturnType<typeof node>, ReturnType<typeof node>];
    [a, b, c].forEach((n) => n.reg.start());
    b.reg.stop();
    expect(a.reg.peers.has('b')).toBe(false);
    c.bus.muted = true; // the process is gone: no goodbye, no heartbeat
    await vi.advanceTimersByTimeAsync(2500);
    expect(a.reg.peers.has('c')).toBe(true);
    await vi.advanceTimersByTimeAsync(2500);
    expect(a.reg.peers.has('c')).toBe(false);
  });

  it.each([['forwards', 3_600_000], ['back', -3_600_000]])('keeps every window when the system clock is set %s', async (_, step) => {
    const wire = new Wire();
    const [a, b] = [node(wire, 'a', 0), node(wire, 'b', 1)];
    [a, b].forEach((n) => n.reg.start());
    let left = 0;
    a.reg.on((e) => void (left += e === 'leave' ? 1 : 0));
    await vi.advanceTimersByTimeAsync(2000);
    vi.setSystemTime(Date.now() + step);
    await vi.advanceTimersByTimeAsync(6000);
    expect(left).toBe(0);
    // And a real crash is still noticed.
    b.bus.muted = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(a.reg.peers.has('b')).toBe(false);
  });

  it('is patient with throttled background windows', async () => {
    const wire = new Wire();
    const a = node(wire, 'a', 0);
    const b = node(wire, 'b', 1);
    a.reg.start();
    b.reg.start();
    b.reg.me.visible = false;
    b.reg.announce();
    b.bus.muted = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(a.reg.peers.has('b')).toBe(true);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(a.reg.peers.has('b')).toBe(false);
  });

  it('trusts the lock table over silence', async () => {
    vi.stubGlobal('navigator', { locks: { query: async () => ({ held: [{ name: 'knothole:win:b' }] }) } });
    const wire = new Wire();
    const a = node(wire, 'a', 0);
    for (const id of ['b', 'c']) node(wire, id, 1).reg.start();
    a.reg.start();
    for (const e of [...wire.ends].slice(1)) wire.ends.delete(e);
    const peers = [...a.reg.peers.keys()];
    expect(peers).toHaveLength(3);
    vi.setSystemTime(Date.now() + 10_000);
    await a.reg.sweep(performance.timeOrigin + performance.now() + 60_000);
    expect([...a.reg.peers.keys()].sort()).toEqual(['a', 'b']);
  });
});

describe('elder election', () => {
  it('has one host, and a new one when it leaves or hides', async () => {
    const wire = new Wire();
    const all = ['a', 'b', 'c'].map((id, i) => {
      const n = node(wire, id, i);
      return { ...n, el: new ElderElection(n.reg) };
    });
    all.forEach((n) => (n.reg.start(), n.el.setEligible(true)));
    const hosts = () => all.filter((n) => n.el.isHost).map((n) => n.reg.me.id);
    await vi.advanceTimersByTimeAsync(600);
    expect(hosts()).toEqual(['a']);
    all[0]!.reg.me.visible = false;
    all[0]!.reg.announce();
    all[0]!.el.setEligible(false);
    await vi.advanceTimersByTimeAsync(600);
    expect(hosts()).toEqual(['b']);
    all[1]!.el.setEligible(false);
    all[1]!.reg.stop();
    await vi.advanceTimersByTimeAsync(600);
    expect(hosts()).toEqual(['c']);
  });
});

describe('bus', () => {
  it('delivers addressed messages only to their target and survives a bad handler', () => {
    const wire = new Wire();
    const [a, b, c] = ['a', 'b', 'c'].map((id) => new Bus(id, 'test', wire.join())) as [Bus, Bus, Bus];
    const got: string[] = [];
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    b.on('bye', () => {
      throw new Error('boom');
    });
    b.on('bye', () => got.push('b'));
    c.on('bye', () => got.push('c'));
    a.send({ type: 'bye', from: 'a' });
    expect(got).toEqual(['b', 'c']);
    expect(quiet).toHaveBeenCalledOnce();
    c.on('want', () => got.push('want'));
    a.send({ type: 'want', from: 'a', to: 'b' });
    expect(got).toEqual(['b', 'c']);
    quiet.mockRestore();
  });
});
