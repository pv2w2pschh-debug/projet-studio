/* Les projets créés avec les versions 0.3, 0.4 et 0.5 s'ouvrent, sonnent pareil et se sauvegardent. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { environment, projects, pause, tone, bpm, status, SITE } from './outils.mjs';
const t = await environment(8935);
const git = (...a) => execFileSync('git', a, { cwd: SITE, maxBuffer: 1 << 26 });
const root = mkdtempSync(`${tmpdir()}/ps-anciennes-`);
function build(commit) {
  const dir = `${root}/${commit}/`;
  mkdirSync(dir);
  for (const path of git('ls-tree', '--name-only', '--full-tree', commit, 'site/').toString().trim().split('\n'))
    writeFileSync(dir + path.split('/').pop(), git('show', `${commit}:${path}`));
  return dir;
}
async function exported(page) {
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter' }).click();
  return readFileSync(await (await download).path());
}
for (const [version, commit] of [['0.3', 'f7fd59a'], ['0.4', '721c42e'], ['0.5', 'f28a4d9']]) {
  t.state.dir = build(commit);
  const ctx = await t.context();
  const p = await t.tab(ctx);
  // les anciennes versions n'ont pas les mêmes éléments à l'écran : on attend simplement
  await p.locator('input[type=file]').first().setInputFiles(tone()); await pause(p, 2500);
  await bpm(p, 104); await pause(p);
  const before = await exported(p);
  const [old] = await projects(p);
  t.state.dir = SITE;
  await p.reload(); await p.waitForSelector('[data-clip]'); await pause(p, 500);
  t.ok(`${version} : le projet s’ouvre, statut « Sauvegardé »`, await status(p) === 'Sauvegardé' && old.rev === undefined, await status(p));
  t.ok(`${version} : export identique`, before.equals(await exported(p)));
  await bpm(p, 105); await pause(p);
  const [now] = await projects(p);
  t.ok(`${version} : modification enregistrée dans le même projet`, (await projects(p)).length === 1 && now.id === old.id && now.bpm === 105 && now.rev === 1, now);
  await ctx.close();
}
await t.end();
