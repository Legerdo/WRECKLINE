// Web Audio 절차 합성 효과음 + 간단한 시퀀서 음악. 외부 음원 없음.
import type { SoundClass } from '../data/materials';

type Wave = OscillatorType;

interface ToneOpts {
  type?: Wave;
  gain?: number;
  slide?: number;
  attack?: number;
  delay?: number;
  filter?: number;
  bus?: GainNode;
}

interface NoiseOpts {
  gain?: number;
  type?: BiquadFilterType;
  freq?: number;
  slide?: number;
  q?: number;
  delay?: number;
  bus?: GainNode;
}

const ZONE_KEYS: Record<string, number[]> = {
  // 마디별 근음 (MIDI)
  yard: [45, 41, 48, 43],
  refinery: [40, 43, 38, 45],
  substation: [38, 38, 41, 36],
  rubber: [43, 46, 41, 38],
  cryo: [47, 43, 45, 40],
  terminus: [36, 39, 34, 37],
};

function midi(n: number): number {
  return 440 * Math.pow(2, (n - 69) / 12);
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private noiseBuf!: AudioBuffer;
  private last = new Map<string, number>();
  private frameVoices = 0;
  private frameT = 0;
  vol = { master: 0.8, sfx: 0.9, music: 0.5 };
  // 음악
  private seqTimer: number | null = null;
  private nextNote = 0;
  private step = 0;
  intensity = 0;
  zone = 'yard';
  private musicOn = false;
  private drive!: WaveShaperNode;
  private collectStep = 0;

  /** 첫 사용자 입력에서 호출 */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.connect(comp);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.music = ctx.createGain();
    this.music.connect(this.master);
    this.drive = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i / 255) * 2 - 1;
      curve[i] = Math.tanh(x * 3);
    }
    this.drive.curve = curve;
    this.drive.connect(this.music);
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.applyVolume();
    if (this.musicOn) this.startMusic();
  }

  applyVolume(): void {
    if (!this.ctx) return;
    this.master.gain.value = this.vol.master;
    this.sfx.gain.value = this.vol.sfx;
    this.music.gain.value = this.vol.music * 0.55;
  }

  private get now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  /** 같은 계열 소리 과밀 방지 */
  private gate(key: string, minGap: number): boolean {
    if (!this.ctx) return false;
    const t = performance.now();
    if (t - this.frameT > 16) {
      this.frameT = t;
      this.frameVoices = 0;
    }
    if (this.frameVoices > 7) return false;
    const l = this.last.get(key) ?? 0;
    if (t - l < minGap) return false;
    this.last.set(key, t);
    this.frameVoices++;
    return true;
  }

  private tone(freq: number, dur: number, o: ToneOpts = {}): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = this.now + (o.delay ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.slide), t0 + dur);
    const g = ctx.createGain();
    const peak = o.gain ?? 0.2;
    const att = o.attack ?? 0.004;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let node: AudioNode = osc;
    if (o.filter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.filter;
      osc.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(o.bus ?? this.sfx);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, o: NoiseOpts = {}): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = this.now + (o.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = o.type ?? 'lowpass';
    f.frequency.setValueAtTime(o.freq ?? 1200, t0);
    if (o.slide) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.slide), t0 + dur);
    f.Q.value = o.q ?? 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(o.gain ?? 0.3, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(o.bus ?? this.sfx);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + dur + 0.02);
  }

  // ------------------------------------------------------------------ 효과음
  lever(): void {
    this.unlock();
    this.tone(1400, 0.03, { type: 'square', gain: 0.08 });
    this.tone(160, 0.12, { type: 'triangle', gain: 0.3, slide: 90, delay: 0.03 });
    this.noise(0.08, { freq: 600, gain: 0.2, delay: 0.03 });
  }

  horn(): void {
    if (!this.gate('horn', 400)) return;
    for (const f of [311, 370, 466]) this.tone(f, 0.55, { type: 'sawtooth', gain: 0.07, attack: 0.03, filter: 1500 });
  }

  chug(speed: number): void {
    if (!this.gate('chug', 60)) return;
    this.noise(0.06, { freq: 300 + speed * 12, gain: 0.08, type: 'bandpass', q: 1.2 });
  }

  impact(power: number): void {
    if (!this.gate('impact', 60)) return;
    const p = Math.min(1.5, power);
    this.tone(95, 0.35 + p * 0.15, { gain: 0.55 + p * 0.2, slide: 32 });
    this.noise(0.22, { freq: 900, slide: 120, gain: 0.45 });
    this.tone(260, 0.2, { type: 'square', gain: 0.07, slide: 120, filter: 900 });
  }

  brake(): void {
    if (!this.gate('brake', 300)) return;
    this.noise(0.45, { type: 'bandpass', freq: 4200, slide: 2600, q: 9, gain: 0.12 });
  }

  breakMat(s: SoundClass, big = false): void {
    if (s === 'none') return;
    if (!this.gate('m_' + s, big ? 30 : 55)) return;
    const k = big ? 1.4 : 1;
    switch (s) {
      case 'brick':
        this.noise(0.12, { type: 'bandpass', freq: 900, q: 1, gain: 0.28 * k });
        this.tone(130, 0.08, { gain: 0.14 * k, slide: 60 });
        break;
      case 'concrete':
        this.noise(0.2, { freq: 520, slide: 180, gain: 0.34 * k });
        this.tone(85, 0.12, { gain: 0.18 * k, slide: 40 });
        break;
      case 'glass':
        for (let i = 0; i < 3; i++) this.tone(2400 + Math.random() * 2600, 0.16, { gain: 0.05, delay: i * 0.025, type: 'sine' });
        this.noise(0.09, { type: 'highpass', freq: 5000, gain: 0.16 });
        break;
      case 'wood':
        this.tone(230, 0.08, { type: 'triangle', gain: 0.2, slide: 140 });
        this.noise(0.06, { type: 'bandpass', freq: 1500, q: 2, gain: 0.2 });
        break;
      case 'steel':
        for (const [f, gn] of [[420, 0.1], [1130, 0.06], [1790, 0.04]] as const) this.tone(f * (0.9 + Math.random() * 0.2), 0.4, { gain: gn * k });
        this.noise(0.05, { type: 'highpass', freq: 3000, gain: 0.12 });
        break;
      case 'crate':
        this.tone(200, 0.07, { type: 'triangle', gain: 0.16, slide: 120 });
        for (let i = 0; i < 3; i++) this.noise(0.03, { type: 'bandpass', freq: 2000, q: 3, gain: 0.12, delay: i * 0.03 });
        break;
      case 'fuel':
        this.explosion(1);
        break;
      case 'pipe':
        this.tone(880, 0.2, { gain: 0.07 });
        this.noise(0.35, { type: 'highpass', freq: 3000, gain: 0.1 });
        break;
      case 'electric':
        this.zap(0.7);
        break;
      case 'rubber':
        this.boing(0.6);
        break;
      case 'ice':
        this.noise(0.1, { type: 'highpass', freq: 3500, gain: 0.2 * k });
        this.tone(3100 + Math.random() * 800, 0.22, { gain: 0.05 });
        this.tone(5000, 0.12, { gain: 0.03, delay: 0.02 });
        break;
      case 'core':
        this.tone(70, 0.6, { gain: 0.35, slide: 30 });
        this.tone(1100, 0.4, { type: 'triangle', gain: 0.06, slide: 300 });
        break;
    }
  }

  explosion(size: number): void {
    if (!this.gate('boom' + Math.min(2, Math.round(size)), size >= 2 ? 90 : 70)) return;
    const s = Math.min(3, size);
    const dur = 0.45 + s * 0.25;
    this.noise(dur, { freq: 2200, slide: 150, gain: 0.45 + s * 0.1 });
    this.tone(70, dur, { gain: 0.45 + s * 0.12, slide: 28 });
    this.noise(0.08, { type: 'highpass', freq: 2500, gain: 0.2 });
  }

  zap(k = 1): void {
    if (!this.gate('zap', 50)) return;
    this.tone(1600 + Math.random() * 600, 0.09, { type: 'sawtooth', gain: 0.07 * k, slide: 300 });
    this.noise(0.07, { type: 'bandpass', freq: 3200, q: 2, gain: 0.14 * k });
  }

  overload(): void {
    if (!this.gate('overload', 90)) return;
    this.tone(55, 0.35, { type: 'square', gain: 0.12, filter: 500 });
    this.tone(2200, 0.25, { type: 'sawtooth', gain: 0.05, slide: 200 });
    this.explosion(1);
  }

  boing(k = 1): void {
    if (!this.gate('boing', 60)) return;
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = this.now;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, t0);
    osc.frequency.exponentialRampToValueAtTime(480, t0 + 0.06);
    osc.frequency.exponentialRampToValueAtTime(140, t0 + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.25 * k, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);
    osc.connect(g);
    g.connect(this.sfx);
    osc.start(t0);
    osc.stop(t0 + 0.3);
  }

  whoosh(): void {
    if (!this.gate('whoosh', 80)) return;
    this.noise(0.35, { type: 'bandpass', freq: 400, slide: 3000, q: 1.5, gain: 0.16 });
  }

  freeze(): void {
    if (!this.gate('freeze', 120)) return;
    this.noise(0.5, { type: 'highpass', freq: 8000, slide: 1800, gain: 0.16 });
    this.tone(2090, 0.5, { gain: 0.05, type: 'triangle' });
    this.tone(2790, 0.5, { gain: 0.04, type: 'triangle', delay: 0.05 });
  }

  ignite(): void {
    if (!this.gate('ignite', 140)) return;
    this.noise(0.4, { type: 'bandpass', freq: 700, slide: 1600, q: 0.8, gain: 0.14 });
  }

  crumble(size: number): void {
    if (!this.gate('crumble', 70)) return;
    const s = Math.min(1.5, size / 40);
    this.noise(0.3 + s * 0.3, { freq: 380, slide: 90, gain: 0.3 + s * 0.3 });
    this.tone(52, 0.35 + s * 0.2, { gain: 0.3 + s * 0.25, slide: 30 });
  }

  collect(): void {
    if (!this.gate('collect', 28)) return;
    const scale = [0, 3, 5, 7, 10, 12, 15, 17];
    const n = scale[this.collectStep % scale.length] + 12 * Math.min(1, Math.floor(this.collectStep / 16));
    this.collectStep++;
    this.tone(midi(76 + n), 0.05, { type: 'square', gain: 0.035 });
  }

  resetCollect(): void {
    this.collectStep = 0;
  }

  rare(): void {
    this.unlock();
    [72, 76, 79, 84, 88].forEach((n, i) => this.tone(midi(n), 0.22, { type: 'triangle', gain: 0.1, delay: i * 0.07 }));
  }

  coreBreak(): void {
    this.unlock();
    this.tone(55, 1.2, { gain: 0.6, slide: 24 });
    this.noise(1.1, { freq: 3000, slide: 100, gain: 0.5 });
    [64, 71, 76, 83].forEach((n, i) => this.tone(midi(n), 0.6, { type: 'triangle', gain: 0.07, delay: 0.15 + i * 0.06 }));
  }

  redline(): void {
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = this.now;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(380, t0);
    osc.frequency.linearRampToValueAtTime(920, t0 + 0.35);
    osc.frequency.linearRampToValueAtTime(420, t0 + 0.7);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 2200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.14, t0 + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.8);
    osc.connect(f);
    f.connect(g);
    g.connect(this.sfx);
    osc.start(t0);
    osc.stop(t0 + 0.85);
    this.tone(48, 0.6, { type: 'square', gain: 0.2, filter: 300 });
  }

  meltdown(): void {
    this.unlock();
    this.noise(3, { freq: 200, slide: 4000, gain: 0.4 });
    this.tone(40, 3, { gain: 0.5, slide: 20 });
    this.explosion(3);
    [60, 64, 67, 72, 76, 79, 84].forEach((n, i) => this.tone(midi(n), 1.2, { type: 'triangle', gain: 0.06, delay: 1 + i * 0.12 }));
  }

  ui(): void {
    this.unlock();
    if (!this.gate('ui', 40)) return;
    this.tone(1320, 0.04, { type: 'square', gain: 0.04 });
  }

  buy(): void {
    this.unlock();
    this.tone(988, 0.07, { type: 'square', gain: 0.05 });
    this.tone(1319, 0.14, { type: 'square', gain: 0.05, delay: 0.07 });
  }

  deny(): void {
    this.unlock();
    this.tone(200, 0.12, { type: 'square', gain: 0.05, slide: 140 });
  }

  fanfare(): void {
    this.unlock();
    [67, 72, 76, 79, 84].forEach((n, i) => this.tone(midi(n), 0.3, { type: 'square', gain: 0.05, delay: i * 0.09, filter: 3000 }));
    this.tone(midi(48), 0.8, { type: 'triangle', gain: 0.15, delay: 0.36 });
  }

  // ------------------------------------------------------------------ 음악
  setMusic(on: boolean): void {
    this.musicOn = on;
    if (on) this.startMusic();
    else this.stopMusic();
  }

  private startMusic(): void {
    if (!this.ctx || this.seqTimer !== null) return;
    this.nextNote = this.now + 0.1;
    this.step = 0;
    this.seqTimer = window.setInterval(() => this.schedule(), 25);
  }

  private stopMusic(): void {
    if (this.seqTimer !== null) window.clearInterval(this.seqTimer);
    this.seqTimer = null;
  }

  private schedule(): void {
    if (!this.ctx) return;
    const bpm = this.intensity >= 2 ? 138 : this.intensity === 1 ? 120 : 96;
    const stepDur = 60 / bpm / 4;
    while (this.nextNote < this.now + 0.12) {
      this.playStep(this.step, this.nextNote, stepDur);
      this.nextNote += stepDur;
      this.step = (this.step + 1) % 64;
    }
  }

  private playStep(step: number, t: number, sd: number): void {
    const ctx = this.ctx!;
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const roots = ZONE_KEYS[this.zone] ?? ZONE_KEYS.yard;
    const root = roots[bar];
    const I = this.intensity;
    const out = I >= 2 ? this.drive : this.music;
    const note = (freq: number, dur: number, type: Wave, gain: number, filter = 0) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      let n: AudioNode = osc;
      if (filter) {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = filter;
        osc.connect(f);
        n = f;
      }
      n.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    };
    const hit = (dur: number, type: BiquadFilterType, freq: number, gain: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f);
      f.connect(g);
      g.connect(out);
      src.start(t, Math.random());
      src.stop(t + dur + 0.02);
    };
    // 베이스
    const bassPat = I === 0 ? [0, 8] : [0, 3, 6, 8, 11, 14];
    if (bassPat.includes(s)) note(midi(root), sd * (I === 0 ? 6 : 2.2), I >= 2 ? 'sawtooth' : 'triangle', I === 0 ? 0.16 : 0.2, I >= 2 ? 900 : 600);
    // 아르페지오
    const chord = [0, 3, 7, 10, 12, 7, 3, 0];
    if (I === 0 ? s % 4 === 2 : s % 2 === 0) {
      const n = root + 24 + chord[(s / 2 + bar) % chord.length | 0] + (I >= 2 ? 12 : 0);
      note(midi(n), sd * 1.4, 'square', I === 0 ? 0.025 : 0.03, 2400);
    }
    // 드럼
    if (I >= 1) {
      if (s % 4 === 0) {
        const osc = ctx.createOscillator();
        osc.frequency.setValueAtTime(150, t);
        osc.frequency.exponentialRampToValueAtTime(40, t + 0.12);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.4, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
        osc.connect(g);
        g.connect(out);
        osc.start(t);
        osc.stop(t + 0.16);
      }
      if (s === 4 || s === 12) hit(0.12, 'bandpass', 1800, 0.25);
    }
    const hatEvery = I >= 2 ? 1 : I === 1 ? 2 : 4;
    if (s % hatEvery === 0) hit(0.03, 'highpass', 7000, I === 0 ? 0.04 : 0.07);
  }
}

export const audio = new AudioEngine();
