import { useEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import type { Studio } from '../state/useStudio';
import { projectEnd, type Clip, type Track } from '../types';
import { Confirm, Icon } from './common';

function Waveform({ clip, width }: { clip: Clip; width: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const buffer = engine.buffers.get(clip.assetId);
  useEffect(() => {
    const el = canvas.current;
    if (!el || !buffer) return;
    const w = Math.max(1, Math.min(4000, Math.round(width)));
    el.width = w;
    el.height = 56;
    const g = el.getContext('2d')!;
    g.fillStyle = 'rgba(10,12,18,.75)';
    const data = buffer.getChannelData(0);
    const first = Math.floor(clip.trim * buffer.sampleRate);
    const per = (clip.duration * buffer.sampleRate) / w;
    for (let x = 0; x < w; x++) {
      let peak = 0;
      const step = Math.max(1, Math.floor(per / 60));
      for (let i = first + Math.floor(x * per); i < first + (x + 1) * per && i < data.length; i += step)
        peak = Math.max(peak, Math.abs(data[i]));
      const h = Math.max(1, peak * 52);
      g.fillRect(x, 28 - h / 2, 1, h);
    }
  }, [buffer, clip.trim, clip.duration, width]);
  return <canvas ref={canvas} />;
}

export function Timeline({ studio, position }: { studio: Studio; position: number }) {
  const project = studio.project!;
  const [zoom, setZoom] = useState(40); // pixels par seconde
  const [snap, setSnap] = useState(false);
  // Au doigt, les blocs sont verrouillés par défaut pour pouvoir faire défiler.
  const [movable, setMovable] = useState(() => matchMedia('(pointer: fine)').matches);
  const [doomed, setDoomed] = useState<Track | null>(null);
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

  const place = (start: number) => Math.max(0, snap ? Math.round(start / beat) * beat : start);
  const move = (t: Track, start: number) => studio.updateTrack(t.id, { clip: { ...t.clip!, start: place(start) } });

  return (
    <>
      <div className="row wrap tools">
        <button className="btn small" onClick={studio.addTrack}><Icon name="plus" size={16} /> Piste</button>
        <label className="check"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Aimanter aux temps</label>
        <label className="check"><input type="checkbox" checked={movable} onChange={(e) => setMovable(e.target.checked)} /> Déplacer les blocs</label>
        <label className="zoom">Zoom <input type="range" min={10} max={160} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} /></label>
      </div>
      {selected?.clip && (
        <div className="row wrap nudge">
          <span>« {selected.name} » à {selected.clip.start.toFixed(2)} s</span>
          {[-100, -10, 10, 100].map((ms) => (
            <button key={ms} className="btn small" disabled={locked} onClick={() => {
              studio.updateTrack(selected.id, { clip: { ...selected.clip!, start: Math.max(0, selected.clip!.start + ms / 1000) } });
              void studio.restart();
            }}>{ms > 0 ? '+' : '−'}{Math.abs(ms)} ms</button>
          ))}
        </div>
      )}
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
                  <button className="chip" title="Supprimer la piste" aria-label={`Supprimer ${t.name}`} disabled={locked} onClick={() => setDoomed(t)}><Icon name="trash" size={14} /></button>
                </div>
                <input type="range" aria-label={`Volume de ${t.name}`} min={0} max={1.5} step={0.01} value={t.volume}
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
                    <Waveform clip={t.clip} width={t.clip.duration * zoom} />
                  </div>
                ) : <span className="hint">Piste vide : sélectionnez-la puis enregistrez</span>}
              </div>
            </div>
          ))}
          <div className="playhead" style={{ ['--x' as string]: `${position * zoom}px` }} />
        </div>
      </div>
      {doomed && (
        <Confirm title="Supprimer la piste ?" onCancel={() => setDoomed(null)}
          onConfirm={() => { void studio.removeTrack(doomed.id); setDoomed(null); }}>
          « {doomed.name} » et son audio seront effacés.
        </Confirm>
      )}
    </>
  );
}
