import { defaultLimiter, Limiter } from './limiter';

declare const sampleRate: number;
declare const registerProcessor: (name: string, ctor: unknown) => void;
declare class AudioWorkletProcessor { readonly port: MessagePort; constructor(options?: unknown) }

class LimiterProcessor extends AudioWorkletProcessor {
  private limiter = new Limiter(sampleRate, defaultLimiter());
  private alive = true;
  constructor() {
    super();
    this.port.onmessage = (e) => {
      if (e.data === 'stop') this.alive = false;
      else this.limiter.setSettings(e.data);
    };
  }
  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    this.limiter.process(inputs[0] ?? [], outputs[0]);
    return this.alive;
  }
}
registerProcessor('ps-limiter', LimiterProcessor);
