import { useState } from 'react';
import { PRESETS } from '../audio/presets';
import type { Studio } from '../state/useStudio';
import type { Effects } from '../types';
import { AutoTune } from './AutoTune';
import { Icon, Knob } from './common';
import { Meter } from './Meter';
import { Voices } from './Voices';
import { defaultLimiter, type LimiterSettings } from '../dsp/limiter';
import { defaultPitch, NOTE_NAMES, SCALES } from '../dsp/scales';

export function TrackPicker({ studio }: { studio: Studio }) {
  return (
    <div className="picker">
      {studio.project!.tracks.map((t) => (
        <button key={t.id} className={t.id === studio.selectedId ? 'on' : ''} style={{ ['--c' as string]: t.color }} onClick={() => studio.setSelected(t.id)}>{t.name || 'Sans nom'}</button>
      ))}
    </div>
  );
}

const pct = (v: number) => `${Math.round(v * 100)} %`;
const db = (v: number) => `${v > 0 ? '+' : ''}${v} dB`;

export function Mixer({ studio }: { studio: Studio }) {
  const p = studio.project!;
  const track = p.tracks.find((t) => t.id === studio.selectedId) ?? p.tracks[0];
  const [tab, setTab] = useState('eq');
  const [tune, setTune] = useState(false);
  const [live, setLive] = useState(false);
  const [vocal, setVocal] = useState(false);
  if (!track) return <div className="page"><p className="empty">Ajoutez une piste dans le studio pour la mixer.</p></div>;
  const fx = track.effects;
  const set = (change: Partial<Effects>) => studio.updateTrack(track.id, (t) => ({ ...t, effects: { ...t.effects, ...change } }));
  const active = PRESETS.find((x) => JSON.stringify({ ...x.effects, enabled: fx.enabled }) === JSON.stringify({ ...fx, pitch: undefined, comp: undefined }) && !fx.comp)?.id;

  const pitch = fx.pitch ?? defaultPitch();
  const comp = fx.comp ?? { attack: 0.008, release: 0.2, gain: 0 };
  const limiter = p.limiter ?? defaultLimiter();
  const setLimiter = (change: Partial<LimiterSettings>) => studio.update((x) => ({ ...x, limiter: { ...(x.limiter ?? defaultLimiter()), ...change } }));
  const panText = (v: number) => (v === 0 ? 'Centre' : `${Math.round(Math.abs(v) * 100)} ${v < 0 ? 'G' : 'D'}`);
  const summary = fx.enabled && pitch.on
    ? `Activé · ${pitch.scale === 'chromatic' ? 'toutes les notes' : `${NOTE_NAMES[pitch.key]} ${SCALES[pitch.scale].label.toLowerCase()}`}`
    : 'Désactivé';

  return (
    <div className="page wide mixage">
      <div className="page-head">
        <div className="grow"><h1>Mixage</h1><span className="sub">{track.name || 'Sans nom'} sélectionnée</span></div>
        <label className="check"><input type="checkbox" checked={fx.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Effets</label>
      </div>

      <div className="console">
        {p.tracks.map((t) => (
          <div key={t.id} className={`strip ${t.id === track.id ? 'on' : ''}`} style={{ ['--c' as string]: t.color }}>
            <button className="strip-name" aria-pressed={t.id === track.id} onClick={() => studio.setSelected(t.id)}>{t.name || 'Sans nom'}</button>
            <small>{panText(t.pan)}</small>
            <div className="fader-row">
              <Meter id={t.id} color={t.color} />
            <input className="fader" type="range" aria-label={`Fader ${t.name}`} min={0} max={1.5} step={0.01} value={t.volume}
              onChange={(e) => studio.updateTrack(t.id, { volume: Number(e.target.value) })} />
            </div>
            <output>{pct(t.volume)}</output>
          </div>
        ))}
        <div className="strip master">
          <span className="strip-name">Général</span>
          <small>Stéréo</small>
          <div className="fader-row">
            <Meter id={null} color="#f4f3f8" />
          <input className="fader" type="range" aria-label="Fader général" min={0} max={1.2} step={0.01} value={p.masterVolume}
            onChange={(e) => { const masterVolume = Number(e.target.value); studio.update((x) => ({ ...x, masterVolume })); }} />
          </div>
          <output>{pct(p.masterVolume)}</output>
        </div>
      </div>

      <button className={`tune-row ${tune ? 'open' : ''}`} aria-expanded={tune} onClick={() => setTune(!tune)}>
        <span><b>Auto-Tune</b><small>{live ? '● Direct en cours' : summary}</small></span>
        <Icon name={tune ? 'down' : 'next'} />
      </button>
      {/* toujours monté : le direct continue pendant qu'on règle les effets */}
      <div hidden={!tune}><AutoTune key={track.id} studio={studio} track={track} onLive={setLive} /></div>

      <button className={`tune-row ${vocal ? 'open' : ''}`} aria-expanded={vocal} onClick={() => setVocal(!vocal)}>
        <span><b>Production vocale</b><small>Doublages, harmonies, chœurs, ad-libs</small></span>
        <Icon name={vocal ? 'down' : 'next'} />
      </button>
      {vocal && <Voices key={track.voiceOf ?? track.id} studio={studio} track={track} />}

      <div className="presets" role="group" aria-label="Presets vocaux">
        {PRESETS.map((x) => (
          <button key={x.id} className={active === x.id ? 'on' : ''} aria-pressed={active === x.id} onClick={() => set({ ...structuredClone(x.effects), comp: undefined })}>
            <strong>{x.name}</strong><small>{x.hint}</small>
          </button>
        ))}
      </div>

      <div className="tabs" role="group" aria-label="Catégorie d’effet">
        {[['eq', 'Égaliseur'], ['comp', 'Compression'], ['reverb', 'Reverb'], ['delay', 'Delay'], ['level', 'Niveau'], ['limit', 'Limiteur']].map(([id, label]) => (
          <button key={id} className={tab === id ? 'on' : ''} aria-pressed={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      <div className="modules">
        <section className={`module ${tab === 'eq' ? 'show' : ''}`}>
          <h3>Égaliseur</h3>
          <div className="knobs four">
            <Knob label="Coupe-bas" min={20} max={600} step={5} value={fx.eq.lowCut} format={(v) => `${v} Hz`} onChange={(lowCut) => set({ eq: { ...fx.eq, lowCut } })} />
            <Knob label="Graves" min={-12} max={12} step={0.5} value={fx.eq.low} format={db} onChange={(low) => set({ eq: { ...fx.eq, low } })} />
            <Knob label="Bas-médiums" min={-12} max={12} step={0.5} value={fx.eq.lowMid ?? 0} format={db} onChange={(lowMid) => set({ eq: { ...fx.eq, lowMid } })} />
            <Knob label="Médiums" min={-12} max={12} step={0.5} value={fx.eq.mid} format={db} onChange={(mid) => set({ eq: { ...fx.eq, mid } })} />
            <Knob label="Présence" min={-12} max={12} step={0.5} value={fx.eq.highMid ?? 0} format={db} onChange={(highMid) => set({ eq: { ...fx.eq, highMid } })} />
            <Knob label="Aigus" min={-12} max={12} step={0.5} value={fx.eq.high} format={db} onChange={(high) => set({ eq: { ...fx.eq, high } })} />
            <Knob label="Air" min={-12} max={12} step={0.5} value={fx.eq.air ?? 0} format={db} onChange={(air) => set({ eq: { ...fx.eq, air } })} />
          </div>
        </section>
        <section className={`module ${tab === 'comp' ? 'show' : ''}`}>
          <h3>Compression</h3>
          <div className="knobs">
            <Knob label="Intensité" min={0} max={1} step={0.01} value={fx.compression} format={pct} onChange={(compression) => set({ compression })} />
            <Knob label="Attaque" min={1} max={100} step={1} value={Math.round(comp.attack * 1000)} format={(v) => `${v} ms`} onChange={(v) => set({ comp: { ...comp, attack: v / 1000 } })} />
            <Knob label="Relâchement" min={20} max={1000} step={10} value={Math.round(comp.release * 1000)} format={(v) => `${v} ms`} onChange={(v) => set({ comp: { ...comp, release: v / 1000 } })} />
            <Knob label="Gain de sortie" min={-12} max={12} step={0.5} value={comp.gain} format={db} onChange={(gain) => set({ comp: { ...comp, gain } })} />
          </div>
        </section>
        <section className={`module ${tab === 'reverb' ? 'show' : ''}`}>
          <h3>Reverb</h3>
          <div className="knobs">
            <Knob label="Dosage" min={0} max={1} step={0.01} value={fx.reverb.mix} format={pct} onChange={(mix) => set({ reverb: { ...fx.reverb, mix } })} />
            <Knob label="Durée" min={0.4} max={5} step={0.2} value={fx.reverb.decay} format={(v) => `${v.toFixed(1)} s`} onChange={(decay) => set({ reverb: { ...fx.reverb, decay } })} />
          </div>
        </section>
        <section className={`module ${tab === 'delay' ? 'show' : ''}`}>
          <h3>Delay (écho)</h3>
          <div className="knobs">
            <Knob label="Dosage" min={0} max={1} step={0.01} value={fx.delay.mix} format={pct} onChange={(mix) => set({ delay: { ...fx.delay, mix } })} />
            <Knob label="Temps" min={0.05} max={1.5} step={0.01} value={fx.delay.time} format={(v) => `${Math.round(v * 1000)} ms`} onChange={(time) => set({ delay: { ...fx.delay, time } })} />
            <Knob label="Répétitions" min={0} max={0.85} step={0.01} value={fx.delay.feedback} format={pct} onChange={(feedback) => set({ delay: { ...fx.delay, feedback } })} />
          </div>
          <div className="row wrap">
            {([['1/4', 1], ['1/8', 0.5], ['1/8 pointé', 0.75]] as const).map(([label, k]) => (
              <button key={label} className="btn small" onClick={() => set({ delay: { ...fx.delay, time: Math.min(1.5, (60 / p.bpm) * k) } })}>Caler {label}</button>
            ))}
          </div>
        </section>
        <section className={`module ${tab === 'level' ? 'show' : ''}`}>
          <h3>Niveau</h3>
          <div className="knobs">
            <Knob label="Volume" min={0} max={1.5} step={0.01} value={track.volume} format={pct} onChange={(volume) => studio.updateTrack(track.id, { volume })} />
            <Knob label="Gauche / droite" min={-1} max={1} step={0.05} value={track.pan} format={panText} onChange={(pan) => studio.updateTrack(track.id, { pan })} />
            <Knob label="Volume général" min={0} max={1.2} step={0.01} value={p.masterVolume} format={pct} onChange={(masterVolume) => studio.update((x) => ({ ...x, masterVolume }))} />
          </div>
        </section>
        <section className={`module ${tab === 'limit' ? 'show' : ''}`}>
          <h3>Limiteur (volume général)</h3>
          <label className="check center"><input type="checkbox" role="switch" checked={limiter.on} onChange={(e) => setLimiter({ on: e.target.checked })} /> Limiteur activé</label>
          <div className="knobs">
            <Knob label="Plafond" min={-12} max={0} step={0.5} value={limiter.ceiling} format={db} onChange={(ceiling) => setLimiter({ ceiling })} />
            <Knob label="Amplification" min={0} max={12} step={0.5} value={limiter.boost} format={db} onChange={(boost) => setLimiter({ boost })} />
          </div>
          <p className="note">Empêche le mixage final de dépasser le plafond. L’amplification rend l’ensemble plus fort.</p>
        </section>
      </div>
    </div>
  );
}
