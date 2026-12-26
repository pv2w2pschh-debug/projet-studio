/* P2 : une prise interrompue est arrêtée, conservée et signalée. */
import { environment, projects, pause, importer, toast } from './outils.mjs';
const t = await environment(8932);

async function start(countIn = 0, standard = false, phone = false) {
  const ctx = await t.context(phone);
  await ctx.addInitScript(([n, s]) => {
    localStorage.setItem('ps-countin', String(n));
    if (s) AudioWorklet.prototype.addModule = () => Promise.reject(new Error('indisponible'));
  }, [countIn, standard]);
  const p = await t.tab(ctx);
  await importer(p); await pause(p, 700);
  await p.getByLabel('Enregistrer').click();
  await p.waitForSelector('.round.rec.live');
  return { ctx, p };
}
async function expectStopped(label, p, ctx) {
  await p.waitForSelector('.round.rec:not(.live):not([disabled])', { timeout: 12000 }).catch(() => undefined);
  await pause(p, 1500);
  const stopped = await p.locator('.round.rec.live').count() === 0;
  const [saved] = await projects(p);
  const takes = saved.tracks.flatMap((x) => x.clips).length - 1;
  const message = await toast(p);
  t.ok(`${label} : l’enregistrement s’arrête`, stopped);
  t.ok(`${label} : la prise est conservée et stockée`, takes === 1 && saved.tracks.every((x) => x.clips.every((c) => saved.stored.includes(c.assetId))), { takes });
  t.ok(`${label} : message clair`, /interrompu/.test(message), message);
  await ctx.close();
}

for (const [label, cause, standard] of [
  ['moteur audio suspendu', () => window.moteur.suspend(), false],
  ['micro coupé par le système', () => window.micro.getAudioTracks()[0].dispatchEvent(new Event('ended')), false],
  ['micro muet durablement', () => Object.defineProperty(window.micro.getAudioTracks()[0], 'muted', { get: () => true }), false],
  ['plus aucun échantillon reçu', () => { window.capture.port.onmessage = null; window.capture.port.postMessage = () => {}; }, false],
  ['capture standard, moteur suspendu', () => window.moteur.suspend(), true],
]) {
  const { ctx, p } = await start(0, standard);
  await pause(p, 1800);
  // pour « aucun échantillon », la prise de secours fournit l’audio
  await p.evaluate(cause);
  await expectStopped(label, p, ctx);
}
{ // interruption pendant le décompte : rien n'est ajouté
  const { ctx, p } = await start(2);
  await pause(p, 600);
  await p.evaluate(() => window.moteur.suspend());
  await pause(p, 3500);
  const [saved] = await projects(p);
  t.ok('décompte interrompu : aucune prise', saved.tracks.flatMap((x) => x.clips).length === 1 && await p.locator('.round.rec.live').count() === 0);
  t.ok('décompte interrompu : message clair', /interrompu pendant le décompte/.test(await toast(p)), await toast(p));
  await ctx.close();
}
{ // changement d'application (écran tactile) ; sur ordinateur, changer d'onglet n'arrête rien
  const hide = () => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); };
  let { ctx, p } = await start();
  await pause(p, 1500);
  await p.evaluate(hide); await pause(p, 1500);
  t.ok('ordinateur : changer d’onglet ne coupe pas la prise', await p.locator('.round.rec.live').count() === 1);
  await ctx.close();
  ({ ctx, p } = await start(0, false, true));
  await pause(p, 1800);
  await p.evaluate(hide);
  await expectStopped('téléphone, application quittée', p, ctx);
}
{ // capture précise qui n'envoie jamais rien : la prise de secours continue
  const ctx = await t.context();
  await ctx.addInitScript(() => { AudioNode.prototype.connect = new Proxy(AudioNode.prototype.connect, { apply: (f, self, args) => (args[0] === window.capture ? args[0] : Reflect.apply(f, self, args)) }); });
  const p = await t.tab(ctx);
  await importer(p); await pause(p, 700);
  await p.getByLabel('Enregistrer').click(); await p.waitForSelector('.round.rec.live'); await pause(p, 8000);
  const live = await p.locator('.round.rec.live').count() === 1;
  await p.getByLabel('Terminer la prise').click(); await pause(p, 4000);
  t.ok('capture précise muette dès le départ : la prise n’est pas coupée et elle est gardée', live && await p.locator('[data-clip]').count() === 2, { live, toast: await toast(p) });
  await ctx.close();
}
for (const standard of [false, true]) { // pas de fausse alerte
  const { ctx, p } = await start(1, standard);
  await pause(p, 9000);
  const live = await p.locator('.round.rec.live').count() === 1;
  await p.getByLabel('Terminer la prise').click(); await pause(p, 2000);
  t.ok(`prise normale de 9 s (${standard ? 'standard' : 'précise'}) : jamais interrompue`, live && !/interrompu/.test(await toast(p)), await toast(p));
  await ctx.close();
}
await t.end();
