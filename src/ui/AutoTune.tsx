import { useEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import { micErrorMessage } from '../audio/recorder';
import { startMonitor, stopMonitor, updateMonitor } from '../audio/monitor';
import type { PitchPoint } from '../dsp/corrector';
import { defaultPitch, NOTE_NAMES, noteName, SCALES, type PitchSettings, type ScaleId } from '../dsp/scales';
import type { Studio } from '../state/useStudio';
import type { Track } from '../types';
import { Slider } from './common';

/** Notes tenues, dans l'ordre chanté. */
function sungNotes(points: PitchPoint[]): string[] {
  const notes: string[] = [];
  let previous = '', count = 0;
  for (const p of points) {
    const name = noteName(p.output);
    count = name === previous ? count + 1 : 1;
    previous = name;
    if (count === 4 && notes[notes.length - 1] !== name) notes.push(name);
  }
  return notes;
}

function Curve({ points }: { points: PitchPoint[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el || !points.length) return;
    el.width = 600;
    el.height = 150;
    const g = el.getContext('2d')!;
    let low = Infinity, high = -Infinity;
    for (const p of points) { low = Math.min(low, p.input, p.output); high = Math.max(high, p.input, p.output); }
    low = Math.floor(low) - 1;
    high = Math.ceil(high) + 1;
    const end = points[points.length - 1].time || 1;
    const y = (m: number) => 150 - ((m - low) / (high - low)) * 150;
    g.strokeStyle = '#22222d';
    g.fillStyle = '#9c99ac';
    g.font = '10px system-ui';
    const step = high - low > 14 ? 3 : 1;
    for (let n = low + 1; n < high; n += step) {
      g.beginPath(); g.moveTo(0, y(n)); g.lineTo(600, y(n)); g.stroke();
      g.fillText(noteName(n), 3, y(n) - 2);
    }
    for (const [field, color] of [['input', '#8e8aa3'], ['output', '#a78bfa']] as const) {
      g.fillStyle = color;
      for (const p of points) g.fillRect((p.time / end) * 596, y(p[field]) - 1.5, 2.5, 3);
    }
  }, [points]);
  return <canvas ref={canvas} className="curve" role="img" aria-label="Hauteur chantée et hauteur corrigée" />;
}

