import type { Message } from './protocol';

export type Handler = (msg: Message) => void;

export interface Transport {
  readonly name: string;
  post(msg: Message): void;
  onmessage: Handler | null;
  close(): void;
}

class ChannelTransport implements Transport {
  readonly name = 'BroadcastChannel';
  onmessage: Handler | null = null;
  private ch: BroadcastChannel;
  constructor(channel: string) {
    this.ch = new BroadcastChannel(channel);
    this.ch.onmessage = (e) => this.onmessage?.(e.data as Message);
    this.ch.onmessageerror = () => console.warn('[knothole] unreadable message dropped');
  }
  post(msg: Message) {
    this.ch.postMessage(msg);
  }
  close() {
    this.ch.close();
  }
}

/** For browsers without BroadcastChannel: `storage` events fire in every *other* same-origin page. */
export class StorageTransport implements Transport {
  readonly name = 'localStorage';
  onmessage: Handler | null = null;
  private n = 0;
  private listen = (e: StorageEvent) => {
    if (e.key !== this.key || !e.newValue) return;
    try {
      this.onmessage?.(JSON.parse(e.newValue, revive).m as Message);
    } catch {
      /* a half-written or foreign value: skip it */
    }
  };
  private key: string;
  constructor(channel: string) {
    this.key = `knothole:bus:${channel}`;
    window.addEventListener('storage', this.listen);
  }
  post(msg: Message) {
    try {
      localStorage.setItem(this.key, JSON.stringify({ n: ++this.n, m: msg }, flatten));
    } catch (err) {
      console.warn('[knothole] storage bus write failed', err);
    }
  }
  close() {
    window.removeEventListener('storage', this.listen);
  }
}

const flatten = (_: string, v: unknown) => (v instanceof Float32Array ? { $f32: Array.from(v) } : v);
const revive = (_: string, v: unknown) =>
  v && typeof v === 'object' && '$f32' in v ? new Float32Array((v as { $f32: number[] }).$f32) : v;

/** Typed pub/sub over whichever transport this browser has. */
export class Bus {
  private handlers = new Map<string, Set<Handler>>();
  readonly transport: Transport;
  /** Tests flip this to simulate a broken link. */
  muted = false;
  sent = 0;
  received = 0;

  constructor(
    readonly self: string,
    channel = 'knothole',
    transport?: Transport,
  ) {
    this.transport =
      transport ?? (typeof BroadcastChannel === 'function' ? new ChannelTransport(channel) : new StorageTransport(channel));
    this.transport.onmessage = (msg) => {
      if (this.muted || !msg || msg.from === this.self) return;
      if (msg.to && msg.to !== this.self) return;
      this.received++;
      this.dispatch(msg);
    };
  }

  send(msg: Message): void {
    if (this.muted) return;
    this.sent++;
    this.transport.post(msg);
  }

  on<K extends Message['type']>(type: K, fn: (msg: Extract<Message, { type: K }>) => void): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(fn as Handler);
    return () => set.delete(fn as Handler);
  }

  private dispatch(msg: Message) {
    this.handlers.get(msg.type)?.forEach((fn) => {
      try {
        fn(msg);
      } catch (err) {
        console.error(`[knothole] handler for "${msg.type}" failed`, err);
      }
    });
  }

  close() {
    this.transport.close();
    this.handlers.clear();
  }
}
