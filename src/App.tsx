import { useEffect, useState } from 'react';
import { interruptedProject } from './state/pending';
import { engine } from './audio/engine';
import { useStudio } from './state/useStudio';
import { Assistant } from './ui/Assistant';
import { clock, Icon } from './ui/common';
import { Home } from './ui/Home';
import { Mixer } from './ui/Mixer';
import { StudioPage } from './ui/StudioPage';
import { tailSeconds } from './audio/effects';
import { projectEnd } from './types';

const PAGES = [['accueil', 'Accueil', 'home'], ['studio', 'Studio', 'studio'], ['mixage', 'Mixage', 'mix'], ['assistant', 'Assistant', 'spark']] as const;
const fromHash = () => PAGES.find((p) => p[0] === location.hash.slice(1))?.[0] ?? 'accueil';

export function App() {
  const studio = useStudio();
  const [page, setPage] = useState<string>(fromHash);
  const [now, setNow] = useState({ position: 0, level: 0, playing: false, count: 0 });

  const go = (next: string) => {
    setPage(next);
    try { history.replaceState(null, '', `#${next}`); } catch { /* facultatif */ }
    scrollTo(0, 0);
  };

  useEffect(() => {
    const onHash = () => setPage(fromHash());
    addEventListener('hashchange', onHash);
    // Après un rechargement (ex. autorisation du micro), rouvrir le dernier projet.
    // Une prise interrompue attend : son projet est ouvert tout de suite, quelle que soit la page.
    void (async () => {
      const waiting = await interruptedProject();
      if (waiting && (await studio.openProject(waiting))) { go('studio'); return; }
      if (fromHash() === 'accueil') return;
      let last: string | null = null;
      try { last = localStorage.getItem('ps-last'); } catch { /* facultatif */ }
      if (!last || !(await studio.openProject(last))) go('accueil');
    })();
    return () => removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const p = studio.project;
      if (p && engine.state === 'playing' && studio.recordState === 'idle' && projectEnd(p) > 0 && engine.position() > projectEnd(p) + tailSeconds(p.tracks)) engine.stop();
      const next = { position: engine.position(), level: engine.level(), playing: engine.state === 'playing', count: Math.ceil((engine.countInLeft() * (p?.bpm ?? 90)) / 60) };
      setNow((old) => (old.position === next.position && old.level === next.level && old.playing === next.playing && old.count === next.count ? old : next));
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [studio.project, studio.recordState]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).matches('textarea, input:not([type=range]):not([type=checkbox])');
      if (typing || !(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); studio.undo(); }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); studio.redo(); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [studio.undo, studio.redo]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || /INPUT|BUTTON|TEXTAREA/.test((e.target as HTMLElement).tagName)) return;
      e.preventDefault();
      if (studio.recordState === 'recording') void studio.stop();
      else void studio.playPause();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [studio.playPause, studio.stop, studio.recordState]);

  const recording = studio.recordState === 'recording';
  const view = studio.project ? page : 'accueil';

  return (
    <div className={`app view-${view}`}>
      <header>
        <button className="brand" onClick={() => go('accueil')}><span /> PROJECT STUDIO</button>
        <nav>
          {PAGES.map(([id, label, icon]) => (
            <button key={id} className={view === id ? 'on' : ''} disabled={id !== 'accueil' && !studio.project} onClick={() => go(id)}>
              <Icon name={icon} /> {label}
            </button>
          ))}
        </nav>
      </header>

      <main>
        {view === 'accueil' && <Home studio={studio} go={go} />}
        {view === 'studio' && <StudioPage studio={studio} position={now.position} go={go} />}
        {view === 'mixage' && <Mixer studio={studio} />}
        {view === 'assistant' && <Assistant studio={studio} />}
      </main>

      {(studio.message || studio.busy) && (
        <div className="toast" role="status">
          <span>{studio.busy || studio.message}</span>
          {!studio.busy && <button aria-label="Fermer" onClick={() => studio.setMessage('')}>×</button>}
        </div>
      )}

      {studio.project && (
        <footer className="transport">
          <button className="round" aria-label="Arrêter" disabled={studio.recordState === 'starting' || studio.recordState === 'saving'} onClick={() => void studio.stop()}><Icon name="stop" /></button>
          <button className="round play" aria-label={now.playing ? 'Pause' : 'Lire'} disabled={studio.recordState !== 'idle'} onClick={() => void studio.playPause()}>
            <Icon name={now.playing && !recording ? 'pause' : 'play'} />
          </button>
          <button className={`round rec ${recording ? 'live' : ''}`} aria-label={recording ? 'Terminer la prise' : 'Enregistrer'}
            disabled={studio.recordState === 'starting' || studio.recordState === 'saving' || !!studio.busy}
            onClick={() => { if (recording) void studio.stop(); else void studio.record(); }}>
            <span />
          </button>
          <button className={`round ${studio.click ? 'on' : ''}`} aria-label="Métronome" aria-pressed={studio.click} title="Métronome" onClick={studio.toggleClick}><Icon name="metro" /></button>
          <div className="time">
            <strong>{clock(now.position)}</strong>
            <div className={`vu ${now.level >= 0.99 ? 'clip-warn' : ''}`} title="Niveau de sortie (rouge : saturation)"><b style={{ width: `${Math.sqrt(now.level) * 100}%` }} /></div>
            <small>{recording && now.count > 0 ? `Décompte : ${now.count}` : recording ? 'Enregistrement…' : studio.recordState === 'starting' ? 'Micro…' : `${studio.project.bpm} BPM`}</small>
          </div>
        </footer>
      )}
    </div>
  );
}
