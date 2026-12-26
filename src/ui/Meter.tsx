import { useEffect, useRef } from 'react';
import { engine } from '../audio/engine';

const FLOOR = -48;

/** Vumètre réel : lit la crête du signal à chaque image, sans redessiner la page. */
export function Meter({ id, color }: { id: string | null; color: string }) {
  const bar = useRef<HTMLSpanElement>(null);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0, shown = 0, hot = 0;
    const tick = () => {
      const peak = id ? engine.trackLevels().get(id) ?? 0 : engine.level();
      const value = peak > 0 ? Math.max(0, Math.min(1, 1 - (20 * Math.log10(peak)) / FLOOR)) : 0;
      shown = Math.max(value, shown - 0.02);
      if (peak >= 0.99) hot = 60; else if (hot > 0) hot--;
      if (bar.current) bar.current.style.height = `${shown * 100}%`;
      root.current?.classList.toggle('clip-warn', hot > 0);
      root.current?.setAttribute('data-level', shown.toFixed(2));
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [id]);
  return <span ref={root} className="meter" aria-hidden="true"><span ref={bar} style={{ background: color }} /></span>;
}
