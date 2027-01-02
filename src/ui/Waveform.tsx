import { useEffect, useRef, useState } from 'react';
import { engine } from '../audio/engine';
import type { Clip } from '../types';

const BLOCK = 256; // échantillons résumés par une crête
const TILE = 1000; // largeur d'une tuile (px), multiple du pas des barres
const cache = new WeakMap<AudioBuffer, Float32Array>();

/** Crêtes calculées une seule fois par audio, puis réutilisées à tous les zooms. */
function peaks(buffer: AudioBuffer): Float32Array {
  let result = cache.get(buffer);
  if (!result) {
    const data = buffer.getChannelData(0);
    result = new Float32Array(Math.ceil(data.length / BLOCK));
    for (let i = 0; i < data.length; i++) {
      const v = Math.abs(data[i]);
      const b = (i / BLOCK) | 0;
      if (v > result[b]) result[b] = v;
    }
    cache.set(buffer, result);
  }
  return result;
}

/** Une portion de la forme d'onde, dessinée seulement quand elle approche de l'écran. */
function Tile({ clip, buffer, from, size, width, color }: { clip: Clip; buffer: AudioBuffer; from: number; size: number; width: number; color: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting),
      { root: el.closest('.timeline'), rootMargin: '0px 600px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    el.height = 64;
    el.width = near ? Math.max(1, Math.round(size)) : 1; // hors écran : pas de mémoire graphique
    if (!near) return;
    const g = el.getContext('2d')!;
    g.fillStyle = color;
    const tops = peaks(buffer);
    const per = (clip.duration * buffer.sampleRate) / width; // échantillons par pixel
    const first = clip.trim * buffer.sampleRate;
    // barres de 3 px espacées de 2 px
    for (let x = 0; x < size; x += 5) {
      const start = first + (from + x) * per;
      const last = Math.min(tops.length - 1, Math.floor((start + per * 5) / BLOCK));
      let peak = 0;
      for (let b = Math.floor(start / BLOCK); b <= last; b++) peak = Math.max(peak, tops[b]);
      const h = Math.max(3, Math.min(60, peak * 60));
      g.fillRect(x, 32 - h / 2, 3, h);
    }
  }, [near, buffer, clip.trim, clip.duration, from, size, width, color]);
  return <canvas ref={canvas} style={{ left: from, width: size }} />;
}

export function Waveform({ clip, width, color }: { clip: Clip; width: number; color: string }) {
  const buffer = engine.buffers.get(clip.assetId);
  const total = Math.max(1, width);
  return (
    <span className="wave">
      {buffer && Array.from({ length: Math.ceil(total / TILE) }, (_, i) => (
        <Tile key={i} clip={clip} buffer={buffer} from={i * TILE} size={Math.min(TILE, total - i * TILE)} width={total} color={color} />
      ))}
    </span>
  );
}
