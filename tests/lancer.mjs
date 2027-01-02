/* npm run test:correctifs */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
let failed = 0;
for (const file of ['p1-onglets', 'p2-interruptions', 'p2-ios', 'p3-reconnexion', 'p4-statut', 'onglets-bloques', 'compatibilite', 'studio-reference', 'studio-fluidite']) {
  console.log(`\n== ${file}`);
  failed += spawnSync(process.execPath, [fileURLToPath(new URL(`${file}.mjs`, import.meta.url))], { stdio: 'inherit' }).status ? 1 : 0;
}
process.exitCode = failed ? 1 : 0;
