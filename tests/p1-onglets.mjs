/* P1 : un ancien onglet n'écrase jamais le travail plus récent. */
import { environment, projects, pause, importer, tone, bpm, hide, comeBack, studio, toast } from './outils.mjs';
const t = await environment(8931);

/** deux onglets ouverts sur le même projet contenant un clip */
async function pair() {
  const ctx = await t.context();
  const a = await t.tab(ctx);
  await importer(a);
  await pause(a);
  const b = await t.tab(ctx);
  await b.getByRole('button', { name: /Ouvrir le studio/ }).first().click();
  await b.waitForSelector('[data-clip]');
  return { ctx, a, b };
}
const clips = (p) => p.tracks.reduce((n, x) => n + x.clips.length, 0);

{ // ancien onglet sans modification
  const { ctx, a, b } = await pair();
  await importer(b, tone(1, 330)); await pause(b);
  await hide(a); await a.close(); await pause(b);
  const all = await projects(b);
  t.ok('fermer un ancien onglet garde l’import récent', all.length === 1 && clips(all[0]) === 2, all);
  await ctx.close();
}
{ // ancien onglet modifié : copie, l'original reste intact
  const { ctx, a, b } = await pair();
  await importer(b, tone(1, 330)); await pause(b);
  await bpm(a, 133); await pause(a);
  const all = await projects(a);
  const original = all.find((p) => !p.name.includes('copie')), copy = all.find((p) => p.name.includes('(copie récupérée)'));
  t.ok('l’original garde les changements récents', original && clips(original) === 2 && original.bpm !== 133, all);
  t.ok('les changements de l’ancien onglet sont dans une copie', copy && copy.bpm === 133 && clips(copy) === 1, all);
  t.ok('l’utilisateur est prévenu', (await toast(a)).includes('autre onglet'), await toast(a));
  t.ok('tous les audios des deux projets sont stockés', all.every((p) => p.tracks.every((x) => x.clips.every((c) => p.stored.includes(c.assetId)))), all);
  await bpm(a, 140); await pause(a);
  t.ok('les modifications suivantes vont dans la copie, sans nouvelle copie', (await projects(a)).length === 2);
  await a.getByRole('button', { name: 'Annuler', exact: true }).click(); await pause(a);
  const after = await projects(a);
  t.ok('annuler dans la copie ne touche pas l’original', after.length === 2 && after.find((p) => !p.name.includes('copie')).rev === original.rev, after);
  // supprimer la copie ne doit pas emporter l'audio partagé avec l'original
  await a.getByRole('button', { name: 'Retour aux projets' }).click(); await pause(a);
  await a.getByRole('button', { name: /^Supprimer .*copie récupérée/ }).first().click();
  await a.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click(); await pause(a);
  const left = await projects(a);
  t.ok('supprimer la copie garde l’audio de l’original', left.length === 1 && left[0].tracks.every((x) => x.clips.every((c) => left[0].stored.includes(c.assetId))), left);
  await ctx.close();
}
{ // projet supprimé ailleurs
  const { ctx, a, b } = await pair();
  await b.getByRole('button', { name: 'Retour aux projets' }).click();
  await b.getByRole('button', { name: /^Supprimer / }).first().click();
  await b.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click(); await pause(b);
  await hide(a); await pause(a);
  t.ok('un onglet inchangé ne ressuscite pas un projet supprimé', (await projects(b)).length === 0);
  await comeBack(a); await pause(a);
  t.ok('au retour, il est prévenu de la suppression', (await toast(a)).includes('supprimé'), await toast(a));
  await ctx.close();
}
{ // supprimé ailleurs puis modifié ici : copie complète avec son audio
  const { ctx, a, b } = await pair();
  await b.getByRole('button', { name: 'Retour aux projets' }).click();
  await b.getByRole('button', { name: /^Supprimer / }).first().click();
  await b.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click(); await pause(b);
  await bpm(a, 100); await pause(a, 2000);
  const all = await projects(a);
  t.ok('les changements deviennent une copie avec son audio', all.length === 1 && all[0].name.includes('copie') && all[0].tracks.every((x) => x.clips.every((c) => all[0].stored.includes(c.assetId))), all);
  await ctx.close();
}
{ // retour sur un ancien onglet : il se met à jour
  const { ctx, a, b } = await pair();
  await importer(b, tone(1, 330)); await pause(b);
  await comeBack(a); await pause(a, 2000);
  t.ok('au retour, l’ancien onglet affiche la version récente', await a.locator('[data-clip]').count() === 2, await toast(a));
  await ctx.close();
}
{ // modification pendant la mise à jour d'un ancien onglet : rien n'est perdu
  const { ctx, a, b } = await pair();
  await importer(b, tone(1, 330)); await pause(b);
  await a.evaluate(() => {
    const decode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = async function (...x) { await new Promise((r) => setTimeout(r, 2500)); return decode.apply(this, x); };
  });
  await comeBack(a); await pause(a, 600);
  await bpm(a, 155); await pause(a, 4000);
  const all = await projects(a);
  t.ok('le réglage fait pendant le chargement est conservé dans une copie', all.some((p) => p.bpm === 155) && all.some((p) => clips(p) === 2), all.map((p) => [p.name, p.bpm, clips(p)]));
  await ctx.close();
}
{ // l'annulation d'un onglet survit à l'ouverture du projet ailleurs
  const ctx = await t.context();
  const a = await t.tab(ctx);
  await importer(a); await pause(a);
  await a.locator('[data-clip]').first().click({ position: { x: 30, y: 20 } });
  await a.getByRole('button', { name: 'Supprimer la sélection' }).click(); await pause(a);
  const b = await t.tab(ctx);
  await b.getByRole('button', { name: /Ouvrir le studio/ }).first().click(); await pause(b);
  await a.getByRole('button', { name: 'Annuler', exact: true }).click(); await pause(a);
  const all = await projects(a);
  t.ok('audio rétabli par l’annulation toujours stocké', all.every((p) => p.tracks.every((x) => x.clips.every((c) => p.stored.includes(c.assetId)))) && all.some((p) => clips(p) === 1), all);
  await ctx.close();
}
await t.end();
