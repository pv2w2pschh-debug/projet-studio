import { usePlaybackSession, useRecordingSession } from './session';
import { watchInterruption } from './interruption';
import { encodeWav } from './wav';

/**
 * Enregistrement du microphone.
 * « précise » : AudioWorklet, échantillons datés sur l'horloge de lecture.
 * « standard » : MediaRecorder, repli si le worklet ne peut pas être chargé.
 */
export type CaptureMode = 'précise' | 'standard';

export interface Take { buffer: AudioBuffer; blob: Blob }

export interface Recording {
  /** instant (horloge audio) du premier échantillon ; valide après stop() */
  startedAt: number;
  /** latence d'entrée annoncée par l'appareil, en secondes (0 si inconnue) */
  inputLatency: number;
  mode: CaptureMode;
  stop(): Promise<Take>;
  /** instant (performance.now) des derniers échantillons reçus (capture précise) */
  heardAt?(): number;
  /** prévient si la prise est interrompue ; renvoie la fonction qui arrête la surveillance */
  watch?(onInterrupt: () => void): () => void;
}

export function micErrorMessage(error: unknown): string {
  const name = (error as DOMException)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return 'Accès au micro refusé ou indisponible ici. Autorisez le micro dans le navigateur, ou enregistrez avec le dictaphone puis utilisez « Importer ».';
  if (name === 'NotFoundError') return 'Aucun microphone détecté.';
  return 'Impossible de démarrer l’enregistrement sur cet appareil.';
}

const loaded = new WeakMap<AudioContext, Promise<boolean>>();

function loadWorklet(ctx: AudioContext): Promise<boolean> {
  let ready = loaded.get(ctx);
  if (!ready) {
    ready = ctx.audioWorklet
      ? ctx.audioWorklet.addModule(new URL('capture-worklet.js', document.baseURI).href).then(() => true, () => false)
      : Promise.resolve(false);
    loaded.set(ctx, ready);
  }
  return ready;
}

function preciseCapture(ctx: AudioContext, stream: MediaStream, release: () => void, inputLatency: number): Recording {
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'ps-capture', { channelCount: 1, channelCountMode: 'explicit' });
  const silent = ctx.createGain();
  silent.gain.value = 0;
  const chunks: Float32Array[] = [];
  let ended: () => void = () => {};
  let heard = 0; // 0 tant qu'aucun échantillon n'est arrivé
  const recording: Recording = {
    startedAt: ctx.currentTime,
    inputLatency,
    mode: 'précise',
    heardAt: () => heard,
    async stop() {
      await new Promise<void>((resolve) => {
        ended = resolve;
        node.port.postMessage('stop');
        setTimeout(resolve, 1500); // contexte suspendu : on garde ce qu'on a
      });
      source.disconnect();
      node.disconnect();
      silent.disconnect();
      release();
      const length = chunks.reduce((n, c) => n + c.length, 0);
      if (!length) throw new Error('prise vide');
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let at = 0;
      for (const c of chunks) { data.set(c, at); at += c.length; }
      return { buffer, blob: encodeWav(buffer) };
    },
  };
  node.port.onmessage = (e: MessageEvent<{ end?: boolean; first: number; data: Float32Array }>) => {
    if (e.data.end) return ended();
    if (!chunks.length) recording.startedAt = e.data.first / ctx.sampleRate;
    chunks.push(e.data.data);
    heard = performance.now();
  };
  source.connect(node).connect(silent).connect(ctx.destination);
  return recording;
}

async function standardCapture(ctx: AudioContext, stream: MediaStream, release: () => void, inputLatency: number): Promise<Recording> {
  if (typeof MediaRecorder === 'undefined') throw new DOMException('non pris en charge', 'NotSupportedError');
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('recorder')), 3000);
    recorder.onstart = () => { clearTimeout(timeout); resolve(); };
    recorder.onerror = () => { clearTimeout(timeout); reject(new Error('recorder')); };
    recorder.start();
  });
  return {
    startedAt: ctx.currentTime,
    inputLatency,
    mode: 'standard',
    async stop() {
      await new Promise<void>((resolve) => {
        if (recorder.state === 'inactive') return resolve();
        const timeout = setTimeout(resolve, 3000); // après une interruption, « stop » peut ne jamais venir
        recorder.onstop = () => { clearTimeout(timeout); resolve(); };
        recorder.stop();
      });
      release();
      const blob = new Blob(chunks, { type: recorder.mimeType });
      const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
      return { buffer, blob };
    },
  };
}

/** Capture précise, doublée d'une capture standard au cas où elle ne rendrait que du silence. */
function withBackup(precise: Recording, backup: Recording | null, release: () => void): Recording {
  const recording: Recording = {
    startedAt: precise.startedAt,
    inputLatency: precise.inputLatency,
    mode: 'précise',
    heardAt: precise.heardAt,
    async stop() {
      // les deux sont arrêtées avant de libérer le micro
      const spare = backup?.stop().catch(() => null);
      try {
        const take = await precise.stop();
        if (take.buffer.getChannelData(0).some((v) => v !== 0) || !spare) {
          recording.startedAt = precise.startedAt;
          return take;
        }
        throw new Error('silence');
      } catch (e) {
        const take = await spare;
        if (!take) throw e;
        recording.startedAt = backup!.startedAt;
        recording.mode = 'standard';
        return take;
      } finally {
        await spare;
        release();
      }
    },
  };
  return recording;
}

export async function startRecording(ctx: AudioContext): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('non pris en charge', 'NotSupportedError');
  useRecordingSession(); // avant d'ouvrir le micro (iOS)
  let stream: MediaStream;
  try {
    // Traitements « appel vocal » désactivés pour préserver la voix chantée.
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (e) {
    usePlaybackSession();
    throw e;
  }
  const release = () => {
    stream.getTracks().forEach((t) => t.stop());
    usePlaybackSession();
  };
  const keep = () => {};
  const watched = (rec: Recording): Recording => {
    rec.watch = (onInterrupt) => watchInterruption(ctx, stream, rec.heardAt, onInterrupt);
    return rec;
  };
  try {
    await ctx.resume();
    const settings = stream.getAudioTracks()[0]?.getSettings() as { latency?: number } | undefined;
    const inputLatency = settings?.latency ?? 0;
    if (await loadWorklet(ctx)) {
      const backup = await standardCapture(ctx, stream, keep, inputLatency).catch(() => null);
      try {
        return watched(withBackup(preciseCapture(ctx, stream, keep, inputLatency), backup, release));
      } catch {
        await backup?.stop().catch(() => null);
      }
    }
    return watched(await standardCapture(ctx, stream, release, inputLatency));
  } catch (e) {
    release();
    throw e;
  }
}
