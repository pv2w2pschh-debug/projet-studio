import { useState } from 'react';
import type { Studio } from '../state/useStudio';
import { repository } from '../storage';
import { projectEnd, type Project } from '../types';
import { clock, Confirm, FileButton, Icon } from './common';

export function Home({ studio, go }: { studio: Studio; go: (page: string) => void }) {
  const [doomed, setDoomed] = useState<Project | null>(null);
  const open = async (id: string) => { if (await studio.openProject(id)) go('studio'); };
  return (
    <div className="page">
      <section className="hero">
        <h1>Votre studio, dans la poche.</h1>
        <p>Posez une instrumentale, enregistrez votre voix, mixez. Gratuit et sans compte.</p>
        <div className="row wrap">
          <button className="btn primary big" onClick={async () => { await studio.createProject(); go('studio'); }}>
            <Icon name="plus" /> Nouveau projet
          </button>
          <FileButton className="btn big" onFiles={async (f) => {
            await studio.createProject(f[0].name.replace(/\.[^.]+$/, ''));
            await studio.importFiles(f, true);
            go('studio');
          }}>
            <Icon name="upload" /> Importer une instrumentale
          </FileButton>
          {studio.project && <button className="btn big" onClick={() => go('studio')}><Icon name="studio" /> Ouvrir le studio</button>}
        </div>
      </section>

      <h2>Projets récents</h2>
      {!repository.persistent() && <p className="note">Ce navigateur bloque le stockage : vos projets disparaîtront à la fermeture de la page.</p>}
      {studio.recents.length === 0 ? (
        <p className="empty">Aucun projet pour l’instant. Créez le premier : il sera sauvegardé automatiquement sur cet appareil.</p>
      ) : (
        <ul className="projects">
          {studio.recents.map((p) => {
            const shown = studio.project?.id === p.id ? studio.project : p;
            return (
              <li key={p.id}>
                <button className="project" onClick={() => open(p.id)}>
                  <span className="stripes">{shown.tracks.slice(0, 6).map((t) => <i key={t.id} style={{ background: t.color }} />)}</span>
                  <strong>{shown.name}</strong>
                  <small>{shown.tracks.length} piste(s) · {clock(projectEnd(shown))} · {new Date(shown.updatedAt).toLocaleDateString('fr-FR')}</small>
                </button>
                <button className="icon" aria-label={`Supprimer ${shown.name}`} onClick={() => setDoomed(shown)}><Icon name="trash" /></button>
              </li>
            );
          })}
        </ul>
      )}
      {doomed && (
        <Confirm title="Supprimer le projet ?" onCancel={() => setDoomed(null)}
          onConfirm={() => { void studio.deleteProject(doomed); setDoomed(null); }}>
          « {doomed.name} » et ses enregistrements seront définitivement effacés.
        </Confirm>
      )}
    </div>
  );
}
