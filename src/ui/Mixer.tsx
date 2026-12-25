import { PRESETS } from '../audio/presets';
import type { Studio } from '../state/useStudio';
import type { Effects } from '../types';
import { Slider } from './common';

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
  if (!track) return <div className="page"><p className="empty">Ajoutez une piste dans le studio pour la mixer.</p></div>;
  const fx = track.effects;
  const set = (change: Partial<Effects>) => studio.updateTrack(track.id, (t) => ({ ...t, effects: { ...t.effects, ...change } }));
  const active = PRESETS.find((x) => JSON.stringify({ ...x.effects, enabled: fx.enabled }) === JSON.stringify(fx))?.id;

  return (
    <div className="page wide">
      <h2>Mixage</h2>
      <TrackPicker studio={studio} />
      <label className="check"><input type="checkbox" checked={fx.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Effets activés (décochez pour comparer)</label>
      <h3>Presets vocaux</h3>
      <div className="presets">
        {PRESETS.map((x) => (
          <button key={x.id} className={active === x.id ? 'on' : ''} onClick={() => set(structuredClone(x.effects))}>
            <strong>{x.name}</strong><small>{x.hint}</small>
          </button>
        ))}
      </div>
      <div className="grid">
        <section className="card">
          <h3>Niveau</h3>
          <Slider label="Volume" min={0} max={1.5} step={0.01} value={track.volume} format={pct} onChange={(volume) => studio.updateTrack(track.id, { volume })} />
          <Slider label="Gauche / droite" min={-1} max={1} step={0.05} value={track.pan} format={(v) => v === 0 ? 'Centre' : `${Math.round(Math.abs(v) * 100)} ${v < 0 ? 'G' : 'D'}`} onChange={(pan) => studio.updateTrack(track.id, { pan })} />
          <Slider label="Volume général" min={0} max={1.2} step={0.01} value={p.masterVolume} format={pct} onChange={(masterVolume) => studio.update((x) => ({ ...x, masterVolume }))} />
        </section>
        <section className="card">
          <h3>Égaliseur</h3>
          <Slider label="Coupe-bas" min={20} max={600} step={5} value={fx.eq.lowCut} format={(v) => `${v} Hz`} onChange={(lowCut) => set({ eq: { ...fx.eq, lowCut } })} />
          <Slider label="Graves" min={-12} max={12} step={0.5} value={fx.eq.low} format={db} onChange={(low) => set({ eq: { ...fx.eq, low } })} />
          <Slider label="Médiums" min={-12} max={12} step={0.5} value={fx.eq.mid} format={db} onChange={(mid) => set({ eq: { ...fx.eq, mid } })} />
          <Slider label="Aigus" min={-12} max={12} step={0.5} value={fx.eq.high} format={db} onChange={(high) => set({ eq: { ...fx.eq, high } })} />
        </section>
        <section className="card">
          <h3>Compression</h3>
          <Slider label="Intensité" min={0} max={1} step={0.01} value={fx.compression} format={pct} onChange={(compression) => set({ compression })} />
          <h3>Reverb</h3>
          <Slider label="Dosage" min={0} max={1} step={0.01} value={fx.reverb.mix} format={pct} onChange={(mix) => set({ reverb: { ...fx.reverb, mix } })} />
          <Slider label="Durée" min={0.4} max={5} step={0.2} value={fx.reverb.decay} format={(v) => `${v.toFixed(1)} s`} onChange={(decay) => set({ reverb: { ...fx.reverb, decay } })} />
        </section>
        <section className="card">
          <h3>Delay (écho)</h3>
          <Slider label="Dosage" min={0} max={1} step={0.01} value={fx.delay.mix} format={pct} onChange={(mix) => set({ delay: { ...fx.delay, mix } })} />
          <Slider label="Temps" min={0.05} max={1.5} step={0.01} value={fx.delay.time} format={(v) => `${Math.round(v * 1000)} ms`} onChange={(time) => set({ delay: { ...fx.delay, time } })} />
          <Slider label="Répétitions" min={0} max={0.85} step={0.01} value={fx.delay.feedback} format={pct} onChange={(feedback) => set({ delay: { ...fx.delay, feedback } })} />
          <div className="row wrap">
            {([['1/4', 1], ['1/8', 0.5], ['1/8 pointé', 0.75]] as const).map(([label, k]) => (
              <button key={label} className="btn small" onClick={() => set({ delay: { ...fx.delay, time: Math.min(1.5, (60 / p.bpm) * k) } })}>Caler {label}</button>
            ))}
          </div>
        </section>
        <section className="card soon">
          <h3>Correction de justesse <em>À venir</em></h3>
          <p>Pas encore disponible : elle ne modifie rien pour le moment. Elle demande un traitement de hauteur dédié (AudioWorklet), prévu dans une prochaine étape.</p>
        </section>
      </div>
    </div>
  );
}
