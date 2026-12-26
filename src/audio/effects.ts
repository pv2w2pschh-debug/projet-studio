import type { Effects, Track } from '../types';

/** Chaîne d'effets d'une piste. Fonctionne en temps réel et hors ligne (export). */
export interface Chain {
  input: AudioNode;
  /** niveau après le fader (écoute en direct seulement) */
  meter: AnalyserNode | null;
  update(track: Track, audible: boolean): void;
  dispose(): void;
}

/** Réponse impulsionnelle synthétique : bruit à décroissance exponentielle. */
function impulse(ctx: BaseAudioContext, decay: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * decay));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    let seed = 1234 + c * 999; // déterministe : l'export sonne comme l'écoute
    for (let i = 0; i < length; i++) {
      seed = (seed * 16807) % 2147483647;
      data[i] = ((seed / 2147483647) * 2 - 1) * Math.pow(1 - i / length, 3);
    }
  }
  return buffer;
}

export function createChain(ctx: BaseAudioContext, destination: AudioNode): Chain {
  const input = ctx.createGain();
  const lowCut = ctx.createBiquadFilter();
  lowCut.type = 'highpass';
  lowCut.Q.value = 0.7;
  const low = ctx.createBiquadFilter();
  low.type = 'lowshelf';
  low.frequency.value = 180;
  const mid = ctx.createBiquadFilter();
  mid.type = 'peaking';
  mid.frequency.value = 1500;
  mid.Q.value = 0.9;
  const high = ctx.createBiquadFilter();
  high.type = 'highshelf';
  high.frequency.value = 6000;
  const band = (frequency: number, q: number, type: BiquadFilterType = 'peaking') => {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    return node;
  };
  const lowMid = band(400, 1);
  const highMid = band(3500, 1);
  const air = band(12000, 0.7, 'highshelf');
  const comp = ctx.createDynamicsCompressor();
  const makeup = ctx.createGain();

  const bus = ctx.createGain();
  const delay = ctx.createDelay(2);
  const feedback = ctx.createGain();
  const delayMix = ctx.createGain();
  const convolver = ctx.createConvolver();
  const reverbMix = ctx.createGain();
  const fader = ctx.createGain();
  const pan = ctx.createStereoPanner();

  input.connect(lowCut).connect(low).connect(lowMid).connect(mid).connect(highMid).connect(high).connect(air).connect(comp).connect(makeup).connect(bus);
  bus.connect(fader);
  bus.connect(delay);
  delay.connect(feedback).connect(delay);
  delay.connect(delayMix).connect(fader);
  bus.connect(convolver);
  convolver.connect(reverbMix).connect(fader);
  fader.connect(pan).connect(destination);
  let meter: AnalyserNode | null = null;
  if (typeof AudioContext !== 'undefined' && ctx instanceof AudioContext) {
    meter = ctx.createAnalyser();
    meter.fftSize = 1024;
    pan.connect(meter);
  }

  let decay = 0;
  let first = true;
  const set = (param: AudioParam, value: number) => {
    if (first) param.value = value;
    else param.setTargetAtTime(value, ctx.currentTime, 0.02);
  };

  return {
    input,
    meter,
    update(track, audible) {
      const fx: Effects = track.effects;
      const on = fx.enabled;
      set(lowCut.frequency, on ? fx.eq.lowCut : 10);
      set(low.gain, on ? fx.eq.low : 0);
      set(mid.gain, on ? fx.eq.mid : 0);
      set(high.gain, on ? fx.eq.high : 0);
      set(lowMid.gain, on ? fx.eq.lowMid ?? 0 : 0);
      set(highMid.gain, on ? fx.eq.highMid ?? 0 : 0);
      set(air.gain, on ? fx.eq.air ?? 0 : 0);
      set(makeup.gain, on && fx.comp ? Math.pow(10, fx.comp.gain / 20) : 1);
      const amount = on ? fx.compression : 0;
      set(comp.threshold, -36 * amount);
      set(comp.ratio, 1 + 7 * amount);
      set(comp.knee, 8);
      set(comp.attack, fx.comp?.attack ?? 0.008);
      set(comp.release, fx.comp?.release ?? 0.2);
      set(delay.delayTime, fx.delay.time);
      set(feedback.gain, Math.min(0.85, fx.delay.feedback));
      set(delayMix.gain, on ? fx.delay.mix : 0);
      if (fx.reverb.decay !== decay) {
        decay = fx.reverb.decay;
        convolver.buffer = impulse(ctx, decay);
      }
      set(reverbMix.gain, on ? fx.reverb.mix : 0);
      set(fader.gain, audible ? track.volume : 0);
      set(pan.pan, track.pan);
      first = false;
    },
    dispose() {
      fader.disconnect();
      pan.disconnect();
      input.disconnect();
      feedback.disconnect();
    },
  };
}

/** Durée nécessaire aux échos et à la réverbe pour s'éteindre après le dernier son. */
export function tailSeconds(tracks: Track[]): number {
  return tracks.reduce((max, t) => {
    const { enabled, delay, reverb } = t.effects;
    if (!enabled) return max;
    const fb = Math.min(0.85, delay.feedback);
    const echoes = delay.mix > 0 ? delay.time * (1 + (fb > 0 ? Math.log(0.01) / Math.log(fb) : 0)) : 0;
    const room = reverb.mix > 0 ? reverb.decay : 0;
    return Math.max(max, Math.min(20, echoes + room));
  }, 0.3);
}

/** Retard fixe ajouté par le DynamicsCompressor de chaque chaîne (anticipation de 6 ms). */
export const CHAIN_DELAY = 0.006;

export const isAudible = (track: Track, all: Track[]): boolean =>
  !track.mute && (track.solo || !all.some((t) => t.solo));
