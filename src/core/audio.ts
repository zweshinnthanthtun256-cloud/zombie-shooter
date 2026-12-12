import type { Settings } from './settings';

/**
 * Fully procedural WebAudio sound design — no audio assets required.
 * All effects are synthesized from noise bursts and oscillators.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private musicNodes: AudioScheduledSourceNode[] = [];
  private musicExtra: AudioNode[] = [];
  private musicPlaying = false;
  private readonly settings: Settings;
  private lastGrowlAt = 0;

  constructor(settings: Settings) {
    this.settings = settings;
    this.settings.onChange(() => this.applySettings());
  }

  private ensure(): AudioContext {
    if (this.ctx) return this.ctx;
    const Ctor: typeof AudioContext =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctor();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0.72;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.22;

    const sfx = ctx.createGain();
    sfx.gain.value = 0.95;
    const music = ctx.createGain();
    music.gain.value = 0.35;

    sfx.connect(master);
    music.connect(master);
    master.connect(compressor);
    compressor.connect(ctx.destination);

    this.master = master;
    this.sfxBus = sfx;
    this.musicBus = music;
    this.compressor = compressor;

    // 2 second noise source used by most effects.
    const len = Math.floor(ctx.sampleRate * 2);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;

    this.applySettings();
    return ctx;
  }

  async unlock(): Promise<void> {
    const ctx = this.ensure();
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        /* ignore */
      }
    }
    this.syncMusic();
  }

  private applySettings(): void {
    if (!this.ctx || !this.master || !this.musicBus) return;
    const now = this.ctx.currentTime;
    const target = this.settings.data.sound ? 0.72 : 0;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(target, now, 0.05);
    this.musicBus.gain.setTargetAtTime(
      this.settings.data.music && this.settings.data.sound ? 0.35 : 0,
      now,
      0.12,
    );
    if (this.settings.data.music && this.settings.data.sound) this.syncMusic();
    else this.stopMusic();
  }

  syncMusic(): void {
    if (!this.ctx) return;
    if (!this.settings.data.music || !this.settings.data.sound) {
      this.stopMusic();
      return;
    }
    if (this.musicPlaying) return;
    this.startMusic();
  }

  /** A short, seamless, procedurally composed horror cue; no external music asset is required. */
  private makeHorrorLoop(ctx: AudioContext): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const duration = 16;
    const length = Math.floor(sampleRate * duration);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const samples = buffer.getChannelData(0);
    const notes = [
      { at: 0.55, hz: 174.61, gain: 0.105, decay: 1.15 },
      { at: 3.35, hz: 155.56, gain: 0.095, decay: 1.0 },
      { at: 6.45, hz: 130.81, gain: 0.12, decay: 0.9 },
      { at: 9.5, hz: 146.83, gain: 0.09, decay: 1.05 },
      { at: 12.35, hz: 116.54, gain: 0.12, decay: 0.78 },
    ];
    const heartbeats = [0.25, 0.62, 4.2, 4.57, 8.15, 8.52, 12.1, 12.47];

    for (let i = 0; i < length; i++) {
      const time = i / sampleRate;
      let value = 0;
      for (const note of notes) {
        const age = time - note.at;
        if (age < 0 || age > 2.7) continue;
        const envelope = Math.exp(-age * note.decay) * Math.min(1, age * 24);
        // Soft, slightly detuned harmonics give the motif an eerie, battered piano/string quality.
        value += envelope * note.gain * (
          Math.sin(Math.PI * 2 * note.hz * age) +
          0.31 * Math.sin(Math.PI * 2 * note.hz * 2.006 * age) +
          0.12 * Math.sin(Math.PI * 2 * note.hz * 3.01 * age)
        );
      }
      for (const beat of heartbeats) {
        const age = time - beat;
        if (age < 0 || age > 0.22) continue;
        const envelope = Math.exp(-age * 24);
        value += Math.sin(Math.PI * 2 * (48 * age - 26 * age * age)) * envelope * 0.13;
      }
      const edgeFade = Math.min(1, time * 12, (duration - time) * 12);
      samples[i] = Math.max(-1, Math.min(1, value * edgeFade));
    }
    return buffer;
  }

  private startMusic(): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    this.musicPlaying = true;

    const start = (
      type: OscillatorType,
      freq: number,
      gainValue: number,
      detune = 0,
      filterFreq?: number,
      lfoRate?: number,
    ): void => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      osc.detune.value = detune;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(gainValue, now + 3);

      let node: AudioNode = osc;
      if (filterFreq) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = filterFreq;
        filter.Q.value = 0.6;
        osc.connect(filter);
        node = filter;
        this.musicExtra.push(filter);
      }
      node.connect(gain);
      gain.connect(bus);
      osc.start(now);
      this.musicNodes.push(osc);
      this.musicExtra.push(gain);

      if (lfoRate) {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = lfoRate;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = gainValue * 0.4;
        lfo.connect(lfoGain);
        lfoGain.connect(gain.gain);
        lfo.start(now);
        this.musicNodes.push(lfo);
        this.musicExtra.push(lfoGain);
      }
    };

    start('sine', 43.65, 0.18, 0, undefined, 0.055);
    start('triangle', 65.4, 0.055, 4, 180, 0.037);
    start('sawtooth', 87.3, 0.012, -6, 210);

    // Wind bed.
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 320;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.028;
    wind.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(bus);
    wind.start(now);
    this.musicNodes.push(wind);
    this.musicExtra.push(windFilter, windGain);

    // Slow breathing motion on the wind.
    const windLfo = ctx.createOscillator();
    windLfo.type = 'sine';
    windLfo.frequency.value = 0.06;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 0.016;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(windGain.gain);
    windLfo.start(now);
    this.musicNodes.push(windLfo);
    this.musicExtra.push(windLfoGain);

    // Sparse detuned notes and an irregular heartbeat turn the old drone bed into a recognizable horror cue.
    const horrorLoop = ctx.createBufferSource();
    horrorLoop.buffer = this.makeHorrorLoop(ctx);
    horrorLoop.loop = true;
    const horrorFilter = ctx.createBiquadFilter();
    horrorFilter.type = 'lowpass';
    horrorFilter.frequency.value = 1450;
    horrorFilter.Q.value = 0.8;
    const horrorGain = ctx.createGain();
    horrorGain.gain.value = 0.4;
    horrorLoop.connect(horrorFilter);
    horrorFilter.connect(horrorGain);
    horrorGain.connect(bus);
    horrorLoop.start(now);
    this.musicNodes.push(horrorLoop);
    this.musicExtra.push(horrorFilter, horrorGain);
  }

  private stopMusic(): void {
    if (!this.musicPlaying) return;
    const ctx = this.ctx;
    this.musicPlaying = false;
    for (const node of this.musicNodes) {
      try {
        node.stop();
      } catch {
        /* already stopped */
      }
      try {
        node.disconnect();
      } catch {
        /* ignore */
      }
    }
    for (const node of this.musicExtra) {
      try {
        node.disconnect();
      } catch {
        /* ignore */
      }
    }
    this.musicNodes = [];
    this.musicExtra = [];
    if (ctx) this.musicPlaying = false;
  }

  private now(): number {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  private noiseBurst(
    duration: number,
    filterType: BiquadFilterType,
    freqStart: number,
    freqEnd: number,
    peak: number,
    q = 0.9,
    delay = 0,
  ): void {
    const ctx = this.ctx;
    const bus = this.sfxBus;
    if (!ctx || !bus || !this.noiseBuffer || !this.settings.data.sound) return;
    const t = this.now() + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(30, freqStart), t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peak), t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    src.start(t);
    src.stop(t + duration + 0.03);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
  }

  private tone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    peak: number,
    delay = 0,
    filterFreq?: number,
  ): void {
    const ctx = this.ctx;
    const bus = this.sfxBus;
    if (!ctx || !bus || !this.settings.data.sound) return;
    const t = this.now() + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peak), t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

    let node: AudioNode = osc;
    if (filterFreq) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = filterFreq;
      osc.connect(filter);
      node = filter;
    }
    node.connect(gain);
    gain.connect(bus);
    osc.start(t);
    osc.stop(t + duration + 0.02);
    osc.onended = () => {
      osc.disconnect();
      node.disconnect();
      gain.disconnect();
    };
  }

  shoot(weapon = 'rifle'): void {
    if (weapon === 'shotgun') {
      this.noiseBurst(0.19, 'lowpass', 1500, 180, 0.62, 0.8);
      this.noiseBurst(0.08, 'highpass', 4200, 1200, 0.24, 0.7);
      this.tone('sine', 105, 38, 0.24, 0.42);
      return;
    }
    if (weapon === 'sniper') {
      this.noiseBurst(0.16, 'bandpass', 2600, 260, 0.72, 0.55);
      this.noiseBurst(0.12, 'highpass', 5200, 900, 0.26, 0.6);
      this.tone('sine', 96, 32, 0.28, 0.48);
      return;
    }
    const rapid = weapon === 'smg' || weapon === 'carbine';
    this.noiseBurst(rapid ? 0.075 : 0.11, 'bandpass', rapid ? 2600 : 2100, 420, rapid ? 0.3 : 0.42, 0.7);
    this.noiseBurst(0.045, 'highpass', 3800, 1800, 0.16, 0.5);
    this.tone('sine', weapon === 'pistol' ? 152 : 132, 46, 0.13, 0.34);
  }

  laserShot(): void {
    this.tone('sine', 1250, 420, 0.12, 0.13);
    this.tone('triangle', 620, 180, 0.16, 0.075, 0.015);
    this.noiseBurst(0.055, 'highpass', 4800, 1900, 0.06, 1.2);
  }

  flameShot(): void {
    this.noiseBurst(0.19, 'bandpass', 980, 360, 0.22, 0.65);
    this.tone('sawtooth', 105, 72, 0.22, 0.09, 0, 420);
  }

  reloadStart(): void {
    this.noiseBurst(0.04, 'bandpass', 2600, 1600, 0.2, 2);
    this.tone('square', 280, 180, 0.045, 0.05);
    this.noiseBurst(0.05, 'bandpass', 1200, 900, 0.12, 2, 0.18);
  }

  reloadEnd(): void {
    this.noiseBurst(0.05, 'bandpass', 1900, 2600, 0.2, 3);
    this.tone('square', 420, 300, 0.05, 0.05, 0.03);
    this.noiseBurst(0.04, 'highpass', 3000, 2200, 0.12, 0.8, 0.12);
  }

  empty(): void {
    this.noiseBurst(0.028, 'highpass', 2500, 1800, 0.16, 1);
    this.tone('square', 900, 500, 0.03, 0.04);
  }

  hit(): void {
    this.tone('sine', 1500, 900, 0.045, 0.09);
    this.noiseBurst(0.05, 'bandpass', 800, 400, 0.16, 1.4);
  }

  kill(): void {
    this.tone('sawtooth', 120, 38, 0.3, 0.16, 0, 420);
    this.noiseBurst(0.22, 'lowpass', 900, 240, 0.16, 0.7);
    this.tone('sine', 70, 32, 0.24, 0.2);
  }

  hurt(): void {
    this.tone('sine', 96, 38, 0.26, 0.32);
    this.noiseBurst(0.2, 'lowpass', 700, 180, 0.26, 0.6);
  }

  dodge(): void {
    this.noiseBurst(0.22, 'highpass', 350, 1900, 0.14, 0.7);
    this.tone('sine', 160, 90, 0.14, 0.06);
  }

  pickup(): void {
    this.tone('sine', 660, 660, 0.07, 0.1);
    this.tone('sine', 990, 1080, 0.1, 0.09, 0.07);
  }

  waveHorn(): void {
    this.tone('sawtooth', 88, 58, 0.9, 0.22, 0, 340);
    this.tone('sine', 44, 40, 1.1, 0.24);
    this.tone('sine', 132, 110, 0.8, 0.07, 0, 300);
  }

  waveClear(): void {
    this.tone('sine', 320, 480, 0.16, 0.08);
    this.tone('sine', 480, 640, 0.22, 0.06, 0.14);
  }

  click(): void {
    this.tone('sine', 1200, 900, 0.035, 0.035);
  }

  growl(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = this.now();
    if (now - this.lastGrowlAt < 1.2) return;
    this.lastGrowlAt = now;
    this.tone('sawtooth', 88, 52, 0.65, 0.055, 0, 260);
    this.noiseBurst(0.5, 'bandpass', 300, 180, 0.035, 1.5);
  }

  gameOver(): void {
    this.tone('sawtooth', 110, 40, 1.6, 0.2, 0, 260);
    this.tone('sine', 55, 27, 2, 0.22, 0.1);
    this.noiseBurst(1.2, 'lowpass', 500, 80, 0.1, 0.5, 0.1);
  }

  dispose(): void {
    this.stopMusic();
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }
}
