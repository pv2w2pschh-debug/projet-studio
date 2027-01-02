import type { Studio } from '../state/useStudio';
import { useClock } from './clock';
import { clock, Icon } from './common';

/** Barre de lecture et d'enregistrement. */
export function Transport({ studio }: { studio: Studio }) {
  const position = useClock((c) => c.position);
  const level = useClock((c) => c.level);
  const playing = useClock((c) => c.playing);
  const count = useClock((c) => c.count);
  const recording = studio.recordState === 'recording';
  return (
    <footer className="transport">
      <button className="round" aria-label="Arrêter" disabled={studio.recordState === 'saving'} onClick={() => void studio.stop()}><Icon name="stop" /></button>
      <button className="round play" aria-label={playing ? 'Pause' : 'Lire'} disabled={studio.recordState !== 'idle'} onClick={() => void studio.playPause()}>
        <Icon name={playing && !recording ? 'pause' : 'play'} />
      </button>
      <button className={`round rec ${recording ? 'live' : ''}`} aria-label={recording ? 'Terminer la prise' : 'Enregistrer'}
        disabled={studio.recordState === 'starting' || studio.recordState === 'saving' || !!studio.busy}
        onClick={() => { if (recording) void studio.stop(); else void studio.record(); }}>
        <span />
      </button>
      <button className={`round ${studio.click ? 'on' : ''}`} aria-label="Métronome" aria-pressed={studio.click} title="Métronome" onClick={studio.toggleClick}><Icon name="metro" /></button>
      <div className="time">
        <strong>{clock(position)}</strong>
        <div className={`vu ${level >= 0.99 ? 'clip-warn' : ''}`} title="Niveau de sortie (rouge : saturation)"><b style={{ width: `${Math.sqrt(level) * 100}%` }} /></div>
        <small>{recording && count > 0 ? `Décompte : ${count}` : recording ? 'Enregistrement…' : studio.recordState === 'starting' ? 'Micro…' : `${studio.project!.bpm} BPM`}</small>
      </div>
    </footer>
  );
}
