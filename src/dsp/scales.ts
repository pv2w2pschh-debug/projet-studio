export const NOTE_NAMES = ['Do', 'Do♯', 'Ré', 'Ré♯', 'Mi', 'Fa', 'Fa♯', 'Sol', 'Sol♯', 'La', 'La♯', 'Si'];

export const SCALES = {
  chromatic: { label: 'Toutes les notes', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  major: { label: 'Majeur', steps: [0, 2, 4, 5, 7, 9, 11] },
  minor: { label: 'Mineur naturel', steps: [0, 2, 3, 5, 7, 8, 10] },
  harmonic: { label: 'Mineur harmonique', steps: [0, 2, 3, 5, 7, 8, 11] },
  pentaMajor: { label: 'Pentatonique majeure', steps: [0, 2, 4, 7, 9] },
  pentaMinor: { label: 'Pentatonique mineure', steps: [0, 3, 5, 7, 10] },
} as const;

export type ScaleId = keyof typeof SCALES;

export interface PitchSettings {
  on: boolean;
  /** tonique : 0 = Do … 11 = Si */
  key: number;
  scale: ScaleId;
  /** 0..1 : part de l'écart qui est corrigée */
  amount: number;
  /** temps d'accroche en ms : 0 = effet Auto-Tune, grand = naturel */
  speed: number;
}

export const defaultPitch = (): PitchSettings => ({ on: false, key: 0, scale: 'chromatic', amount: 0.8, speed: 100 });

export const hzToMidi = (hz: number): number => 69 + 12 * Math.log2(hz / 440);

export const noteName = (midi: number): string => {
  const n = Math.round(midi);
  return `${NOTE_NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
};

/** Note de la gamme la plus proche (numéro MIDI entier). */
export function nearestNote(midi: number, key: number, scale: ScaleId): number {
  const steps: readonly number[] = SCALES[scale].steps;
  let best = Math.round(midi);
  let distance = Infinity;
  for (let n = Math.floor(midi) - 6; n <= Math.floor(midi) + 7; n++) {
    if (!steps.includes((((n - key) % 12) + 12) % 12)) continue;
    const d = Math.abs(n - midi);
    if (d < distance) { distance = d; best = n; }
  }
  return best;
}
