import type { PitchPoint } from '../dsp/corrector';
import { correctSignal } from '../dsp/offline';
import type { PitchSettings } from '../dsp/scales';
import type { Project, Track } from '../types';
import { projectEnd } from '../types';
import { ensurePlaybackSession } from './session';
import { createChain, isAudible, tailSeconds, type Chain } from './effects';

export type TransportState = 'stopped' | 'playing' | 'paused';

const tuneKey = (p: PitchSettings) => `${p.key}|${p.scale}|${p.amount}|${p.speed}`;
const activePitch = (t: Track) => (t.effects.enabled && t.effects.pitch?.on ? t.effects.pitch : null);

/** Change quand la lecture doit utiliser un autre audio (correction activée ou réglée). */
export const tuningSignature = (p: Project): string =>
  p.tracks.map((t) => { const s = activePitch(t); return s && t.clip ? `${t.clip.assetId}:${tuneKey(s)}` : ''; }).join(';');

/** Moteur de lecture Web Audio : transport, bus maître, export hors ligne. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private meter: AnalyserNode | null = null;
  private chains = new Map<string, Chain>();
  private sources = new Map<string, AudioBufferSourceNode>();
  private startedAt = 0;
  private offset = 0;
  private generation = 0;
  readonly buffers = new Map<string, AudioBuffer>();
  private tuned = new Map<string, { key: string; buffer: AudioBuffer; points: PitchPoint[] }>();
  private pending = new Map<string, Promise<void>>();
  state: TransportState = 'stopped';
  /** atténuation (dB) appliquée au dernier export pour éviter la saturation */
  lastExportReduction = 0;

  context(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.meter = this.ctx.createAnalyser();
      this.meter.fftSize = 1024;
      this.master.connect(this.meter).connect(this.ctx.destination);
    }
    return this.ctx;
  }

  output(): AudioNode {
    this.context();
    return this.master!;
  }

  pitchPoints(assetId: string, settings: PitchSettings): PitchPoint[] | null {
    const t = this.tuned.get(assetId);
    return t && t.key === tuneKey(settings) ? t.points : null;
  }

  /** Calcule les voix corrigées qui manquent (mises en cache par réglage). */
  async prepare(project: Project, onProgress?: (done: number) => void): Promise<void> {
    for (const track of project.tracks) {
      const settings = activePitch(track);
      const id = track.clip?.assetId;
      const source = id && this.buffers.get(id);
      if (!settings || !id || !source) continue;
      const key = tuneKey(settings);
      if (this.tuned.get(id)?.key === key) continue;
      let job = this.pending.get(id + key);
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
          this.tuned.set(id, { key, buffer, points });
        })().finally(() => this.pending.delete(id + key));
        this.pending.set(id + key, job);
      }
      await job;
    }
  }

  /** Audio à jouer : voix corrigée si la correction est active, sinon l'original. */
  private audioFor(track: Track): AudioBuffer | undefined {
    const id = track.clip?.assetId;
    if (!id) return undefined;
    const settings = activePitch(track);
    const tuned = settings && this.tuned.get(id);
    return tuned && tuned.key === tuneKey(settings) ? tuned.buffer : this.buffers.get(id);
  }

  decode(data: ArrayBuffer): Promise<AudioBuffer> {
    return this.context().decodeAudioData(data.slice(0));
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
  async play(project: Project): Promise<number> {
    const ctx = this.context();
    const generation = ++this.generation;
    ensurePlaybackSession();
    await ctx.resume();
    await this.prepare(project);
    if (generation !== this.generation) return ctx.currentTime;
    this.teardown();
    this.master!.gain.value = project.masterVolume;
    const when = ctx.currentTime + 0.06;
    const from = this.offset;
    for (const track of project.tracks) {
      const chain = createChain(ctx, this.master!);
      chain.update(track, isAudible(track, project.tracks));
      this.chains.set(track.id, chain);
      const clip = track.clip;
      const buffer = this.audioFor(track);
      if (!clip || !buffer) continue;
      const into = Math.max(0, from - clip.start);
      if (into >= clip.duration) continue;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(chain.input);
      source.start(when + Math.max(0, clip.start - from), clip.trim + into, clip.duration - into);
      this.sources.set(track.id, source);
    }
    this.startedAt = when;
    this.state = 'playing';
    return when;
  }

  /** Applique en direct volume, panoramique, muet, solo et effets. */
  sync(project: Project): void {
    if (!this.master || !this.ctx) return;
    this.master.gain.setTargetAtTime(project.masterVolume, this.ctx.currentTime, 0.02);
    for (const track of project.tracks) {
      this.chains.get(track.id)?.update(track, isAudible(track, project.tracks));
    }
    for (const [id, chain] of this.chains) {
      if (!project.tracks.some((t) => t.id === id)) {
        this.sources.get(id)?.stop();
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
      const buffer = this.audioFor(track);
      if (!track.clip || !buffer || !isAudible(track, project.tracks)) continue;
      const chain = createChain(offline, master);
      chain.update(track, true);
      const source = offline.createBufferSource();
      source.buffer = buffer;
      source.connect(chain.input);
      source.start(track.clip.start, track.clip.trim, track.clip.duration);
    }
    const mix = await offline.startRendering();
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
    for (const s of this.sources.values()) {
      try { s.stop(); } catch { /* déjà arrêtée */ }
    }
    this.sources.clear();
    for (const c of this.chains.values()) c.dispose();
    this.chains.clear();
  }
}

export const engine = new AudioEngine();
