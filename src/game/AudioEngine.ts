// ─────────────────────────────────────────────────────────────────────────────
//  NOVA VANGUARD — Procedural Audio Engine (Web Audio, 100% synthesized, no assets)
//
//  Master chain:  voice → masterGain → DynamicsCompressor → destination
//  Every SFX builds its own short-lived graph and disconnects it when the
//  longest source ends, so nothing leaks. Every public method is a safe no-op
//  until `unlock()` has produced a running AudioContext.
// ─────────────────────────────────────────────────────────────────────────────

export type PickupCategory = 'permanent' | 'temporary' | 'situational' | 'instant';

type AudioContextCtor = new (options?: AudioContextOptions) => AudioContext;

/** One short-lived SFX graph. `primary` is the longest-running source; its `onended` frees the voice. */
interface Voice {
  /** Context captured at creation — always valid for the voice's lifetime. */
  ctx: AudioContext;
  key: string;
  out: GainNode;
  nodes: AudioNode[];
  primary: AudioScheduledSourceNode | null;
  endAt: number;
}

/** Multipliers so a ship timbre can be reused by the (bigger, lower) skill sound. */
interface TimbreOptions {
  pitch: number;
  dur: number;
  peak: number;
}

interface AmbientState {
  out: GainNode;
  filter: BiquadFilterNode;
  thrust: GainNode;
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
}

const MIN_GAIN = 0.0001;
const VOLUME_RAMP = 0.03;      // s  (≈30 ms master-gain ramp)
const AMBIENT_FADE = 0.5;      // s
const AMBIENT_LEVEL = 0.08;    // final ambient gain (well under SFX)
const NOISE_SECONDS = 2;
const DEFAULT_VOLUME = 0.8;
/** Major-pentatonic ladder for ascending coin pitch. */
const PENTA = [0, 2, 4, 7, 9];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** base frequency raised by `semitones` semitones. */
function semis(base: number, semitones: number): number {
  return base * Math.pow(2, semitones / 12);
}

