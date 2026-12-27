import { within } from '../within';
import type { PitchPoint } from '../dsp/corrector';
import { correctSignal } from '../dsp/offline';
import type { PitchSettings } from '../dsp/scales';
import type { Clip, Project, Track } from '../types';
import { continues } from '../edit/clips';
import { projectEnd } from '../types';
import { defaultLimiter, Limiter } from '../dsp/limiter';
import { Metronome } from './metronome';
import { ensurePlaybackSession } from './session';
import { createChain, isAudible, tailSeconds, type Chain } from './effects';

export type TransportState = 'stopped' | 'playing' | 'paused';

const tuneKey = (p: PitchSettings) => `${p.key}|${p.scale}|${p.amount}|${p.speed}`;
const activePitch = (t: Track) => (t.effects.enabled && t.effects.pitch?.on ? t.effects.pitch : null);

/** Change quand la lecture doit utiliser un autre audio (correction activée ou réglée). */
export const tuningSignature = (p: Project): string =>
  p.tracks.map((t) => { const s = activePitch(t); return s ? [...new Set(t.clips.map((c) => `${c.assetId}:${tuneKey(s)}`))].sort().join(',') : ''; }).join(';');

const FADE = 0.005;

/**
 * Branche un clip sur la chaîne de sa piste. Un bord réellement coupé reçoit un fondu de 5 ms
 * contre les « clics » ; un clip entier ou simplement découpé est lu tel quel.
 */
function connectClip(ctx: BaseAudioContext, source: AudioBufferSourceNode, destination: AudioNode, clip: Clip,
  siblings: Clip[], length: number, at: number, into: number): void {
  const fadeIn = clip.trim > 0 && clip.faded?.includes('in') && !siblings.some((c) => continues(c, clip));
  const fadeOut = clip.trim + clip.duration < length - 1e-4 && clip.faded?.includes('out') && !siblings.some((c) => continues(clip, c));
  if (!fadeIn && !fadeOut) { source.connect(destination); return; }
  const gain = ctx.createGain();
  const end = at + clip.duration - into;
  if (fadeIn && into === 0) {
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(1, at + Math.min(FADE, clip.duration / 2));
  } else gain.gain.setValueAtTime(1, at);
  if (fadeOut) {
    gain.gain.setValueAtTime(1, Math.max(at, end - Math.min(FADE, clip.duration / 2)));
    gain.gain.linearRampToValueAtTime(0, end);
  }
  source.connect(gain).connect(destination);
}

