import type { Effects } from '../types';

export interface Preset { id: string; name: string; hint: string; effects: Effects }

const make = (lowCut: number, low: number, mid: number, high: number, compression: number,
  dMix: number, dTime: number, dFb: number, rMix: number, decay: number): Effects => ({
  enabled: true,
  eq: { lowCut, low, mid, high },
  compression,
  delay: { mix: dMix, time: dTime, feedback: dFb },
  reverb: { mix: rMix, decay },
});

export const PRESETS: Preset[] = [
  { id: 'brut', name: 'Naturel', hint: 'Aucun effet', effects: make(20, 0, 0, 0, 0, 0, 0.3, 0.3, 0, 1.8) },
  { id: 'clair', name: 'Voix claire', hint: 'Nette et présente', effects: make(90, -2, 1.5, 4, 0.45, 0, 0.3, 0.3, 0.12, 1.4) },
  { id: 'chaud', name: 'Voix chaude', hint: 'Ronde, pour le R&B', effects: make(70, 3, -1, 1, 0.4, 0.08, 0.35, 0.25, 0.2, 2) },
  { id: 'rap', name: 'Rap', hint: 'Sèche et devant', effects: make(100, 0, 2.5, 3, 0.7, 0.05, 0.22, 0.15, 0.06, 0.8) },
  { id: 'aerien', name: 'Chant aérien', hint: 'Large réverbe et écho', effects: make(110, -2, 0, 3.5, 0.4, 0.22, 0.42, 0.4, 0.4, 3.2) },
  { id: 'radio', name: 'Effet radio', hint: 'Son téléphone', effects: make(600, -12, 9, -12, 0.6, 0, 0.3, 0.3, 0, 1.8) },
];
