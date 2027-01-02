/** Horloge du transport : position, niveau, lecture, décompte.
    Seuls les éléments qui les affichent se redessinent, pas toute l'application à chaque image. */
import { useSyncExternalStore } from 'react';

export interface Clock { position: number; level: number; playing: boolean; count: number }

let now: Clock = { position: 0, level: 0, playing: false, count: 0 };
const listeners = new Set<() => void>();

export function publish(next: Clock) {
  if (next.position === now.position && next.level === now.level && next.playing === now.playing && next.count === now.count) return;
  now = next;
  listeners.forEach((listener) => listener());
}

export function subscribeClock(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Le composant ne se redessine que si la valeur choisie change. */
export const useClock = <T,>(select: (clock: Clock) => T): T => useSyncExternalStore(subscribeClock, () => select(now));
