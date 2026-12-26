// Construit une page HTML autonome (dist/page.html) avec esbuild.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

// Correcteur pour l'écoute en direct (AudioWorklet), aussi servi par `vite` depuis public/.
await build({ entryPoints: ['src/dsp/worklet.ts'], bundle: true, format: 'iife', charset: 'utf8', outfile: 'public/pitch-worklet.js' });

await build({ entryPoints: ['src/dsp/limiter-worklet.ts'], bundle: true, format: 'iife', charset: 'utf8', outfile: 'public/limiter-worklet.js' });

const out = await build({
  entryPoints: ['src/main.tsx'], bundle: true, minify: true, write: false, outdir: 'dist',
  jsx: 'automatic', format: 'iife', charset: 'utf8',
  define: { 'process.env.NODE_ENV': '"production"' },
});
const js = out.outputFiles.find((f) => f.path.endsWith('.js')).text.replace(/<\/script/g, '<\\/script');
const css = out.outputFiles.find((f) => f.path.endsWith('.css')).text;
mkdirSync('dist', { recursive: true });
writeFileSync('dist/page.html', `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>PROJECT STUDIO</title>
<meta name="theme-color" content="#07070A">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Sora:wght@600;700&display=swap">
<meta name="claude:search" content="Studio de musique dans le navigateur, en français. Enregistrer une voix, importer une instrumentale, placer des pistes sur une timeline, ajouter des effets, découper et déplacer des clips, détecter le tempo et exporter le mixage. Thème sombre, pour ordinateur et mobile.">
<style>${css}</style></head>
<body><div id="root"></div><script>${js}</script></body></html>`);
// dist/ : page autonome ; site/ : dossier publié par Netlify.
mkdirSync('site', { recursive: true });
writeFileSync('site/index.html', readFileSync('dist/page.html'));
for (const name of ['capture-worklet.js', 'pitch-worklet.js', 'limiter-worklet.js']) {
  copyFileSync(`public/${name}`, `dist/${name}`);
  copyFileSync(`public/${name}`, `site/${name}`);
}
