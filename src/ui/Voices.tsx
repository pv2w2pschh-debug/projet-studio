import { useState } from 'react';
import { CHOIR, DOUBLES, HARMONIES } from '../audio/voices';
import { moveClips } from '../edit/clips';
import { NOTE_NAMES, SCALES, type ScaleId } from '../dsp/scales';
import type { Studio } from '../state/useStudio';
import type { Track } from '../types';
import { Slider } from './common';

const pan = (v: number) => (v === 0 ? 'Centre' : `${Math.round(Math.abs(v) * 100)} ${v < 0 ? 'G' : 'D'}`);

export function Voices({ studio, track }: { studio: Studio; track: Track }) {
  const p = studio.project!;
  // si la piste choisie est une voix ajoutée, on travaille sur sa voix d'origine
  const source = p.tracks.find((t) => t.id === track.voiceOf) ?? track;
  const own = source.effects.pitch;
  const [key, setKey] = useState(own && own.scale !== 'chromatic' ? own.key : 0);
  const [scale, setScale] = useState<ScaleId>(own && (own.scale === 'minor' || own.scale === 'harmonic') ? own.scale : 'major');
  const [chosen, setChosen] = useState<string[]>(['up3']);
  const voices = p.tracks.filter((t) => t.voiceOf === source.id);
  const disabled = !source.clips.length || !!studio.busy || studio.recordState !== 'idle';

  /** Décale tous les clips d'une voix par rapport à la voix d'origine. */
  const offset = (t: Track) => Math.round(((t.clips[0]?.start ?? 0) - (source.clips[0]?.start ?? 0)) * 1000);
  const place = (t: Track, value: number) =>
    studio.update((x) => moveClips(x, t.clips.map((c) => c.id), (value - offset(t)) / 1000));

  return (
    <section className="card voices">
      <h3>À partir de « {source.name} »</h3>
      {!source.clips.length && <p className="note">Choisissez d’abord une piste contenant une voix enregistrée.</p>}
      <p className="note">Pour une voix seule. Ces voix sont fabriquées à partir de la vôtre, sur votre appareil.</p>
      <div className="seg3">
        <button className="btn" disabled={disabled} onClick={() => void studio.addVoices(source.id, DOUBLES, key, scale)}>Doubler</button>
        <button className="btn" disabled={disabled} onClick={() => void studio.addVoices(source.id, CHOIR, key, scale, true)}>Chœurs</button>
        <button className="btn" disabled={studio.recordState !== 'idle'} onClick={studio.addAdlib}>Piste ad-libs</button>
      </div>
      <p className="note">Ad-libs : placez le curseur dans le studio, puis enregistrez sur la piste « Ad-libs ».</p>
      <h3>Harmonies</h3>
      <div className="row wrap selects">
        <label>Tonalité de la chanson
          <select value={key} onChange={(e) => setKey(Number(e.target.value))}>{NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}</select>
        </label>
        <label>Gamme
          <select value={scale} onChange={(e) => setScale(e.target.value as ScaleId)}>
            {(['major', 'minor', 'harmonic'] as const).map((id) => <option key={id} value={id}>{SCALES[id].label}</option>)}
          </select>
        </label>
      </div>
      {HARMONIES.map((h) => (
        <label key={h.id} className="check"><input type="checkbox" checked={chosen.includes(h.id)}
          onChange={(e) => setChosen(e.target.checked ? [...chosen, h.id] : chosen.filter((x) => x !== h.id))} /> {h.label}</label>
      ))}
      <button className="btn primary block" disabled={disabled || !chosen.length}
        onClick={() => void studio.addVoices(source.id, HARMONIES.filter((h) => chosen.includes(h.id)).map((h) => h.spec), key, scale)}>Créer les harmonies</button>
      <p className="note">Les harmonies et les chœurs suivent cette tonalité : une mauvaise tonalité sonne faux.</p>
      {voices.length > 0 && <h3>Voix ajoutées ({voices.length})</h3>}
      {voices.map((t) => (
        <details key={t.id} className="voice">
          <summary style={{ ['--c' as string]: t.color }}>{t.name}</summary>
          <Slider label="Volume" min={0} max={1.5} step={0.01} value={t.volume} format={(v) => `${Math.round(v * 100)} %`} onChange={(volume) => studio.updateTrack(t.id, { volume })} />
          <Slider label="Placement gauche / droite" min={-1} max={1} step={0.05} value={t.pan} format={pan} onChange={(v) => studio.updateTrack(t.id, { pan: v })} />
          {t.clips.length > 0 && <Slider label="Décalage dans le temps" min={-100} max={200} step={1} value={offset(t)} format={(v) => `${v} ms`} onChange={(v) => place(t, v)} />}
          <button className="btn delete block" onClick={() => void studio.removeTrack(t.id)}>Retirer cette voix</button>
        </details>
      ))}
    </section>
  );
}
