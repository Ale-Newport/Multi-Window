import { clamp } from '../core/math';

/**
 * Every sound is synthesised here; there are no samples.
 * All windows hear about every sound, but only one (the "speaker") plays them, panned by
 * where on the desktop they happened.
 */
export class Audio {
  private ac: AudioContext | null = null;
  private out!: GainNode;
  private wet!: GainNode;
  private pad: { gain: GainNode; stop(): void } | null = null;
  private volume = 0.7;
  private muted = false;
  private active = 0;
  speaker = false;

  get unlocked() {
    return this.ac?.state === 'running';
  }

  /** Browsers only allow sound after a click or key press in this window. */
  async unlock(): Promise<boolean> {
    try {
      if (!this.ac) this.build();
      if (this.ac!.state === 'suspended') await this.ac!.resume();
    } catch (err) {
      console.warn('[knothole] audio unavailable', err);
    }
    return this.unlocked;
  }

  private build() {
    const ac = new AudioContext({ latencyHint: 'interactive' });
    this.ac = ac;
    this.out = ac.createGain();
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    this.out.connect(comp).connect(ac.destination);
    // A small room, made from shaped noise.
    const len = Math.floor(ac.sampleRate * 1.9);
    const ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    const verb = ac.createConvolver();
    verb.buffer = ir;
    this.wet = ac.createGain();
    this.wet.gain.value = 0.28;
    this.wet.connect(verb).connect(this.out);
    this.level();
  }

  set(volume: number, muted: boolean) {
    this.volume = volume;
    this.muted = muted;
    this.level();
  }
  private level() {
    if (this.ac) this.out.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.8, this.ac.currentTime, 0.03);
  }

  private voice(type: OscillatorType, f0: number, f1: number, dur: number, gain: number, pan: number, wet = 0.4, attack = 0.004) {
    const ac = this.ac!;
    const t = ac.currentTime;
    const o = ac.createOscillator();
    const g = ac.createGain();
    const p = ac.createStereoPanner();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur * 0.8);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    p.pan.value = clamp(pan, -1, 1);
    o.connect(g).connect(p);
    p.connect(this.out);
    if (wet > 0) {
      const w = ac.createGain();
      w.gain.value = wet;
      p.connect(w).connect(this.wet);
    }
    o.start(t);
    o.stop(t + dur + 0.05);
    this.active++;
    o.onended = () => {
      this.active--;
      p.disconnect();
    };
  }

  /** f scales pitch, except for "note", where it is the frequency in hertz. */
  play(name: string, f = 1, gain = 1, pan = 0) {
    if (!this.speaker || !this.unlocked || this.muted || this.active > 40) return;
    const g = clamp(gain, 0, 1);
    switch (name) {
      case 'thud':
        return this.voice('sine', 150 * f, 55 * f, 0.13, 0.3 * g, pan, 0.1);
      case 'pop':
        return this.voice('sine', 320 * f, 720 * f, 0.09, 0.2 * g, pan, 0.2);
      case 'pluck':
        this.voice('triangle', 440 * f, 440 * f, 0.5, 0.16 * g, pan, 0.5);
        return this.voice('sine', 880 * f, 880 * f, 0.22, 0.06 * g, pan, 0.4);
      case 'note':
        this.voice('triangle', f, f, 1.5, 0.15 * g, pan, 0.7);
        this.voice('sine', f * 2.004, f * 2.004, 0.7, 0.06 * g, pan, 0.6);
        return this.voice('sine', f * 5.4, f * 5.4, 0.09, 0.03 * g, pan, 0.3);
      case 'drum':
        return this.voice('sine', 120 * f, 44 * f, 0.26, 0.38 * g, pan, 0.15);
      case 'warp':
        this.voice('sawtooth', 190 * f, 760 * f, 0.18, 0.05 * g, pan, 0.6);
        return this.voice('sine', 900 * f, 260 * f, 0.24, 0.12 * g, pan, 0.6);
      case 'knock':
        this.voice('sine', 210, 120, 0.09, 0.5, pan, 0.4);
        return this.voice('square', 640, 300, 0.03, 0.06, pan, 0.3);
      case 'join':
        [1, 1.25, 1.5, 2].forEach((k, i) => setTimeout(() => this.voice('triangle', 330 * k, 330 * k, 0.8, 0.12, pan, 0.7), i * 70));
        return;
      case 'win':
        [1, 1.25, 1.5, 2, 2.5, 3].forEach((k, i) => setTimeout(() => this.voice('triangle', 392 * k, 392 * k, 0.9, 0.14, (i - 2.5) / 3, 0.7), i * 80));
        return;
      case 'lose':
        [1, 0.84, 0.67, 0.5].forEach((k, i) => setTimeout(() => this.voice('triangle', 330 * k, 320 * k, 0.6, 0.15, 0, 0.6), i * 130));
        return;
      case 'tick':
        return this.voice('square', 1200 * f, 1200 * f, 0.025, 0.03 * g, pan, 0);
    }
  }

  /** A quiet chord that belongs to the current world. */
  ambience(freqs: number[]) {
    this.pad?.stop();
    this.pad = null;
    if (!this.ac || !this.speaker || !freqs.length) return;
    const ac = this.ac;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0, ac.currentTime);
    gain.gain.linearRampToValueAtTime(0.035, ac.currentTime + 4);
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 620;
    gain.connect(lp);
    lp.connect(this.out);
    lp.connect(this.wet);
    const lfo = ac.createOscillator();
    const depth = ac.createGain();
    lfo.frequency.value = 0.07;
    depth.gain.value = 260;
    lfo.connect(depth).connect(lp.frequency);
    lfo.start();
    const oscs = freqs.flatMap((f) =>
      [-3, 4].map((cents) => {
        const o = ac.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = cents;
        o.connect(gain);
        o.start();
        return o;
      }),
    );
    this.pad = {
      gain,
      stop: () => {
        gain.gain.cancelScheduledValues(ac.currentTime);
        gain.gain.setTargetAtTime(0, ac.currentTime, 0.4);
        setTimeout(() => {
          [...oscs, lfo].forEach((o) => o.stop());
          lp.disconnect();
        }, 2500);
      },
    };
  }

  dispose() {
    this.pad?.stop();
    void this.ac?.close();
    this.ac = null;
  }
}
