// Capture PCM du micro, datée sur l'horloge audio (même horloge que la lecture).
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(4096);
    this.used = 0;
    this.first = -1;
    this.done = false;
    this.port.onmessage = () => {
      this.flush();
      this.done = true;
      this.port.postMessage({ end: true });
    };
  }
  flush() {
    if (this.used) this.port.postMessage({ first: this.first, data: this.block.slice(0, this.used) });
    this.used = 0;
  }
  process(inputs) {
    if (this.done) return false;
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    if (this.first < 0) this.first = currentFrame;
    if (this.used + channel.length > this.block.length) this.flush();
    this.block.set(channel, this.used);
    this.used += channel.length;
    return true;
  }
}
registerProcessor('ps-capture', Capture);
