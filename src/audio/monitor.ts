/** Écoute en direct au casque : micro → correction de justesse → effets de la piste. */
import { within } from '../within';
import { defaultPitch, type PitchSettings } from '../dsp/scales';
import type { PitchPoint } from '../dsp/corrector';
import type { Track } from '../types';
import { createChain } from './effects';
import { usePlaybackSession, useRecordingSession } from './session';

const liveSettings = (track: Track): PitchSettings => {
  const { enabled, pitch } = track.effects;
  return enabled && pitch ? pitch : defaultPitch();
};

let current: { update(track: Track): void; stop(): void } | null = null;
let request = 0;

export function stopMonitor(): void {
  request++;
  current?.stop();
  current = null;
}

export function updateMonitor(track: Track): void {
  current?.update(track);
}

export async function startMonitor(
  ctx: AudioContext, destination: AudioNode, track: Track, onPoint: (p: PitchPoint | null) => void,
): Promise<boolean> {
  stopMonitor();
  const mine = ++request;
  if (!ctx.audioWorklet || !navigator.mediaDevices?.getUserMedia) throw new DOMException('non pris en charge', 'NotSupportedError');
  void ctx.resume();
  useRecordingSession();
  let stream: MediaStream | undefined;
  try {
    stream = await within(navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    }), 30000, (late) => late.getTracks().forEach((t) => t.stop()));
    await within(ctx.audioWorklet.addModule(new URL('pitch-worklet.js', document.baseURI).href), 8000);
    if (mine !== request) { stream.getTracks().forEach((t) => t.stop()); usePlaybackSession(); return false; }
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'ps-pitch', { channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1] });
    const chain = createChain(ctx, destination);
    node.port.onmessage = (e: MessageEvent<PitchPoint | null>) => onPoint(e.data);
    source.connect(node).connect(chain.input);
    const open = stream;
    current = {
      update(t) {
        node.port.postMessage(liveSettings(t));
        chain.update(t, true);
      },
      stop() {
        node.port.postMessage('stop');
        source.disconnect();
        node.disconnect();
        chain.dispose();
        open.getTracks().forEach((t) => t.stop());
        usePlaybackSession();
      },
    };
    current.update(track);
    return true;
  } catch (e) {
    stream?.getTracks().forEach((t) => t.stop());
    usePlaybackSession();
    throw e;
  }
}
