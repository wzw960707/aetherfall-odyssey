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
  smash: [98, 0.27, 'sawtooth', 0.15],
  armorBreak: [610, .19, 'triangle', .15],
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
  lava: [96, .13, 'sine', .12],
  roar: [72, .86, 'sawtooth', .17],
  guard: [420, .12, 'triangle', .11],
  parry: [1180, .3, 'sine', .2],
  plunge: [74, .35, 'sawtooth', .18],
  ultimate: [540, .7, 'sine', .22],
};
export class AudioDirector {
  private ctx?: AudioContext;
  private master?: GainNode;
  private ambience?: GainNode;
  private fx?: GainNode;
  private noiseBuffer?: AudioBuffer;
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
      this.noiseBuffer = buffer;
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
  play(effect: Effect, value = 0) {
    if (!this.ctx || !this.fx || !this.settings.sfx || this.settings.muted) return;
    switch (effect) {
      case 'slash': {
        const stage = Math.max(1, Math.min(3, Math.round(value))) - 1;
        const pitch = [1, 1.18, 1.42][stage];
        this.sound('slash', pitch);
        this.sound('slash', pitch * 1.62, .016, .39);
        this.noise(.09 + .024 * stage, 0, .18, 4100 + stage * 650, 560);
        if (stage === 2) this.sound('land', 1.18, .045);
        break;
      }
      case 'smash': {
        const charge = Math.max(0, Math.min(1, value));
        this.sound('smash', 1 - .24 * charge);
        this.sound('hit', .56, .01);
        this.sound('land', .72, .035);
        this.noise(.16 + .13 * charge, .02, .23 + .08 * charge, 1500, 90);
        break;
      }
      case 'armorBreak':
        this.sound('armorBreak');
        this.sound('armorBreak', 1.71, .026, .84);
        this.noise(.14, .01, .19, 6400, 1000);
        break;
      case 'perfect':
        // The low sweep stretches into the slow window, then releases upwards.
        this.sound('perfect', .86, 0, .2);
        this.noise(.34, .01, .15, 3300, 110);
        this.sound('perfect', .36, .16, 2.45);
        break;
      case 'wind':
        this.noise(.62, 0, .17, 340, 3400);
        this.sound('wind', .72, .01, 2.1);
        this.sound('wind', 1.16, .15, 1.68);
        break;
      case 'lava':
        this.noise(.4, 0, .14, 510, 80);
        this.sound('lava', .72, 0, 1.9);
        this.sound('lava', 1.24, .09, 2.33);
        this.sound('lava', .92, .23, 1.6);
        break;
      case 'roar':
        this.sound('roar', 1, 0, .67);
        this.sound('roar', .61, .09, .83);
        this.noise(.68, .02, .22, 940, 110);
        break;
      default:
        this.sound(effect);
        if (effect === 'pickup' || effect === 'finish') this.sound(effect, 1.5, .08);
        if (effect === 'warning') this.sound(effect, .83, .24);
        if (effect === 'hit') this.sound('land', .75, .02);
    }
  }
  private noise(length: number, delay: number, volume: number, start: number, end: number) {
    if (!this.ctx || !this.fx || !this.noiseBuffer) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(start, t);
    filter.frequency.exponentialRampToValueAtTime(end, t + length);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, t + length);
    source.buffer = this.noiseBuffer;
    source.connect(filter).connect(gain).connect(this.fx);
    source.start(t, Math.random() * (this.noiseBuffer.duration - length - .03));
    source.stop(t + length + .02);
  }
  sound(effect: Effect | 'menu', ratio = 1, delay = 0, sweep = effect === 'jump' || effect === 'threat' ? 1.65 : .55) {
    if (!this.ctx || !this.fx || !this.settings.sfx || this.settings.muted) return;
    const [frequency, length, type, volume] = sounds[effect];
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
    const pitch = frequency * ratio * (1 + (Math.random() - .5) * .035);
    osc.frequency.setValueAtTime(pitch, t);
    osc.frequency.exponentialRampToValueAtTime(pitch * sweep, t + length);
    osc.type = type;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(volume, t + .007);
    gain.gain.exponentialRampToValueAtTime(.0001, t + length);
    osc.connect(gain).connect(this.fx);
    osc.start(t);
    osc.stop(t + length + .02);
  }
  suspend() {
    if (this.ctx) void this.ctx.suspend().catch(() => {});
  }
}
