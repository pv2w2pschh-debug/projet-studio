import type { Studio } from '../state/useStudio';
import { FileButton, Icon, Slider } from './common';
import { Timeline } from './Timeline';

export function StudioPage({ studio, position }: { studio: Studio; position: number }) {
  const p = studio.project!;
  return (
    <div className="page wide">
      <div className="row wrap title">
        <input className="project-name" aria-label="Nom du projet" value={p.name} onChange={(e) => studio.update((x) => ({ ...x, name: e.target.value }))} />
        <label className="bpm">BPM
          <input type="number" min={40} max={240} key={p.bpm} defaultValue={p.bpm}
            onBlur={(e) => {
              const bpm = Math.max(40, Math.min(240, Number(e.target.value) || p.bpm));
              e.target.value = String(bpm);
              if (bpm !== p.bpm) studio.update((x) => ({ ...x, bpm }));
            }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        </label>
        <small className="status">{studio.saved ? 'Sauvegardé' : 'Sauvegarde…'}</small>
      </div>
      <div className="row wrap">
        <FileButton disabled={studio.recordState !== 'idle'} multiple onFiles={(f) => void studio.importFiles(f)}><Icon name="upload" size={18} /> Importer</FileButton>
        <button className="btn" onClick={() => void studio.exportMix()} disabled={studio.recordState !== 'idle' || !!studio.busy || !p.tracks.some((t) => t.clip)}><Icon name="download" size={18} /> Exporter</button>
      </div>
      <details className="sync">
        <summary>Synchronisation de la voix</summary>
        <Slider label="Calage du micro (prochaines prises)" min={-200} max={400} step={5} value={studio.latencyMs}
          format={(v) => `${v} ms`} onChange={studio.changeLatency} />
        <p className="note">Si vos prises sonnent en retard, augmentez la valeur ; en avance, diminuez-la. Les écouteurs Bluetooth ajoutent un grand retard : préférez un casque filaire.</p>
        {studio.captureMode && <p className="note">Dernière prise : capture {studio.captureMode}.</p>}
      </details>
      <Timeline studio={studio} position={position} />
      <p className="note">Utilisez un casque pendant l’enregistrement, sinon le micro reprend l’instrumentale. Glissez un bloc audio pour le déplacer (flèches du clavier pour un réglage fin).</p>
    </div>
  );
}
