import { useState } from 'react';
import type { Studio } from '../state/useStudio';
import { repository } from '../storage';
import { projectEnd, type Project } from '../types';
import { clock, Confirm, FileButton, Icon } from './common';

/** Vue miniature de l'arrangement : les vraies positions des blocs de chaque piste. */
function Arrangement({ project }: { project: Project }) {
  const end = projectEnd(project) || 1;
  return (
    <span className="arrangement" aria-hidden="true">
      {project.tracks.slice(0, 5).map((t) => (
        <span key={t.id}>{t.clips.map((c) => <i key={c.id} style={{ left: `${(c.start / end) * 100}%`, width: `${(c.duration / end) * 100}%`, background: t.color }} />)}</span>
      ))}
    </span>
  );
}

const details = (p: Project) => `${p.tracks.length} piste(s) · ${p.bpm} BPM · ${clock(projectEnd(p))} · ${new Date(p.updatedAt).toLocaleDateString('fr-FR')}`;

export function Home({ studio, go }: { studio: Studio; go: (page: string) => void }) {
  const [doomed, setDoomed] = useState<Project | null>(null);
  const open = async (id: string) => { if (await studio.openProject(id)) go('studio'); };
  const create = async () => { if (await studio.createProject()) go('studio'); };
  const list = studio.recents.map((p) => (studio.project?.id === p.id ? studio.project : p));
  const featured = studio.project ?? list[0];
  const others = list.filter((p) => p.id !== featured?.id);
  return (
    <div className="page home">
      <div className="page-head">
        <div className="grow"><span className="eyebrow">PROJECT STUDIO</span><h1>Vos projets</h1></div>
        <button className="square accent" aria-label="Nouveau projet" title="Nouveau projet" onClick={create}><Icon name="plus" size={24} /></button>
      </div>
      {!repository.persistent() && <p className="note">Ce navigateur bloque le stockage : vos projets disparaîtront à la fermeture de la page.</p>}

      {featured ? (
        <section className="featured">
          <div className="row">
            <div className="grow"><span className="tag">Reprendre</span><h2>{featured.name}</h2><small>{details(featured)}</small></div>
            <button className="icon" aria-label={`Supprimer ${featured.name}`} onClick={() => setDoomed(featured)}><Icon name="trash" /></button>
          </div>
          <Arrangement project={featured} />
          <button className="btn light block" onClick={() => open(featured.id)}><Icon name="play" size={18} /> Ouvrir le studio</button>
        </section>
      ) : studio.library !== 'ready' ? (
        // tant que le stockage n'a pas répondu, ne pas faire croire qu'il n'y a aucun projet
        <section className="featured">
          <h2>{studio.library === 'loading' ? 'Chargement de vos projets…' : 'Vos projets ne répondent pas'}</h2>
          {studio.library === 'busy' && <p>Ils ne sont pas perdus : le stockage est occupé. Fermez les autres onglets du studio ; un nouvel essai est fait automatiquement.</p>}
        </section>
      ) : (
        <section className="featured">
          <h2>Votre studio, dans la poche.</h2>
          <p>Posez une instrumentale, enregistrez votre voix, mixez. Gratuit et sans compte. Chaque projet est sauvegardé sur cet appareil.</p>
          <button className="btn light block" onClick={create}><Icon name="plus" size={18} /> Nouveau projet</button>
        </section>
      )}

      <FileButton className="import-card" onFiles={async (f) => {
        if (!(await studio.createProject(f[0].name.replace(/\.[^.]+$/, '')))) return;
        await studio.importFiles(f, true);
        go('studio');
      }}>
        <Icon name="upload" size={22} /><span><b>Importer une instrumentale</b><small>MP3, WAV ou M4A</small></span>
      </FileButton>

      {others.length > 0 && <h3>Récents</h3>}
      <ul className="projects">
        {others.map((p) => (
          <li key={p.id}>
            <button className="project" onClick={() => open(p.id)}>
              <span className="badge" style={{ background: p.tracks[0]?.color }}><Icon name="studio" /></span>
              <span className="grow"><strong>{p.name}</strong><small>{details(p)}</small></span>
            </button>
            <button className="icon" aria-label={`Supprimer ${p.name}`} onClick={() => setDoomed(p)}><Icon name="trash" /></button>
          </li>
        ))}
      </ul>
      {doomed && (
        <Confirm title="Supprimer le projet ?" onCancel={() => setDoomed(null)}
          onConfirm={() => { void studio.deleteProject(doomed); setDoomed(null); }}>
          « {doomed.name} » et ses enregistrements seront définitivement effacés.
        </Confirm>
      )}
    </div>
  );
}
