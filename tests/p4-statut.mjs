/* P4 : « Sauvegardé » n'apparaît que si l'audio est réellement enregistré. */
import { environment, projects, pause, importer, tone, bpm, status, toast } from './outils.mjs';
const t = await environment(8934);
const stored = (p) => p.tracks.every((x) => x.clips.every((c) => p.stored.includes(c.assetId)));
// les statuts affichés après l'état de départ
const reset = (page) => page.evaluate(() => { window.statuts = [document.querySelector('.status')?.textContent]; });
const seen = (page) => page.evaluate(() => window.statuts.slice(1));

{ // import puis prise avec stockage plein
  const ctx = await t.context();
  const p = await t.tab(ctx);
  await importer(p); await pause(p);
  await p.evaluate(() => { window.panne.quota = true; });
  await reset(p);
  await importer(p, tone(1, 330)); await pause(p, 2000);
  t.ok('stockage plein : jamais « Sauvegardé »', !(await seen(p)).includes('Sauvegardé') && await status(p) === 'Non sauvegardé', await seen(p));
  t.ok('stockage plein : message clair', /non sauvegardé/i.test(await toast(p)), await toast(p));
  await bpm(p, 111); await pause(p);
  t.ok('une autre modification ne le fait pas passer à « Sauvegardé »', !(await seen(p)).includes('Sauvegardé'), await seen(p));
  await p.getByRole('button', { name: 'Retour aux projets' }).click();
  await p.getByRole('button', { name: 'Créer ou importer un projet' }).click(); await p.getByRole('button', { name: /^Nouveau projet/ }).click(); await pause(p);
  t.ok('impossible de quitter le projet tant que l’audio n’est pas écrit', (await projects(p)).length === 1, await toast(p));
  await p.locator('nav').getByRole('button', { name: 'Studio', exact: true }).click();
  await p.getByLabel('Enregistrer').click(); await p.waitForSelector('.round.rec.live'); await pause(p, 1500);
  await p.getByLabel('Terminer la prise').click(); await pause(p, 2500);
  t.ok('prise avec stockage plein : « Non sauvegardé »', await status(p) === 'Non sauvegardé' && !(await seen(p)).includes('Sauvegardé'), await seen(p));
  await p.evaluate(() => { window.panne.quota = false; });
  await p.waitForFunction(() => document.querySelector('.status').textContent === 'Sauvegardé', null, { timeout: 12000 }).catch(() => undefined);
  const [saved] = await projects(p);
  t.ok('espace libéré : nouvel essai automatique, puis « Sauvegardé »', await status(p) === 'Sauvegardé' && stored(saved) && saved.tracks.flatMap((x) => x.clips).length === 3, saved);
  await p.reload(); await p.waitForSelector('[data-clip]');
  t.ok('après rechargement, aucun audio manquant', await p.locator('[data-clip]').count() === 3 && !/introuvable/.test(await toast(p)), await toast(p));
  await ctx.close();
}
{ // création refusée : rien n'est importé dans le projet en cours
  const ctx = await t.context();
  const p = await t.tab(ctx);
  await importer(p); await pause(p);
  await p.evaluate(() => { window.panne.quota = true; });
  await importer(p, tone(1, 330)); await pause(p);
  await p.getByRole('button', { name: 'Retour aux projets' }).click();
  await p.getByRole('button', { name: 'Créer ou importer un projet' }).click();
  await p.locator('.sheet input[type=file]').setInputFiles(tone(1, 550)); await pause(p, 2000);
  await p.locator('nav').getByRole('button', { name: 'Studio', exact: true }).click();
  t.ok('« Importer une instrumentale » refusé : le projet en cours est inchangé', await p.locator('[data-clip]').count() === 2, await p.locator('[data-clip]').count());
  await ctx.close();
}
{ // l'audio d'une copie effacé avec l'original est réécrit par « Annuler »
  const ctx = await t.context();
  const a = await t.tab(ctx);
  await importer(a); await pause(a);
  const b = await t.tab(ctx);
  await b.getByRole('button', { name: /Ouvrir le studio/ }).first().click(); await b.waitForSelector('[data-clip]');
  await bpm(b, 101); await pause(b);
  await bpm(a, 133); await pause(a); // « a » devient une copie
  await a.locator('[data-clip]').first().click({ position: { x: 30, y: 20 } });
  await a.getByRole('button', { name: 'Supprimer la sélection' }).click(); await pause(a);
  await a.getByRole('button', { name: 'Retour aux projets' }).click(); await pause(a);
  const original = (await projects(a)).find((x) => !x.name.includes('copie'));
  await a.getByRole('button', { name: `Supprimer ${original.name}`, exact: true }).click();
  await a.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click(); await pause(a);
  await a.locator('nav').getByRole('button', { name: 'Studio', exact: true }).click();
  await a.getByRole('button', { name: 'Annuler', exact: true }).click(); await pause(a, 2000);
  const all = await projects(a);
  t.ok('après « Annuler », l’audio est de nouveau stocké', all.length === 1 && all[0].tracks.flatMap((x) => x.clips).length === 1 && stored(all[0]), all);
  await ctx.close();
}
{ // audio déjà manquant à l'ouverture
  const ctx = await t.context();
  const p = await t.tab(ctx);
  await importer(p); await pause(p);
  await p.evaluate(() => new Promise((r) => { const tx = window.base.transaction('assets', 'readwrite'); tx.objectStore('assets').clear(); tx.oncomplete = r; }));
  await p.reload(); await pause(p, 2000);
  t.ok('audio introuvable : pas de « Sauvegardé »', await status(p) === 'Non sauvegardé', await status(p));
  await bpm(p, 115); await pause(p);
  t.ok('… même après une modification', await status(p) === 'Non sauvegardé' && (await projects(p))[0].bpm === 115, await status(p));
  await ctx.close();
}
{ // stockage local bloqué
  const ctx = await t.context();
  await ctx.addInitScript(() => sessionStorage.setItem('bloque', '1'));
  const p = await t.tab(ctx);
  await importer(p); await pause(p);
  t.ok('stockage bloqué : jamais « Sauvegardé »', await status(p) === 'Non sauvegardé' && !(await seen(p)).includes('Sauvegardé'), await seen(p));
  await ctx.close();
}
await t.end();
