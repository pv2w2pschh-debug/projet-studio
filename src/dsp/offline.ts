import { PitchCorrector, type PitchPoint } from './corrector';
import type { PitchSettings } from './scales';

/**
 * Corrige un signal entier sans décalage temporel.
 * Découpé en tranches pour ne pas figer l'interface.
 */
export async function correctSignal(
  input: Float32Array, rate: number, settings: PitchSettings,
  onProgress?: (done: number) => void,
  /** autre traitement fondé sur le même moteur (voix d'harmonie) */
  corrector: PitchCorrector = new PitchCorrector(rate, settings),
): Promise<{ data: Float32Array; points: PitchPoint[] }> {
  const { latency } = corrector;
  const data = new Float32Array(input.length);
  const points: PitchPoint[] = [];
  const block = 512;
  const source = new Float32Array(block);
  const out = new Float32Array(block);
  let slice = Date.now();
  for (let at = 0; at < input.length + latency; at += block) {
    source.fill(0);
    if (at < input.length) source.set(input.subarray(at, at + block));
    corrector.process(source, out);
    for (let i = 0; i < block; i++) {
      const t = at + i - latency;
      if (t >= 0 && t < data.length) data[t] = out[i];
    }
    if (corrector.last && (at / block) % 4 === 0) points.push(corrector.last);
    if (Date.now() - slice > 30) {
      onProgress?.(Math.min(1, at / input.length));
      await new Promise((r) => setTimeout(r, 0));
      slice = Date.now();
    }
  }
  return { data, points };
}