/** Constant tanh soft-clip curve (drive 12), built once and shared by every WaveShaper. */
let hurtCurveCache: Float32Array<ArrayBuffer> | null = null;
function hurtCurve(): Float32Array<ArrayBuffer> {
  if (hurtCurveCache) return hurtCurveCache;
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * 12);
  }
  hurtCurveCache = curve;
  return curve;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private volumeValue = DEFAULT_VOLUME;
  private mutedValue = false;
  private noiseBuf: AudioBuffer | null = null;
  private ambient: AmbientState | null = null;
  private ambientWanted = false;
  private ambientIntensity = 0.25;
  private readonly voices = new Set<Voice>();
  private readonly voiceCount = new Map<string, number>();

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  /** Create the AudioContext on first user gesture and resume it. Idempotent and never throws. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state !== 'closed') {
        this.resumeIfNeeded();
        return;
      }
      // Somebody closed our context: drop the stale graph and build a fresh one.
      this.teardown();
    }
    if (typeof window === 'undefined') return;
    let ctx: AudioContext;
    try {
      const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
      const Ctor = w.AudioContext ?? w.webkitAudioContext;
      if (!Ctor) return;
      ctx = new Ctor({ latencyHint: 'interactive' });
    } catch {
      return;
    }
    let master: GainNode | null = null;
    let compressor: DynamicsCompressorNode | null = null;
    try {
      compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 20;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.15;
      master = ctx.createGain();
      master.gain.value = this.mutedValue ? 0 : this.volumeValue;
      master.connect(compressor);
      compressor.connect(ctx.destination);
    } catch {
      void ctx.close().catch(() => undefined);
      return;
    }
    this.ctx = ctx;
    this.master = master;
    this.compressor = compressor;
    this.resumeIfNeeded();
  }

  get ready(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  // ── Volume ──────────────────────────────────────────────────────────────────

  setVolume(v: number): void {
    this.volumeValue = clamp01(Number.isFinite(v) ? v : DEFAULT_VOLUME);
    this.applyMasterGain();
  }

  getVolume(): number {
    return this.volumeValue;
  }

  setMuted(m: boolean): void {
    this.mutedValue = m;
    this.applyMasterGain();
  }

  get muted(): boolean {
    return this.mutedValue;
  }

  private applyMasterGain(): void {
    const p = this.master?.gain;
    const ctx = this.ctx;
    if (!p || !ctx) return;
    const target = this.mutedValue ? 0 : this.volumeValue;
    const now = ctx.currentTime;
    try {
      p.cancelScheduledValues(now);
      p.setValueAtTime(p.value, now);
      p.linearRampToValueAtTime(target, now + VOLUME_RAMP);
    } catch {
      p.value = target;
    }
  }

  private resumeIfNeeded(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state === 'running') {
      if (this.ambientWanted && !this.ambient) this.startAmbient();
      return;
    }
    try {
      void ctx
        .resume()
        .then(() => {
          if (this.ambientWanted && !this.ambient) this.startAmbient();
        })
        .catch(() => undefined);
    } catch {
      // Some browsers throw synchronously when resume is denied; nothing to do.
    }
  }

  // ── Voice bookkeeping ──────────────────────────────────────────────────────

  /** Acquire a voice for `key` if at most `cap` are already sounding. */
  private begin(key: string, cap: number, trim = 1): Voice | null {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || ctx.state !== 'running') return null;
    const n = this.voiceCount.get(key) ?? 0;
    if (n >= cap) return null;
    const out = ctx.createGain();
    out.gain.value = trim;
    out.connect(master);
    const voice: Voice = { ctx, key, out, nodes: [out], primary: null, endAt: 0 };
    this.voiceCount.set(key, n + 1);
    this.voices.add(voice);
    return voice;
  }

  private track(v: Voice, src: AudioScheduledSourceNode, endAt: number): void {
    if (endAt > v.endAt) {
      v.primary = src;
      v.endAt = endAt;
    }
  }

  private end(v: Voice): void {
    const p = v.primary;
    if (!p) {
      this.release(v);
      return;
    }
    p.onended = () => this.release(v);
  }

  private release(v: Voice): void {
    for (const n of v.nodes) {
      try {
        n.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    this.voices.delete(v);
    const n = (this.voiceCount.get(v.key) ?? 1) - 1;
    if (n <= 0) this.voiceCount.delete(v.key);
    else this.voiceCount.set(v.key, n);
  }

  // ── Building blocks ─────────────────────────────────────────────────────────

  private noiseBuffer(): AudioBuffer | null {
    if (this.noiseBuf) return this.noiseBuf;
    const ctx = this.ctx;
    if (!ctx) return null;
    const len = Math.floor(ctx.sampleRate * NOISE_SECONDS);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    return buf;
  }

  /** Attack → exponential decay envelope on `g.gain`. */
  private envelope(g: GainNode, t0: number, dur: number, peak: number, attack: number): void {
    const a = Math.min(Math.max(attack, 0.0005), dur * 0.5);
    g.gain.setValueAtTime(MIN_GAIN, t0);
    g.gain.linearRampToValueAtTime(Math.max(peak, MIN_GAIN), t0 + a);
    g.gain.exponentialRampToValueAtTime(MIN_GAIN, t0 + dur);
  }

  /** Oscillator with optional pitch glide (exponential) and a decay envelope. */
  private tone(
    v: Voice, dest: AudioNode, type: OscillatorType, f0: number, f1: number | null,
    t0: number, dur: number, peak: number, attack = 0.004, detune = 0,
  ): OscillatorNode {
    const ctx = v.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(Math.max(1, f0), t0);
    if (f1 !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
    const g = ctx.createGain();
    this.envelope(g, t0, dur, peak, attack);
    osc.connect(g);
    g.connect(dest);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
    v.nodes.push(osc, g);
    this.track(v, osc, t0 + dur + 0.02);
    return osc;
  }

  /** Loopable noise slice with a decay envelope, from a random offset for variety. */
  private noiseBurst(
    v: Voice, dest: AudioNode, t0: number, dur: number, peak: number, attack = 0.003,
  ): AudioBufferSourceNode {
    const ctx = v.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    const g = ctx.createGain();
    this.envelope(g, t0, dur, peak, attack);
    src.connect(g);
    g.connect(dest);
    const offset = Math.max(0, NOISE_SECONDS - dur - 0.1) * Math.random();
    src.start(t0, offset);
    src.stop(t0 + dur + 0.03);
    v.nodes.push(src, g);
    this.track(v, src, t0 + dur + 0.03);
    return src;
  }

  private filter(
    v: Voice, dest: AudioNode, type: BiquadFilterType, freq: number, q = 1,
    f1: number | null = null, t0 = 0, dur = 0,
  ): BiquadFilterNode {
    const ctx = v.ctx;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(Math.max(10, freq), t0);
    if (f1 !== null) f.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t0 + dur);
    f.connect(dest);
    v.nodes.push(f);
    return f;
  }

  private pan(v: Voice, dest: AudioNode, value: number): StereoPannerNode {
    const ctx = v.ctx;
    const p = ctx.createStereoPanner();
    p.pan.value = value;
    p.connect(dest);
    v.nodes.push(p);
    return p;
  }

  /** Soft-clip waveshaper for distorted hits. */
  private shaper(v: Voice, dest: AudioNode): WaveShaperNode {
    const ctx = v.ctx;
    const ws = ctx.createWaveShaper();
    ws.curve = hurtCurve();
    ws.oversample = '2x';
    ws.connect(dest);
    v.nodes.push(ws);
    return ws;
  }

  /** Two-oscillator FM tone: modulator (depth → ~0) bends the carrier, giving a warble that settles. */
  private fmTone(
    v: Voice, dest: AudioNode, carrier: number, modFreq: number, depth: number,
    t0: number, dur: number, peak: number, carrierEnd: number,
  ): void {
    const ctx = v.ctx;
    const car = ctx.createOscillator();
    car.type = 'sine';
    car.frequency.setValueAtTime(carrier, t0);
    car.frequency.exponentialRampToValueAtTime(Math.max(1, carrierEnd), t0 + dur);
    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(modFreq, t0);
    mod.frequency.exponentialRampToValueAtTime(Math.max(1, modFreq * 0.35), t0 + dur);
    const depthGain = ctx.createGain();
    depthGain.gain.setValueAtTime(depth, t0);
    depthGain.gain.exponentialRampToValueAtTime(1, t0 + dur);
    mod.connect(depthGain);
    depthGain.connect(car.frequency);
    const g = ctx.createGain();
    this.envelope(g, t0, dur, peak, 0.004);
    car.connect(g);
    g.connect(dest);
    mod.start(t0);
    car.start(t0);
    mod.stop(t0 + dur + 0.02);
    car.stop(t0 + dur + 0.02);
    v.nodes.push(car, mod, depthGain, g);
    this.track(v, car, t0 + dur + 0.02);
  }

  // ── Weapons ────────────────────────────────────────────────────────────────

  /** ≤0.25 s, low volume. Ten distinct timbres keyed by ship id; unknown ids → generic zap. */
  playShoot(shipId: string): void {
    const v = this.begin('shoot', 6, 0.8);
    if (!v) return;
    const t = this.now();
    this.shipTimbre(v, t, { pitch: 1, dur: 1, peak: 0.24 }, shipId);
    this.end(v);
  }

  playEnemyShoot(): void {
    const v = this.begin('enemyShoot', 4, 0.7);
    if (!v) return;
    const t = this.now();
    const lp = this.filter(v, v.out, 'lowpass', 1500, 1.5, 450, t, 0.14);
    this.tone(v, lp, 'sawtooth', 760, 190, t, 0.14, 0.22, 0.002);
    this.tone(v, v.out, 'square', 380, 150, t, 0.1, 0.08, 0.002);
    this.end(v);
  }

  private now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  private shipTimbre(v: Voice, t: number, o: TimbreOptions, shipId: string): void {
    switch (shipId) {
      case 'vanguard': return this.tmVanguard(v, t, o);
      case 'viper': return this.tmViper(v, t, o);
      case 'titan': return this.tmTitan(v, t, o);
      case 'solaris': return this.tmSolaris(v, t, o);
      case 'frostbite': return this.tmFrostbite(v, t, o);
      case 'nova': return this.tmNova(v, t, o);
      case 'phantom': return this.tmPhantom(v, t, o);
      case 'volt': return this.tmVolt(v, t, o);
      case 'astral': return this.tmAstral(v, t, o);
      case 'omega': return this.tmOmega(v, t, o);
      default: return this.tmGeneric(v, t, o);
    }
  }

  /** Classic twin pulse zap: two quick square drops, 65 ms apart. */
  private tmVanguard(v: Voice, t: number, o: TimbreOptions): void {
    const { pitch: p, dur: d, peak: k } = o;
    const lp = this.filter(v, v.out, 'lowpass', 2600 * p, 0.8);
    for (let i = 0; i < 2; i++) {
      const t0 = t + i * 0.065 * d;
      this.tone(v, lp, 'square', 1250 * p, 320 * p, t0, 0.08 * d, k, 0.003);
      this.tone(v, lp, 'sawtooth', 2500 * p, 600 * p, t0, 0.05 * d, k * 0.35, 0.002);
    }
  }

  /** Needle crack: very short, high — highpassed noise snap plus a thin falling sine. */
  private tmViper(v: Voice, t: number, o: TimbreOptions): void {
    const { pitch: p, dur: d, peak: k } = o;
    const hp = this.filter(v, v.out, 'highpass', 2800 * p, 0.7);
    this.noiseBurst(v, hp, t, 0.045 * d, k * 0.9, 0.002);
    this.tone(v, v.out, 'sine', 2900 * p, 1500 * p, t, 0.07 * d, k * 0.7, 0.002);
    this.tone(v, v.out, 'triangle', 4600 * p, 2400 * p, t, 0.04 * d, k * 0.3, 0.001);
  }

  /** Heavy flak: low thump plus a lowpassed noise burst with a fast downward sweep. */
  private tmTitan(v: Voice, t: number, o: TimbreOptions): void {
    const { pitch: p, dur: d, peak: k } = o;
    this.tone(v, v.out, 'sine', 170 * p, 52 * p, t, 0.13 * d, k * 1.4, 0.004);
    const lp = this.filter(v, v.out, 'lowpass', 1400 * p, 0.9, 260 * p, t, 0.16 * d);
    this.noiseBurst(v, lp, t, 0.17 * d, k * 1.1, 0.003);
    this.tone(v, lp, 'square', 420 * p, 110 * p, t, 0.09 * d, k * 0.4, 0.002);
  }

  /** Beam heat hum burst: detuned saws swelling through a resonant lowpass, with heat noise. */
  private tmSolaris(v: Voice, t: number, o: TimbreOptions): void {
    const { pitch: p, dur: d, peak: k } = o;
    const lp = this.filter(v, v.out, 'lowpass', 900 * p, 5, 1600 * p, t, 0.22 * d);
    this.tone(v, lp, 'sawtooth', 210 * p, 330 * p, t, 0.22 * d, k * 0.9, 0.02);
    this.tone(v, lp, 'sawtooth', 212 * p, 334 * p, t, 0.22 * d, k * 0.6, 0.02, 12);
    this.tone(v, v.out, 'sine', 420 * p, 660 * p, t, 0.2 * d, k * 0.5, 0.02);
    const bp = this.filter(v, v.out, 'bandpass', 1900 * p, 2.5);
    this.noiseBurst(v, bp, t, 0.16 * d, k * 0.35, 0.03);
  }

  /** Icy glassy shard: inharmonic high sine partials that ring out, plus a tiny highpassed "tink". */
  private tmFrostbite(v: Voice, t: number, o: TimbreOptions): void {
    const { pitch: p, dur: d, peak: k } = o;
    const lp = this.filter(v, v.out, 'lowpass', 8000 * p, 0.5);
    this.tone(v, lp, 'sine', 2200 * p, null, t, 0.2 * d, k * 0.8, 0.004);
    this.tone(v, lp, 'sine', 3310 * p, null, t + 0.012 * d, 0.17 * d, k * 0.55, 0.004);
    this.tone(v, lp, 'triangle', 4930 * p, null, t + 0.02 * d, 0.13 * d, k * 0.3, 0.003);
    const hp = this.filter(v, v.out, 'highpass', 5000 * p, 0.7);
    this.noiseBurst(v, hp, t, 0.035 * d, k * 0.5, 0.001);
  }

  /** Disc wobble: two FM tones whose modulator slows and settles — a spinning-disc warble. */
  private tmNova(v: Voice, t: number, o: TimbreOptions): void {
    const { pitch: p, dur: d, peak: k } = o;
    this.fmTone(v, v.out, 760 * p, 38, 420 * p, t, 0.22 * d, k * 0.9, 520 * p);
    this.fmTone(v, v.out, 1140 * p, 53, 300 * p, t, 0.18 * d, k * 0.3, 760 * p);
  }

  /** Soft puff missile whoosh: slow-attack noise sweeping up through a bandpass, plus a low puff. */
  private tmPhantom(v: Voice, t: number, o: TimbreOptions): void {
    const { pitch: p, dur: d, peak: k } = o;
    const bp = this.filter(v, v.out, 'bandpass', 380 * p, 1.4, 1300 * p, t, 0.2 * d);
    this.noiseBurst(v, bp, t, 0.22 * d, k * 1.1, 0.04 * d);
    this.tone(v, v.out, 'sine', 120 * p, 70 * p, t, 0.1 * d, k * 0.5, 0.008);
  }

  /** Electric zap crackle: rapid gated highpassed noise snaps plus a bright falling saw. */
  private tmVolt(v: Voice, t: number, o: TimbreOptions): void {
    const { pitch: p, dur: d, peak: k } = o;
    const hp = this.filter(v, v.out, 'highpass', 2400 * p, 0.6);
    for (let i = 0; i < 4; i++) {
      const t0 = t + i * 0.028 * d + Math.random() * 0.01 * d;
      this.noiseBurst(v, hp, t0, 0.018 * d, k * 0.8, 0.001);
    }
    this.tone(v, v.out, 'square', 3200 * p, 900 * p, t, 0.05 * d, k * 0.35, 0.001);
    this.tone(v, v.out, 'sawtooth', 1800 * p, 600 * p, t + 0.04 * d, 0.07 * d, k * 0.4, 0.001);
  }

  /** Wide resonant sweep: two detuned saws panned hard L/R through a sweeping bandpass. */
  private tmAstral(v: Voice, t: number, o: TimbreOptions): void {
    const { pitch: p, dur: d, peak: k } = o;
    const bp = this.filter(v, v.out, 'bandpass', 220 * p, 6, 1800 * p, t, 0.22 * d);
    const pl = this.pan(v, bp, -0.7);
    const pr = this.pan(v, bp, 0.7);
    this.tone(v, pl, 'sawtooth', 200 * p, 1500 * p, t, 0.22 * d, k * 0.5, 0.01, -14);
    this.tone(v, pr, 'sawtooth', 203 * p, 1520 * p, t, 0.22 * d, k * 0.5, 0.01, 14);
    this.tone(v, v.out, 'sine', 400 * p, 3200 * p, t, 0.2 * d, k * 0.25, 0.01);
  }

  /** Deep railgun: sub drop, highpassed crack, then resonant plasma tail. */
  private tmOmega(v: Voice, t: number, o: TimbreOptions): void {
    const { pitch: p, dur: d, peak: k } = o;
    this.tone(v, v.out, 'sine', 90 * p, 28 * p, t, 0.22 * d, k * 1.3, 0.003);
    const hp = this.filter(v, v.out, 'highpass', 1800 * p, 0.7);
    this.noiseBurst(v, hp, t, 0.03 * d, k * 0.9, 0.001);
    const t1 = t + 0.02 * d;
    const lp = this.filter(v, v.out, 'lowpass', 1100 * p, 8, 220 * p, t1, 0.2 * d);
    this.tone(v, lp, 'sawtooth', 880 * p, 180 * p, t1, 0.2 * d, k * 0.6, 0.004);
    this.noiseBurst(v, lp, t1, 0.18 * d, k * 0.35, 0.01);
  }

  /** Generic zap for unknown ship ids. */
  private tmGeneric(v: Voice, t: number, o: TimbreOptions): void {
    const { pitch: p, dur: d, peak: k } = o;
    const lp = this.filter(v, v.out, 'lowpass', 2200 * p, 0.8);
    this.tone(v, lp, 'square', 950 * p, 240 * p, t, 0.11 * d, k, 0.002);
    this.noiseBurst(v, lp, t, 0.05 * d, k * 0.4, 0.001);
  }

  // ── Impacts ────────────────────────────────────────────────────────────────

  playExplosion(size: 'small' | 'medium' | 'large' | 'boss'): void {
    const boss = size === 'boss';
    const v = this.begin('explosion', 4, boss ? 1.1 : 1);
    if (!v) return;
    const t = this.now();
    const cfg = size === 'small' ? { dur: 0.35, f0: 3000, f1: 220, peak: 0.45, th0: 130, th1: 45, thDur: 0.3, thPeak: 0.5 }
      : size === 'medium' ? { dur: 0.6, f0: 2600, f1: 140, peak: 0.6, th0: 110, th1: 35, thDur: 0.5, thPeak: 0.7 }
        : size === 'large' ? { dur: 0.95, f0: 2200, f1: 90, peak: 0.75, th0: 90, th1: 28, thDur: 0.8, thPeak: 0.9 }
          : { dur: 1.6, f0: 2000, f1: 60, peak: 0.9, th0: 70, th1: 22, thDur: 1.3, thPeak: 1.1 };
    // Initial crack
    const hp = this.filter(v, v.out, 'highpass', 1500, 0.7);
    this.noiseBurst(v, hp, t, boss ? 0.06 : 0.035, cfg.peak * 0.8, 0.001);
    // Noise burst with lowpass sweep
    const lp = this.filter(v, v.out, 'lowpass', cfg.f0, 0.9, cfg.f1, t, cfg.dur);
    this.noiseBurst(v, lp, t, cfg.dur, cfg.peak, 0.004);
    // Low body
    this.tone(v, v.out, 'sine', cfg.th0, cfg.th1, t, cfg.thDur, cfg.thPeak, 0.004);
    if (boss) {
      // Sub rumble: wobbling 34 Hz sine plus a narrow low band of noise
      this.fmTone(v, v.out, 34, 3.2, 6, t, 1.8, 0.6, 30);
      const bp = this.filter(v, v.out, 'bandpass', 150, 1.6);
      this.noiseBurst(v, bp, t + 0.05, 1.4, 0.5, 0.05);
    }
    this.end(v);
  }

  /** Metallic ricochet "tink": inharmonic partials + ringing bandpass noise. */
  playMetalHit(): void {
    const v = this.begin('metalHit', 4);
    if (!v) return;
    const t = this.now();
    const lp = this.filter(v, v.out, 'lowpass', 9000, 0.5);
    const partials = [2350, 3170, 4630, 6280];
    for (let i = 0; i < partials.length; i++) {
      const f = partials[i];
      this.tone(v, lp, 'triangle', f, f * 0.97, t, 0.09 - i * 0.012, 0.22 / (i + 1), 0.001);
    }
    const bp = this.filter(v, v.out, 'bandpass', 5800, 18);
    this.noiseBurst(v, bp, t, 0.04, 0.5, 0.001);
    this.end(v);
  }

  /** Short muffled thud. */
  playRockHit(): void {
    const v = this.begin('rockHit', 4, 0.8);
    if (!v) return;
    const t = this.now();
    const lp = this.filter(v, v.out, 'lowpass', 420, 0.8);
    this.noiseBurst(v, lp, t, 0.07, 0.4, 0.002);
    this.tone(v, v.out, 'sine', 150, 55, t, 0.09, 0.35, 0.003);
    this.end(v);
  }

  // ── Pickups & rewards ──────────────────────────────────────────────────────

  /** Pleasant bell; pitch steps up a pentatonic ladder with comboIndex (two octaves, then holds). */
  playCoin(comboIndex: number): void {
    const v = this.begin('coin', 8, 0.9);
    if (!v) return;
    const t = this.now();
    const raw = Number.isFinite(comboIndex) ? Math.floor(comboIndex) : 0;
    const step = Math.max(0, Math.min(10, raw));
    const f = semis(784, PENTA[step % 5] + 12 * Math.floor(step / 5));
    const lp = this.filter(v, v.out, 'lowpass', 7000, 0.5);
    this.tone(v, lp, 'sine', f, null, t, 0.28, 0.3, 0.002);
    this.tone(v, lp, 'sine', f * 2.01, null, t, 0.2, 0.12, 0.002);
    this.tone(v, lp, 'sine', f * 3.02, null, t, 0.1, 0.06, 0.001);
    this.tone(v, lp, 'triangle', f * 1.001, f, t, 0.06, 0.12, 0.001);
    this.end(v);
  }

  playPickup(category: PickupCategory): void {
    const v = this.begin('pickup', 3, 0.9);
    if (!v) return;
    const t = this.now();
    switch (category) {
      case 'permanent': {
        // Warm major chord rolling upward (G3 bass, G4, D5, G5)
        this.tone(v, v.out, 'sine', 196, null, t, 0.5, 0.25, 0.01);
        const lp = this.filter(v, v.out, 'lowpass', 2400, 0.7);
        const notes = [392, 587.33, 783.99];
        for (let i = 0; i < notes.length; i++) {
          this.tone(v, lp, 'triangle', notes[i], null, t + i * 0.07, 0.42, 0.3, 0.01);
        }
        break;
      }
      case 'temporary': {
        // Bright arpeggio (C5 E5 G5 C6) with a sparkle on top
        const lp = this.filter(v, v.out, 'lowpass', 3500, 0.7);
        const notes = [523.25, 659.25, 783.99, 1046.5];
        for (let i = 0; i < notes.length; i++) {
          this.tone(v, lp, 'square', notes[i], null, t + i * 0.055, 0.14, 0.14, 0.003);
        }
        this.tone(v, v.out, 'sine', 2093, null, t + 0.22, 0.18, 0.08, 0.002);
        break;
      }
      case 'situational': {
        // Mysterious minor shimmer: slow detuned A-minor sines + trembling highs
        const lp = this.filter(v, v.out, 'lowpass', 6000, 0.5);
        const notes = [440, 523.25, 659.25];
        for (const f of notes) {
          this.tone(v, lp, 'sine', f, null, t, 0.55, 0.18, 0.08, -6);
          this.tone(v, lp, 'sine', f, null, t, 0.55, 0.18, 0.08, 6);
        }
        this.tremble(v, lp, 1760, 6, t, 0.5, 0.07);
        this.tremble(v, lp, 2093, 5, t + 0.05, 0.45, 0.05);
        break;
      }
      case 'instant': {
        // Soft heal chime (E5 → A5)
        const lp = this.filter(v, v.out, 'lowpass', 5000, 0.5);
        this.tone(v, lp, 'sine', 659.25, null, t, 0.3, 0.25, 0.02);
        this.tone(v, lp, 'sine', 880, null, t + 0.12, 0.4, 0.25, 0.02);
        this.tone(v, lp, 'triangle', 1318.5, null, t + 0.12, 0.2, 0.06, 0.01);
        break;
      }
    }
    this.end(v);
  }

  /** Sine with a tremolo LFO on its gain. */
  private tremble(v: Voice, dest: AudioNode, freq: number, rate: number, t0: number, dur: number, peak: number): void {
    const ctx = v.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(MIN_GAIN, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + 0.05);
    g.gain.setValueAtTime(peak, t0 + dur - 0.15);
    g.gain.linearRampToValueAtTime(MIN_GAIN, t0 + dur);
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = rate;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = peak * 0.6;
    lfo.connect(lfoGain);
    lfoGain.connect(g.gain);
    osc.connect(g);
    g.connect(dest);
    osc.start(t0);
    lfo.start(t0);
    osc.stop(t0 + dur + 0.02);
    lfo.stop(t0 + dur + 0.02);
    v.nodes.push(osc, g, lfo, lfoGain);
    this.track(v, osc, t0 + dur + 0.02);
  }

  // ── Skills & movement ──────────────────────────────────────────────────────

  /** Active skill: bass drop + whoosh, then the ship's own timbre stretched long and low. */
  playSkill(shipId: string): void {
    const v = this.begin('skill', 2);
    if (!v) return;
    const t = this.now();
    this.tone(v, v.out, 'sine', 140, 32, t, 0.55, 0.5, 0.01);
    this.tone(v, v.out, 'triangle', 70, 40, t, 0.45, 0.25, 0.01);
    const bp = this.filter(v, v.out, 'bandpass', 300, 1.2, 3200, t, 0.4);
    this.noiseBurst(v, bp, t, 0.42, 0.35, 0.05);
    this.shipTimbre(v, t + 0.12, { pitch: 0.6, dur: 2.2, peak: 0.4 }, shipId);
    this.end(v);
  }

  playSkillReady(): void {
    const v = this.begin('skillReady', 2, 0.8);
    if (!v) return;
    const t = this.now();
    this.tone(v, v.out, 'sine', 1320, null, t, 0.05, 0.15, 0.002);
    this.tone(v, v.out, 'sine', 1760, null, t + 0.07, 0.08, 0.15, 0.002);
    this.end(v);
  }

  playDash(): void {
    const v = this.begin('dash', 3, 0.8);
    if (!v) return;
    const t = this.now();
    const bp = this.filter(v, v.out, 'bandpass', 500, 1.2, 2600, t, 0.18);
    this.noiseBurst(v, bp, t, 0.18, 0.5, 0.01);
    this.tone(v, v.out, 'sine', 280, 900, t, 0.12, 0.12, 0.004);
    this.end(v);
  }

  /** Fast air whoosh with a doppler-ish pitch drop and left→right pan sweep. */
  playNearMiss(): void {
    const v = this.begin('nearMiss', 3, 0.8);
    if (!v) return;
    const t = this.now();
    const bp = this.filter(v, v.out, 'bandpass', 2600, 2, 350, t, 0.26);
    const p = this.pan(v, bp, -0.8);
    p.pan.setValueAtTime(-0.8, t);
    p.pan.linearRampToValueAtTime(0.8, t + 0.26);
    this.noiseBurst(v, p, t, 0.26, 0.45, 0.03);
    this.end(v);
  }

  // ── Damage & alerts ────────────────────────────────────────────────────────

  playHurt(): void {
    const v = this.begin('hurt', 3, 0.9);
    if (!v) return;
    const t = this.now();
    const ws = this.shaper(v, v.out);
    this.tone(v, ws, 'sawtooth', 160, 55, t, 0.22, 0.5, 0.002);
    this.tone(v, ws, 'square', 90, 45, t, 0.18, 0.3, 0.002);
    const lp = this.filter(v, v.out, 'lowpass', 900, 0.8, 200, t, 0.12);
    this.noiseBurst(v, lp, t, 0.12, 0.4, 0.001);
    this.end(v);
  }

  playLowHpWarning(): void {
    const v = this.begin('lowHp', 2, 0.8);
    if (!v) return;
    const t = this.now();
    const lp = this.filter(v, v.out, 'lowpass', 3000, 0.7);
    this.tone(v, lp, 'square', 1000, null, t, 0.09, 0.25, 0.002);
    this.tone(v, lp, 'square', 1200, null, t + 0.14, 0.09, 0.25, 0.002);
    this.end(v);
  }

  /** Glassy energy shatter: scattered inharmonic shards + decaying highpassed crackle + ring. */
  playShieldCrack(): void {
    const v = this.begin('shieldCrack', 3, 0.9);
    if (!v) return;
    const t = this.now();
    const lp = this.filter(v, v.out, 'lowpass', 10000, 0.3);
    const shards = [1560, 2310, 3590, 4980, 6200];
    for (let i = 0; i < shards.length; i++) {
      const f = shards[i];
      this.tone(v, lp, 'sine', f, f * 0.96, t + i * 0.025 + Math.random() * 0.02, 0.12 + Math.random() * 0.15, 0.15 - i * 0.015, 0.002);
    }
    const hp = this.filter(v, v.out, 'highpass', 3200, 0.7);
    for (let i = 0; i < 5; i++) {
      this.noiseBurst(v, hp, t + i * 0.05, 0.02, 0.3 - i * 0.05, 0.001);
    }
    const bp = this.filter(v, v.out, 'bandpass', 5200, 14);
    this.noiseBurst(v, bp, t, 0.25, 0.3, 0.002);
    this.end(v);
  }

  playWarning(): void {
    const v = this.begin('warning', 2, 0.8);
    if (!v) return;
    const t = this.now();
    const lp = this.filter(v, v.out, 'lowpass', 2500, 0.7);
    for (let i = 0; i < 2; i++) {
      const t0 = t + i * 0.32;
      this.tone(v, lp, 'square', 660, null, t0, 0.1, 0.25, 0.003);
      this.tone(v, lp, 'square', 495, null, t0 + 0.13, 0.1, 0.25, 0.003);
    }
    this.end(v);
  }

  /** Long alarm siren: sawtooth sweeping up/down four times over ~2.5 s. */
  playBossAlarm(): void {
    const v = this.begin('bossAlarm', 1, 0.9);
    if (!v) return;
    const t = this.now();
    const total = 2.56;
    const t1 = t + total;
    const ctx = v.ctx;
    const lp = this.filter(v, v.out, 'lowpass', 1500, 0.9);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(400, t);
    for (let i = 0; i < 4; i++) {
      osc.frequency.exponentialRampToValueAtTime(720, t + i * 0.64 + 0.32);
      osc.frequency.exponentialRampToValueAtTime(400, t + i * 0.64 + 0.64);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(MIN_GAIN, t);
    g.gain.linearRampToValueAtTime(0.26, t + 0.06);
    g.gain.setValueAtTime(0.26, t1 - 0.3);
    g.gain.linearRampToValueAtTime(MIN_GAIN, t1);
    osc.connect(g);
    g.connect(lp);
    osc.start(t);
    osc.stop(t1 + 0.02);
    v.nodes.push(osc, g);
    this.track(v, osc, t1 + 0.02);
    // Sub-octave square for weight
    this.tone(v, lp, 'square', 200, null, t, total - 0.05, 0.08, 0.06);
    this.end(v);
  }

  playVictory(): void {
    const v = this.begin('victory', 1);
    if (!v) return;
    const t = this.now();
    const lp = this.filter(v, v.out, 'lowpass', 4500, 0.6);
    const ladder = [0, 4, 7, 12, 16, 19];
    for (let i = 0; i < ladder.length; i++) {
      const f = semis(523.25, ladder[i]);
      const t0 = t + i * 0.1;
      this.tone(v, lp, 'triangle', f, null, t0, 0.4, 0.3, 0.005);
      this.tone(v, v.out, 'sine', f, null, t0, 0.4, 0.15, 0.005);
    }
    for (const f of [523.25, 659.25, 783.99, 1046.5]) {
      this.tone(v, lp, 'triangle', f, null, t + 0.6, 0.8, 0.22, 0.02);
    }
    this.end(v);
  }

  /** "REKOR BARU!" — bright synth arpeggio climbing three octaves with a shimmer tail. */
  playRecordChime(): void {
    const v = this.begin('record', 1, 0.9);
    if (!v) return;
    const t = this.now();
    const lp = this.filter(v, v.out, 'lowpass', 6000, 0.5);
    const ladder = [0, 7, 12, 16, 19, 24, 28];
    for (let i = 0; i < ladder.length; i++) {
      const f = semis(523.25, ladder[i]);
      const t0 = t + i * 0.07;
      this.tone(v, lp, 'triangle', f, null, t0, 0.5, 0.22, 0.004);
      this.tone(v, v.out, 'sine', f * 2, null, t0, 0.35, 0.08, 0.004);
    }
    for (const f of [1046.5, 1318.5, 1568, 2093]) this.tone(v, lp, 'sine', f, null, t + 0.5, 1.1, 0.12, 0.05);
    this.end(v);
  }

  /** Tactical Scan lock-on: sonar-style double ping with a short upward sweep. */
  playScanPing(): void {
    const v = this.begin('scan', 1, 0.7);
    if (!v) return;
    const t = this.now();
    this.tone(v, v.out, 'sine', 1180, null, t, 0.22, 0.3, 0.004);
    this.tone(v, v.out, 'sine', 1770, null, t + 0.12, 0.3, 0.18, 0.004);
    this.tone(v, v.out, 'triangle', 590, 1180, t, 0.1, 0.1, 0.002);
    this.end(v);
  }

  /** Wave event start: low rising pulse + three alarm blips (shorter and lighter than the boss siren). */
  playEventSting(): void {
    const v = this.begin('event', 1, 0.8);
    if (!v) return;
    const t = this.now();
    this.tone(v, v.out, 'sawtooth', 140, 560, t, 0.35, 0.22, 0.01);
    const lp = this.filter(v, v.out, 'lowpass', 2500, 0.7);
    for (let i = 0; i < 3; i++) {
      const t0 = t + 0.3 + i * 0.14;
      this.tone(v, lp, 'square', 880, null, t0, 0.08, 0.16, 0.003);
      this.tone(v, lp, 'square', 660, null, t0 + 0.07, 0.08, 0.16, 0.003);
    }
    this.noiseBurst(v, lp, t, 0.3, 0.12, 0.03);
    this.end(v);
  }

  /** Boss ENRAGE / OVERDRIVE: descending dark growl with a distorted roar. */
  playEnrageSting(): void {
    const v = this.begin('enrage', 1, 0.9);
    if (!v) return;
    const t = this.now();
    const sh = this.shaper(v, v.out);
    this.tone(v, sh, 'sawtooth', 220, 55, t, 0.8, 0.4, 0.02);
    this.tone(v, sh, 'square', 110, 40, t, 0.9, 0.25, 0.02);
    const lp = this.filter(v, v.out, 'lowpass', 900, 1.2, 120, t, 0.7);
    this.noiseBurst(v, lp, t, 0.7, 0.3, 0.04);
    this.end(v);
  }

  /** Rising power-up swell with a bright chime on top. */
  playRevive(): void {
    const v = this.begin('revive', 1);
    if (!v) return;
    const t = this.now();
    const ctx = v.ctx;
    const dur = 0.9;
    const lp = this.filter(v, v.out, 'lowpass', 300, 1.5, 4000, t, dur);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(880, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(MIN_GAIN, t);
    g.gain.linearRampToValueAtTime(0.35, t + dur * 0.85);
    g.gain.linearRampToValueAtTime(MIN_GAIN, t + dur);
    osc.connect(g);
    g.connect(lp);
    osc.start(t);
    osc.stop(t + dur + 0.02);
    v.nodes.push(osc, g);
    this.track(v, osc, t + dur + 0.02);
    this.tone(v, v.out, 'sine', 220, 1760, t, dur, 0.15, 0.3);
    // Airy noise swell following the same rise
    const hp = this.filter(v, v.out, 'highpass', 2000, 0.7, 6000, t, dur);
    const air = ctx.createBufferSource();
    air.buffer = this.noiseBuffer();
    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(MIN_GAIN, t);
    airGain.gain.linearRampToValueAtTime(0.1, t + dur * 0.85);
    airGain.gain.linearRampToValueAtTime(MIN_GAIN, t + dur);
    air.connect(airGain);
    airGain.connect(hp);
    air.start(t, 0.3);
    air.stop(t + dur + 0.03);
    v.nodes.push(air, airGain);
    this.track(v, air, t + dur + 0.03);
    for (let i = 0; i < 3; i++) {
      const f = [1046.5, 1318.5, 1568][i];
      this.tone(v, v.out, 'sine', f, null, t + dur * 0.9 + i * 0.05, 0.45 - i * 0.05, 0.25, 0.005);
    }
    this.end(v);
  }

  // ── UI ─────────────────────────────────────────────────────────────────────

  playUiClick(): void {
    const v = this.begin('uiClick', 3, 0.7);
    if (!v) return;
    const t = this.now();
    this.tone(v, v.out, 'sine', 1900, 1400, t, 0.04, 0.2, 0.002);
    const lp = this.filter(v, v.out, 'lowpass', 3000, 0.7);
    this.tone(v, lp, 'square', 700, 400, t, 0.025, 0.08, 0.001);
    this.end(v);
  }

  playUiHover(): void {
    const v = this.begin('uiHover', 3, 0.6);
    if (!v) return;
    const t = this.now();
    this.tone(v, v.out, 'sine', 1500, 1700, t, 0.035, 0.06, 0.002);
    this.end(v);
  }

  // ── Ambient ────────────────────────────────────────────────────────────────

  /** Soft looping engine hum + synth pad. Idempotent; remembered if requested before unlock. */
  startAmbient(): void {
    if (this.ambient) return;
    this.ambientWanted = true;
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || ctx.state !== 'running') return;

    const out = ctx.createGain();
    out.gain.value = MIN_GAIN;
    out.connect(master);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = this.ambientCutoff();
    filter.Q.value = 1.1;
    filter.connect(out);

    const nodes: AudioNode[] = [out, filter];
    const sources: AudioScheduledSourceNode[] = [];

    // Pad: four detuned oscillators (saw/triangle) on a low A chord
    const padGain = ctx.createGain();
    padGain.gain.value = 0.22;
    padGain.connect(filter);
    nodes.push(padGain);
    const padFreqs: Array<[number, OscillatorType]> = [[55, 'sawtooth'], [82.41, 'triangle'], [110, 'sawtooth'], [164.81, 'triangle']];
    padFreqs.forEach(([f, type], i) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = (i - 1.5) * 7;
      o.connect(padGain);
      o.start();
      sources.push(o);
      nodes.push(o);
    });

    // Engine hum: two slightly detuned low oscillators through a dark lowpass
    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'lowpass';
    humFilter.frequency.value = 220;
    humFilter.Q.value = 0.8;
    humFilter.connect(out);
    const humGain = ctx.createGain();
    humGain.gain.value = 0.5;
    humGain.connect(humFilter);
    nodes.push(humFilter, humGain);
    for (const [type, f, det] of [['triangle', 48, 0], ['sawtooth', 48.6, 12]] as Array<[OscillatorType, number, number]>) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = det;
      o.connect(humGain);
      o.start();
      sources.push(o);
      nodes.push(o);
    }

    // Noise bed: looped white noise through a low bandpass
    const bed = ctx.createBufferSource();
    bed.buffer = this.noiseBuffer();
    bed.loop = true;
    const bedFilter = ctx.createBiquadFilter();
    bedFilter.type = 'bandpass';
    bedFilter.frequency.value = 320;
    bedFilter.Q.value = 0.7;
    const bedGain = ctx.createGain();
    bedGain.gain.value = 0.12;
    bed.connect(bedFilter);
    bedFilter.connect(bedGain);
    bedGain.connect(filter);
    bed.start();
    sources.push(bed);
    nodes.push(bed, bedFilter, bedGain);

    // Thrust layer: noise + low saw through a bandpass, gain driven by intensity
    const thrust = ctx.createGain();
    thrust.gain.value = this.ambientIntensity * 0.6;
    thrust.connect(filter);
    nodes.push(thrust);
    const thrustNoise = ctx.createBufferSource();
    thrustNoise.buffer = this.noiseBuffer();
    thrustNoise.loop = true;
    const thrustFilter = ctx.createBiquadFilter();
    thrustFilter.type = 'bandpass';
    thrustFilter.frequency.value = 1100;
    thrustFilter.Q.value = 1.2;
    thrustNoise.connect(thrustFilter);
    thrustFilter.connect(thrust);
    thrustNoise.start(0, 0.7);
    sources.push(thrustNoise);
    nodes.push(thrustNoise, thrustFilter);
    const thrustOsc = ctx.createOscillator();
    thrustOsc.type = 'sawtooth';
    thrustOsc.frequency.value = 120;
    const thrustOscFilter = ctx.createBiquadFilter();
    thrustOscFilter.type = 'lowpass';
    thrustOscFilter.frequency.value = 400;
    thrustOsc.connect(thrustOscFilter);
    thrustOscFilter.connect(thrust);
    thrustOsc.start();
    sources.push(thrustOsc);
    nodes.push(thrustOsc, thrustOscFilter);

    // Slow LFOs on filter cutoff and pad level
    const lfoF = ctx.createOscillator();
    lfoF.type = 'sine';
    lfoF.frequency.value = 0.07;
    const lfoFGain = ctx.createGain();
    lfoFGain.gain.value = 160;
    lfoF.connect(lfoFGain);
    lfoFGain.connect(filter.frequency);
    lfoF.start();
    sources.push(lfoF);
    nodes.push(lfoF, lfoFGain);
    const lfoG = ctx.createOscillator();
    lfoG.type = 'sine';
    lfoG.frequency.value = 0.11;
    const lfoGGain = ctx.createGain();
    lfoGGain.gain.value = 0.06;
    lfoG.connect(lfoGGain);
    lfoGGain.connect(padGain.gain);
    lfoG.start();
    sources.push(lfoG);
    nodes.push(lfoG, lfoGGain);

    // Fade in
    const now = ctx.currentTime;
    out.gain.setValueAtTime(MIN_GAIN, now);
    out.gain.linearRampToValueAtTime(AMBIENT_LEVEL, now + 1.2);

    this.ambient = { out, filter, thrust, sources, nodes };
  }

  stopAmbient(): void {
    this.ambientWanted = false;
    const a = this.ambient;
    const ctx = this.ctx;
    if (!a || !ctx) return;
    this.ambient = null;
    const now = ctx.currentTime;
    const p = a.out.gain;
    p.cancelScheduledValues(now);
    p.setValueAtTime(Math.max(p.value, MIN_GAIN), now);
    p.linearRampToValueAtTime(0, now + AMBIENT_FADE);
    const stopAt = now + AMBIENT_FADE + 0.05;
    for (const s of a.sources) {
      try {
        s.stop(stopAt);
      } catch {
        // Already stopped.
      }
    }
    const primary = a.sources[0];
    if (primary) primary.onended = () => this.disconnectAll(a.nodes);
  }

  /** 0..1: raises the cutoff and the thrust layer. Safe before `startAmbient`. */
  setAmbientIntensity(v: number): void {
    this.ambientIntensity = clamp01(Number.isFinite(v) ? v : 0.25);
    const a = this.ambient;
    const ctx = this.ctx;
    if (!a || !ctx) return;
    const now = ctx.currentTime;
    try {
      a.filter.frequency.setTargetAtTime(this.ambientCutoff(), now, 0.15);
      a.thrust.gain.setTargetAtTime(this.ambientIntensity * 0.6, now, 0.15);
    } catch {
      // Context already closed; nothing to do.
    }
  }

  private ambientCutoff(): number {
    return 420 + this.ambientIntensity * 1800;
  }

  private disconnectAll(nodes: AudioNode[]): void {
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        // Already disconnected.
      }
    }
  }

  // ── Teardown ──────────────────────────────────────────────────────────────

  dispose(): void {
    const ctx = this.ctx;
    this.teardown();
    this.ctx = null;
    if (ctx) {
      try {
        void ctx.close().catch(() => undefined);
      } catch {
        // Close can throw synchronously on a closed context; ignore.
      }
    }
  }

  /** Stops and disconnects everything (voices, ambient, master chain) but leaves the context open. */
  private teardown(): void {
    this.ambientWanted = false;
    const a = this.ambient;
    this.ambient = null;
    if (a) {
      const ctx = this.ctx;
      for (const s of a.sources) {
        s.onended = null;
        try {
          if (ctx) s.stop();
        } catch {
          // Already stopped.
        }
      }
      this.disconnectAll(a.nodes);
    }
    for (const v of [...this.voices]) this.release(v);
    this.voices.clear();
    this.voiceCount.clear();
    const master = this.master;
    const compressor = this.compressor;
    this.master = null;
    this.compressor = null;
    this.noiseBuf = null;
    if (master) {
      try {
        master.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    if (compressor) {
      try {
        compressor.disconnect();
      } catch {
        // Already disconnected.
      }
    }
  }
}

export default AudioEngine;
