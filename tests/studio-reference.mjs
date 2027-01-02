/* Filet de sécurité du Studio : le montage et l'export doivent rester identiques à la version
   en ligne avant la refonte du Studio (04ce6a1), quelle que soit l'organisation de l'écran. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { environment, projects, pause, tone, importer, SITE } from './outils.mjs';

const t = await environment(8936);
const git = (...a) => execFileSync('git', a, { cwd: SITE, maxBuffer: 1 << 26 });
const before = `${mkdtempSync(`${tmpdir()}/ps-reference-`)}/`;
for (const path of git('ls-tree', '--name-only', '--full-tree', '04ce6a1', 'site/').toString().trim().split('\n'))
  writeFileSync(before + path.split('/').pop(), git('show', `04ce6a1:${path}`));

async function exported(page) {
  const button = page.getByRole('button', { name: 'Exporter' });
  await page.waitForFunction(() => !document.querySelector('[aria-label="Exporter"]').disabled);
  const download = page.waitForEvent('download', { timeout: 60000 });
  await button.click();
  return readFileSync(await (await download).path());
}
/** forme du montage, sans les identifiants tirés au hasard */
const shape = async (page) => (await projects(page))[0].tracks.map((tr) => tr.clips
  .map((c) => [c.start, c.trim, c.duration, [...(c.faded ?? [])].sort().join()].join(' ')).sort());

/** projet chargé : coupes, rognages, fondus, superpositions, effets, panoramique, limiteur, Auto-Tune */
async function compose(page) {
  await page.evaluate(() => new Promise((resolve) => {
    const open = indexedDB.open('project-studio');
    open.onsuccess = () => {
      const tx = open.result.transaction('projects', 'readwrite'), store = tx.objectStore('projects');
      store.openCursor().onsuccess = (e) => {
        const cursor = e.target.result;
        const p = cursor.value, base = p.tracks.find((tr) => tr.clips.length).clips[0];
        const clip = (id, start, trim, duration, faded = []) => ({ id, assetId: base.assetId, start, trim, duration, faded });
        const fx = (more) => ({ enabled: true, eq: { lowCut: 80, low: 2, mid: -3, high: 4, air: 2 }, compression: 0.4,
          delay: { mix: 0.2, time: 0.25, feedback: 0.3 }, reverb: { mix: 0.25, decay: 1.4 }, ...more });
        const track = (id, name, clips, more) => ({ id, name, color: '#ffb547', volume: 0.8, pan: 0, mute: false, solo: false, effects: fx(), clips, ...more });
        p.tracks = [
          track('a', 'Un', [clip('1', 0, 0, 1.5, ['out']), clip('2', 1.5, 1.5, 1, ['in']), clip('3', 4, 0.5, 2, ['in', 'out'])], { pan: -0.4 }),
          track('b', 'Deux', [clip('4', 0.75, 0.2, 2.5, ['in'])], { pan: 0.6, volume: 1.2, effects: fx({ pitch: { on: true, key: 0, scale: 'major', amount: 1, speed: 0.5 } }) }),
          track('c', 'Muette', [clip('5', 0, 0, 3)], { mute: true }),
        ];
        p.limiter = { on: true, threshold: -3, release: 0.1 };
        p.masterVolume = 0.85;
        cursor.update(p);
      };
      tx.oncomplete = () => { open.result.close(); resolve(); };
    };
  }));
}

const results = [];
for (const dir of [before, SITE]) {
  t.state.dir = dir;
  const ctx = await t.context();
  const p = await t.tab(ctx);
  await importer(p, tone(6, 330)); await pause(p, 2000);
  await compose(p);
  await p.reload(); await pause(p, 800);
  const open = p.getByRole('button', { name: 'Ouvrir le studio' }).first();
  if (await open.count()) await open.click();
  await p.waitForSelector('[data-clip]'); await pause(p, 2500);
  const mix = await exported(p);

  // mêmes gestes de montage sur les deux versions, au clavier : sans dépendre des positions à l'écran
  const steps = [];
  const clip = (label) => p.getByRole('button', { name: label });
  const step = async (name, action) => { await action(); await pause(p, 700); steps.push([name, await shape(p)]); };
  await clip('Clip de Un à 4.0 secondes').focus(); await p.keyboard.press('Enter');
  await step('déplacer', () => p.keyboard.press('Shift+ArrowRight'));
  await step('dupliquer', () => p.keyboard.press('Control+d'));
  await step('supprimer', () => p.keyboard.press('Delete'));
  await step('annuler', () => p.getByRole('button', { name: 'Annuler', exact: true }).click());
  await step('rétablir', () => p.getByRole('button', { name: 'Rétablir', exact: true }).click());
  await clip('Clip de Un à 5.0 secondes').focus(); await p.keyboard.press('Enter');
  await step('rogner', () => p.getByRole('slider', { name: 'Bord droit du clip' }).press('Shift+ArrowLeft'));
  await step('zone', async () => {
    await p.getByRole('button', { name: 'Zone' }).click();
    await p.getByRole('button', { name: 'Supprimer la zone' }).click();
  });
  results.push({ mix, steps, after: await exported(p) });
  await ctx.close();
}
const [old, now] = results;
t.ok('l’export de référence n’est pas vide', old.mix.length > 100000, old.mix.length);
t.ok('export identique avec coupes, fondus, effets, Auto-Tune et limiteur', old.mix.equals(now.mix), [old.mix.length, now.mix.length]);
for (const [i, [name, expected]] of old.steps.entries())
  t.ok(`montage identique : ${name}`, JSON.stringify(expected) === JSON.stringify(now.steps[i][1]), [expected, now.steps[i][1]]);
t.ok('les gestes ont bien modifié le montage', JSON.stringify(old.steps[0][1]) !== JSON.stringify(old.steps.at(-1)[1]));
t.ok('export identique après montage', old.after.equals(now.after));
await t.end();
