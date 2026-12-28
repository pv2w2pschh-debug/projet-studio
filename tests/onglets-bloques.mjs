/* Deux onglets : aucun écran ni bouton ne reste bloqué. Les blocages d'iOS sont imités dans Chromium. */
import { environment, projects, pause, importer, bpm, toast } from './outils.mjs';
const t = await environment(8937);
const recordButton = (p) => p.locator('.round.rec');
const clips = (x) => x.tracks.flatMap((v) => v.clips).length;
async function take(p, seconds = 2) {
  await p.getByLabel('Enregistrer').click(); await p.waitForSelector('.round.rec.live', { timeout: 15000 });
  await pause(p, seconds * 1000);
  await p.getByLabel('Terminer la prise').click(); await pause(p, 2500);
}
const hidden = (p, value) => p.evaluate((v) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
  document.dispatchEvent(new Event('visibilitychange'));
}, value);

for (const touch of [true, false]) { // créer, modifier et enregistrer dans les deux onglets
  const label = touch ? 'téléphone' : 'ordinateur';
  const ctx = await t.context(touch);
  const a = await t.tab(ctx); await importer(a); await take(a);
  if (touch) await hidden(a, 'hidden');
  const b = await t.tab(ctx);
  await b.getByRole('button', { name: 'Créer ou importer un projet' }).click(); await b.getByRole('button', { name: /^Nouveau projet/ }).click(); await b.waitForSelector('.round.rec');
  await bpm(b, 100); await take(b);
  if (touch) { await hidden(b, 'hidden'); await hidden(a, 'visible'); }
  await bpm(a, 120); await a.getByRole('button', { name: 'Retour aux projets' }).click();
  await a.locator('nav').getByRole('button', { name: 'Studio', exact: true }).click(); await take(a);
  const all = (await projects(a)).sort((x, y) => x.createdAt - y.createdAt);
  t.ok(`${label} : deux projets, modifiés et enregistrés dans chaque onglet`, all.length === 2 && all[0].bpm === 120 && clips(all[0]) === 3 && all[1].bpm === 100 && clips(all[1]) === 1, all.map((x) => [x.name, x.bpm, clips(x)]));
  await ctx.close();
}
{ // problème 1 : un autre onglet bloque le stockage
  const ctx = await t.context(true);
  const a = await t.tab(ctx); await importer(a); await pause(a);
  await a.evaluate(() => {
    const tx = window.base.transaction(['projects', 'assets'], 'readwrite');
    window.bloque = true;
    const keep = () => { if (window.bloque) tx.objectStore('projects').count().onsuccess = keep; };
    keep();
  });
  const b = await t.tab(ctx); await pause(b, 1500);
  const home = () => b.locator('.featured').textContent();
  t.ok('stockage bloqué : l’accueil ne prétend pas être vide', /Chargement de vos projets/.test(await home()), await home());
  await pause(b, 9000);
  t.ok('… puis explique quoi faire', /pas perdus/.test(await home()), await home());
  await a.evaluate(() => { window.bloque = false; });
  await b.getByRole('button', { name: /Ouvrir le studio/ }).waitFor({ timeout: 20000 }).catch(() => undefined);
  t.ok('dès que le stockage répond, les projets reviennent sans recharger', /note440/.test(await home()), await home());
  await ctx.close();
}
for (let i = 1; i <= 3; i++) { // problème 2 : deux onglets rechargés après un plantage
  const ctx = await t.context(true);
  const a = await t.tab(ctx); await importer(a); await pause(a, 900);
  await a.getByLabel('Enregistrer').click(); await a.waitForSelector('.round.rec.live'); await pause(a, 3000);
  const session = await ctx.newCDPSession(a); session.send('Page.crash').catch(() => undefined);
  await new Promise((r) => setTimeout(r, 800)); a.close().catch(() => undefined);
  const [b, c] = await Promise.all([t.tab(ctx), t.tab(ctx)]); await pause(b, 6000);
  const all = await projects(b);
  t.ok(`essai ${i} : une seule récupération, aucun projet en double`, all.length === 1 && clips(all[0]) === 2 && !all[0].stored.some((k) => k.startsWith('take:')), all.map((x) => [x.name, clips(x)]));
  t.ok(`essai ${i} : les deux onglets montrent la prise`, await b.locator('[data-clip]').count() === 2 && await c.locator('[data-clip]').count() === 2, [await b.locator('[data-clip]').count(), await c.locator('[data-clip]').count()]);
  await ctx.close();
}
async function second() {
  const ctx = await t.context(true);
  const a = await t.tab(ctx); await importer(a); await pause(a);
  const b = await t.tab(ctx);
  await b.getByRole('button', { name: /Ouvrir le studio/ }).first().click(); await b.waitForSelector('[data-clip]');
  return { ctx, b };
}
{ // problème 3 : le moteur audio ne répond pas
  const { ctx, b } = await second();
  await b.evaluate(() => { window.moteur.resume = () => new Promise(() => {}); });
  await b.getByLabel('Enregistrer').click(); await pause(b, 5500);
  t.ok('moteur audio muet : le bouton redevient disponible', await recordButton(b).isEnabled());
  t.ok('moteur audio muet : message clair', /ne répond pas/.test(await toast(b)), await toast(b));
  await take(b);
  t.ok('nouvel essai réussi sans recharger', await b.locator('[data-clip]').count() === 2, await toast(b));
  await ctx.close();
}
{ // problème 3 : le micro ne répond pas (autre onglet)
  const { ctx, b } = await second();
  await b.evaluate(() => { window.media = navigator.mediaDevices.getUserMedia; navigator.mediaDevices.getUserMedia = () => new Promise(() => {}); });
  await b.getByLabel('Enregistrer').click(); await pause(b, 1500);
  await b.getByLabel('Arrêter').click(); await pause(b, 500);
  t.ok('pendant « Micro… », « Arrêter » annule', await recordButton(b).isEnabled());
  await b.getByLabel('Enregistrer').click(); await pause(b, 31500);
  t.ok('sans réponse après 30 s : bouton disponible et message', await recordButton(b).isEnabled() && /ne répond pas/.test(await toast(b)), await toast(b));
  await b.evaluate(() => { navigator.mediaDevices.getUserMedia = window.media; });
  await take(b);
  t.ok('puis l’enregistrement fonctionne', await b.locator('[data-clip]').count() === 2);
  await ctx.close();
}
{ // problème 4 : « Chargement du projet… » sans fin
  const ctx = await t.context(true);
  const a = await t.tab(ctx); await importer(a); await pause(a);
  const b = await t.tab(ctx);
  await b.evaluate(() => { window.decode = BaseAudioContext.prototype.decodeAudioData; BaseAudioContext.prototype.decodeAudioData = () => new Promise(() => {}); });
  await b.getByRole('button', { name: /Ouvrir le studio/ }).first().click(); await pause(b, 17000);
  t.ok('chargement sans réponse : le studio s’ouvre quand même', await b.locator('[data-clip]').count() === 1 && await recordButton(b).isEnabled(), await toast(b));
  t.ok('chargement sans réponse : message clair', /pas encore chargé/.test(await toast(b)), await toast(b));
  await b.getByRole('button', { name: 'Exporter' }).click(); await pause(b, 800);
  t.ok('pas d’export incomplet', /Export impossible/.test(await toast(b)), await toast(b));
  await b.evaluate(() => { BaseAudioContext.prototype.decodeAudioData = window.decode; });
  await b.getByRole('button', { name: 'Retour aux projets' }).click();
  await b.getByRole('button', { name: /Ouvrir le studio/ }).first().click(); await pause(b, 2500);
  const download = b.waitForEvent('download', { timeout: 15000 }).then(() => true, () => false);
  await b.getByRole('button', { name: 'Exporter' }).click();
  t.ok('en rouvrant, tout est chargé et l’export fonctionne', await download, await toast(b));
  await ctx.close();
}
await t.end();
