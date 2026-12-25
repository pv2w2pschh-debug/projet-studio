// Construit une page HTML autonome (dist/page.html) avec esbuild.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';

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
<meta name="claude:search" content="Studio de musique dans le navigateur, en français. Enregistrer une voix, importer une instrumentale, placer des pistes sur une timeline, ajouter des effets, détecter le tempo et exporter le mixage. Thème sombre, pour ordinateur et mobile.">
<style>${css}header{padding-top:max(10px,env(safe-area-inset-top))}</style></head>
<body><div id="root"></div><script>${js}</script></body></html>`);
copyFileSync('public/capture-worklet.js', 'dist/capture-worklet.js');
// Version à héberger (Netlify, GitHub Pages…) : index.html + capture-worklet.js
mkdirSync('dist/site', { recursive: true });
copyFileSync('dist/page.html', 'dist/site/index.html');
copyFileSync('public/capture-worklet.js', 'dist/site/capture-worklet.js');
