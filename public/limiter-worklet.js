"use strict";
(() => {
  // src/dsp/limiter.ts
  var defaultLimiter = () => ({ on: false, ceiling: -1, boost: 0 });
  var LOOKAHEAD = 3e-3;
  var RELEASE = 0.08;
  var Limiter = class {
    constructor(rate, settings) {
      this.settings = settings;
      this.size = Math.max(2, Math.round(rate * LOOKAHEAD));
      this.latency = this.size - 1;
      this.delay = [new Float32Array(this.size), new Float32Array(this.size)];
      this.wanted = new Float32Array(this.size).fill(1);
      this.lows = new Float32Array(this.size).fill(1);
      this.sum = this.size;
      this.release = 1 - Math.exp(-1 / (RELEASE * rate));
    }
    settings;
    /** retard de la sortie, en échantillons */
    latency;
    size;
    delay;
    wanted;
    lows;
    release;
    at = 0;
    sum;
    gain = 1;
    setSettings(settings) {
      this.settings = settings;
    }
    /** `input` et `output` : deux canaux (un canal absent vaut le premier). */
    process(input, output, length = output[0].length) {
      const boost = Math.pow(10, this.settings.boost / 20);
      const ceiling = Math.pow(10, this.settings.ceiling / 20);
      for (let i = 0; i < length; i++) {
        const left = (input[0]?.[i] ?? 0) * boost;
        const right = (input[1]?.[i] ?? input[0]?.[i] ?? 0) * boost;
        const slot = this.at % this.size;
        this.delay[0][slot] = left;
        this.delay[1][slot] = right;
        const peak = Math.max(Math.abs(left), Math.abs(right));
        this.wanted[slot] = peak > ceiling ? ceiling / peak : 1;
        let low = 1;
        for (let k = 0; k < this.size; k++) if (this.wanted[k] < low) low = this.wanted[k];
        this.sum += low - this.lows[slot];
        this.lows[slot] = low;
        const target = Math.min(1, this.sum / this.size);
        this.gain = Math.min(target, this.gain + (1 - this.gain) * this.release);
        const out = (this.at + 1) % this.size;
        for (let c = 0; c < output.length; c++) {
          const v = this.delay[c][out] * this.gain;
          output[c][i] = v > ceiling ? ceiling : v < -ceiling ? -ceiling : v;
        }
        this.at++;
      }
    }
  };

  // src/dsp/limiter-worklet.ts
  var LimiterProcessor = class extends AudioWorkletProcessor {
    limiter = new Limiter(sampleRate, defaultLimiter());
    alive = true;
    constructor() {
      super();
      this.port.onmessage = (e) => {
        if (e.data === "stop") this.alive = false;
        else this.limiter.setSettings(e.data);
      };
    }
    process(inputs, outputs) {
      this.limiter.process(inputs[0] ?? [], outputs[0]);
      return this.alive;
    }
  };
  registerProcessor("ps-limiter", LimiterProcessor);
})();
