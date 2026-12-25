import { useEffect, useRef, type ReactNode } from 'react';

const PATHS: Record<string, string> = {
  play: 'M8 5v14l11-7z', pause: 'M7 5h4v14H7zM13 5h4v14h-4z', stop: 'M6 6h12v12H6z',
  record: 'M12 5a7 7 0 1 0 .01 0z', plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z',
  upload: 'M11 16V7.8L8.4 10.4 7 9l5-5 5 5-1.4 1.4L13 7.8V16zM5 18h14v2H5z',
  download: 'M11 4h2v8.2l2.6-2.6L17 11l-5 5-5-5 1.4-1.4 2.6 2.6zM5 18h14v2H5z',
  trash: 'M9 4h6l1 2h4v2H4V6h4zM6 9h12l-1 11H7z',
  home: 'M12 4l9 8h-3v8h-4v-5h-4v5H6v-8H3z',
  studio: 'M4 10h2v4H4zM8 6h2v12H8zM12 8h2v8h-2zM16 4h2v16h-2zM20 10h1v4h-1z',
  mix: 'M6 4h2v8h2v3H8v5H6v-5H4v-3h2zM16 4h2v3h2v3h-2v10h-2V10h-2V7h2z',
  spark: 'M12 3l2 6.5 6.5 2.5-6.5 2.5-2 6.5-2-6.5L3.500 12 10 9.500z',
};

export const Icon = ({ name, size = 20 }: { name: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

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

export function FileButton(props: { className?: string; children: ReactNode; multiple?: boolean; disabled?: boolean; onFiles: (f: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" disabled={props.disabled} className={props.className ?? 'btn'} onClick={() => input.current?.click()}>{props.children}</button>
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
