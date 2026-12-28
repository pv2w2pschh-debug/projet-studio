import { useCallback, useEffect, useRef, useState } from 'react';
import { CHAIN_DELAY } from '../audio/effects';
import { engine, tuningSignature } from '../audio/engine';
import { adlibEffects, voiceEffects, type VoiceSpec } from '../audio/voices';
import { encodeWav } from '../audio/wav';
import { shiftVoice } from '../dsp/harmony';
import type { ScaleId } from '../dsp/scales';
import { stopMonitor } from '../audio/monitor';
import { useRecordingSession } from '../audio/session';
import { micErrorMessage, startRecording, type CaptureMode, type Recording } from '../audio/recorder';
import { saveMix } from '../platform';
import { repository, SaveConflict } from '../storage';
import { closeProjectLock, holdProjectLock, holdTakeLock, openElsewhere, takeHeld, withRecoveryLock } from '../storage/lock';
import { readTake, TakeJournal } from '../audio/journal';
import { TimeoutError, within } from '../within';
import { assetIds, newProject, newTrack, uid, type Project, type Track } from '../types';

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
  /** la dernière tentative de sauvegarde n'a pas abouti */
  const [saveFailed, setSaveFailed] = useState(false);
  const [captureMode, setCaptureMode] = useState<CaptureMode | ''>('');
  const [latencyMs, setLatency] = useState(() => {
    try { return Number(localStorage.getItem('ps-latency')) || 0; } catch { return 0; }
  });
  const stored = (key: string, fallback: number) => {
    try { const v = localStorage.getItem(key); return v === null ? fallback : Number(v); } catch { return fallback; }
  };
  const [click, setClickState] = useState(() => { engine.click = stored('ps-click', 0) === 1; return engine.click; });
  /** nombre de mesures de décompte avant une prise : 0, 1 ou 2 */
  const [countIn, setCountInState] = useState(() => stored('ps-countin', 1));
  /** avancement du calcul de la correction de justesse, null au repos */
  const [tuning, setTuning] = useState<number | null>(null);
  /** redessine l'écran quand un nouveau calcul est disponible */
  const [, setTunedVersion] = useState(0);
  const ref = useRef<Project | null>(null);
  /** vrai du clic sur « Enregistrer » jusqu'à la fin de la sauvegarde de la prise */
  const taking = useRef(false);
  const recording = useRef<{
    rec: Recording; trackId: string; from: number; when: number;
    journal: TakeJournal; unlock: () => Promise<unknown>; latency: number;
  } | null>(null);
  const timer = useRef<number>();
  const loading = useRef(0);
  /** numéro du démarrage de prise en cours ; « Arrêter » le périme */
  const attempt = useRef(0);
  const ending = useRef(false);
  /** audios du projet ouvert qui n'ont pas pu être préparés (à recharger) */
  const unloaded = useRef<string[]>([]);
  const unwatch = useRef<() => void>();
  const interrupted = useRef(false);
  /** historique pour annuler / rétablir (le projet est immuable : on garde des références) */
  const past = useRef<Project[]>([]);
  const future = useRef<Project[]>([]);
  const lastChange = useRef(0);

  /** version stockée sur laquelle s'appuie le projet affiché (null : pas encore enregistré) */
  const baseRev = useRef<number | null>(null);
  /** modifications pas encore enregistrées : un onglet sans modification n'écrit jamais */
  const dirty = useRef(false);
  const changes = useRef(0);
  /** les sauvegardes passent une par une */
  const queue = useRef<Promise<boolean>>(Promise.resolve(true));
  /** fichiers d'origine gardés tant que leur écriture a échoué */
  const unwritten = useRef(new Map<string, Blob>());
  const retry = useRef<number>();
  const failing = useRef(false);
  const flushRef = useRef<() => Promise<boolean>>(async () => true);

  const status = useCallback((ok: boolean) => {
    setSaved(ok);
    setSaveFailed(!ok);
  }, []);

  /** Écrit les audios manquants. `waiting` : à réessayer ; `lost` : introuvables partout. */
  const storeAudio = useCallback(async (p: Project) => {
    let waiting = 0;
    let lost = 0;
    for (const id of assetIds(p)) {
      if (!(await repository.hasAsset(id))) {
        const buffer = engine.buffers.get(id);
        const blob = unwritten.current.get(id) ?? (buffer && encodeWav(buffer));
        if (!blob) { lost++; continue; }
        try { await repository.saveAsset(id, blob); }
        catch { waiting++; continue; }
      }
      unwritten.current.delete(id);
    }
    return { waiting, lost };
  }, []);

  /** Ne jamais écraser une version plus récente : les changements d'ici deviennent une copie. */
  const keepAsCopy = useCallback(async (reason: 'changed' | 'deleted') => {
    const current = ref.current!;
    const copy: Project = { ...current, id: uid(), name: `${current.name} (copie récupérée)`, createdAt: Date.now(), updatedAt: Date.now() };
    const rename = (p: Project) => ({ ...p, id: copy.id, name: copy.name });
    past.current = past.current.map(rename);
    future.current = future.current.map(rename);
    ref.current = copy;
    setProject(copy);
    baseRev.current = null;
    await closeProjectLock();
    holdProjectLock(copy.id);
    try { localStorage.setItem('ps-last', copy.id); } catch { /* facultatif */ }
    setMessage(`Ce projet a été ${reason === 'deleted' ? 'supprimé' : 'modifié'} dans un autre onglet. Vos changements sont dans « ${copy.name} ».`);
  }, []);

  /** vrai si rien ne risque d'être perdu en changeant de projet */
  const save = useCallback(async (): Promise<boolean> => {
    window.clearTimeout(timer.current);
    window.clearTimeout(retry.current);
    if (!ref.current || !dirty.current) return true;
    const again = () => { retry.current = window.setTimeout(() => void flushRef.current(), 8000); };
    const fail = (text: string) => {
      status(false);
      if (!failing.current) setMessage(text);
      failing.current = true;
      again();
      return false;
    };
    try {
      let n = changes.current;
      let p = ref.current;
      // la fiche d'abord (rapide, même si la page se ferme), puis la vérification des audios
      try {
        const rev = await repository.save(p, baseRev.current);
        // le projet a pu être fermé, supprimé ou remplacé pendant l'écriture
        if (ref.current?.id !== p.id) return true;
        baseRev.current = rev;
      } catch (e) {
        if (!(e instanceof SaveConflict) || ref.current?.id !== p.id) throw e;
        await keepAsCopy(e.reason);
        p = ref.current!;
        n = changes.current;
        baseRev.current = await repository.save(p, null);
        void repository.list().then(setRecents, () => undefined);
      }
      const audio = await storeAudio(p);
      if (ref.current?.id !== p.id) return true;
      if (audio.waiting) return fail('Audio non sauvegardé (stockage plein ?). Libérez de l’espace ou exportez en WAV avant de fermer.');
      failing.current = false;
      if (changes.current === n) {
        dirty.current = false;
        // en mémoire seulement, ou audio introuvable : ce n'est pas « sauvegardé »
        status(repository.persistent() && !audio.lost);
      }
      return true;
    } catch (e) {
      return fail(e instanceof TimeoutError
        ? 'Stockage occupé par un autre onglet : nouvel essai automatique. Ne fermez pas la page.'
        : 'Sauvegarde impossible : l’espace de stockage est peut-être plein. Ne fermez pas la page.');
    }
  }, [keepAsCopy, status, storeAudio]);

  const persist = useCallback(() => (queue.current = queue.current.then(save, save)), [save]);
  flushRef.current = persist;

  const commit = useCallback((next: Project | null, isChange = true) => {
    ref.current = next;
    setProject(next);
    if (next) engine.sync(next);
    if (isChange && next) {
      dirty.current = true;
      changes.current++;
      setSaved(false);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void persist(), 500);
    }
  }, [persist]);
  /**
   * `step` : « nouveau » pour une action de montage (toujours une étape d'annulation),
   * sinon les changements rapprochés (curseur que l'on glisse) forment une seule étape.
   */
  const update = useCallback((change: (p: Project) => Project, step: 'merge' | 'new' = 'merge') => {
    const before = ref.current;
    if (!before) return;
    const after = change(before);
    if (after === before) return;
    const now = Date.now();
    if (step === 'new' || now - lastChange.current > 700 || !past.current.length) {
      past.current.push(before);
      if (past.current.length > 100) past.current.shift();
    }
    lastChange.current = step === 'new' ? 0 : now;
    future.current = [];
    commit({ ...after, assets: [...new Set([...(before.assets ?? []), ...assetIds(before), ...assetIds(after)])], updatedAt: now });
  }, [commit]);

  const restart = useCallback(async () => {
    if (ref.current && engine.state === 'playing') await engine.seek(engine.position(), ref.current);
  }, []);
  const bpm = project?.bpm;
  useEffect(() => { if (!taking.current) void restart(); }, [bpm]);

  /** Action de montage : une étape d'annulation, et la lecture reprend avec le nouvel agencement. */
  const edit = useCallback((change: (p: Project) => Project) => {
    if (taking.current) return;
    update(change, 'new');
    void restart();
  }, [update, restart]);

  const travel = useCallback((from: { current: Project[] }, to: { current: Project[] }) => {
    const current = ref.current;
    if (!current || taking.current) return;
    const target = from.current.pop();
    if (!target) return;
    to.current.push(current);
    lastChange.current = 0;
    commit({ ...target, assets: current.assets, updatedAt: Date.now() });
    setSelected((id) => (target.tracks.some((t) => t.id === id) ? id : target.tracks[0]?.id ?? ''));
    void restart();
  }, [commit, restart]);
  const undo = useCallback(() => travel(past, future), [travel]);
  const redo = useCallback(() => travel(future, past), [travel]);

  const updateTrack = useCallback((id: string, change: Partial<Track> | ((t: Track) => Track)) => {
    update((p) => ({
      ...p,
      tracks: p.tracks.map((t) => (t.id !== id ? t : typeof change === 'function' ? change(t) : { ...t, ...change })),
    }));
  }, [update]);

  /** la liste des projets n'est « vide » qu'après une réponse du stockage */
  const [library, setLibrary] = useState<'loading' | 'ready' | 'busy'>('loading');
  const relist = useRef<number>();
  const refreshRecents = useCallback(async () => {
    window.clearTimeout(relist.current);
    try {
      setRecents(await repository.list());
      setLibrary('ready');
    } catch {
      setLibrary('busy');
      relist.current = window.setTimeout(() => void refreshRecents(), 4000);
    }
  }, []);

  useEffect(() => { void refreshRecents(); }, [refreshRecents]);

  useEffect(() => {
    const keep = () => { recording.current?.journal.flush(); void persist(); };
    const flush = () => {
      if (document.visibilityState !== 'hidden') return;
      keep();
      // hors prise, un onglet caché sur téléphone rend le micro et l'audio aux autres
      if (!taking.current && matchMedia('(pointer: coarse)').matches) { stopMonitor(); engine.rest(); }
    };
    const leave = keep;
    const warn = (e: BeforeUnloadEvent) => { if (failing.current) e.preventDefault(); };
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', leave);
    window.addEventListener('beforeunload', warn);
    return () => {
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', leave);
      window.removeEventListener('beforeunload', warn);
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
    if (!(await persist()) && ref.current) {
      if (ref.current.id === id) return true;
      setMessage('Le projet actuel n’est pas encore sauvegardé : impossible d’en ouvrir un autre.');
      return false;
    }
    const token = ++loading.current;
    const before = changes.current;
    engine.stop();
    let unreachable = false;
    const p = await repository.get(id).catch(() => { unreachable = true; return undefined; });
    if (unreachable) setMessage('Stockage occupé : fermez les autres onglets du studio, puis réessayez.');
    if (!p || token !== loading.current) return false;
    setBusy('Chargement du projet…');
    past.current = [];
    future.current = [];
    // l'historique repart de zéro : les audios qui ne servent plus peuvent être effacés
    // sauf si le projet est ouvert dans un autre onglet, qui peut encore les rétablir
    const used = assetIds(p);
    await closeProjectLock();
    if (!(await openElsewhere(p.id))) {
      await repository.removeUnused((p.assets ?? []).filter((id) => !used.includes(id))).catch(() => undefined);
      p.assets = used;
    }
    holdProjectLock(p.id);
    let missing = 0;
    let late = 0;
    for (const assetId of used) {
      if (engine.buffers.has(assetId)) continue;
      // après un premier appel sans réponse, on n'attend pas les suivants
      if (late) { late++; continue; }
      try {
        const blob = await repository.getAsset(assetId);
        if (!blob) throw new Error('absent');
        engine.buffers.set(assetId, await within(engine.decode(await blob.arrayBuffer()), 15000));
      } catch (e) {
        if (e instanceof TimeoutError) late++;
        else missing++;
      }
    }
    if (late) engine.reset();
    unloaded.current = late ? used.filter((id) => !engine.buffers.has(id)) : [];
    await queue.current;
    if (token !== loading.current) return false;
    if (taking.current || changes.current !== before) {
      // modifié ou en prise pendant le chargement : on ne remplace pas ce qui est à l'écran
      if (taking.current || ref.current?.id === p.id || !(await persist())) { setBusy(''); return false; }
    }
    setBusy('');
    commit(p, false);
    baseRev.current = p.rev ?? 0;
    dirty.current = false;
    failing.current = false;
    unwritten.current.clear();
    status(repository.persistent() && !missing);
    setSelected(p.tracks[0]?.id ?? '');
    setMessage(missing ? `${missing} fichier(s) audio introuvable(s) dans ce navigateur.`
      : late ? `${late} audio(s) pas encore chargé(s) : retournez aux projets et rouvrez celui-ci.` : '');
    try { localStorage.setItem('ps-last', p.id); } catch { /* facultatif */ }
    delegated.current = false;
    await recoverRef.current().catch(() => undefined);
    // un autre onglet a rangé (ou range) une prise pendant ce chargement : on reprend sa version
    const stored = await repository.revision(p.id).catch(() => null);
    if (delegated.current || (!dirty.current && stored !== null && stored !== baseRev.current)) {
      window.setTimeout(() => window.dispatchEvent(new Event('focus')), delegated.current ? 2000 : 0);
    }
    return true;
  }, [commit, persist, status]);

  // Retour sur un onglet : s'il n'a rien à enregistrer, il reprend la version la plus récente.
  useEffect(() => {
    const refresh = async () => {
      const p = ref.current;
      if (document.visibilityState !== 'visible' || !p || dirty.current || taking.current) return;
      await queue.current;
      const rev = await repository.revision(p.id).catch(() => undefined);
      if (rev === undefined || ref.current?.id !== p.id || dirty.current || taking.current || rev === baseRev.current) return;
      if (rev === null) {
        engine.stop();
        commit(null, false);
        await closeProjectLock();
        setMessage('Ce projet a été supprimé dans un autre onglet.');
      } else if (await openProject(p.id)) setMessage('Projet mis à jour depuis un autre onglet.');
      await refreshRecents();
    };
    const check = () => void refresh();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [commit, openProject, refreshRecents]);

  /** faux si le projet n'a pas pu être créé : on n'y importe alors rien */
  const createProject = useCallback(async (name?: string): Promise<boolean> => {
    if (taking.current) return false;
    if (!(await persist()) && ref.current) {
      setMessage('Le projet actuel n’est pas encore sauvegardé : impossible d’en créer un autre.');
      return false;
    }
    void navigator.storage?.persist?.().catch(() => false);
    const p = newProject(name || `Projet ${new Date().toLocaleDateString('fr-FR')}`);
    try { await repository.save(p, null); }
    catch { setMessage('Impossible de créer le projet : stockage plein ou bloqué.'); return false; }
    const opened = await openProject(p.id);
    await refreshRecents();
    return opened;
  }, [openProject, persist, refreshRecents]);

  const deleteProject = useCallback(async (p: Project) => {
    if (ref.current?.id === p.id) {
      if (taking.current) return;
      window.clearTimeout(timer.current);
      engine.stop();
      commit(null, false);
      dirty.current = false;
      failing.current = false;
      window.clearTimeout(retry.current);
      await queue.current;
      await closeProjectLock();
    }
    for (const take of await repository.takes().catch(() => [])) {
      if (take.projectId === p.id) await repository.dropTake(take.id).catch(() => undefined);
    }
    await repository.remove(p);
    await refreshRecents();
  }, [commit, refreshRecents]);

  /** Ajoute un audio : remplit la piste vide choisie, sinon crée une piste. */
  const addAudio = useCallback(async (blob: Blob, buffer: AudioBuffer, name: string,
    opts: { start?: number; trim?: number; trackId?: string; assetId?: string } = {}) => {
    const assetId = opts.assetId ?? uid();
    engine.buffers.set(assetId, buffer);
    try { await repository.saveAsset(assetId, blob); }
    catch {
      unwritten.current.set(assetId, blob);
      setSaveFailed(true);
      setSaved(false);
    }
    const trim = Math.min(opts.trim ?? 0, Math.max(0, buffer.duration - 0.05));
    const clip = { id: uid(), assetId, start: opts.start ?? 0, trim, duration: buffer.duration - trim };
    let id = '';
    update((p) => {
      const target = p.tracks.find((t) => t.id === opts.trackId && (!t.clips.length || t.adlib));
      if (target) {
        id = target.id;
        return { ...p, tracks: p.tracks.map((t) => (t === target ? { ...t, clips: [...t.clips, clip] } : t)) };
      }
      const track = { ...newTrack(p.tracks.length, name), clips: [clip] };
      id = track.id;
      return { ...p, tracks: [...p.tracks, track] };
    }, 'new');
    setSelected(id);
  }, [update]);

  /** Range dans le projet ouvert les prises écrites mais jamais terminées. Vrai s'il y en avait. */
  const recovering = useRef<Promise<boolean> | null>(null);
  /** un autre onglet range en ce moment une prise interrompue */
  const delegated = useRef(false);
  const salvage = useCallback(async (): Promise<boolean> => {
    const projectId = ref.current?.id;
    if (!projectId) return false;
    const found = (await repository.takes().catch(() => [])).filter((x) => x.projectId === projectId);
    let handled = false;
    for (const info of found) {
      if (recording.current?.journal.info.id === info.id || (await takeHeld(info.id))) continue;
      const open = ref.current;
      if (!open || open.id !== projectId) break;
      const mine = await withRecoveryLock(info.id, async () => {
        // un autre onglet a pu la ranger entre-temps
        if (!(await repository.takes()).some((x) => x.id === info.id)) return;
        handled = true;
        try {
          const already = open.tracks.some((x) => x.clips.some((c) => c.assetId === info.id));
          const take = await readTake(engine.context(), info);
          const trim = Math.max(0, info.offset);
          if (!already && (!take || take.buffer.duration - trim < 0.1)) {
            await repository.dropTake(info.id);
            setMessage('Une prise a été interrompue avant qu’aucun son n’ait été conservé (décompte ou tout début).');
            return;
          }
          if (!already) {
            await addAudio(take!.blob ?? encodeWav(take!.buffer), take!.buffer, 'Prise récupérée',
              { assetId: info.id, trackId: info.trackId, start: info.from + Math.max(0, -info.offset), trim });
          } else if (take && !(await repository.hasAsset(info.id))) {
            // le projet cite déjà cette prise mais son audio n'a pas été écrit
            engine.buffers.set(info.id, take.buffer);
            await repository.saveAsset(info.id, take.blob ?? encodeWav(take.buffer));
          }
          const safe = (await persist()) && (await repository.hasAsset(info.id));
          // tant que ce n'est pas rangé, la copie de la prise reste sur le disque
          if (safe) await repository.dropTake(info.id);
          if (!already && take) {
            const seconds = Math.round(take.buffer.duration - trim);
            const length = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
            setMessage(safe ? `Prise interrompue puis récupérée : ${length} conservées.`
              : `Prise récupérée (${length}) mais pas encore sauvegardée. Exportez en WAV avant de fermer.`);
          }
        } catch {
          setMessage('Une prise interrompue n’a pas encore pu être relue. Elle reste sur l’appareil : rouvrez le projet.');
        }
      });
      if (!mine) { handled = true; delegated.current = true; }
    }
    return handled;
  }, [addAudio, persist]);
  /** une seule récupération à la fois, pour ne jamais ajouter deux fois la même prise */
  const recover = useCallback((): Promise<boolean> => {
    recovering.current ??= salvage().finally(() => { recovering.current = null; });
    return recovering.current;
  }, [salvage]);
  const recoverRef = useRef(recover);
  recoverRef.current = recover;

  const importFiles = useCallback(async (files: FileList | File[], asInstrumental = false) => {
    if (taking.current) { setMessage('Terminez la prise avant d’importer.'); return; }
    const list = Array.from(files);
    if (!ref.current && !(await createProject(list[0]?.name.replace(/\.[^.]+$/, '')))) return;
    const opened = loading.current;
    const failed: string[] = [];
    for (const file of list) {
      setBusy(`Import de ${file.name}…`);
      try {
        const buffer = await within(engine.decode(await file.arrayBuffer()), 30000);
        if (!ref.current || loading.current !== opened) break;
        const name = asInstrumental ? 'Instrumental' : file.name.replace(/\.[^.]+$/, '').slice(0, 40);
        await addAudio(file, buffer, name);
      } catch { failed.push(file.name); }
    }
    setBusy('');
    // Après une instrumentale, la piste vide (« Voix ») est prête pour la prise.
    const empty = ref.current?.tracks.find((t) => !t.clips.length);
    if (asInstrumental && empty) setSelected(empty.id);
    if (failed.length) setMessage(`Format audio non pris en charge : ${failed.join(', ')}. Essayez WAV ou MP3.`);
    if (ref.current && engine.state === 'playing') await engine.seek(engine.position(), ref.current);
  }, [addAudio, createProject]);

  const stop = useCallback(async () => {
    const current = recording.current;
    if (!current) {
      // « Arrêter » pendant « Micro… » : on abandonne le démarrage
      if (taking.current && !ending.current) {
        attempt.current++;
        taking.current = false;
        setRecordState('idle');
      }
      engine.stop();
      return;
    }
    ending.current = true;
    recording.current = null;
    unwatch.current?.();
    const cut = interrupted.current;
    interrupted.current = false;
    if (engine.countInLeft() > 0) {
      engine.stop();
      await current.journal.close();
      await repository.dropTake(current.journal.info.id).catch(() => undefined);
      await current.unlock();
      await within(current.rec.stop(), 15000).catch(() => undefined);
      await engine.seek(current.from, ref.current!);
      taking.current = false;
      ending.current = false;
      setRecordState('idle');
      setMessage(cut ? 'Enregistrement interrompu pendant le décompte : aucune prise.' : 'Prise annulée pendant le décompte.');
      return;
    }
    setRecordState('saving');
    if (cut) setMessage('Prise interrompue : sauvegarde de ce qui a été enregistré…');
    engine.stop();
    current.journal.flush();
    const { info } = current.journal;
    let done = false;
    try {
      const { buffer, blob } = await within(current.rec.stop(), 15000);
      await current.journal.close();
      // la capture de secours peut avoir pris le relais : son début diffère
      const offset = current.when - current.rec.startedAt + current.latency;
      await addAudio(blob, buffer, `Prise ${(ref.current?.tracks.length ?? 0) + 1}`, {
        // offset < 0 : la capture a commencé après la lecture, on décale le bloc.
        start: current.from + Math.max(0, -offset), trim: Math.max(0, offset), trackId: current.trackId, assetId: info.id,
      });
      setCaptureMode(current.rec.mode);
      done = true;
      if (cut) setMessage('Prise interrompue : elle est conservée jusqu’à l’interruption.');
      // écrite tout de suite : le navigateur peut suspendre la page
      if ((await persist()) && (await repository.hasAsset(info.id))) await repository.dropTake(info.id);
    } catch {
      await current.journal.close();
    }
    await current.unlock();
    // l'arrêt a échoué : on repart de ce qui a été écrit pendant la prise
    if (!done && !(await recover().catch(() => false))) {
      setMessage(cut ? 'Enregistrement interrompu : rien n’a pu être récupéré.' : 'La prise est vide ou illisible. Réessayez.');
    }
    taking.current = false;
    ending.current = false;
    setRecordState('idle');
  }, [addAudio, persist, recover]);
  const stopRef = useRef(stop);
  stopRef.current = stop;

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
    const mine = ++attempt.current;
    const abandoned = () => mine !== attempt.current;
    /** referme un démarrage annulé sans couper le micro d'un nouvel essai déjà lancé */
    const discard = async (old: Recording) => {
      await old.stop().catch(() => undefined);
      if (taking.current) useRecordingSession();
    };
    try {
      await engine.wake(); // appelé dans le geste de l'utilisateur (nécessaire sur iOS)
      const ctx = engine.context();
      await engine.prepare(ref.current!); // avant le micro : pas d'attente pendant la prise
      if (abandoned()) return;
      rec = await startRecording(ctx);
      if (abandoned()) { await discard(rec); return; }
      const when = await engine.play(ref.current!, countIn * 4);
      if (abandoned()) { if (!taking.current) engine.stop(); await discard(rec); return; }
      const tracks = ref.current!.tracks;
      const target = tracks.find((t) => t.id === selectedId && (!t.clips.length || t.adlib)) ?? tracks.find((t) => !t.clips.length);
      const trackId = target?.id ?? '';
      // tout ce qui fixe la place de la prise est noté dès maintenant, au cas où la page disparaît
      const latency = (ctx.outputLatency || 0) + (ctx.baseLatency || 0) + rec.inputLatency + CHAIN_DELAY + engine.limiterDelay() + latencyMs / 1000;
      const info = { id: uid(), projectId: ref.current!.id, trackId, from, offset: latency, rate: ctx.sampleRate };
      const journal = new TakeJournal(info, () => setMessage('Attention : cette prise ne peut pas être protégée (stockage plein ?). Restez dans Safari jusqu’à la fin.'));
      recording.current = { rec, trackId, from, when, journal, latency, unlock: holdTakeLock(info.id) };
      const take = rec;
      // le début réel de la capture n'est connu qu'au premier échantillon
      let dated = false;
      take.tap?.((captured) => {
        if (!dated) { dated = true; info.offset = when - take.startedAt + latency; }
        journal.push(captured);
      });
      setRecordState('recording');
      interrupted.current = false;
      unwatch.current = rec.watch?.(() => { interrupted.current = true; void stopRef.current(); });
    } catch (e) {
      void rec?.stop().catch(() => undefined);
      if (abandoned()) return;
      engine.stop();
      if (e instanceof TimeoutError) engine.reset();
      taking.current = false;
      setRecordState('idle');
      setMessage(micErrorMessage(e));
    }
  }, [selectedId, countIn, latencyMs]);

  const toggleClick = useCallback(() => {
    const on = !engine.click;
    engine.context().resume().catch(() => undefined);
    engine.setClick(on, ref.current);
    setClickState(on);
    try { localStorage.setItem('ps-click', on ? '1' : '0'); } catch { /* facultatif */ }
  }, []);
  const changeCountIn = useCallback((bars: number) => {
    setCountInState(bars);
    try { localStorage.setItem('ps-countin', String(bars)); } catch { /* facultatif */ }
  }, []);

  const changeLatency = useCallback((ms: number) => {
    setLatency(ms);
    try { localStorage.setItem('ps-latency', String(ms)); } catch { /* facultatif */ }
  }, []);

  const playPause = useCallback(async () => {
    if (!ref.current || recordState !== 'idle') return;
    if (engine.state === 'playing') engine.pause();
    else await engine.play(ref.current).catch(() => setMessage('L’audio ne répond pas. Touchez de nouveau « Lire ».'));
  }, [recordState]);

  const seek = useCallback(async (time: number) => {
    if (ref.current && recordState === 'idle') await engine.seek(time, ref.current);
  }, [recordState]);

  const addTrack = useCallback(() => {
    const track = newTrack(ref.current?.tracks.length ?? 0);
    update((p) => ({ ...p, tracks: [...p.tracks, track] }), 'new');
    setSelected(track.id);
  }, [update]);

  // l'audio reste en mémoire tant qu'on peut annuler ; il est effacé à la prochaine ouverture
  const removeTrack = useCallback(async (id: string) => {
    update((p) => ({ ...p, tracks: p.tracks.filter((t) => t.id !== id) }), 'new');
    setSelected((current) => (current === id ? ref.current?.tracks[0]?.id ?? '' : current));
    await persist();
  }, [persist, update]);

  /** Ajoute une piste d'ad-libs prête à enregistrer. */
  const addAdlib = useCallback(() => {
    const track = { ...newTrack(ref.current?.tracks.length ?? 0, 'Ad-libs'), effects: adlibEffects(), pan: 0.35, volume: 0.8, adlib: true };
    update((p) => ({ ...p, tracks: [...p.tracks, track] }), 'new');
    setSelected(track.id);
  }, [update]);

  /** Fabrique de nouvelles pistes (doublages, harmonies, chœurs) à partir des clips d'une voix. */
  const addVoices = useCallback(async (sourceId: string, specs: VoiceSpec[], key: number, scale: ScaleId, choir = false) => {
    const project = ref.current;
    const source = project?.tracks.find((t) => t.id === sourceId);
    if (!project || !source?.clips.length || taking.current || !specs.length) return;
    const total = source.clips.reduce((n, c) => n + c.duration, 0);
    if (total > 300) { setMessage('Voix trop longue : découpez-la (5 minutes au maximum par piste).'); return; }
    const opened = loading.current;
    taking.current = true; // bloque enregistrement et montage pendant le calcul
    engine.stop();
    try {
      const tracks: Track[] = [];
      for (const [n, spec] of specs.entries()) {
        setBusy(`Création des voix… ${n + 1}/${specs.length}`);
        const track: Track = { ...newTrack(project.tracks.length + n, spec.name), effects: voiceEffects(source, choir), pan: spec.pan, volume: spec.volume, voiceOf: source.id };
        for (const clip of source.clips) {
          const audio = await engine.voiceAudio(project, source, clip.assetId);
          if (!audio) continue;
          const part = audio.data.subarray(Math.round(clip.trim * audio.rate), Math.round((clip.trim + clip.duration) * audio.rate));
          const data = await shiftVoice(part, audio.rate, { key, scale, degrees: spec.degrees, cents: spec.cents });
          if (!data.length) continue;
          const buffer = engine.context().createBuffer(1, data.length, audio.rate);
          buffer.getChannelData(0).set(data);
          const assetId = uid();
          engine.buffers.set(assetId, buffer);
          await repository.saveAsset(assetId, encodeWav(buffer));
          track.clips.push({ id: uid(), assetId, start: clip.start + spec.delay, trim: 0, duration: buffer.duration });
        }
        tracks.push(track);
      }
      if (ref.current && loading.current === opened) {
        update((p) => ({ ...p, tracks: [...p.tracks, ...tracks] }), 'new');
        setMessage(`${tracks.length} voix ajoutée${tracks.length > 1 ? 's' : ''}.`);
      }
    } catch {
      setMessage('La création des voix a échoué (mémoire ou stockage insuffisant ?).');
    }
    setBusy('');
    taking.current = false;
  }, [update]);

  const exportMix = useCallback(async () => {
    if (!ref.current) return;
    if (assetIds(ref.current).some((id) => unloaded.current.includes(id) && !engine.buffers.has(id))) {
      setMessage('Export impossible : tous les audios ne sont pas chargés. Rouvrez le projet.');
      return;
    }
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
    project, recents, selectedId, setSelected, recordState, message, setMessage, busy, saved, saveFailed,
    update, updateTrack, openProject, createProject, deleteProject, importFiles, record, stop,
    playPause, seek, restart, edit, undo, redo, canUndo: past.current.length > 0, canRedo: future.current.length > 0, addTrack, removeTrack, exportMix, refreshRecents,
    captureMode, latencyMs, changeLatency, tuning,
    click, toggleClick, countIn, changeCountIn, addAdlib, addVoices, library,
  };
}

export type Studio = ReturnType<typeof useStudio>;
