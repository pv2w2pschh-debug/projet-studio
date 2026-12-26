/**
 * Voix supplémentaires tirées d'une voix enregistrée : la note chantée est déplacée de quelques
 * degrés dans la gamme (ou seulement désaccordée de quelques cents pour un doublage).
 */
import { PitchCorrector } from './corrector';
import { correctSignal } from './offline';
import { SCALES, type ScaleId } from './scales';

/** Note située `degrees` degrés plus haut (ou plus bas) dans la gamme. */
export function scaleStep(note: number, degrees: number, key: number, scale: ScaleId): number {
  const steps: readonly number[] = SCALES[scale].steps;
  const offset = note - key;
  let index = steps.indexOf(((offset % 12) + 12) % 12);
  if (index < 0) index = 0;
  const target = index + degrees;
  const octave = Math.floor(target / steps.length);
  return note - steps[index] + steps[target - octave * steps.length] + 12 * octave;
}

export interface Shift { key: number; scale: ScaleId; degrees: number; cents: number }

class Shifter extends PitchCorrector {
  private interval: number | null = null;
  constructor(rate: number, private readonly spec: Shift) {
    super(rate, { on: false, key: spec.key, scale: spec.scale, amount: 1, speed: 0 });
  }

  protected retune(): void {
    super.retune(); // détection et note la plus proche, sans correction
    if (!this.voiced || this.target === null) { this.interval = null; return; }
    const { degrees, cents, key, scale } = this.spec;
    const wanted = (degrees ? scaleStep(this.target, degrees, key, scale) - this.target : 0) + cents / 100;
    this.interval = this.interval === null ? wanted : this.interval + (wanted - this.interval) * 0.4;
    this.ratio = Math.pow(2, this.interval / 12);
  }
}

export async function shiftVoice(input: Float32Array, rate: number, spec: Shift, onProgress?: (done: number) => void): Promise<Float32Array> {
  const settings = { on: false, key: spec.key, scale: spec.scale, amount: 1, speed: 0 };
  const { data } = await correctSignal(input, rate, settings, onProgress, new Shifter(rate, spec));
  // fondus de 8 ms aux deux bouts
  const fade = Math.min(Math.round(rate * 0.008), data.length >> 1);
  for (let i = 0; i < fade; i++) { data[i] *= i / fade; data[data.length - 1 - i] *= i / fade; }
  return data;
}
