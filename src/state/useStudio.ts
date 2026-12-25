import { useCallback, useEffect, useRef, useState } from 'react';
import { CHAIN_DELAY } from '../audio/effects';
import { engine, tuningSignature } from '../audio/engine';
import { stopMonitor } from '../audio/monitor';
import { micErrorMessage, startRecording, type CaptureMode, type Recording } from '../audio/recorder';
import { saveMix } from '../platform';
import { repository } from '../storage';
import { newProject, newTrack, uid, type Project, type Track } from '../types';

export type RecordState = 'idle' | 'starting' | 'recording' | 'saving';

/** État de l'application et actions ; les composants restent purement visuels. */
export function useStudio() {
  const [project, setProject] = useState<Project | null>(null);
  const [recents, setRecents] = useState<Project[]>([]);
  const [selectedId, setSelected] = useState<string>('');
  const [recordState, setRecordState] = useState<RecordState>('idle');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');
  const [saved, setSaved] = useState(true);
  const [captureMode, setCaptureMode] = useState<CaptureMode | ''>('');
  const [latencyMs, setLatency] = useState(() => {
    try { return Number(localStorage.getItem('ps-latency')) || 0; } catch { return 0; }
  });
  /** avancement du calcul de la correction de justesse, null au repos */
  const [tuning, setTuning] = useState<number | null>(null);
  /** redessine l'écran quand un nouveau calcul est disponible */
  const [, setTunedVersion] = useState(0);
  const ref = useRef<Project | null>(null);
  /** vrai du clic sur « Enregistrer » jusqu'à la fin de la sauvegarde de la prise */
  const taking = useRef(false);
  const recording = useRef<{ rec: Recording; trackId: string; from: number; when: number } | null>(null);
  const timer = useRef<number>();
  const loading = useRef(0);

  const persist = useCallback(async () => {
    window.clearTimeout(timer.current);
    if (!ref.current) return;
    try {
      await repository.save(ref.current);
      setSaved(true);
    } catch {
      setMessage('Sauvegarde impossible : l’espace de stockage est peut-être plein.');
    }
  }, []);

  const commit = useCallback((next: Project | null, dirty = true) => {
    ref.current = next;
    setProject(next);
    if (next) engine.sync(next);
    if (dirty && next) {
      setSaved(false);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void persist(), 500);
    }
  }, [persist]);

  const update = useCallback((change: (p: Project) => Project) => {
    if (ref.current) commit({ ...change(ref.current), updatedAt: Date.now() });
  }, [commit]);

  const updateTrack = useCallback((id: string, change: Partial<Track> | ((t: Track) => Track)) => {
    update((p) => ({
      ...p,
      tracks: p.tracks.map((t) => (t.id !== id ? t : typeof change === 'function' ? change(t) : { ...t, ...change })),
    }));
  }, [update]);

  const refreshRecents = useCallback(async () => {
    try { setRecents(await repository.list()); } catch { setRecents([]); }
  }, []);

  useEffect(() => { void refreshRecents(); }, [refreshRecents]);

  useEffect(() => {
    const flush = () => { if (document.visibilityState === 'hidden') void persist(); };
    const leave = () => void persist();
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', leave);
    };
  }, [persist]);

  // Recalcule la voix corrigée après un réglage, puis reprend la lecture avec elle.
  const signature = project ? tuningSignature(project) : '';
  const played = useRef('');
  useEffect(() => {
    const id = ref.current?.id;
    const timeout = window.setTimeout(async () => {
      const p = ref.current;
      if (!p || taking.current) return;
      try {
        await engine.prepare(p, setTuning);
        setTunedVersion((v) => v + 1);
        if (ref.current?.id === id && tuningSignature(ref.current!) === signature) {
          if (played.current !== signature && engine.state === 'playing') await engine.seek(engine.position(), ref.current!);
          played.current = signature;
        }
      } catch {
        setMessage('La correction de justesse a échoué sur cet appareil.');
      }
      setTuning(null);
    }, 350);
    return () => window.clearTimeout(timeout);
  }, [signature]);

  const openProject = useCallback(async (id: string): Promise<boolean> => {
    if (taking.current) return false;
    const token = ++loading.current;
    await persist();
    engine.stop();
    const p = await repository.get(id).catch(() => undefined);
    if (!p || token !== loading.current) return false;
    setBusy('Chargement du projet…');
    let missing = 0;
    for (const t of p.tracks) {
      if (!t.clip || engine.buffers.has(t.clip.assetId)) continue;
      try {
        const blob = await repository.getAsset(t.clip.assetId);
        if (!blob) throw new Error('absent');
        engine.buffers.set(t.clip.assetId, await engine.decode(await blob.arrayBuffer()));
      } catch { missing++; }
    }
    setBusy('');
    commit(p, false);
    setSaved(true);
    setSelected(p.tracks[0]?.id ?? '');
    setMessage(missing ? `${missing} fichier(s) audio introuvable(s) dans ce navigateur.` : '');
    try { localStorage.setItem('ps-last', p.id); } catch { /* facultatif */ }
    return true;
  }, [commit, persist]);

  const createProject = useCallback(async (name?: string) => {
    if (taking.current) return;
    await persist();
    void navigator.storage?.persist?.().catch(() => false);
    const p = newProject(name || `Projet ${new Date().toLocaleDateString('fr-FR')}`);
    try { await repository.save(p); }
    catch { setMessage('Impossible de créer le projet : stockage plein ou bloqué.'); return; }
    await openProject(p.id);
    await refreshRecents();
  }, [openProject, persist, refreshRecents]);

  const deleteProject = useCallback(async (p: Project) => {
    if (ref.current?.id === p.id) {
      if (taking.current) return;
      window.clearTimeout(timer.current);
      engine.stop();
      commit(null, false);
    }
    await repository.remove(p);
    await refreshRecents();
  }, [commit, refreshRecents]);

  /** Ajoute un audio : remplit la piste vide choisie, sinon crée une piste. */
  const addAudio = useCallback(async (blob: Blob, buffer: AudioBuffer, name: string,
    opts: { start?: number; trim?: number; trackId?: string } = {}) => {
    const assetId = uid();
    engine.buffers.set(assetId, buffer);
    try { await repository.saveAsset(assetId, blob); }
    catch { setMessage('Audio chargé, mais non sauvegardé (stockage plein ?).'); }
    const trim = Math.min(opts.trim ?? 0, Math.max(0, buffer.duration - 0.05));
    const clip = { assetId, start: opts.start ?? 0, trim, duration: buffer.duration - trim };
    let id = '';
    update((p) => {
      const target = p.tracks.find((t) => t.id === opts.trackId && !t.clip);
      if (target) {
        id = target.id;
        return { ...p, tracks: p.tracks.map((t) => (t === target ? { ...t, clip } : t)) };
      }
      const track = { ...newTrack(p.tracks.length, name), clip };
      id = track.id;
      return { ...p, tracks: [...p.tracks, track] };
    });
    setSelected(id);
  }, [update]);

  const importFiles = useCallback(async (files: FileList | File[], asInstrumental = false) => {
    if (taking.current) { setMessage('Terminez la prise avant d’importer.'); return; }
    const list = Array.from(files);
    if (!ref.current) await createProject(list[0]?.name.replace(/\.[^.]+$/, ''));
    const projectId = ref.current?.id;
    const failed: string[] = [];
    for (const file of list) {
      setBusy(`Import de ${file.name}…`);
      try {
        const buffer = await engine.decode(await file.arrayBuffer());
        if (ref.current?.id !== projectId) break;
        const name = asInstrumental ? 'Instrumental' : file.name.replace(/\.[^.]+$/, '').slice(0, 40);
        await addAudio(file, buffer, name);
      } catch { failed.push(file.name); }
    }
    setBusy('');
    // Après une instrumentale, la piste vide (« Voix ») est prête pour la prise.
    const empty = ref.current?.tracks.find((t) => !t.clip);
    if (asInstrumental && empty) setSelected(empty.id);
    if (failed.length) setMessage(`Format audio non pris en charge : ${failed.join(', ')}. Essayez WAV ou MP3.`);
    if (ref.current && engine.state === 'playing') await engine.seek(engine.position(), ref.current);
  }, [addAudio, createProject]);

  const stop = useCallback(async () => {
    const current = recording.current;
    if (!current) { engine.stop(); return; }
    recording.current = null;
    setRecordState('saving');
    const ctx = engine.context();
    // Latence de sortie (ce que le chanteur entend en retard) lue avant l'arrêt.
    const output = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    engine.stop();
    try {
      const { buffer, blob } = await current.rec.stop();
      const offset = current.when - current.rec.startedAt + output + current.rec.inputLatency + CHAIN_DELAY + latencyMs / 1000;
      await addAudio(blob, buffer, `Prise ${(ref.current?.tracks.length ?? 0) + 1}`, {
        // offset < 0 : la capture a commencé après la lecture, on décale le bloc.
        start: current.from + Math.max(0, -offset), trim: Math.max(0, offset), trackId: current.trackId,
      });
      setCaptureMode(current.rec.mode);
    } catch {
      setMessage('La prise est vide ou illisible. Réessayez.');
    }
    taking.current = false;
    setRecordState('idle');
  }, [addAudio, latencyMs]);

  const record = useCallback(async () => {
    const p = ref.current;
    if (!p || taking.current) return;
    taking.current = true;
    stopMonitor();
    setMessage('');
    setRecordState('starting');
    if (engine.state === 'playing') engine.pause();
    const from = engine.position();
    let rec: Recording | undefined;
    try {
      const ctx = engine.context();
      void ctx.resume(); // dans le geste de l'utilisateur (nécessaire sur iOS)
      await engine.prepare(ref.current!); // avant le micro : pas d'attente pendant la prise
      rec = await startRecording(ctx);
      const when = await engine.play(ref.current!);
      const tracks = ref.current!.tracks;
      const target = tracks.find((t) => t.id === selectedId && !t.clip) ?? tracks.find((t) => !t.clip);
      recording.current = { rec, trackId: target?.id ?? '', from, when };
      setRecordState('recording');
    } catch (e) {
      void rec?.stop().catch(() => undefined);
      engine.stop();
      taking.current = false;
      setRecordState('idle');
      setMessage(micErrorMessage(e));
    }
  }, [selectedId]);

  const changeLatency = useCallback((ms: number) => {
    setLatency(ms);
    try { localStorage.setItem('ps-latency', String(ms)); } catch { /* facultatif */ }
  }, []);

  const playPause = useCallback(async () => {
    if (!ref.current || recordState !== 'idle') return;
    if (engine.state === 'playing') engine.pause();
    else await engine.play(ref.current);
  }, [recordState]);

  const seek = useCallback(async (time: number) => {
    if (ref.current && recordState === 'idle') await engine.seek(time, ref.current);
  }, [recordState]);

  const restart = useCallback(async () => {
    if (ref.current && engine.state === 'playing') await engine.seek(engine.position(), ref.current);
  }, []);

  const addTrack = useCallback(() => {
    const track = newTrack(ref.current?.tracks.length ?? 0);
    update((p) => ({ ...p, tracks: [...p.tracks, track] }));
    setSelected(track.id);
  }, [update]);

  const removeTrack = useCallback(async (id: string) => {
    const track = ref.current?.tracks.find((t) => t.id === id);
    update((p) => ({ ...p, tracks: p.tracks.filter((t) => t.id !== id) }));
    setSelected(ref.current?.tracks[0]?.id ?? '');
    await persist();
    if (track?.clip) await repository.removeAsset(track.clip.assetId);
  }, [persist, update]);

  const exportMix = useCallback(async () => {
    if (!ref.current) return;
    setBusy('Mixage en cours…');
    try {
      const mix = await engine.render(ref.current);
      const result = await saveMix(mix, ref.current.name);
      const cut = engine.lastExportReduction;
      setMessage(cut ? `${result} Niveau baissé de ${cut.toFixed(1)} dB pour éviter la saturation.` : result);
    }
    catch (e) { setMessage((e as Error).message); }
    setBusy('');
  }, []);

  return {
    project, recents, selectedId, setSelected, recordState, message, setMessage, busy, saved,
    update, updateTrack, openProject, createProject, deleteProject, importFiles, record, stop,
    playPause, seek, restart, addTrack, removeTrack, exportMix, refreshRecents,
    captureMode, latencyMs, changeLatency, tuning,
  };
}

export type Studio = ReturnType<typeof useStudio>;