/** Moteur de lecture Web Audio : transport, bus maître, export hors ligne. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private meter: AnalyserNode | null = null;
  private chains = new Map<string, Chain>();
  private sources = new Map<string, AudioBufferSourceNode[]>();
  private startedAt = 0;
  private offset = 0;
  private generation = 0;
  readonly buffers = new Map<string, AudioBuffer>();
  /** voix corrigées, par audio et par réglage (deux pistes peuvent partager un audio) */
  private tuned = new Map<string, { buffer: AudioBuffer; points: PitchPoint[] }>();
  private pending = new Map<string, Promise<void>>();
  state: TransportState = 'stopped';
  readonly metronome = new Metronome();
  /** métronome pendant la lecture et la prise (réglage de l'appareil, pas du projet) */
  click = false;
  private countInUntil = 0;
  private limiter: AudioWorkletNode | null = null;
  private limiterModule: Promise<boolean> | null = null;
  private limiterWanted = false;
  /** atténuation (dB) appliquée au dernier export pour éviter la saturation */
  lastExportReduction = 0;

  context(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.meter = this.ctx.createAnalyser();
      this.meter.fftSize = 1024;
      this.master.connect(this.meter);
      this.meter.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  /** Relance le moteur ; s'il ne répond pas (bloqué par iOS), il sera recréé à la prochaine action. */
  async wake(): Promise<void> {
    try { await within(this.context().resume(), 4000); }
    catch (e) { this.reset(); throw e; }
  }

  /** Abandonne le moteur audio. Les sons décodés restent utilisables. */
  reset(): void {
    this.stop();
    const old = this.ctx;
    this.ctx = null;
    this.master = null;
    this.meter = null;
    this.limiter = null;
    this.limiterModule = null;
    void old?.close().catch(() => undefined);
  }

  /** Page en arrière-plan sur téléphone : libère l'audio pour les autres onglets. */
  rest(): void {
    this.pause();
    if (this.ctx?.state === 'running') void this.ctx.suspend().catch(() => undefined);
  }

  output(): AudioNode {
    this.context();
    return this.master!;
  }

  /** retard ajouté par le limiteur à l'écoute (s) */
  limiterDelay(): number {
    return this.limiter && this.ctx ? new Limiter(this.ctx.sampleRate, defaultLimiter()).latency / this.ctx.sampleRate : 0;
  }

  /** Insère ou retire le limiteur entre le volume général et la sortie. */
  async routeLimiter(project: Project): Promise<void> {
    const ctx = this.context();
    const settings = project.limiter;
    this.limiterWanted = !!settings?.on;
    if (this.limiterWanted && !this.limiter) {
      this.limiterModule ??= ctx.audioWorklet
        ? ctx.audioWorklet.addModule(new URL('limiter-worklet.js', document.baseURI).href).then(() => true, () => false)
        : Promise.resolve(false);
      if (!(await this.limiterModule)) { this.limiterModule = null; return; }
      if (!this.limiterWanted || this.limiter) return;
      this.limiter = new AudioWorkletNode(ctx, 'ps-limiter', { channelCount: 2, channelCountMode: 'explicit', outputChannelCount: [2] });
      this.master!.disconnect();
      this.master!.connect(this.limiter).connect(this.meter!);
    } else if (!this.limiterWanted && this.limiter) {
      this.master!.disconnect();
      this.limiter.port.postMessage('stop');
      this.limiter.disconnect();
      this.limiter = null;
      this.master!.connect(this.meter!);
    }
    if (settings) this.limiter?.port.postMessage({ ...settings });
  }

  /** Niveaux crête (0..) après le fader, par piste, pendant la lecture. */
  trackLevels(): Map<string, number> {
    const levels = new Map<string, number>();
    if (this.state !== 'playing') return levels;
    const data = new Float32Array(1024);
    for (const [id, chain] of this.chains) {
      if (!chain.meter) continue;
      chain.meter.getFloatTimeDomainData(data);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v));
      levels.set(id, peak);
    }
    return levels;
  }

  pitchPoints(assetId: string, settings: PitchSettings): PitchPoint[] | null {
    return this.tuned.get(`${assetId}|${tuneKey(settings)}`)?.points ?? null;
  }

  /** Calcule les voix corrigées qui manquent (mises en cache par réglage). */
  async prepare(project: Project, onProgress?: (done: number) => void): Promise<void> {
    const wanted = new Map<string, { id: string; settings: PitchSettings }>();
    for (const track of project.tracks) {
      const settings = activePitch(track);
      if (settings) for (const clip of track.clips) wanted.set(`${clip.assetId}|${tuneKey(settings)}`, { id: clip.assetId, settings });
    }
    for (const [name, { id, settings }] of wanted) {
      const source = this.buffers.get(id);
      if (!source || this.tuned.has(name)) continue;
      let job = this.pending.get(name);
      if (!job) {
        job = (async () => {
          // une voix est traitée en mono
          const mono = source.getChannelData(0).slice();
          if (source.numberOfChannels > 1) {
            const right = source.getChannelData(1);
            for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] + right[i]) / 2;
          }
          const { data, points } = await correctSignal(mono, source.sampleRate, settings, onProgress);
          const buffer = this.context().createBuffer(1, data.length, source.sampleRate);
          buffer.getChannelData(0).set(data);
          this.tuned.set(name, { buffer, points });
          // limite la mémoire : on oublie les réglages les plus anciens qui ne servent plus
          for (const old of this.tuned.keys()) {
            if (this.tuned.size <= wanted.size + 4) break;
            if (!wanted.has(old)) this.tuned.delete(old);
          }
        })().finally(() => this.pending.delete(name));
        this.pending.set(name, job);
      }
      await job;
    }
  }

  /** Audio à jouer : voix corrigée si la correction est active, sinon l'original. */
  private audioFor(track: Track, assetId: string): AudioBuffer | undefined {
    const settings = activePitch(track);
    const tuned = settings && this.tuned.get(`${assetId}|${tuneKey(settings)}`);
    return tuned ? tuned.buffer : this.buffers.get(assetId);
  }

  /** Voix telle qu'on l'entend (corrigée si l'Auto-Tune est actif), en mono. */
  async voiceAudio(project: Project, track: Track, assetId: string): Promise<{ data: Float32Array; rate: number } | null> {
    await this.prepare(project);
    const buffer = this.audioFor(track, assetId);
    if (!buffer) return null;
    const data = buffer.getChannelData(0).slice();
    for (let c = 1; c < buffer.numberOfChannels; c++) buffer.getChannelData(c).forEach((v, i) => { data[i] = (data[i] + v) / 2; });
    return { data, rate: buffer.sampleRate };
  }

  decode(data: ArrayBuffer): Promise<AudioBuffer> {
    return this.context().decodeAudioData(data.slice(0));
  }

  /** temps restant avant la fin du décompte (s) */
  countInLeft(): number {
    return this.state === 'playing' && this.ctx ? Math.max(0, this.countInUntil - this.ctx.currentTime) : 0;
  }

  /** Active ou coupe le métronome, y compris en cours de lecture. */
  setClick(on: boolean, project: Project | null): void {
    this.click = on;
    this.metronome.stop();
    if (on && project && this.ctx && this.state === 'playing') this.metronome.start(this.ctx, this.startedAt, this.offset, project.bpm, 0, true);
  }

  position(): number {
    if (this.state !== 'playing' || !this.ctx) return this.offset;
    return this.offset + Math.max(0, this.ctx.currentTime - this.startedAt);
  }

  /** Niveau crête de sortie (0..1) pour le vumètre. */
  level(): number {
    if (!this.meter || this.state !== 'playing') return 0;
    const data = new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(data);
    let peak = 0;
    for (const v of data) peak = Math.max(peak, Math.abs(v));
    return Math.min(1, peak);
  }

  /** Démarre la lecture ; renvoie l'instant (horloge audio) du départ. */
  async play(project: Project, countIn = 0): Promise<number> {
    const ctx = this.context();
    const generation = ++this.generation;
    ensurePlaybackSession();
    await this.wake();
    await this.prepare(project);
    await this.routeLimiter(project);
    if (generation !== this.generation) return ctx.currentTime;
    this.teardown();
    this.master!.gain.value = project.masterVolume;
    const from = this.offset;
    const when = ctx.currentTime + 0.06 + (countIn * 60) / project.bpm;
    this.countInUntil = when;
    for (const track of project.tracks) {
      const chain = createChain(ctx, this.master!);
      chain.update(track, isAudible(track, project.tracks));
      this.chains.set(track.id, chain);
      const playing: AudioBufferSourceNode[] = [];
      for (const clip of track.clips) {
        const buffer = this.audioFor(track, clip.assetId);
        const into = Math.max(0, from - clip.start);
        if (!buffer || into >= clip.duration) continue;
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        const at = when + Math.max(0, clip.start - from);
        connectClip(ctx, source, chain.input, clip, track.clips, buffer.duration, at, into);
        source.start(at, clip.trim + into, clip.duration - into);
        playing.push(source);
      }
      this.sources.set(track.id, playing);
    }
    this.startedAt = when;
    this.state = 'playing';
    this.metronome.start(ctx, when, from, project.bpm, countIn, this.click);
    return when;
  }

  /** Applique en direct volume, panoramique, muet, solo et effets. */
  sync(project: Project): void {
    if (!this.master || !this.ctx) return;
    this.master.gain.setTargetAtTime(project.masterVolume, this.ctx.currentTime, 0.02);
    void this.routeLimiter(project);
    for (const track of project.tracks) {
      this.chains.get(track.id)?.update(track, isAudible(track, project.tracks));
    }
    for (const [id, chain] of this.chains) {
      if (!project.tracks.some((t) => t.id === id)) {
        this.sources.get(id)?.forEach((s) => s.stop());
        chain.dispose();
        this.chains.delete(id);
      }
    }
  }

  pause(): void {
    if (this.state !== 'playing') return;
    this.offset = this.position();
    this.generation++;
    this.teardown();
    this.state = 'paused';
  }

  stop(): void {
    this.generation++;
    this.teardown();
    this.offset = 0;
    this.state = 'stopped';
  }

  async seek(time: number, project: Project): Promise<void> {
    const wasPlaying = this.state === 'playing';
    this.generation++;
    this.teardown();
    this.offset = Math.max(0, time);
    this.state = 'paused';
    if (wasPlaying) await this.play(project);
  }

  /** Mixage final hors ligne avec les mêmes chaînes d'effets que l'écoute. */
  async render(project: Project): Promise<AudioBuffer> {
    const end = projectEnd(project);
    if (end <= 0) throw new Error('Aucun audio à exporter.');
    await this.prepare(project);
    const rate = 44100;
    const offline = new OfflineAudioContext(2, Math.ceil((end + tailSeconds(project.tracks)) * rate), rate);
    const master = offline.createGain();
    master.gain.value = project.masterVolume;
    master.connect(offline.destination);
    for (const track of project.tracks) {
      if (!track.clips.length || !isAudible(track, project.tracks)) continue;
      const chain = createChain(offline, master);
      chain.update(track, true);
      for (const clip of track.clips) {
        const buffer = this.audioFor(track, clip.assetId);
        if (!buffer) continue;
        const source = offline.createBufferSource();
        source.buffer = buffer;
        connectClip(offline, source, chain.input, clip, track.clips, buffer.duration, clip.start, 0);
        source.start(clip.start, clip.trim, clip.duration);
      }
    }
    let mix = await offline.startRendering();
    if (project.limiter?.on) {
      // même algorithme qu'à l'écoute, sans son retard
      const limiter = new Limiter(rate, project.limiter);
      const inputs = [0, 1].map((c) => { const data = new Float32Array(mix.length + limiter.latency); data.set(mix.getChannelData(c)); return data; });
      const outputs = inputs.map((d) => new Float32Array(d.length));
      limiter.process(inputs, outputs);
      const limited = this.context().createBuffer(2, mix.length, rate);
      outputs.forEach((d, c) => limited.getChannelData(c).set(d.subarray(limiter.latency)));
      mix = limited;
    }
    let peak = 0;
    const channels = [mix.getChannelData(0), mix.getChannelData(1)];
    for (const data of channels) for (const v of data) peak = Math.max(peak, Math.abs(v));
    this.lastExportReduction = 0;
    if (peak > 0.99) {
      const gain = 0.98 / peak;
      for (const data of channels) for (let i = 0; i < data.length; i++) data[i] *= gain;
      this.lastExportReduction = -20 * Math.log10(gain);
    }
    return mix;
  }

  private teardown(): void {
    this.metronome.stop();
    for (const s of [...this.sources.values()].flat()) {
      try { s.stop(); } catch { /* déjà arrêtée */ }
    }
    this.sources.clear();
    for (const c of this.chains.values()) c.dispose();
    this.chains.clear();
  }
}

export const engine = new AudioEngine();
