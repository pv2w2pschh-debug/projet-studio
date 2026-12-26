/**
 * Correction de justesse monophonique, en flux, sans dépendance.
 * Détection : YIN sur signal sous-échantillonné, affiné à pleine résolution.
 * Transposition : TD-PSOLA (grains d'une période), qui conserve le timbre.
 * Le même code sert au traitement d'une piste, au direct et à l'export.
 */
import { hzToMidi, nearestNote, type PitchSettings } from './scales';

const RING = 8192;
const MASK = RING - 1;
const HOP = 256;
const UNVOICED = 256;

export interface PitchPoint { time: number; input: number; output: number }

export class PitchCorrector {
  /** retard constant de la sortie, en échantillons */
  readonly latency: number;
  private readonly minT: number;
  private readonly maxT: number;
  private readonly window: number;
  private readonly factor: number;
  private readonly input = new Float32Array(RING);
  private readonly sum = new Float32Array(RING);
  private readonly weight = new Float32Array(RING);
  private readonly low: Float32Array;
  private readonly diff: Float32Array;
  private written = 0;
  private period = UNVOICED;
  protected voiced = false;
  protected ratio = 1;
  private shift = 0; // correction lissée, en demi-tons
  protected target: number | null = null;
  private synth = UNVOICED;
  private mark = UNVOICED;
  /** dernière mesure (pour l'affichage) */
  last: PitchPoint | null = null;

  constructor(private readonly rate: number, protected settings: PitchSettings) {
    this.factor = Math.max(1, Math.round(rate / 11025));
    this.minT = Math.floor(rate / 1000);
    this.maxT = Math.ceil(rate / 75);
    this.window = Math.ceil((2.7 * this.maxT) / this.factor) * this.factor;
    this.latency = Math.ceil((2.7 * this.maxT) / HOP) * HOP;
    this.low = new Float32Array(this.window / this.factor);
    this.diff = new Float32Array(Math.ceil(this.maxT / this.factor) + 2);
  }

  setSettings(settings: PitchSettings): void {
    this.settings = settings;
    this.target = null;
  }

  process(source: Float32Array, out: Float32Array): void {
    for (let i = 0; i < source.length; i++) {
      this.input[this.written & MASK] = source[i];
      this.written++;
      if (this.written % HOP === 0) this.analyse();
      while (this.synth + 1.6 * this.maxT <= this.written) this.grain();
      const t = this.written - 1 - this.latency;
      if (t < 0) { out[i] = 0; continue; }
      const k = t & MASK;
      out[i] = this.weight[k] > 1e-3 ? this.sum[k] / Math.max(this.weight[k], 0.5) : 0;
      this.sum[k] = 0;
      this.weight[k] = 0;
    }
  }

  private analyse(): void {
    const { factor, low, diff } = this;
    const start = this.written - this.window;
    if (start < 0) return;
    let energy = 0;
    for (let i = 0; i < low.length; i++) {
      let v = 0;
      for (let j = 0; j < factor; j++) v += this.input[(start + i * factor + j) & MASK];
      low[i] = v / factor;
      energy += low[i] * low[i];
    }
    this.voiced = false;
    if (Math.sqrt(energy / low.length) > 0.004) {
      const minLag = Math.max(2, Math.floor(this.minT / factor));
      const maxLag = Math.ceil(this.maxT / factor);
      const length = low.length - maxLag;
      // différence cumulée normalisée (YIN)
      let running = 0;
      diff[0] = 1;
      for (let lag = 1; lag <= maxLag; lag++) {
        let d = 0;
        for (let i = 0; i < length; i++) { const e = low[i] - low[i + lag]; d += e * e; }
        running += d;
        diff[lag] = running > 0 ? (d * lag) / running : 1;
      }
      let lag = minLag;
      while (lag < maxLag && diff[lag] > 0.15) lag++;
      while (lag < maxLag && diff[lag + 1] < diff[lag]) lag++;
      if (diff[lag] < 0.25 && lag < maxLag) this.refine(lag * factor, start);
    }
    this.retune();
  }

  /** Affine la période à pleine résolution, avec interpolation parabolique. */
  private refine(rough: number, start: number): void {
    const length = this.window - this.maxT - this.factor * 2;
    const difference = (lag: number) => {
      let d = 0;
      for (let i = 0; i < length; i++) {
        const e = this.input[(start + i) & MASK] - this.input[(start + i + lag) & MASK];
        d += e * e;
      }
      return d;
    };
    let best = rough, value = Infinity;
    for (let lag = Math.max(2, rough - this.factor); lag <= rough + this.factor; lag++) {
      const d = difference(lag);
      if (d < value) { value = d; best = lag; }
    }
    const a = difference(best - 1), c = difference(best + 1);
    const curve = a - 2 * value + c;
    const period = curve > 0 ? best + (0.5 * (a - c)) / curve : best;
    if (period >= this.minT && period <= this.maxT) {
      this.period = period;
      this.voiced = true;
    }
  }

  protected retune(): void {
    const time = (this.written - this.window / 2) / this.rate;
    if (!this.voiced) {
      this.ratio = 1;
      this.shift = 0;
      this.target = null;
      this.period = UNVOICED;
      this.last = null;
      return;
    }
    const { key, scale, amount, speed, on } = this.settings;
    const midi = hzToMidi(this.rate / this.period);
    const nearest = nearestNote(midi, key, scale);
    // hystérésis : évite de sauter d'une note à l'autre à la frontière
    if (this.target === null || Math.abs(midi - nearest) + 0.15 < Math.abs(midi - this.target)) this.target = nearest;
    const wanted = on ? (this.target - midi) * amount : 0;
    const k = speed <= 0 ? 1 : 1 - Math.exp(-HOP / ((speed / 1000) * this.rate));
    this.shift += (wanted - this.shift) * k;
    this.ratio = Math.pow(2, this.shift / 12);
    this.last = { time, input: midi, output: midi + this.shift };
  }

  /** Pose un grain de deux périodes, fenêtré, à la position de synthèse. */
  private grain(): void {
    const T = this.period;
    const s = this.synth;
    if (!this.voiced) {
      this.mark = s;
    } else {
      while (this.mark + T / 2 < s) this.mark = this.align(this.mark, T);
      // garde la marque à portée (changement brusque de période)
      if (Math.abs(this.mark - s) > T) this.mark = s;
    }
    const a = this.mark;
    const first = Math.ceil(s - T);
    for (let n = first; n < s + T; n++) {
      if (n < 0) continue;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * (n - s)) / T);
      const x = a + (n - s);
      const i = Math.floor(x);
      const r = x - i;
      const v = this.input[i & MASK] * (1 - r) + this.input[(i + 1) & MASK] * r;
      this.sum[n & MASK] += v * w;
      this.weight[n & MASK] += w;
    }
    this.synth = s + T / this.ratio;
  }

  /** Marque suivante, recalée par corrélation pour rester en phase. */
  private align(previous: number, T: number): number {
    const reach = Math.floor(T / 8);
    const half = Math.floor(T / 2);
    const p = Math.round(previous);
    let best = 0, score = -Infinity;
    for (let off = -reach; off <= reach; off++) {
      const q = Math.round(previous + T) + off;
      let c = 0, e = 1e-9;
      for (let i = -half; i < half; i += 2) {
        const x = this.input[(q + i) & MASK];
        c += this.input[(p + i) & MASK] * x;
        e += x * x;
      }
      const s = c / Math.sqrt(e) - Math.abs(off) * 1e-6;
      if (s > score) { score = s; best = off; }
    }
    return previous + T + best;
  }
}
