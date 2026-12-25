/** Analyse locale : tempo et profil sonore, calculés sur les échantillons. */
export interface Analysis {
  bpm: number | null;
  /** 0..1 : netteté de la pulsation détectée */
  confidence: number;
  rmsDb: number;
  peakDb: number;
  /** part d'énergie : graves (<200 Hz), médiums, aigus (>4 kHz) */
  low: number;
  mid: number;
  high: number;
}

const toDb = (v: number) => (v > 0 ? 20 * Math.log10(v) : -120);

export function detectTempo(samples: Float32Array, rate: number): { bpm: number | null; confidence: number } {
  const hop = 512;
  const frames = Math.floor(samples.length / hop);
  const fps = rate / hop;
  if (frames < fps * 6) return { bpm: null, confidence: 0 };
  // Enveloppe d'attaques : hausses d'énergie d'une trame à l'autre.
  const onset = new Float32Array(frames);
  let previous = 0;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) sum += samples[i] * samples[i];
    const energy = Math.log1p(100 * Math.sqrt(sum / hop));
    onset[f] = Math.max(0, energy - previous);
    previous = energy;
  }
  const mean = onset.reduce((a, b) => a + b, 0) / frames;
  for (let f = 0; f < frames; f++) onset[f] -= mean;
  const corr = (lag: number) => {
    let sum = 0;
    for (let f = 0; f + lag < frames; f++) sum += onset[f] * onset[f + lag];
    return sum / (frames - lag);
  };
  const zero = corr(0);
  if (zero <= 1e-9) return { bpm: null, confidence: 0 };
  let best = 0, bestScore = -Infinity, bestRaw = 0;
  for (let bpm = 60; bpm <= 200; bpm += 0.5) {
    const lag = (60 * fps) / bpm;
    let raw = 0;
    for (let k = 1; k <= 4; k++) {
      const x = lag * k, i = Math.floor(x), r = x - i;
      raw += corr(i) * (1 - r) + corr(i + 1) * r;
    }
    raw /= 4;
    // légère préférence pour les tempos courants (évite les erreurs d'octave)
    const weight = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 115) / 0.9, 2));
    if (raw * weight > bestScore) { bestScore = raw * weight; best = bpm; bestRaw = raw; }
  }
  const confidence = Math.max(0, Math.min(1, bestRaw / zero));
  return confidence < 0.05 ? { bpm: null, confidence } : { bpm: Math.round(best), confidence };
}

export function analyse(channel: Float32Array, rate: number): Analysis {
  const samples = channel.subarray(0, Math.min(channel.length, rate * 120));
  const a200 = 1 - Math.exp((-2 * Math.PI * 200) / rate);
  const a4k = 1 - Math.exp((-2 * Math.PI * 4000) / rate);
  let l = 0, m = 0, sum = 0, peak = 0, eLow = 0, eMid = 0, eHigh = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    l += a200 * (x - l);
    m += a4k * (x - m);
    eLow += l * l;
    eMid += (m - l) * (m - l);
    eHigh += (x - m) * (x - m);
    sum += x * x;
    peak = Math.max(peak, Math.abs(x));
  }
  const total = eLow + eMid + eHigh || 1;
  return {
    ...detectTempo(samples, rate),
    rmsDb: toDb(Math.sqrt(sum / (samples.length || 1))),
    peakDb: toDb(peak),
    low: eLow / total,
    mid: eMid / total,
    high: eHigh / total,
  };
}
