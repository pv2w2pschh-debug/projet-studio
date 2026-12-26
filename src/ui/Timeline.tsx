import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { engine } from '../audio/engine';
import { clipEnd, cutRange, duplicate, findClip, MIN_CLIP, moveClips, removeClips, replaceClip, split, trimEdge } from '../edit/clips';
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

/** paliers des boutons : avant puis arrière revient exactement au même zoom */
const ZOOMS = [10, 14, 20, 28, 40, 56, 80, 113, 160, 200];
const ZOOM_MIN = ZOOMS[0], ZOOM_MAX = ZOOMS[ZOOMS.length - 1];

type Gesture =
  | { kind: 'move'; pointer: number; id: string; x: number; y: number; ids: string[]; lane: number; moved: boolean; dt: number; dl: number; collapse: boolean }
  | { kind: 'trim'; pointer: number; edge: 'start' | 'end'; clip: Clip; x: number; next: Clip }
  | { kind: 'range'; pointer: number; edge: 'a' | 'b'; x: number; from: number };

export function Timeline({ studio, position }: { studio: Studio; position: number }) {
  const project = studio.project!;
  const [zoom, setZoom] = useState(40); // pixels par seconde
  const [snap, setSnap] = useState(false);
  const [movable, setMovable] = useState(true);
  const [doomed, setDoomed] = useState<Track | null>(null);
  const [tools, setTools] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [multi, setMulti] = useState(false);
  const [range, setRange] = useState<{ id: string; a: number; b: number } | null>(null);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const live = useRef<Gesture | null>(null);
  const tapped = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  const beat = 60 / project.bpm;
  const locked = studio.recordState !== 'idle';
  const selected = project.tracks.find((t) => t.id === studio.selectedId);
  // les clips disparus (annulation, suppression de piste) sortent de la sélection
  const ids = picked.filter((id) => findClip(project, id));
  const single = ids.length === 1 ? findClip(project, ids[0]) : null;
  const zone = range && ids.length === 1 && ids[0] === range.id && single ? range : null;

  const place = (t: number) => Math.max(0, snap ? Math.round(t / beat) * beat : t);

  // Aperçu pendant un geste : le projet n'est modifié qu'au relâchement (une seule étape d'annulation).
  const shown = gesture?.kind === 'move' ? moveClips(project, gesture.ids, gesture.dt)
    : gesture?.kind === 'trim' ? replaceClip(project, gesture.next) : project;

  const length = Math.max(30, projectEnd(shown) + 10, position + 5);
  const width = length * zoom;
  const barSeconds = beat * 4;
  const every = Math.max(1, Math.ceil(46 / (barSeconds * zoom)));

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

  /** Change le zoom en gardant le curseur de lecture au même endroit de l'écran. */
  const zoomTo = (next: number) => {
    const value = Math.round(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, next)));
    const el = scroller.current;
    if (el) {
      const offset = position * zoom - el.scrollLeft;
      requestAnimationFrame(() => { el.scrollLeft = Math.max(0, position * value - offset); });
    }
    setZoom(value);
  };

  const at = place(position);
  const under = (c: Clip) => at - c.start >= MIN_CLIP && clipEnd(c) - at >= MIN_CLIP;
  const splittable = ids.filter((id) => under(findClip(project, id)!.clip));

  const doSplit = () => {
    const result = split(project, splittable, at);
    studio.edit(() => result.project);
    setRange(null);
    if (result.created.length) setPicked(result.created);
  };
  const doDuplicate = () => {
    const result = duplicate(project, ids);
    studio.edit(() => result.project);
    setRange(null);
    setPicked(result.created);
  };
  const doDelete = () => { studio.edit((p) => removeClips(p, ids)); setPicked([]); setRange(null); };
  const doLane = (delta: number) => {
    studio.edit((p) => moveClips(p, ids, 0, delta));
    const target = single && project.tracks[project.tracks.indexOf(single.track) + delta];
    if (target) studio.setSelected(target.id);
  };
  const doNudge = (seconds: number, target = ids) => studio.edit((p) => moveClips(p, target, seconds));
  // dans le panneau : la sélection, sinon tous les clips de la piste choisie
  const nudged = ids.some((id) => selected?.clips.some((c) => c.id === id)) ? ids : selected?.clips.map((c) => c.id) ?? [];
  const startRange = () => {
    if (!single) return;
    const c = single.clip;
    const inside = position > c.start && position < clipEnd(c);
    const a = inside ? position : c.start + c.duration / 3;
    setRange({ id: c.id, a, b: Math.min(clipEnd(c), a + Math.max(MIN_CLIP, Math.min(c.duration / 3, 90 / zoom))) });
  };
  const doCut = () => {
    if (!zone) return;
    studio.edit((p) => cutRange(p, zone.id, zone.a, zone.b));
    setRange(null);
    setPicked([]);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).matches('textarea, input') || tools || doomed || locked) return;
      const mod = e.ctrlKey || e.metaKey;
      if ((e.key === 'Delete' || e.key === 'Backspace') && ids.length) { e.preventDefault(); if (zone) doCut(); else doDelete(); }
      else if (mod && e.key.toLowerCase() === 'd' && ids.length) { e.preventDefault(); doDuplicate(); }
      else if (!mod && e.key.toLowerCase() === 's' && splittable.length) doSplit();
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && ids.length) { e.preventDefault(); doNudge((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 0.01)); }
      else if (e.key === 'Escape') { setRange(null); setPicked([]); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  const timeAt = (e: { clientX: number; currentTarget: Element }) => {
    const area = e.currentTarget.closest('.area')!;
    return Math.max(0, (e.clientX - area.getBoundingClientRect().left) / zoom);
  };

  const begin = (e: ReactPointerEvent<HTMLElement>, next: Gesture) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    live.current = next;
    setGesture(next);
  };

  const onClipDown = (e: ReactPointerEvent<HTMLElement>, track: Track, clip: Clip) => {
    tapped.current = false;
    if (locked || !movable || e.button > 0) return;
    const already = ids.includes(clip.id);
    const additive = multi || e.shiftKey || e.ctrlKey || e.metaKey;
    // au doigt, on ne glisse qu'un clip déjà sélectionné : sinon le geste fait défiler
    if (e.pointerType !== 'mouse' && !already) return;
    if (additive && !already) return;
    const group = already ? ids : [clip.id];
    if (!already) { setPicked(group); studio.setSelected(track.id); }
    begin(e, { kind: 'move', pointer: e.pointerId, id: clip.id, x: e.clientX, y: e.clientY, ids: group, lane: project.tracks.indexOf(track), moved: false, dt: 0, dl: 0, collapse: false });
  };

  /** Simple toucher d'un clip : sélection, et le curseur vient à l'endroit touché. */
  const onClipTap = (e: { clientX: number; currentTarget: Element; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }, track: Track, clip: Clip) => {
    if (tapped.current) { tapped.current = false; return; }
    studio.setSelected(track.id);
    if (multi || e.shiftKey || e.ctrlKey || e.metaKey) {
      setPicked(ids.includes(clip.id) ? ids.filter((id) => id !== clip.id) : [...ids, clip.id]);
    } else {
      setPicked([clip.id]);
      if (engine.state !== 'playing' && !locked) void studio.seek(timeAt(e));
    }
    setRange(null);
  };

  const onMove = (e: ReactPointerEvent<HTMLElement>) => {
    const g = live.current;
    if (!g || g.pointer !== e.pointerId) return;
    let next: Gesture = g;
    if (g.kind === 'move') {
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.moved && Math.hypot(dx, dy) < 6) return;
      const lane = scroller.current?.querySelector<HTMLElement>('.lane:not(.ruler)');
      const anchor = findClip(project, g.id)!.clip;
      next = { ...g, moved: true, dt: place(anchor.start + dx / zoom) - anchor.start, dl: Math.round(dy / (lane?.offsetHeight || 118)) };
    } else if (g.kind === 'trim') {
      const source = engine.buffers.get(g.clip.assetId);
      const edge = g.edge === 'start' ? g.clip.start : clipEnd(g.clip);
      const time = place(edge + (e.clientX - g.x) / zoom);
      next = { ...g, next: trimEdge(g.clip, g.edge, time, source?.duration ?? g.clip.trim + g.clip.duration) };
    } else if (zone && single) {
      const t = place(g.from + (e.clientX - g.x) / zoom);
      const c = single.clip;
      setRange(g.edge === 'a'
        ? { ...zone, a: Math.max(c.start, Math.min(t, zone.b - MIN_CLIP)) }
        : { ...zone, b: Math.min(clipEnd(c), Math.max(t, zone.a + MIN_CLIP)) });
    }
    live.current = next;
    setGesture(next);
  };

  const onUp = (e: ReactPointerEvent<HTMLElement>) => {
    const g = live.current;
    if (!g || g.pointer !== e.pointerId) return;
    live.current = null;
    setGesture(null);
    if (e.type !== 'pointerup') return;
    if (g.kind === 'move' && g.moved) {
      tapped.current = true;
      setRange(null);
      studio.edit((p) => moveClips(p, g.ids, g.dt, g.dl));
      const from = project.tracks[g.lane + g.dl];
      if (from && g.dl) studio.setSelected(from.id);
    } else if (g.kind === 'trim') {
      if (Math.abs(e.clientX - g.x) >= 4) {
        if (g.next.start !== g.clip.start || g.next.duration !== g.clip.duration) studio.edit((p) => replaceClip(p, g.next));
        return;
      }
      // simple toucher d'une poignée qui recouvre le clip voisin : on sélectionne le voisin
      const time = timeAt(e);
      const track = project.tracks.find((t) => t.clips.some((c) => c.id === g.clip.id));
      const other = track?.clips.find((c) => c.id !== g.clip.id && time >= c.start && time < clipEnd(c));
      if (other) onClipTap(e, track!, other);
    }
  };

  /** de combien de pistes un clip en cours de glissement est décalé (le DOM ne bouge pas : le doigt reste accroché) */
  const dragged = (id: string) => {
    if (gesture?.kind !== 'move' || !gesture.ids.includes(id)) return 0;
    const all = gesture.ids.map((x) => project.tracks.findIndex((t) => t.clips.some((c) => c.id === x)));
    return Math.max(-Math.min(...all), Math.min(gesture.dl, project.tracks.length - 1 - Math.max(...all)));
  };

  const gestureProps = { onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp };

  const handle = (side: 'start' | 'end', x: number, label: string, down: (e: ReactPointerEvent<HTMLElement>) => void, nudge: (s: number) => void, kind = '') => (
    <div className={`handle ${side} ${kind} ${side === 'start' && x < 30 ? 'inside' : ''}`} role="slider" tabIndex={0} aria-label={label} aria-valuenow={Math.round((x / zoom) * 100) / 100}
      style={{ left: x }} onPointerDown={down} {...gestureProps}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        e.stopPropagation();
        nudge((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 0.05));
      }}><i /></div>
  );

  const trimBy = (edge: 'start' | 'end', seconds: number) => {
    if (!single) return;
    const c = single.clip;
    const source = engine.buffers.get(c.assetId)?.duration ?? c.trim + c.duration;
    studio.edit((p) => replaceClip(p, trimEdge(c, edge, (edge === 'start' ? c.start : clipEnd(c)) + seconds, source)));
  };

  const lanes = ids.map((id) => project.tracks.indexOf(findClip(project, id)!.track));

  return (
    <>
      <div className="editbar">
        <button className="square" aria-label="Annuler" title="Annuler (Ctrl+Z)" disabled={!studio.canUndo || locked} onClick={() => { setRange(null); studio.undo(); }}><Icon name="undo" /></button>
        <button className="square" aria-label="Rétablir" title="Rétablir (Ctrl+Maj+Z)" disabled={!studio.canRedo || locked} onClick={() => { setRange(null); studio.redo(); }}><Icon name="redo" /></button>
        <button className={`btn ${multi ? 'on' : ''}`} aria-pressed={multi} onClick={() => { setMulti(!multi); setRange(null); if (multi) setPicked(ids.slice(0, 1)); }}>Sélection multiple</button>
        <span className="grow" />
        <button className="square" aria-label="Zoom arrière" disabled={zoom <= ZOOM_MIN} onClick={() => zoomTo([...ZOOMS].reverse().find((z) => z < zoom) ?? ZOOM_MIN)}><Icon name="zoomOut" /></button>
        <button className="square" aria-label="Zoom avant" disabled={zoom >= ZOOM_MAX} onClick={() => zoomTo(ZOOMS.find((z) => z > zoom) ?? ZOOM_MAX)}><Icon name="zoomIn" /></button>
      </div>
      {zone ? (
        <div className="clipbar zoning" role="toolbar" aria-label="Zone à supprimer">
          <span>Ajustez les deux repères rouges · {(zone.b - zone.a).toFixed(2)} s</span>
          <button className="btn delete" disabled={locked} onClick={doCut}>Supprimer la zone</button>
          <button className="btn" onClick={() => setRange(null)}>Fermer la zone</button>
        </div>
      ) : (
        <div className="clipbar" role="toolbar" aria-label="Montage">
          <button disabled={locked || !splittable.length} onClick={doSplit}><Icon name="cut" />Couper</button>
          <button disabled={locked || !single} onClick={startRange}><Icon name="range" />Zone</button>
          <button disabled={locked || !ids.length} onClick={doDuplicate}><Icon name="copy" />Dupliquer</button>
          <button aria-label="Vers la piste du dessus" disabled={locked || !ids.length || Math.min(...lanes) <= 0} onClick={() => doLane(-1)}><Icon name="up" />Piste</button>
          <button aria-label="Vers la piste du dessous" disabled={locked || !ids.length || Math.max(...lanes) >= project.tracks.length - 1} onClick={() => doLane(1)}><Icon name="down" />Piste</button>
          <button className="danger" aria-label="Supprimer la sélection" disabled={locked || !ids.length} onClick={doDelete}><Icon name="trash" />Effacer</button>
        </div>
      )}
      <p className="note edit-hint" role="status">
        {!ids.length ? 'Touchez un clip pour le sélectionner : le curseur blanc se place à cet endroit.'
          : ids.length > 1 ? `${ids.length} clips sélectionnés`
          : `1 clip · ${single!.clip.start.toFixed(2)} s → ${clipEnd(single!.clip).toFixed(2)} s · glissez-le, ou tirez ses bords`}
      </p>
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
          {shown.tracks.map((t, lane) => (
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
                if (e.target !== e.currentTarget) return;
                if (!multi) setPicked([]);
                setRange(null);
                void studio.seek((e.clientX - e.currentTarget.getBoundingClientRect().left) / zoom);
              }}>
                {t.clips.map((c) => {
                  const on = ids.includes(c.id);
                  return (
                    <div key={c.id} data-clip={c.id} className={`clip ${on ? 'on' : ''} ${on && movable ? '' : 'fixed'}`} tabIndex={0} role="button" aria-pressed={on}
                      aria-label={`Clip de ${t.name} à ${c.start.toFixed(1)} secondes`}
                      style={{ left: c.start * zoom, width: Math.max(4, c.duration * zoom), ...(dragged(c.id) ? { transform: `translateY(${dragged(c.id) * 100}%)`, top: 0, bottom: 0, zIndex: 5 } : {}) }}
                      onPointerDown={(e) => onClipDown(e, project.tracks[lane], c)} {...gestureProps}
                      onClick={(e) => onClipTap(e, t, c)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { setPicked([c.id]); studio.setSelected(t.id); } }}>
                      <Waveform clip={c} width={c.duration * zoom} color={t.color} />
                    </div>
                  );
                })}
                {!t.clips.length && <span className="hint">Piste vide · enregistrez ici</span>}
                {zone && single!.track.id === t.id && (
                  <>
                    <div className="zone" style={{ left: zone.a * zoom, width: Math.max(2, (zone.b - zone.a) * zoom) }} />
                    {handle('start', zone.a * zoom, 'Début de la zone', (e) => begin(e, { kind: 'range', pointer: e.pointerId, edge: 'a', x: e.clientX, from: zone.a }),
                      (s) => setRange({ ...zone, a: Math.max(single!.clip.start, Math.min(zone.a + s, zone.b - MIN_CLIP)) }), 'red')}
                    {handle('end', zone.b * zoom, 'Fin de la zone', (e) => begin(e, { kind: 'range', pointer: e.pointerId, edge: 'b', x: e.clientX, from: zone.b }),
                      (s) => setRange({ ...zone, b: Math.min(clipEnd(single!.clip), Math.max(zone.b + s, zone.a + MIN_CLIP)) }), 'red')}
                  </>
                )}
                {!zone && movable && !locked && ids.length === 1 && t.clips.filter((c) => c.id === ids[0]).map((c) => (
                  <div key={c.id} className="handles">
                    {handle('start', c.start * zoom, 'Bord gauche du clip', (e) => begin(e, { kind: 'trim', pointer: e.pointerId, edge: 'start', clip: single!.clip, x: e.clientX, next: single!.clip }), (s) => trimBy('start', s))}
                    {handle('end', clipEnd(c) * zoom, 'Bord droit du clip', (e) => begin(e, { kind: 'trim', pointer: e.pointerId, edge: 'end', clip: single!.clip, x: e.clientX, next: single!.clip }), (s) => trimBy('end', s))}
                  </div>
                ))}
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
            {nudged.length > 0 && (
              <div className="nudge">
                <span>Décaler {nudged.length} clip{nudged.length > 1 ? 's' : ''} de « {selected?.name} »{nudged.length === 1 ? ` (à ${findClip(project, nudged[0])!.clip.start.toFixed(2)} s)` : ''}</span>
                <div>
                  {[-100, -10, 10, 100].map((ms) => (
                    <button key={ms} className="btn" disabled={locked} onClick={() => doNudge(ms / 1000, nudged)}>{ms > 0 ? '+' : '−'}{Math.abs(ms)} ms</button>

                  ))}
                </div>
              </div>
            )}
            <label className="switch"><span><b>Aimanter aux temps</b><small>Cale les blocs sur le tempo</small></span>
              <input type="checkbox" role="switch" checked={snap} onChange={(e) => setSnap(e.target.checked)} /></label>
            <label className="switch"><span><b>Déplacer les blocs</b><small>Désactivé : clips verrouillés</small></span>
              <input type="checkbox" role="switch" checked={movable} onChange={(e) => setMovable(e.target.checked)} /></label>
            <Slider label="Zoom de la timeline" min={ZOOM_MIN} max={ZOOM_MAX} step={1} value={zoom} onChange={zoomTo} />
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
          « {doomed.name} » et ses clips seront retirés. Le bouton « Annuler » permet de revenir en arrière.
        </Confirm>
      )}
    </>
  );
}
