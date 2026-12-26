/** Métronome : des clics programmés sur l'horloge audio. Ils ne passent pas par le mixage : jamais exportés. */
import { CHAIN_DELAY } from './effects';

export const beatSeconds = (bpm: number) => 60 / bpm;

function click(ctx: AudioContext, at: number, strong: boolean): OscillatorNode {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = strong ? 1760 : 1175;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(strong ? 0.5 : 0.3, at + 0.001);
  gain.gain.exponentialRampToValueAtTime(0.001, at + 0.045);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + 0.05);
  osc.onended = () => gain.disconnect();
  return osc;
}

export class Metronome {
  private timer = 0;
  private nodes = new Set<OscillatorNode>();
  /** clics programmés (instant audio), pour les vérifications */
  readonly scheduled: number[] = [];

  /**
   * `when` : instant audio où la lecture part de la position `from`.
   * `countIn` : nombre de temps avant ce départ ; `running` : continuer pendant la lecture.
   */
  start(ctx: AudioContext, when: number, from: number, bpm: number, countIn: number, running: boolean): void {
    this.stop();
    const beat = beatSeconds(bpm);
    this.scheduled.length = 0;
    const add = (at: number, strong: boolean) => {
      // même retard que les pistes (compresseur de chaque chaîne)
      const node = click(ctx, at + CHAIN_DELAY, strong);
      this.nodes.add(node);
      node.addEventListener('ended', () => this.nodes.delete(node));
      this.scheduled.push(at);
    };
    for (let i = countIn; i > 0; i--) add(when - i * beat, (countIn - i) % 4 === 0);
    if (!running) return;
    let index = Math.ceil(from / beat - 1e-6);
    const schedule = () => {
      for (let at = when + index * beat - from; at < ctx.currentTime + 0.4; at = when + index * beat - from) {
        if (at >= ctx.currentTime - 0.02) add(at, index % 4 === 0);
        index++;
      }
    };
    schedule();
    this.timer = window.setInterval(schedule, 100);
  }

  stop(): void {
    window.clearInterval(this.timer);
    for (const node of this.nodes) { try { node.stop(); } catch { /* déjà fini */ } }
    this.nodes.clear();
  }
}
