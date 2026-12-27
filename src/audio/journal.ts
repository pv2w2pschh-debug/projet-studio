/**
 * Écrit la prise sur le disque pendant l'enregistrement. iOS peut geler ou recharger la page
 * dès qu'on la quitte : ce qui est déjà écrit est retrouvé au retour.
 */
import { repository } from '../storage';
import type { TakeChunk, TakeInfo } from '../storage/repository';

export type Captured = { pcm: Float32Array } | { media: Blob };

export class TakeJournal {
  private pcm: Float32Array[] = [];
  private samples = 0;
  private seq = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;

  private warned = false;

  constructor(readonly info: TakeInfo, private readonly onFail: () => void = () => {}) {}

  push(captured: Captured): void {
    if (this.closed) return;
    if ('pcm' in captured) {
      this.pcm.push(captured.pcm);
      this.samples += captured.pcm.length;
      if (this.samples >= this.info.rate / 2) this.flush(); // toutes les demi-secondes
    } else {
      const blob = captured.media;
      this.write(async () => ({ kind: 'media', data: await blob.arrayBuffer(), type: blob.type }));
    }
  }

  /** Écrit ce qui attend (appelé aussi dès que la page passe en arrière-plan). */
  flush(): void {
    if (!this.samples) return;
    const data = new Int16Array(this.samples);
    let at = 0;
    for (const chunk of this.pcm) for (const v of chunk) data[at++] = Math.round(Math.max(-1, Math.min(1, v)) * 32767);
    this.pcm = [];
    this.samples = 0;
    this.write(async () => ({ kind: 'pcm', data: data.buffer }));
  }

  private write(chunk: () => Promise<TakeChunk>): void {
    const seq = this.seq++;
    // un échec n'arrête pas la prise : le son reste en mémoire comme avant
    this.queue = this.queue.then(async () => repository.writeTake(this.info, seq, await chunk())).catch(() => {
      if (!this.warned) { this.warned = true; this.onFail(); }
    });
  }

  /** Termine l'écriture ; plus rien n'est accepté ensuite. */
  async close(): Promise<void> {
    this.flush();
    this.closed = true;
    await this.queue;
  }
}

/** Reconstruit le son d'une prise écrite : la capture précise, sinon le fichier de secours. */
export async function readTake(ctx: AudioContext, info: TakeInfo): Promise<{ buffer: AudioBuffer; blob: Blob | null } | null> {
  const chunks = await repository.takeChunks(info.id);
  const pcm = chunks.filter((c) => c.kind === 'pcm').map((c) => new Int16Array(c.data));
  const length = pcm.reduce((n, c) => n + c.length, 0);
  if (length && pcm.some((c) => c.some((v) => v !== 0))) {
    const buffer = ctx.createBuffer(1, length, info.rate);
    const out = buffer.getChannelData(0);
    let at = 0;
    for (const c of pcm) for (const v of c) out[at++] = v / 32767;
    return { buffer, blob: null };
  }
  const media = chunks.filter((c) => c.kind === 'media');
  if (!media.length) return null;
  const blob = new Blob(media.map((c) => c.data), { type: media[0].type });
  return { buffer: await within(ctx.decodeAudioData(await blob.arrayBuffer()), 8000), blob };
}

/** Un appel audio d'iOS peut ne jamais répondre après une interruption : on n'attend pas sans fin. */
export function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('délai dépassé')), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}
