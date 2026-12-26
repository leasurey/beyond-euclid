import type { AreaId } from './types';

interface AreaVoice {
  root: number;
  fifth: number;
  noise: number;
  cutoff: number;
}

const VOICES: Record<AreaId, AreaVoice> = {
  nexus: { root: 98, fifth: 147, noise: 0.04, cutoff: 520 },
  expanding: { root: 73.4, fifth: 110, noise: 0.07, cutoff: 380 },
  return: { root: 130.8, fifth: 196, noise: 0.05, cutoff: 760 },
  paradox: { root: 110, fifth: 155.6, noise: 0.06, cutoff: 480 },
  beyond: { root: 164.8, fifth: 247, noise: 0.05, cutoff: 900 },
  unbound: { root: 87.3, fifth: 130.8, noise: 0.06, cutoff: 460 },
  unknown: { root: 92.5, fifth: 138.6, noise: 0.05, cutoff: 600 },
};

interface ActiveAmbient {
  gain: GainNode;
  nodes: AudioScheduledSourceNode[];
  lfo: OscillatorNode;
  lfoGain: GainNode;
}

/**
 * Small WebAudio synthesiser: one slow ambient drone per area, footsteps,
 * discovery chimes and transition whooshes. Sound supports spatial scale; it
 * never replaces geometric computation.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambient: ActiveAmbient | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private volume = 0.6;
  private area: AreaId = 'nexus';

  get ready(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Must be called from a user gesture. */
  async start(): Promise<void> {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => undefined);
      return;
    }
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume * 0.5;
      this.master.connect(this.ctx.destination);
      this.noiseBuffer = this.makeNoise(this.ctx);
      if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => undefined);
      this.setArea(this.area);
    } catch {
      this.ctx = null;
    }
  }

  private makeNoise(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.2;
    }
    return buf;
  }

  setArea(area: AreaId): void {
    this.area = area;
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || ctx.state !== 'running') return;
    if (this.ambient) {
      const old = this.ambient;
      const t = ctx.currentTime;
      old.gain.gain.cancelScheduledValues(t);
      old.gain.gain.setTargetAtTime(0, t, 0.25);
      window.setTimeout(() => {
        old.nodes.forEach((n) => {
          try {
            n.stop();
          } catch {
            /* already stopped */
          }
        });
        old.lfo.stop();
        try {
          old.gain.disconnect();
        } catch {
          /* noop */
        }
      }, 1400);
      this.ambient = null;
    }
    const v = VOICES[area];
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = v.cutoff;
    filter.Q.value = 0.6;
    gain.connect(filter);
    filter.connect(master);

    const nodes: AudioScheduledSourceNode[] = [];
    const makeOsc = (freq: number, type: OscillatorType, detune: number, level: number): void => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g);
      g.connect(gain);
      osc.start();
      nodes.push(osc);
    };
    makeOsc(v.root, 'sine', -4, 0.5);
    makeOsc(v.root, 'triangle', 6, 0.22);
    makeOsc(v.fifth, 'sine', 3, 0.16);
    makeOsc(v.root * 2, 'sine', -2, 0.06);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const ng = ctx.createGain();
      ng.gain.value = v.noise * 6;
      const nf = ctx.createBiquadFilter();
      nf.type = 'bandpass';
      nf.frequency.value = v.cutoff * 1.4;
      nf.Q.value = 0.5;
      src.connect(nf);
      nf.connect(ng);
      ng.connect(gain);
      src.start();
      nodes.push(src);
    }

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.09;
    lfo.connect(lfoGain);
    lfoGain.connect(gain.gain);
    lfo.start();

    const t = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.setTargetAtTime(0.5, t, 1.2);
    this.ambient = { gain, nodes, lfo, lfoGain };
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : this.volume * 0.5, this.ctx.currentTime, 0.05);
    }
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master && this.ctx && !this.muted) {
      this.master.gain.setTargetAtTime(v * 0.5, this.ctx.currentTime, 0.05);
    }
  }

  private burst(freq: number, q: number, level: number, dur: number, type: BiquadFilterType = 'bandpass'): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || !this.noiseBuffer || ctx.state !== 'running') return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t, Math.random() * 1.2, dur + 0.05);
  }

  footstep(strength = 1): void {
    const v = VOICES[this.area];
    this.burst(v.cutoff * 0.7, 1.1, 0.22 * strength, 0.14);
  }

  whoosh(): void {
    this.burst(260, 0.7, 0.45, 0.9, 'lowpass');
  }

  chime(): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const base = VOICES[this.area].fifth * 2;
    [1, 1.5].forEach((mul, i) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = base * mul;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + i * 0.06);
      g.gain.exponentialRampToValueAtTime(0.12, t + i * 0.06 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.06 + 1.2);
      o.connect(g);
      g.connect(master);
      o.start(t + i * 0.06);
      o.stop(t + i * 0.06 + 1.3);
    });
  }

  dispose(): void {
    if (this.ambient) {
      this.ambient.nodes.forEach((n) => {
        try {
          n.stop();
        } catch {
          /* noop */
        }
      });
      this.ambient.lfo.stop();
      this.ambient = null;
    }
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.master = null;
  }
}
