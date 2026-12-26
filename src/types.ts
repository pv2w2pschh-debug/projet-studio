import type { LimiterSettings } from './dsp/limiter';
import type { PitchSettings } from './dsp/scales';

export interface Effects {
  enabled: boolean;
  /** lowMid, highMid et air : bandes ajoutées en 0.5 (0 dB si absentes) */
  eq: { lowCut: number; low: number; mid: number; high: number; lowMid?: number; highMid?: number; air?: number };
  /** réglages fins du compresseur (0.5) : secondes, secondes, dB */
  comp?: { attack: number; release: number; gain: number };
  /** correction de justesse ; absente des projets créés avant la version 0.2 */
  pitch?: PitchSettings;
  compression: number; // 0..1
  delay: { mix: number; time: number; feedback: number };
  reverb: { mix: number; decay: number };
}

export interface Clip {
  id: string;
  assetId: string;
  /** position sur la timeline (s) */
  start: number;
  /** portion ignorée au début de l'audio (s), ex. latence d'enregistrement */
  trim: number;
  duration: number;
  /** bords coupés à la main, adoucis à la lecture */
  faded?: ('in' | 'out')[];
}

export interface Track {
  id: string;
  name: string;
  color: string;
  volume: number; // gain linéaire 0..1.5
  pan: number; // -1..1
  mute: boolean;
  solo: boolean;
  effects: Effects;
  clips: Clip[];
  /** voix créée à partir d'une autre piste */
  voiceOf?: string;
  /** piste d'ad-libs : les prises s'y ajoutent */
  adlib?: boolean;
}

export interface Project {
  id: string;
  name: string;
  bpm: number;
  createdAt: number;
  updatedAt: number;
  masterVolume: number;
  /** numéro de version enregistrée (absent des projets créés avant la 1.0) */
  rev?: number;
  limiter?: LimiterSettings;
  tracks: Track[];
  /** tous les audios du projet, y compris ceux qu'un « annuler » peut encore faire revenir */
  assets?: string[];
}

export const TRACK_COLORS = ['#ffb547', '#5ad1c4', '#8f9bff', '#ff7a90', '#8ddf6a', '#d68cff'];

export const uid = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const flatEffects = (): Effects => ({
  enabled: true,
  eq: { lowCut: 20, low: 0, mid: 0, high: 0 },
  compression: 0,
  delay: { mix: 0, time: 0.3, feedback: 0.3 },
  reverb: { mix: 0, decay: 1.8 },
});

export const newTrack = (index: number, name?: string): Track => ({
  id: uid(),
  name: name ?? `Piste ${index + 1}`,
  color: TRACK_COLORS[index % TRACK_COLORS.length],
  volume: 1,
  pan: 0,
  mute: false,
  solo: false,
  effects: flatEffects(),
  clips: [],
});

export const newProject = (name: string): Project => ({
  id: uid(),
  name,
  bpm: 90,
  createdAt: Date.now(),
  updatedAt: Date.now(),
  masterVolume: 0.9,
  tracks: [newTrack(0, 'Voix')],
});

export const projectEnd = (p: Project): number =>
  p.tracks.reduce((m, t) => t.clips.reduce((n, c) => Math.max(n, c.start + c.duration), m), 0);

export const assetIds = (p: Project): string[] =>
  [...new Set(p.tracks.flatMap((t) => t.clips.map((c) => c.assetId)))];

/** Projets créés avant la version 0.4 : un seul bloc par piste (« clip »). */
export function migrate(p: Project): Project {
  return {
    ...p,
    tracks: p.tracks.map((t) => {
      const { clip, ...rest } = t as Track & { clip?: Omit<Clip, 'id'> | null };
      return { ...rest, clips: rest.clips ?? (clip ? [{ ...clip, id: uid() }] : []) };
    }),
  };
}
