/* P2 sur iPhone : Safari gèle ou recharge la page quand on la quitte. La prise doit survivre.
   Ces pannes sont imitées dans Chromium : ce test ne remplace pas un essai sur un vrai iPhone. */
import { environment, projects, pause, importer, toast } from './outils.mjs';
const t = await environment(8936);

async function recording({ standard = false, countIn = 0, seconds = 3.5 } = {}) {
  const ctx = await t.context(true);
  await ctx.addInitScript(([n, s]) => {
    localStorage.setItem('ps-countin', String(n));
    if (s) AudioWorklet.prototype.addModule = () => Promise.reject(new Error('indisponible'));
  }, [countIn, standard]);
  const p = await t.tab(ctx);
  await importer(p); await pause(p, 900);
  await p.getByLabel('Enregistrer').click(); await p.waitForSelector('.round.rec.live');
  await pause(p, seconds * 1000);
  return { ctx, p };
}
/** iOS tue la page : aucun évènement, aucun arrêt propre */
async function kill(ctx, p) {
  const session = await ctx.newCDPSession(p);
  session.send('Page.crash').catch(() => undefined);
  await new Promise((r) => setTimeout(r, 800));
  await p.close().catch(() => undefined);
}
const takeKeys = (saved) => saved.stored.filter((k) => k.startsWith('take:'));
const takes = (saved) => saved.tracks.filter((x) => x.name !== 'Instrumental').flatMap((x) => x.clips); // l'import est sur « Instrumental »
const stored = (saved) => saved.tracks.every((x) => x.clips.every((c) => saved.stored.includes(c.assetId)));
const length = () => (saved) => takes(saved)[0]?.duration ?? 0;

for (const standard of [false, true]) {
  const label = standard ? 'capture de secours' : 'capture précise';
  const { ctx, p } = await recording({ standard, seconds: 4.5 });
  let [saved] = await projects(p);
  t.ok(`${label} : la prise est écrite pendant l’enregistrement`, takeKeys(saved).length > 1, takeKeys(saved));
  await kill(ctx, p);
  const q = await t.tab(ctx);
  await q.waitForSelector('[data-clip]'); await pause(q, 3000);
  [saved] = await projects(q);
  t.ok(`${label}, page tuée : la prise est retrouvée et stockée`, takes(saved).length === 1 && stored(saved), saved);
  t.ok(`${label}, page tuée : environ 4,5 s, à 1,5 s près`, length()(saved) > 3 && length()(saved) < 5.5, length()(saved));
  t.ok(`${label}, page tuée : l’état est affiché`, /récupérée : 0:0[3-5]/.test(await toast(q)), await toast(q));
  t.ok(`${label} : la copie provisoire est effacée`, takeKeys(saved).length === 0, takeKeys(saved));
  await q.reload(); await q.waitForSelector('[data-clip]'); await pause(q, 2000);
  t.ok(`${label} : pas de doublon au rechargement suivant`, await q.locator('[data-clip]').count() === 2);
  await ctx.close();
}
for (const [label, sabotage] of [
  ['décodage audio qui ne répond jamais', () => { BaseAudioContext.prototype.decodeAudioData = () => new Promise(() => {}); window.moteur.suspend(); }],
  ['arrêt du micro qui ne répond jamais', () => { MediaRecorder.prototype.stop = () => {}; window.capture.port.postMessage = () => {}; window.moteur.suspend(); }],
]) {
  const { ctx, p } = await recording();
  await p.evaluate(sabotage);
  await p.waitForSelector('.round.rec:not(.live):not([disabled])', { timeout: 20000 }).catch(() => undefined);
  await pause(p, 1500);
  const [saved] = await projects(p);
  t.ok(`${label} : la prise est gardée`, takes(saved).length === 1 && stored(saved) && takeKeys(saved).length === 0, saved);
  t.ok(`${label} : « interrompue » est affiché`, /interrompue/i.test(await toast(p)), await toast(p));
  await ctx.close();
}
{ // l'application passe en arrière-plan puis la page est tuée pendant la sauvegarde
  const { ctx, p } = await recording();
  await p.evaluate(() => {
    MediaRecorder.prototype.stop = () => {}; window.capture.port.postMessage = () => {};
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await pause(p, 200);
  await kill(ctx, p);
  const q = await t.tab(ctx);
  await q.waitForSelector('[data-clip]'); await pause(q, 3000);
  const [saved] = await projects(q);
  t.ok('arrière-plan puis page tuée : la prise est retrouvée', takes(saved).length === 1 && stored(saved) && length()(saved) > 2, saved);
  await ctx.close();
}
{ // tuée pendant le décompte : rien à garder, et on le dit
  const { ctx, p } = await recording({ countIn: 2, seconds: 2 });
  await kill(ctx, p);
  const q = await t.tab(ctx);
  await q.waitForSelector('[data-clip]'); await pause(q, 3000);
  const [saved] = await projects(q);
  t.ok('tuée pendant le décompte : aucun clip vide, message clair', takes(saved).length === 0 && takeKeys(saved).length === 0 && /avant qu’aucun son/.test(await toast(q)), await toast(q));
  await ctx.close();
}
{ // stockage plein : la protection est impossible et c'est dit pendant la prise
  const { ctx, p } = await recording({ seconds: 0.2 });
  await p.evaluate(() => { window.panne.quota = true; }); await pause(p, 2000);
  t.ok('stockage plein pendant la prise : averti tout de suite', /ne peut pas être protégée/.test(await toast(p)), await toast(p));
  await ctx.close();
}
{ // une prise normale ne laisse rien derrière elle, et un autre onglet ne la « récupère » pas en cours
  const { ctx, p } = await recording({ seconds: 3 });
  const other = await t.tab(ctx);
  await other.getByRole('button', { name: /Ouvrir le studio/ }).first().click().catch(() => undefined);
  await pause(other, 2000);
  t.ok('un autre onglet ne prend pas une prise en cours', takeKeys((await projects(p))[0]).length > 1 && await other.locator('[data-clip]').count() === 1);
  await other.close();
  await p.getByLabel('Terminer la prise').click(); await pause(p, 3000);
  const [saved] = await projects(p);
  t.ok('prise normale : un clip, aucune copie provisoire', takes(saved).length === 1 && takeKeys(saved).length === 0 && stored(saved), saved);
  await ctx.close();
}
await t.end();
