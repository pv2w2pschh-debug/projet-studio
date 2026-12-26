/** Recettes des voix ajoutées : intervalle, désaccord, retard, placement stéréo et volume. */
import { flatEffects, type Effects, type Track } from '../types';

export interface VoiceSpec { name: string; degrees: number; cents: number; delay: number; pan: number; volume: number }

const voice = (name: string, degrees: number, cents: number, delay: number, pan: number, volume: number): VoiceSpec =>
  ({ name, degrees, cents, delay, pan, volume });

export const DOUBLES = [voice('Doublage G', 0, -9, 0.018, -0.7, 0.6), voice('Doublage D', 0, 11, 0.027, 0.7, 0.6)];

export const HARMONIES = [
  { id: 'up3', label: 'Tierce au-dessus', spec: voice('Harmonie tierce haute', 2, 0, 0.012, -0.4, 0.55) },
  { id: 'down3', label: 'Tierce en dessous', spec: voice('Harmonie tierce basse', -2, 0, 0.016, 0.4, 0.55) },
  { id: 'up5', label: 'Quinte au-dessus', spec: voice('Harmonie quinte', 4, 0, 0.02, 0.25, 0.45) },
];

export const CHOIR = [
  voice('Chœur 1', 0, -14, 0.032, -0.9, 0.35), voice('Chœur 2', 0, 12, 0.041, 0.9, 0.35),
  voice('Chœur 3', 2, -6, 0.022, -0.55, 0.3), voice('Chœur 4', 2, 8, 0.036, 0.55, 0.3),
  voice('Chœur 5', 4, 5, 0.029, -0.25, 0.25), voice('Chœur 6', -2, -5, 0.047, 0.25, 0.3),
];

/** Effets d'une voix ajoutée : ceux de la voix d'origine, sans correction (déjà appliquée au son). */
export const voiceEffects = (source: Track, choir: boolean): Effects => {
  const effects = structuredClone(source.effects);
  delete effects.pitch;
  if (choir) effects.reverb = { mix: Math.max(effects.reverb.mix, 0.28), decay: Math.max(effects.reverb.decay, 2.2) };
  return effects;
};

export const adlibEffects = (): Effects => ({
  ...flatEffects(),
  eq: { lowCut: 180, low: -2, mid: 1, high: 3 },
  compression: 0.5,
  delay: { mix: 0.22, time: 0.3, feedback: 0.35 },
  reverb: { mix: 0.18, decay: 1.8 },
});
