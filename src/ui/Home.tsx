import { useState, type CSSProperties } from 'react';
import type { Studio } from '../state/useStudio';
import { repository } from '../storage';
import { projectEnd, type Project } from '../types';
import { clock, Confirm, FileButton, Icon } from './common';

const WEEK = 7 * 24 * 3600 * 1000;
const NAME_KEY = 'ps-prenom';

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

/** Couleurs de pochette : propres à chaque projet et stables, calculées à partir de son identifiant. */
function hues(id: string): CSSProperties {
  let n = 2166136261;
  for (const c of id) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  const h = (n >>> 8) % 360;
  return { '--h1': h, '--h2': (h + 70) % 360 } as CSSProperties;
}
const initials = (name: string) => name.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase() || '♪';
const Cover = ({ project }: { project: Project }) => <span className="cover" style={hues(project.id)} aria-hidden="true">{initials(project.name)}</span>;

const summary = (p: Project) => `${p.tracks.length} piste${p.tracks.length > 1 ? 's' : ''} · ${p.bpm} BPM · ${clock(projectEnd(p))}`;
const day = (t: number) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

function storedName() {
  try { return localStorage.getItem(NAME_KEY) ?? ''; } catch { return ''; }
}

export function Home({ studio, go }: { studio: Studio; go: (page: string) => void }) {
  const [doomed, setDoomed] = useState<Project | null>(null);
  const [sheet, setSheet] = useState<'' | 'add' | 'profile' | 'notices'>('');
  const [name, setName] = useState(storedName);
  const [draft, setDraft] = useState('');
  const open = async (id: string) => { if (await studio.openProject(id)) go('studio'); };
  const create = async () => { setSheet(''); if (await studio.createProject()) go('studio'); };
  const list = studio.recents.map((p) => (studio.project?.id === p.id ? studio.project : p));
  const featured = studio.project ?? list[0];
  const all = featured && !list.some((p) => p.id === featured.id) ? [featured, ...list] : list;
  const slides = featured ? [featured, ...all.filter((p) => p.id !== featured.id)].slice(0, 5) : [];
  const fresh = all.filter((p) => Date.now() - p.createdAt < WEEK).sort((a, b) => b.createdAt - a.createdAt).slice(0, 6);

  // Seulement des alertes réelles de l'application : il n'y a ni serveur ni notifications « push ».
  const notices = [
    !repository.persistent() && 'Ce navigateur bloque le stockage : vos projets disparaîtront à la fermeture de la page.',
    studio.library === 'busy' && 'Le stockage est occupé. Fermez les autres onglets du studio ; un nouvel essai est fait automatiquement.',
    studio.saveFailed && 'La dernière sauvegarde du projet ouvert a échoué.',
  ].filter((n): n is string => !!n);

  const hour = new Date().getHours();
  const hello = hour >= 5 && hour < 18 ? 'Bonjour' : 'Bonsoir';
  const saveName = () => {
    const next = draft.trim().slice(0, 24);
    setName(next);
    try { localStorage.setItem(NAME_KEY, next); } catch { /* facultatif */ }
    setSheet('');
  };

  return (
    <div className="page home">
      <div className="hello">
        <button className="avatar" aria-label="Modifier votre prénom" onClick={() => { setDraft(name); setSheet('profile'); }}>
          {name ? initials(name) : <Icon name="user" />}
        </button>
        <div className="grow"><span className="eyebrow">PROJECT STUDIO</span><h1>{hello}{name && `, ${name}`}</h1></div>
        <button className="bell" aria-label={notices.length ? `Notifications (${notices.length})` : 'Notifications'} onClick={() => setSheet('notices')}>
          <Icon name="bell" />{notices.length > 0 && <i />}
        </button>
        <button className="add" aria-label="Créer ou importer un projet" onClick={() => setSheet('add')}><Icon name="plus" size={28} /></button>
      </div>

      {!repository.persistent() && <p className="note">Ce navigateur bloque le stockage : vos projets disparaîtront à la fermeture de la page.</p>}

      {slides.length > 0 ? (
        <section className="carousel" aria-label="Reprendre">
          {slides.map((p, i) => (
            <article key={p.id} className={`slide ${i === 0 ? 'featured' : ''}`} style={hues(p.id)}>
              <div className="glass">
                <span className="tag">{i === 0 ? 'Reprendre' : `Modifié le ${day(p.updatedAt)}`}</span>
                <h2>{p.name}</h2>
                <small>{summary(p)}</small>
                <Arrangement project={p} />
                <button className="btn light block" onClick={() => open(p.id)}><Icon name="play" size={18} /> Ouvrir le studio</button>
              </div>
            </article>
          ))}
        </section>
      ) : (
        // tant que le stockage n'a pas répondu, ne pas faire croire qu'il n'y a aucun projet
        <section className="carousel">
          <article className="slide featured solo">
            <div className="glass">
              {studio.library !== 'ready' ? (
                <>
                  <h2>{studio.library === 'loading' ? 'Chargement de vos projets…' : 'Vos projets ne répondent pas'}</h2>
                  {studio.library === 'busy' && <p>Ils ne sont pas perdus : le stockage est occupé. Fermez les autres onglets du studio ; un nouvel essai est fait automatiquement.</p>}
                </>
              ) : (
                <>
                  <h2>Votre studio, dans la poche.</h2>
                  <p>Touchez le bouton + pour créer un projet ou importer une instrumentale. Gratuit, sans compte, sauvegardé sur cet appareil.</p>
                </>
              )}
            </div>
          </article>
        </section>
      )}

      {fresh.length > 0 && (
        <section className="week">
          <h3>Nouveau cette semaine</h3>
          <div className="week-row">
            {fresh.map((p) => (
              <button key={p.id} className="glow" style={hues(p.id)} onClick={() => open(p.id)}>
                <strong>{p.name}</strong>
                <small>Créé le {day(p.createdAt)}</small>
              </button>
            ))}
          </div>
        </section>
      )}

      {all.length > 0 && (
        <section>
          <h3>Mes projets</h3>
          <ul className="projects">
            {all.map((p) => (
              <li key={p.id}>
                <button className="project" onClick={() => open(p.id)}>
                  <Cover project={p} />
                  <span className="grow"><strong>{p.name}</strong><small>{summary(p)}</small><small>Modifié le {day(p.updatedAt)}</small></span>
                </button>
                <button className="icon" aria-label={`Supprimer ${p.name}`} onClick={() => setDoomed(p)}><Icon name="trash" /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {sheet && (
        <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) setSheet(''); }}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label={sheet === 'add' ? 'Ajouter un projet' : sheet === 'profile' ? 'Votre prénom' : 'Notifications'}>
            <div className="row">
              <h2 className="grow">{sheet === 'add' ? 'Ajouter un projet' : sheet === 'profile' ? 'Votre prénom' : 'Notifications'}</h2>
              <button className="icon" aria-label="Fermer le panneau" onClick={() => setSheet('')}><Icon name="close" /></button>
            </div>
            {sheet === 'add' && (
              <>
                <button className="choice-card" onClick={create}>
                  <Icon name="plus" size={24} /><span><b>Nouveau projet</b><small>Une piste voix prête à enregistrer</small></span>
                </button>
                <FileButton className="choice-card" onFiles={async (f) => {
                  setSheet('');
                  if (!(await studio.createProject(f[0].name.replace(/\.[^.]+$/, '')))) return;
                  await studio.importFiles(f, true);
                  go('studio');
                }}>
                  <Icon name="upload" size={24} /><span><b>Importer une instrumentale</b><small>MP3, WAV ou M4A</small></span>
                </FileButton>
              </>
            )}
            {sheet === 'profile' && (
              <form onSubmit={(e) => { e.preventDefault(); saveName(); }}>
                <label className="field">Affiché dans la salutation, gardé uniquement sur cet appareil
                  <input value={draft} maxLength={24} autoComplete="given-name" onChange={(e) => setDraft(e.target.value)} />
                </label>
                <button className="btn primary block">Enregistrer le prénom</button>
              </form>
            )}
            {sheet === 'notices' && (notices.length
              ? notices.map((n) => <p key={n} className="card">{n}</p>)
              : <p className="empty">Aucune alerte. Cette cloche signale seulement les problèmes de stockage et de sauvegarde.</p>)}
          </div>
        </div>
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
