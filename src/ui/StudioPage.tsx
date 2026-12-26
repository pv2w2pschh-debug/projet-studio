import { useState } from 'react';
import type { Studio } from '../state/useStudio';
import { TempoSheet } from './TempoSheet';
import { FileButton, Icon } from './common';
import { Timeline } from './Timeline';

export function StudioPage({ studio, position, go }: { studio: Studio; position: number; go: (page: string) => void }) {
  const p = studio.project!;
  const [tempo, setTempo] = useState(false);
  return (
    <div className="page wide studio">
      <div className="page-head">
        <button className="square" aria-label="Retour aux projets" onClick={() => go('accueil')}><Icon name="back" /></button>
        <div className="grow">
          <input className="project-name" aria-label="Nom du projet" value={p.name} onChange={(e) => studio.update((x) => ({ ...x, name: e.target.value }))} />
          <div className="sub">
            <label className="bpm">BPM
              <input type="number" min={40} max={240} key={p.bpm} defaultValue={p.bpm}
                onBlur={(e) => {
                  const bpm = Math.max(40, Math.min(240, Number(e.target.value) || p.bpm));
                  e.target.value = String(bpm);
                  if (bpm !== p.bpm) studio.update((x) => ({ ...x, bpm }));
                }}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
            </label>
            <button className="tempo-btn" onClick={() => setTempo(true)}>Tempo</button>
            <small className="status">{studio.saved ? 'Sauvegardé' : studio.saveFailed ? 'Non sauvegardé' : 'Sauvegarde…'}</small>
          </div>
        </div>
        <FileButton className="square" label="Importer" disabled={studio.recordState !== 'idle'} multiple onFiles={(f) => void studio.importFiles(f)}><Icon name="upload" /></FileButton>
        <button className="square" aria-label="Exporter" title="Exporter le mixage" onClick={() => void studio.exportMix()} disabled={studio.recordState !== 'idle' || !!studio.busy || !p.tracks.some((t) => t.clips.length)}><Icon name="download" /></button>
      </div>
      {tempo && <TempoSheet studio={studio} onClose={() => setTempo(false)} />}
      <Timeline studio={studio} position={position} />
    </div>
  );
}
