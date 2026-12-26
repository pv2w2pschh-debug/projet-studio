/* P3 : la base locale fermée est rouverte sans recharger la page. */
import { environment, projects, pause, importer, tone, bpm, status, toast } from './outils.mjs';
const t = await environment(8933);
const ctx = await t.context();
const p = await t.tab(ctx);
await importer(p); await pause(p);

await p.evaluate(() => window.base.close());
await bpm(p, 101); await pause(p);
t.ok('connexion fermée : la sauvegarde reprend seule', (await projects(p))[0].bpm === 101 && await status(p) === 'Sauvegardé', await status(p));

await p.evaluate(() => { const b = window.base; b.close(); b.dispatchEvent(new Event('close')); });
await importer(p, tone(1, 330)); await pause(p);
let [saved] = await projects(p);
t.ok('fermeture par le navigateur : l’import est stocké', saved.tracks.flatMap((x) => x.clips).every((c) => saved.stored.includes(c.assetId)) && saved.tracks.flatMap((x) => x.clips).length === 2, saved);

// une mise à jour de la base depuis ailleurs ferme proprement la connexion
await p.evaluate(() => window.base.dispatchEvent(new Event('versionchange')));
await bpm(p, 102); await pause(p);
t.ok('après « versionchange » : sauvegarde correcte', (await projects(p))[0].bpm === 102);
t.ok('aucune alerte affichée', !/impossible|non sauvegardé/i.test(await toast(p)), await toast(p));
await p.reload(); // l'application rouvre le dernier projet
await p.waitForSelector('[data-clip]');
t.ok('tout est là après rechargement', await p.locator('[data-clip]').count() === 2 && !/introuvable/.test(await toast(p)));
await t.end();
