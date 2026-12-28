import { useEffect, useRef, type ReactNode } from 'react';

const SOLID: Record<string, string> = {
  play: 'M8 5v14l11-7z', pause: 'M7 5h4v14H7zM13 5h4v14h-4z', stop: 'M7 7h10v10H7z',
};
const LINE: Record<string, string> = {
  plus: 'M12 5v14M5 12h14', upload: 'M12 16V4M7 9l5-5 5 5M5 20h14', download: 'M12 4v12M7 11l5 5 5-5M5 20h14',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', home: 'M4 11l8-7 8 7M6 10v10h4v-5h4v5h4V10',
  studio: 'M4 10v4M8 6v12M12 9v6M16 4v16M20 10v4', mix: 'M6 4v16M12 4v16M18 4v16M4 14h4M10 8h4M16 12h4',
  spark: 'M12 3l2.200 6.800L21 12l-6.800 2.200L12 21l-2.200-6.800L3 12l6.800-2.200z',
  undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 016 6', redo: 'M15 7l5 5-5 5M20 12H10a6 6 0 00-6 6',
  zoomIn: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5M8 11h6M11 8v6', zoomOut: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5M8 11h6',
  cut: 'M12 3v18M5 9l3 3-3 3M19 9l-3 3 3 3', range: 'M7 4v16M17 4v16M10 12h4', copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  up: 'M12 19V5M6 11l6-6 6 6',
  metro: 'M8 21h8l-2.500-18h-3zM12 15l6-9',
  bell: 'M6 17v-6a6 6 0 0112 0v6l1.500 1.500h-15zM10 21h4', user: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c1-5 15-5 16 0',
  back: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', down: 'M5 9l7 7 7-7', close: 'M6 6l12 12M18 6L6 18',
};

export const Icon = ({ name, size = 20 }: { name: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill={SOLID[name] ? 'currentColor' : 'none'}
    stroke={SOLID[name] ? 'none' : 'currentColor'} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={SOLID[name] ?? LINE[name]} /></svg>
);

/** Potentiomètre : glisser vers le haut ou la droite pour augmenter ; flèches au clavier. */
export function Knob(props: {
  label: string; value: number; min: number; max: number; step: number;
  format: (v: number) => string; onChange: (v: number) => void;
}) {
  const { label, value, min, max, step, format, onChange } = props;
  const from = useRef<{ x: number; y: number; value: number } | null>(null);
  const clamp = (v: number) => {
    const snapped = min + Math.round((v - min) / step) * step;
    return Number(Math.max(min, Math.min(max, snapped)).toFixed(3));
  };
  const change = (v: number) => { const next = clamp(v); if (next !== value) onChange(next); };
  const end = () => { from.current = null; };
  return (
    <div className="knob" role="slider" tabIndex={0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={format(value)}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = { x: e.clientX, y: e.clientY, value }; }}
      onPointerMove={(e) => { const f = from.current; if (f) change(f.value + ((f.y - e.clientY + e.clientX - f.x) / 180) * (max - min)); }}
      onPointerUp={end} onPointerCancel={end}
      onKeyDown={(e) => {
        const dir = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        change(value + dir * step);
      }}>
      <span className="dial" style={{ ['--turn' as string]: `${((value - min) / (max - min)) * 270}deg` }}><i /></span>
      <b>{format(value)}</b>
      <small>{label}</small>
    </div>
  );
}

export function Slider(props: {
  label: string; value: number; min: number; max: number; step: number;
  format?: (v: number) => string; onChange: (v: number) => void;
}) {
  const { label, value, format, onChange, ...range } = props;
  return (
    <label className="slider">
      <span>{label}</span>
      <output>{format ? format(value) : value}</output>
      <input type="range" {...range} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export function Confirm(props: { title: string; children: ReactNode; onConfirm: () => void; onCancel: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancel.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') props.onCancel(); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  return (
    <div className="overlay">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-label={props.title}>
        <h3>{props.title}</h3>
        <p>{props.children}</p>
        <div className="row end">
          <button ref={cancel} className="btn" onClick={props.onCancel}>Annuler</button>
          <button className="btn danger" onClick={props.onConfirm}>Supprimer</button>
        </div>
      </div>
    </div>
  );
}

export function FileButton(props: { label?: string; className?: string; children: ReactNode; multiple?: boolean; disabled?: boolean; onFiles: (f: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" aria-label={props.label} title={props.label} disabled={props.disabled} className={props.className ?? 'btn'} onClick={() => input.current?.click()}>{props.children}</button>
      <input ref={input} type="file" hidden multiple={props.multiple}
        accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length) props.onFiles(files);
        }} />
    </>
  );
}

export const clock = (t: number) =>
  `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${Math.floor((t % 1) * 10)}`;
