import type { Effect } from './game';
import type { SaveData } from './types';

const sounds: Record<Effect | 'menu', [number, number, OscillatorType, number]> = {
  pulse: [155,0.34,'triangle',0.24],
  fire: [90,0.43,'sawtooth',0.13],
  warning: [890,0.24,'triangle',0.22],
  menu: [720, 0.085, 'sine', 0.12],
  jump: [330, 0.13, 'sine', 0.12],
  land: [95, 0.11, 'triangle', 0.14],
  dash: [490, 0.2, 'triangle', 0.18],
  perfect: [1250, 0.32, 'sine', 0.19],
  slash: [288, 0.11, 'sawtooth', 0.1],
  smash: [98, 0.27, 'sawtooth', 0.18],
  hit: [155, 0.115, 'square', 0.14],
  kill: [231, 0.38, 'triangle', 0.22],
  hurt: [78, 0.33, 'sawtooth', 0.22],
  pickup: [990, 0.23, 'sine', 0.21],
  break: [560, 0.26, 'triangle', 0.22],
  phase: [69, 0.87, 'sawtooth', 0.25],
  threat: [310, 0.18, 'triangle', 0.14],
  finish: [825, 0.82, 'sine', 0.2],
  cast: [760, 0.21, 'triangle', 0.12],
  return: [170, 0.5, 'sine', 0.19],
  wind: [420, 0.6, 'sine', 0.11],
  lava: [54, 0.42, 'sawtooth', 0.1],
  roar: [58, 0.9, 'sawtooth', 0.28],
};
export class AudioDirector {
  private ctx?: AudioContext;
  private master?: GainNode;
  private ambience?: GainNode;
  private fx?: GainNode;
  constructor(private settings: SaveData['settings']) {}
  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
      return;
    }
    if (!window.AudioContext) return;
    try {
      const ctx = new AudioContext();
      const master = ctx.createGain(),
        fx = ctx.createGain(),
        bed = ctx.createGain();
      master.connect(ctx.destination);
      fx.connect(master);
      bed.connect(master);
      this.master = master;
      this.fx = fx;
      this.ambience = bed;
      this.ctx = ctx;
      // A softly modulated wind bed, kept separate from one-shot effects.
      const buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < channel.length; i++) channel[i] = Math.random() * 2 - 1;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 410;
      const drift = ctx.createOscillator(),
        gain = ctx.createGain();
      drift.frequency.value = 0.083;
      gain.gain.value = 160;
      drift.connect(gain).connect(filter.frequency);
      source.connect(filter).connect(bed);
      drift.start();
      source.start();
      this.configure();
    } catch {
      /* Audio can be unavailable while the simulation continues. */
    }
  }
  configure() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.master!.gain.setTargetAtTime(this.settings.muted ? 0 : 0.72, now, 0.012);
    this.fx!.gain.setTargetAtTime(this.settings.sfx, now, 0.015);
    this.ambience!.gain.setTargetAtTime(this.settings.music * 0.35, now, 0.08);
  }
  play(effect: Effect, value?: number) {
    this.sound(effect);
    if (effect === 'slash') {
      const chain = Math.max(1, Math.min(3, Math.round(value ?? 1)));
      const ratios = [1, 1.18, 1.42];
      this.sound('slash', ratios[chain - 1], .018);
      this.sound('slash', ratios[chain - 1] * 1.62, .045);
      if (chain === 3) this.noise(.055, .05, 0.18);
    }
    if (effect === 'smash') {
      this.sound('hit', .56, .01);
      this.sound('land', .72, .035);
      this.noise(.16, .02, .29);
    }
    if (effect === 'perfect') {
      // A descending/ascending pair suggests the short time dilation window.
      this.sound('perfect', .72, .01);
      this.sound('perfect', 1.36, .13);
    }
    if (effect === 'wind') {
      this.sound('wind', .72, .01);
      this.sound('wind', 1.48, .18);
    }
    if (effect === 'lava') {
      this.sound('lava', .72, .02);
      this.noise(.22, .01, .06);
    }
    if (effect === 'roar' || effect === 'phase') {
      this.sound('roar', 1 + (Math.random() - .5) * .08, .015);
      this.sound('roar', .61 + (Math.random() - .5) * .05, .18);
      this.noise(.45, .02, .24);
    }
    if (effect === 'pickup' || effect === 'finish' || effect === 'perfect') this.sound(effect, 1.5, 0.08);
    if (effect === 'warning') this.sound(effect, 0.83, 0.24);
    if (effect === 'hit' || effect === 'smash') this.sound('land', 0.75, 0.02);
  }
  private noise(length: number, delay: number, volume: number) {
    if (!this.ctx || !this.fx || !this.settings.sfx || this.settings.muted) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * length)), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1200, t);
    filter.frequency.exponentialRampToValueAtTime(90, t + length);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(.0001, t + length);
    source.buffer = buffer;
    source.connect(filter).connect(gain).connect(this.fx);
    source.start(t);
    source.stop(t + length + .02);
  }
  sound(effect: Effect | 'menu', ratio = 1, delay = 0) {
    if (!this.ctx || !this.fx || !this.settings.sfx || this.settings.muted) return;
    const [frequency, length, type, volume] = sounds[effect];
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator(),
      gain = this.ctx.createGain();
    const jitter = 1 + (Math.random() - .5) * .035;
    osc.frequency.setValueAtTime(frequency * ratio * jitter, t);
    osc.frequency.exponentialRampToValueAtTime(
      frequency * ratio * (effect === 'jump' || effect === 'threat' ? 1.65 : 0.55),
      t + length,
    );
    osc.type = type;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.007);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(this.fx);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }
  suspend() {
    if (this.ctx) void this.ctx.suspend().catch(() => {});
  }
}
