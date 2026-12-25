/**
 * Session audio d'iOS (Safari 16.4+). Sans « playback », l'interrupteur silencieux
 * de l'iPhone coupe la Web Audio API. Ignoré par les autres navigateurs.
 */
type Session = { type: string };
const session = (): Session | undefined => (navigator as Navigator & { audioSession?: Session }).audioSession;

export function useRecordingSession(): void {
  const s = session();
  if (s) s.type = 'play-and-record';
}

export function usePlaybackSession(): void {
  const s = session();
  if (s) s.type = 'playback';
}

/** Pour la lecture : ne touche pas à la session pendant que le micro est ouvert. */
export function ensurePlaybackSession(): void {
  if (session()?.type !== 'play-and-record') usePlaybackSession();
}