export function AutoTune({ studio, track, onLive }: { studio: Studio; track: Track; onLive: (live: boolean) => void }) {
  const fx = track.effects;
  const pitch = fx.pitch ?? defaultPitch();
  const on = fx.enabled && pitch.on;
  const [live, setLive] = useState<'off' | 'starting' | 'on'>('off');
  const [heard, setHeard] = useState<PitchPoint | null>(null);
  const [error, setError] = useState('');
  const set = (change: Partial<PitchSettings>) => studio.updateTrack(track.id, (t) => ({
    ...t, effects: { ...t.effects, pitch: { ...(t.effects.pitch ?? defaultPitch()), ...change } },
  }));
  const enable = (value: boolean) => studio.updateTrack(track.id, (t) => ({
    ...t, effects: { ...t.effects, enabled: value ? true : t.effects.enabled, pitch: { ...(t.effects.pitch ?? defaultPitch()), on: value } },
  }));
  const main = track.clips.length ? track.clips.reduce((a, b) => (b.duration > a.duration ? b : a)) : null;
  const points = on && main ? engine.pitchPoints(main.assetId, pitch) : null;
  const notes = points ? sungNotes(points) : [];
  const natural = pitch.amount === 0.8 && pitch.speed === 100;
  const hard = pitch.amount === 1 && pitch.speed === 0;

  useEffect(() => { updateMonitor(track); }, [track]);
  useEffect(() => { onLive(live === 'on'); }, [live]);
  useEffect(() => () => onLive(false), []);
  useEffect(() => {
    // le direct s'arrête en changeant de page ou de piste, ou si l'app passe en arrière-plan
    const end = () => { stopMonitor(); setLive('off'); setHeard(null); };
    const hidden = () => { if (document.visibilityState === 'hidden') end(); };
    document.addEventListener('visibilitychange', hidden);
    return () => { document.removeEventListener('visibilitychange', hidden); end(); };
  }, [track.id]);
  useEffect(() => {
    if (studio.recordState !== 'idle') { setLive('off'); setHeard(null); }
  }, [studio.recordState]);

  const toggleLive = async () => {
    if (live !== 'off') { stopMonitor(); setLive('off'); setHeard(null); return; }
    setError('');
    setLive('starting');
    try {
      const ctx = engine.context();
      setLive((await startMonitor(ctx, engine.output(), track, setHeard)) ? 'on' : 'off');
    } catch (e) {
      setLive('off');
      setError(micErrorMessage(e));
    }
  };

  return (
    <section className="card autotune">
      <h3>Correction de justesse</h3>
      <p className="note">Pour une voix seule. Ne l’activez pas sur une instrumentale.</p>
      <div className="segment" role="group" aria-label="Écouter">
        <button className={on ? '' : 'on'} aria-pressed={!on} onClick={() => enable(false)}>Voix originale</button>
        <button className={on ? 'on' : ''} aria-pressed={on} onClick={() => enable(true)}>Voix corrigée</button>
      </div>
      <div className="row wrap">
        <button className={`btn choice ${natural ? 'on' : ''}`} onClick={() => { set({ amount: 0.8, speed: 100 }); enable(true); }}>Naturel</button>
        <button className={`btn choice ${hard ? 'on' : ''}`} onClick={() => { set({ amount: 1, speed: 0 }); enable(true); }}>Auto-Tune prononcé</button>
      </div>
      <div className="row wrap selects">
        <label>Tonalité
          <select value={pitch.key} disabled={pitch.scale === 'chromatic'} onChange={(e) => set({ key: Number(e.target.value) })}>
            {NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}
          </select>
        </label>
        <label>Gamme
          <select value={pitch.scale} onChange={(e) => set({ scale: e.target.value as ScaleId })}>
            {Object.entries(SCALES).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
          </select>
        </label>
      </div>
      {pitch.scale === 'chromatic' && <p className="note">Vous ne connaissez pas la tonalité ? Gardez « Toutes les notes ».</p>}
      <Slider label="Intensité" min={0} max={1} step={0.05} value={pitch.amount} format={(v) => `${Math.round(v * 100)} %`} onChange={(amount) => set({ amount })} />
      <Slider label="Temps d’accroche" min={0} max={400} step={10} value={pitch.speed} format={(v) => (v === 0 ? 'immédiat' : `${v} ms`)} onChange={(speed) => set({ speed })} />
      {studio.tuning !== null && <p role="status">Calcul de la correction… {Math.round(studio.tuning * 100)} %</p>}
      {on && !main && <p className="note">Enregistrez ou importez une voix sur cette piste.</p>}
      {points && points.length > 0 && (
        <>
          <Curve points={points} />
          <p className="note"><span className="dot grey" /> chanté <span className="dot" /> corrigé</p>
          <p>Notes : {notes.slice(0, 24).join(' · ')}{notes.length > 24 ? ' …' : ''}</p>
        </>
      )}
      {points && points.length === 0 && <p className="note">Aucune note détectée sur cette piste.</p>}
      <h3>En direct</h3>
      <button className={`btn ${live === 'on' ? 'danger' : ''}`} disabled={live === 'starting' || studio.recordState !== 'idle'} onClick={() => void toggleLive()}>
        {live === 'on' ? 'Arrêter le direct' : live === 'starting' ? 'Micro…' : 'Chanter en direct'}
      </button>
      {live === 'on' && <p role="status">{heard ? `${noteName(heard.input)} → ${noteName(heard.output)}` : 'Chantez une note…'}</p>}
      {error && <p className="note">{error}</p>}
      <p className="note">Casque filaire obligatoire (sinon sifflement). Un léger retard est normal ; le direct n’enregistre pas.</p>
    </section>
  );
}
