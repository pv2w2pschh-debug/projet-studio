import { useEffect, useRef } from 'react';
import { followTempo, quantize } from '../edit/clips';
import type { Studio } from '../state/useStudio';
import { Slider } from './common';

const clamp = (v: number) => Math.round(Math.max(40, Math.min(240, v)));

export function TempoSheet({ studio, onClose }: { studio: Studio; onClose: () => void }) {
  const p = studio.project!;
  const taps = useRef<number[]>([]);
  const locked = studio.recordState !== 'idle';
  const clips = p.tracks.flatMap((t) => t.clips.map((c) => c.id));
  const own = p.tracks.find((t) => t.id === studio.selectedId)?.clips.map((c) => c.id) ?? [];
  const setBpm = (bpm: number) => { if (!locked) studio.update((x) => (x.bpm === clamp(bpm) ? x : { ...x, bpm: clamp(bpm) })); };

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);

  const tap = () => {
    const now = performance.now();
    const list = taps.current.filter((t) => now - t < 2500);
    list.push(now);
    taps.current = list.slice(-6);
    if (taps.current.length >= 3) setBpm(60000 / ((now - taps.current[0]) / (taps.current.length - 1)));
  };

  /** Change le tempo en déplaçant les clips pour qu'ils restent sur les mêmes temps. */
  const moveWith = (bpm: number) => studio.edit((x) => ({ ...followTempo(x, x.bpm, clamp(bpm)), bpm: clamp(bpm) }));

  return (
    <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="sheet" role="dialog" aria-modal="true" aria-label="Tempo et métronome">
        <div className="row"><h2 className="grow">Tempo et métronome</h2><button className="btn" onClick={onClose}>Fermer</button></div>
        <Slider label="BPM" min={40} max={240} step={1} value={p.bpm} onChange={setBpm} />
        <div className="seg4">
          <button className="btn" disabled={locked} aria-label="BPM moins un" onClick={() => setBpm(p.bpm - 1)}>−1</button>
          <button className="btn" disabled={locked} aria-label="BPM plus un" onClick={() => setBpm(p.bpm + 1)}>+1</button>
          <button className="btn tap" disabled={locked} onClick={tap}>Taper le tempo</button>
        </div>
        <label className="switch"><span><b>Métronome</b><small>Audible en lecture et pendant la prise, jamais exporté</small></span>
          <input type="checkbox" role="switch" checked={studio.click} onChange={studio.toggleClick} /></label>
        <div>
          <span className="label">Décompte avant la prise</span>
          <div className="seg3" role="group" aria-label="Décompte">
            {[[0, 'Aucun'], [1, '1 mesure'], [2, '2 mesures']].map(([v, label]) => (
              <button key={v} className={`btn ${studio.countIn === v ? 'on' : ''}`} aria-pressed={studio.countIn === v} onClick={() => studio.changeCountIn(v as number)}>{label}</button>
            ))}
          </div>
        </div>
        <p className="note">Avec le métronome, utilisez un casque filaire : sinon le micro enregistre les clics.</p>
        <span className="label">Synchroniser avec le tempo (piste choisie)</span>
        <div className="seg3">
          <button className="btn" disabled={locked || !own.length} onClick={() => studio.edit((x) => quantize(x, own, 60 / x.bpm))}>Caler aux temps</button>
          <button className="btn" disabled={locked || !own.length} onClick={() => studio.edit((x) => quantize(x, own, 240 / x.bpm))}>Aux mesures</button>
          <button className="btn" disabled={locked || !clips.length} onClick={() => studio.edit((x) => quantize(x, x.tracks.flatMap((t) => t.clips.map((c) => c.id)), 60 / x.bpm))}>Tout caler</button>
        </div>
        <span className="label">Changer de tempo en déplaçant les clips</span>
        <div className="seg3">
          {[-10, -1, 10].map((d) => (
            <button key={d} className="btn" disabled={locked || !clips.length} onClick={() => moveWith(p.bpm + d)}>{clamp(p.bpm + d)} BPM</button>
          ))}
        </div>
        <p className="note">Les clips changent de position, pas de vitesse : l’audio n’est jamais étiré.</p>
      </section>
    </div>
  );
}
