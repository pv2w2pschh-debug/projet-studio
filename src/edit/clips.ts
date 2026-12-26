/** Opérations de montage. Fonctions pures : elles renvoient un nouveau projet, l'audio n'est jamais modifié. */
import { uid, type Clip, type Project, type Track } from '../types';

export const MIN_CLIP = 0.05;
const ms = (t: number) => Math.round(t * 1e6) / 1e6;
export const clipEnd = (c: Clip) => c.start + c.duration;

export const findClip = (p: Project, id: string): { track: Track; clip: Clip } | null => {
  for (const track of p.tracks) {
    const clip = track.clips.find((c) => c.id === id);
    if (clip) return { track, clip };
  }
  return null;
};

const mapClips = (p: Project, change: (clips: Clip[], track: Track) => Clip[]): Project =>
  ({ ...p, tracks: p.tracks.map((t) => ({ ...t, clips: change(t.clips, t) })) });

const slice = (c: Clip, from: number, to: number): Clip => {
  const faded = new Set(c.faded);
  if (from - c.start > 1e-6 || c.start - from > 1e-6) faded.add('in');
  if (Math.abs(to - clipEnd(c)) > 1e-6) faded.add('out');
  return { ...c, faded: [...faded], start: ms(from), trim: ms(c.trim + (from - c.start)), duration: ms(to - from) };
};

/** Coupe au temps donné les clips choisis (tous ceux traversés). */
export function split(p: Project, ids: string[], at: number): { project: Project; created: string[] } {
  const created: string[] = [];
  const time = at;
  const project = mapClips(p, (clips) => clips.flatMap((c) => {
    // coupe au centième dans le clip : tombe sur un échantillon à 44,1 comme à 48 kHz
    const at = c.start + Math.round((time - c.start) * 100) / 100;
    if (!ids.includes(c.id) || at - c.start < MIN_CLIP || clipEnd(c) - at < MIN_CLIP) return [c];
    const right = { ...slice(c, at, clipEnd(c)), id: uid() };
    created.push(right.id);
    return [slice(c, c.start, at), right];
  }));
  return { project, created };
}

/** Supprime la partie [from, to] d'un clip ; le reste ne bouge pas. */
export function cutRange(p: Project, id: string, from: number, to: number): Project {
  return mapClips(p, (clips) => clips.flatMap((c) => {
    if (c.id !== id) return [c];
    const a = Math.max(c.start, Math.min(from, to)), b = Math.min(clipEnd(c), Math.max(from, to));
    if (b - a <= 0) return [c];
    const kept: Clip[] = [];
    if (a - c.start >= MIN_CLIP) kept.push(slice(c, c.start, a));
    if (clipEnd(c) - b >= MIN_CLIP) kept.push({ ...slice(c, b, clipEnd(c)), id: kept.length ? uid() : c.id });
    return kept;
  }));
}

/** Déplace un bord. On ne peut pas dépasser l'audio enregistré ni passer avant le début du projet. */
export function trimEdge(clip: Clip, edge: 'start' | 'end', time: number, sourceLength: number): Clip {
  if (edge === 'start') {
    const earliest = Math.max(0, clip.start - clip.trim);
    const from = Math.max(earliest, Math.min(time, clipEnd(clip) - MIN_CLIP));
    return slice(clip, from, clipEnd(clip));
  }
  const latest = clip.start + (sourceLength - clip.trim);
  const to = Math.max(clip.start + MIN_CLIP, Math.min(time, latest));
  return { ...clip, faded: [...new Set([...(clip.faded ?? []), 'out' as const])], duration: ms(to - clip.start) };
}

export const replaceClip = (p: Project, next: Clip): Project =>
  mapClips(p, (clips) => clips.map((c) => (c.id === next.id ? next : c)));

export const removeClips = (p: Project, ids: string[]): Project =>
  mapClips(p, (clips) => clips.filter((c) => !ids.includes(c.id)));

/** Copie les clips choisis juste après la sélection, sur les mêmes pistes. */
export function duplicate(p: Project, ids: string[]): { project: Project; created: string[] } {
  const chosen = p.tracks.flatMap((t) => t.clips.filter((c) => ids.includes(c.id)));
  if (!chosen.length) return { project: p, created: [] };
  const offset = Math.max(...chosen.map(clipEnd)) - Math.min(...chosen.map((c) => c.start));
  const created: string[] = [];
  const project = mapClips(p, (clips) => [...clips, ...clips.filter((c) => ids.includes(c.id)).map((c) => {
    const id = uid();
    created.push(id);
    return { ...c, id, start: ms(c.start + offset) };
  })]);
  return { project, created };
}

/**
 * Déplace des clips dans le temps (secondes) et entre pistes (nombre de pistes).
 * Le groupe reste entier : le déplacement s'arrête aux bords au lieu de le déformer.
 */
export function moveClips(p: Project, ids: string[], seconds: number, lanes = 0): Project {
  const chosen = p.tracks.flatMap((t, i) => t.clips.filter((c) => ids.includes(c.id)).map((c) => ({ c, i })));
  if (!chosen.length) return p;
  const dt = Math.max(seconds, -Math.min(...chosen.map((x) => x.c.start)));
  const dl = Math.max(-Math.min(...chosen.map((x) => x.i)), Math.min(lanes, p.tracks.length - 1 - Math.max(...chosen.map((x) => x.i))));
  if (!dt && !dl) return p;
  return {
    ...p,
    tracks: p.tracks.map((t, i) => ({
      ...t,
      clips: [
        ...t.clips.filter((c) => !ids.includes(c.id)),
        ...chosen.filter((x) => x.i + dl === i).map(({ c }) => ({ ...c, start: ms(c.start + dt) })),
      ],
    })),
  };
}

/** Vrai si le bord du clip prolonge exactement un autre clip (simple découpe, sans trou). */
export const continues = (before: Clip, after: Clip): boolean =>
  before.assetId === after.assetId && Math.abs(clipEnd(before) - after.start) < 1e-4
  && Math.abs(before.trim + before.duration - after.trim) < 1e-4;

/** Pose le début de chaque clip choisi sur la grille (un temps ou une mesure) la plus proche. */
export function quantize(p: Project, ids: string[], grid: number): Project {
  return mapClips(p, (clips) => clips.map((c) => (ids.includes(c.id) ? { ...c, start: ms(Math.round(c.start / grid) * grid) } : c)));
}

/** Après un changement de tempo : les clips gardent leur mesure et leur temps (l'audio n'est pas étiré). */
export const followTempo = (p: Project, from: number, to: number): Project =>
  mapClips(p, (clips) => clips.map((c) => ({ ...c, start: ms((c.start * from) / to) })));
