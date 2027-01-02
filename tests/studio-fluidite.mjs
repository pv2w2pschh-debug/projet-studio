/* Curseur, suivi de lecture, bouton « Couper » et formes d'onde après l'isolement de l'horloge. */
import { environment, pause, tone, importer, studio } from './outils.mjs';

const t = await environment(8941, { mobile: true });
const p = await t.tab(await t.context());
await importer(p, tone(180, 330));
if (!(await p.locator('[data-clip]').first().isVisible())) await studio(p);

const cursor = () => p.evaluate(() => parseFloat(document.querySelector('.playhead').style.getPropertyValue('--x')));
const time = () => p.locator('.transport .time strong').textContent();
/** au moins une tuile à l'écran porte des pixels dessinés */
const drawn = () => p.evaluate(() => [...document.querySelectorAll('.clip canvas')].some((c) => {
  const r = c.getBoundingClientRect(), view = document.querySelector('.timeline').getBoundingClientRect();
  if (r.right <= view.left || r.left >= view.right || c.width < 2) return false;
  return c.getContext('2d').getImageData(0, 0, c.width, 64).data.some((v) => v > 0);
}));

await pause(p, 500);
t.ok('forme d’onde dessinée au début', await drawn());
await p.getByRole('button', { name: 'Lire' }).click();
await pause(p, 1000);
const first = await cursor();
await pause(p, 1000);
t.ok('le curseur avance', (await cursor()) > first, [first, await cursor()]);
t.ok('le temps avance', (await time()) !== '0:00.0', await time());
await pause(p, 6000);
const left = await p.evaluate(() => document.querySelector('.timeline').scrollLeft);
t.ok('la timeline suit la lecture', left > 0, left);
await p.getByRole('button', { name: 'Pause' }).click();

await p.evaluate(() => { document.querySelector('.timeline').scrollLeft = 5000; });
await pause(p, 600);
t.ok('forme d’onde dessinée après un grand défilement', await drawn());

await p.getByRole('button', { name: 'Arrêter' }).click();
await p.evaluate(() => { document.querySelector('.timeline').scrollLeft = 0; });
await pause(p, 400);
const cut = p.getByRole('button', { name: 'Couper', exact: true });
const clip = p.locator('[data-clip]').first();
const box = await clip.boundingBox();
const head = await p.locator('.lane .head').first().boundingBox();
await p.touchscreen.tap(head.x + head.width + 100, box.y + box.height / 2);
await pause(p, 400);
t.ok('« Couper » actif quand le curseur est dans le clip', await cut.isEnabled());
await cut.click();
await pause(p, 600);
t.ok('le clip est coupé en deux', (await p.locator('[data-clip]').count()) === 2);
await t.end();
