/**
 * Limiteur à anticipation, stéréo lié : la sortie ne dépasse jamais le plafond.
 * Le même code sert à l'écoute (AudioWorklet) et à l'export.
 */
export interface LimiterSettings {
  on: boolean;
  /** plafond en dB (≤ 0) */
  ceiling: number;
  /** gain appliqué avant le limiteur, en dB */
  boost: number;
}

export const defaultLimiter = (): LimiterSettings => ({ on: false, ceiling: -1, boost: 0 });

const LOOKAHEAD = 0.003;
const RELEASE = 0.08;

export class Limiter {
  /** retard de la sortie, en échantillons */
  readonly latency: number;
  private readonly size: number;
  private readonly delay: Float32Array[];
  private readonly wanted: Float32Array;
  private readonly lows: Float32Array;
  private readonly release: number;
  private at = 0;
  private sum: number;
  private gain = 1;

  constructor(rate: number, private settings: LimiterSettings) {
    this.size = Math.max(2, Math.round(rate * LOOKAHEAD));
    this.latency = this.size - 1;
    this.delay = [new Float32Array(this.size), new Float32Array(this.size)];
    this.wanted = new Float32Array(this.size).fill(1);
    this.lows = new Float32Array(this.size).fill(1);
    this.sum = this.size;
    this.release = 1 - Math.exp(-1 / (RELEASE * rate));
  }

  setSettings(settings: LimiterSettings): void {
    this.settings = settings;
  }

  /** `input` et `output` : deux canaux (un canal absent vaut le premier). */
  process(input: Float32Array[], output: Float32Array[], length = output[0].length): void {
    const boost = Math.pow(10, this.settings.boost / 20);
    const ceiling = Math.pow(10, this.settings.ceiling / 20);
    for (let i = 0; i < length; i++) {
      const left = (input[0]?.[i] ?? 0) * boost;
      const right = (input[1]?.[i] ?? input[0]?.[i] ?? 0) * boost;
      const slot = this.at % this.size;
      this.delay[0][slot] = left;
      this.delay[1][slot] = right;
      const peak = Math.max(Math.abs(left), Math.abs(right));
      this.wanted[slot] = peak > ceiling ? ceiling / peak : 1;
      let low = 1;
      for (let k = 0; k < this.size; k++) if (this.wanted[k] < low) low = this.wanted[k];
      this.sum += low - this.lows[slot];
      this.lows[slot] = low;
      const target = Math.min(1, this.sum / this.size);
      this.gain = Math.min(target, this.gain + (1 - this.gain) * this.release);
      const out = (this.at + 1) % this.size; // l'échantillon le plus ancien
      for (let c = 0; c < output.length; c++) {
        const v = this.delay[c][out] * this.gain;
        output[c][i] = v > ceiling ? ceiling : v < -ceiling ? -ceiling : v;
      }
      this.at++;
    }
  }
}
