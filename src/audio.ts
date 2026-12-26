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
  play(effect: Effect) {
    this.sound(effect);
    if (effect === 'pickup' || effect === 'finish' || effect === 'perfect') this.sound(effect, 1.5, 0.08);
    if (effect === 'warning') this.sound(effect, 0.83, 0.24);
    if (effect === 'hit' || effect === 'smash') this.sound('land', 0.75, 0.02);
  }
  sound(effect: Effect | 'menu', ratio = 1, delay = 0) {
    if (!this.ctx || !this.fx || !this.settings.sfx || this.settings.muted) return;
    const [frequency, length, type, volume] = sounds[effect];
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator(),
      gain = this.ctx.createGain();
    osc.frequency.setValueAtTime(frequency * ratio, t);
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
