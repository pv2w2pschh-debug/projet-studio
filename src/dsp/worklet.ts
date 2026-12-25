/** Hôte AudioWorklet du correcteur, pour l'écoute en direct au casque. */
import { PitchCorrector } from './corrector';
import { defaultPitch, type PitchSettings } from './scales';

declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;
declare class AudioWorkletProcessor { readonly port: MessagePort }

class Live extends AudioWorkletProcessor {
  private corrector = new PitchCorrector(sampleRate, defaultPitch());
  private count = 0;
  private alive = true;
  private readonly silence = new Float32Array(128);
  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<PitchSettings | 'stop'>) => {
      if (e.data === 'stop') this.alive = false;
      else this.corrector.setSettings(e.data);
    };
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0][0];
    this.corrector.process(inputs[0]?.[0] ?? this.silence, out);
    if (++this.count % 32 === 0) this.port.postMessage(this.corrector.last);
    return this.alive;
  }
}

registerProcessor('ps-pitch', Live);
