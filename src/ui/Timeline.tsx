import { useEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import type { Studio } from '../state/useStudio';
import { projectEnd, type Clip, type Track } from '../types';
import { Confirm, Icon, Slider } from './common';

function Waveform({ clip, width, color }: { clip: Clip; width: number; color: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const buffer = engine.buffers.get(clip.assetId);
  useEffect(() => {
    const el = canvas.current;
    if (!el || !buffer) return;
    const w = Math.max(1, Math.min(4000, Math.round(width)));
    el.width = w;
    el.height = 64;
    const g = el.getContext('2d')!;
    g.fillStyle = color;
    const data = buffer.getChannelData(0);
    const first = Math.floor(clip.trim * buffer.sampleRate);
    const per = (clip.duration * buffer.sampleRate) / w;
    // barres de 3 px espacées de 2 px
    for (let x = 0; x < w; x += 5) {
      let peak = 0;
      const span = per * 5;
      const step = Math.max(1, Math.floor(span / 250));
      for (let i = first + Math.floor(x * per); i < first + x * per + span && i < data.length; i += step)
        peak = Math.max(peak, Math.abs(data[i]));
      const h = Math.max(3, Math.min(60, peak * 60));
      g.fillRect(x, 32 - h / 2, 3, h);
    }
  }, [buffer, clip.trim, clip.duration, width, color]);
  return <canvas ref={canvas} />;
}

export function Timeline({ studio, position }: { studio: Studio; position: number }) {
  const project = studio.project!;
  const [zoom, setZoom] = useState(40); // pixels par seconde
  const [snap, setSnap] = useState(false);
  // Au doigt, les blocs sont verrouillés par défaut pour pouvoir faire défiler.
  const [movable, setMovable] = useState(() => matchMedia('(pointer: fine)').matches);
  const [doomed, setDoomed] = useState<Track | null>(null);
  const [tools, setTools] = useState(false);
  const [drag, setDrag] = useState<{ id: string; x: number; from: number; start: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const beat = 60 / project.bpm;
  const length = Math.max(30, projectEnd(project) + 10, position + 5);
  const width = length * zoom;
  const barSeconds = beat * 4;
  const every = Math.max(1, Math.ceil(46 / (barSeconds * zoom)));
  const locked = studio.recordState !== 'idle';
  const selected = project.tracks.find((t) => t.id === studio.selectedId);

  useEffect(() => {
    const el = scroller.current;
    if (!el || engine.state !== 'playing') return;
    const headWidth = el.querySelector<HTMLElement>('.head')?.offsetWidth ?? 0;
    const x = position * zoom;
    if (x > el.scrollLeft + el.clientWidth - headWidth - 40) el.scrollLeft = x - 40;
    if (x < el.scrollLeft) el.scrollLeft = x;
  }, [position, zoom]);

  useEffect(() => {
    if (!tools) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setTools(false); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [tools]);

  const place = (start: number) => Math.max(0, snap ? Math.round(start / beat) * beat : start);
  const move = (t: Track, start: number) => studio.updateTrack(t.id, { clip: { ...t.clip!, start: place(start) } });

  return (
    <>
      <div className="timeline" ref={scroller}>
        <div className="lanes" style={{ ['--w' as string]: `${width}px`, ['--bar' as string]: `${barSeconds * zoom}px` }}>
          <div className="lane ruler">
            <div className="head">Mesures</div>
            <div className="area" onClick={(e) => void studio.seek((e.clientX - e.currentTarget.getBoundingClientRect().left) / zoom)}>
              {Array.from({ length: Math.ceil(length / barSeconds / every) }, (_, i) => (
                <span key={i} style={{ left: i * every * barSeconds * zoom }}>{i * every + 1}</span>
              ))}
            </div>
          </div>
          {project.tracks.map((t) => (
            <div key={t.id} className={`lane ${t.id === studio.selectedId ? 'selected' : ''}`} style={{ ['--c' as string]: t.color }}>
              <div className="head" onClick={() => studio.setSelected(t.id)}>
                <input className="name" aria-label="Nom de la piste" value={t.name} onChange={(e) => studio.updateTrack(t.id, { name: e.target.value })} />
                <div className="row">
                  <button className={`chip ${t.mute ? 'on' : ''}`} aria-pressed={t.mute} title="Muet" onClick={() => studio.updateTrack(t.id, { mute: !t.mute })}>M</button>
                  <button className={`chip ${t.solo ? 'on' : ''}`} aria-pressed={t.solo} title="Solo" onClick={() => studio.updateTrack(t.id, { solo: !t.solo })}>S</button>
                  <button className="chip wide-only" title="Supprimer la piste" aria-label={`Supprimer ${t.name}`} disabled={locked} onClick={() => setDoomed(t)}><Icon name="trash" size={16} /></button>
                </div>
                <input className="wide-only" type="range" aria-label={`Volume de ${t.name}`} min={0} max={1.5} step={0.01} value={t.volume}
                  onChange={(e) => studio.updateTrack(t.id, { volume: Number(e.target.value) })} />
              </div>
              <div className="area" onClick={(e) => {
                studio.setSelected(t.id);
                if (e.target === e.currentTarget) void studio.seek((e.clientX - e.currentTarget.getBoundingClientRect().left) / zoom);
              }}>
                {t.clip ? (
                  <div className={`clip ${movable ? '' : 'fixed'}`} tabIndex={0} role="slider" aria-label={`Position de ${t.name}`} aria-valuenow={Math.round(t.clip.start * 10) / 10}
                    style={{ left: t.clip.start * zoom, width: Math.max(4, t.clip.duration * zoom) }}
                    onPointerDown={(e) => {
                      if (locked || !movable) return;
                      studio.setSelected(t.id);
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setDrag({ id: t.id, x: e.clientX, from: t.clip!.start, start: t.clip!.start });
                    }}
                    onPointerMove={(e) => { if (drag?.id === t.id) move(t, drag.from + (e.clientX - drag.x) / zoom); }}
                    onPointerUp={() => { if (drag) { setDrag(null); void studio.restart(); } }}
                    onPointerCancel={() => setDrag(null)}
                    onKeyDown={(e) => {
                      const dir = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
                      if (!dir || locked) return;
                      e.preventDefault();
                      studio.updateTrack(t.id, { clip: { ...t.clip!, start: Math.max(0, t.clip!.start + dir * (e.shiftKey ? 1 : 0.01)) } });
                      void studio.restart();
                    }}>
                    <Waveform clip={t.clip} width={t.clip.duration * zoom} color={t.color} />
                  </div>
                ) : <span className="hint">Piste vide · enregistrez ici</span>}
              </div>
            </div>
          ))}
          <div className="playhead" style={{ ['--x' as string]: `${position * zoom}px` }} />
        </div>
      </div>
      <div className="under">
        <button className="btn dashed" onClick={studio.addTrack}><Icon name="plus" size={18} /> Piste</button>
        <button className="btn" onClick={() => setTools(true)}><Icon name="mix" size={18} /> Outils de piste</button>
      </div>
      {tools && (
        <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) setTools(false); }}>
          <section className="sheet" role="dialog" aria-modal="true" aria-label="Outils de piste">
            <div className="row">
              <h2 className="grow">Outils de piste</h2>
              <button className="btn" onClick={() => setTools(false)}>Fermer</button>
            </div>
            <div className="picker">
              {project.tracks.map((t) => (
                <button key={t.id} className={t.id === selected?.id ? 'on' : ''} style={{ ['--c' as string]: t.color }} onClick={() => studio.setSelected(t.id)}>{t.name || 'Sans nom'}</button>
              ))}
            </div>
            {selected && (
              <>
                <label className="field">Nom de la piste
                  <input value={selected.name} onChange={(e) => studio.updateTrack(selected.id, { name: e.target.value })} />
                </label>
                <Slider label="Volume" min={0} max={1.5} step={0.01} value={selected.volume} format={(v) => `${Math.round(v * 100)} %`}
                  onChange={(volume) => studio.updateTrack(selected.id, { volume })} />
              </>
            )}
            {selected?.clip && (
              <div className="nudge">
                <span>Décaler le bloc « {selected.name} » (à {selected.clip.start.toFixed(2)} s)</span>
                <div>
                  {[-100, -10, 10, 100].map((ms) => (
                    <button key={ms} className="btn" disabled={locked} onClick={() => {
                      studio.updateTrack(selected.id, { clip: { ...selected.clip!, start: Math.max(0, selected.clip!.start + ms / 1000) } });
                      void studio.restart();
                    }}>{ms > 0 ? '+' : '−'}{Math.abs(ms)} ms</button>
                  ))}
                </div>
              </div>
            )}
            <label className="switch"><span><b>Aimanter aux temps</b><small>Cale les blocs sur le tempo</small></span>
              <input type="checkbox" role="switch" checked={snap} onChange={(e) => setSnap(e.target.checked)} /></label>
            <label className="switch"><span><b>Déplacer les blocs</b><small>Sinon le doigt fait défiler</small></span>
              <input type="checkbox" role="switch" checked={movable} onChange={(e) => setMovable(e.target.checked)} /></label>
            <Slider label="Zoom de la timeline" min={10} max={160} step={1} value={zoom} onChange={setZoom} />
            <Slider label="Calage du micro (prochaines prises)" min={-200} max={400} step={5} value={studio.latencyMs}
              format={(v) => `${v} ms`} onChange={studio.changeLatency} />
            <p className="note">Si vos prises sonnent en retard, augmentez la valeur ; en avance, diminuez-la. Utilisez un casque filaire : sinon le micro reprend l’instrumentale, et le Bluetooth ajoute du retard.</p>
            {studio.captureMode && <p className="note capture">Dernière prise : capture {studio.captureMode}.</p>}
            {selected && <button className="btn delete block" disabled={locked} onClick={() => setDoomed(selected)}><Icon name="trash" size={18} /> Supprimer la piste</button>}
          </section>
        </div>
      )}
      {doomed && (
        <Confirm title="Supprimer la piste ?" onCancel={() => setDoomed(null)}
          onConfirm={() => { void studio.removeTrack(doomed.id); setDoomed(null); }}>
          « {doomed.name} » et son audio seront effacés.
        </Confirm>
      )}
    </>
  );
}
