import { useState } from 'react';
import { GENERATORS } from '../ai/generators';
import { analyse, type Analysis } from '../audio/analysis';
import { engine } from '../audio/engine';
import { PRESETS } from '../audio/presets';
import type { Studio } from '../state/useStudio';
import type { Effects, Track } from '../types';
import { TrackPicker } from './Mixer';

const STYLES: [number, number, string][] = [
  [60, 85, 'R&B lent, ballade, lo-fi'], [85, 100, 'Boom bap, R&B, afro-soul'], [100, 116, 'Afrobeats, rumba moderne, pop'],
  [116, 130, 'House, amapiano, dance-pop'], [130, 175, 'Trap ou drill (souvent ressenti à moitié), ndombolo, EDM'], [175, 201, 'Drum and bass, ou tempo à diviser par deux'],
];

/** Règles simples et explicables, appliquées aux mesures. */
function suggest(a: Analysis, track: Track): { why: string[]; effects: Effects } {
  const effects = structuredClone(track.effects);
  const why: string[] = [];
  effects.enabled = true;
  if (a.low > 0.3) { effects.eq.lowCut = 110; effects.eq.low = -2; why.push('Beaucoup de graves : coupe-bas à 110 Hz.'); }
  else effects.eq.lowCut = 80;
  if (a.high < 0.04) { effects.eq.high = 3; why.push('Peu d’aigus : +3 dB pour éclaircir.'); }
  else if (a.high > 0.2) { effects.eq.high = -2; why.push('Aigus marqués : −2 dB pour adoucir.'); }
  const crest = a.peakDb - a.rmsDb;
  effects.compression = crest > 18 ? 0.6 : crest > 12 ? 0.4 : 0.2;
  why.push(`Écart crête/moyenne de ${crest.toFixed(0)} dB : compression à ${Math.round(effects.compression * 100)} %.`);
  effects.reverb = { mix: 0.14, decay: 1.6 };
  why.push('Une réverbe légère pour placer la voix.');
  return { why, effects };
}

export function Assistant({ studio }: { studio: Studio }) {
  const p = studio.project!;
  const track = p.tracks.find((t) => t.id === studio.selectedId) ?? p.tracks[0];
  const [result, setResult] = useState<{ id: string; data: Analysis; bpm: number | null } | null>(null);
  const [running, setRunning] = useState(false);
  // le plus long clip de la piste
  const clip = track?.clips.length ? track.clips.reduce((a, b) => (b.duration > a.duration ? b : a)) : null;
  const buffer = clip && engine.buffers.get(clip.assetId);
  const clipKey = clip ? `${clip.id}:${clip.trim}:${clip.duration}` : '';
  const current = result && result.id === clipKey ? result : null;

  const run = () => {
    if (!buffer || !clip) return;
    setRunning(true);
    setTimeout(() => {
      const from = Math.floor(clip.trim * buffer.sampleRate);
      const data = analyse(buffer.getChannelData(0).subarray(from, from + Math.ceil(clip.duration * buffer.sampleRate)), buffer.sampleRate);
      setResult({ id: clipKey, data, bpm: data.bpm });
      setRunning(false);
    }, 30);
  };

  const silent = current && current.data.peakDb < -50;
  const advice = current && !silent ? suggest(current.data, track) : null;
  const style = current?.bpm ? STYLES.find(([a, b]) => current.bpm! >= a && current.bpm! < b)?.[2] : null;

  return (
    <div className="page assistant">
      <div className="page-head"><div className="grow"><h1>Assistant</h1><span className="sub">L’analyse se fait entièrement sur votre appareil</span></div></div>
      <TrackPicker studio={studio} />
      <button className="btn primary block" disabled={!buffer || running} onClick={run}>{running ? 'Analyse…' : 'Analyser la piste'}</button>
      {!buffer && <p className="note">Cette piste ne contient pas encore d’audio.</p>}
      {current && silent && <p className="note">Cette piste est presque silencieuse : rien à analyser.</p>}
      {current && !silent && (
        <div className="grid">
          <section className="card">
            <h3>Tempo</h3>
            {current.bpm ? (
              <>
                <p className="big-number">{current.bpm} <small>BPM</small></p>
                <p>Fiabilité : {current.data.confidence > 0.35 ? 'bonne' : current.data.confidence > 0.15 ? 'moyenne' : 'faible, à vérifier à l’oreille'}</p>
                <div className="row wrap">
                  <button className="btn small" onClick={() => setResult({ ...current, bpm: Math.max(40, Math.round(current.bpm! / 2)) })}>÷ 2</button>
                  <button className="btn small" onClick={() => setResult({ ...current, bpm: Math.min(240, current.bpm! * 2) })}>× 2</button>
                  <button className="btn small primary" onClick={() => { studio.update((x) => ({ ...x, bpm: current.bpm! })); studio.setMessage(`Projet réglé sur ${current.bpm} BPM.`); }}>Utiliser ce tempo</button>
                </div>
              </>
            ) : <p>Aucune pulsation nette (il faut au moins 6 secondes d’audio rythmé). Analysez plutôt l’instrumentale.</p>}
          </section>
          <section className="card">
            <h3>Profil sonore</h3>
            <p>Niveau moyen {current.data.rmsDb.toFixed(1)} dB · crête {current.data.peakDb.toFixed(1)} dB</p>
            {([['Graves', current.data.low], ['Médiums', current.data.mid], ['Aigus', current.data.high]] as const).map(([n, v]) => (
              <div className="meter-row" key={n}><span>{n}</span><i><b style={{ width: `${v * 100}%` }} /></i><span>{Math.round(v * 100)} %</span></div>
            ))}
          </section>
          <section className="card">
            <h3>Pistes de style</h3>
            {style ? <><p>{style}</p><p className="note">Simple indication tirée du tempo, pas une reconnaissance du genre.</p></> : <p>Il faut un tempo détecté pour proposer des styles.</p>}
          </section>
          {advice && (
            <section className="card">
              <h3>Réglages proposés (pour une voix)</h3>
              <ul>{advice.why.map((w) => <li key={w}>{w}</li>)}</ul>
              <div className="row wrap">
                <button className="btn primary small" onClick={() => { studio.updateTrack(track.id, { effects: advice.effects }); studio.setMessage(`Réglages appliqués à « ${track.name} ».`); }}>Appliquer à la piste</button>
                <button className="btn small" onClick={() => studio.updateTrack(track.id, { effects: structuredClone(PRESETS[0].effects) })}>Tout remettre à zéro</button>
              </div>
            </section>
          )}
        </div>
      )}
      <h3>Bientôt</h3>
      <div className="grid">
        {GENERATORS.map((g) => (
          <section className="card soon" key={g.id}><h3>{g.label} <em>À venir</em></h3><p>{g.description}</p></section>
        ))}
      </div>
    </div>
  );
}
