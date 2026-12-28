/* Outils communs : sert le site construit, ouvre Chromium avec un micro simulé, compte les vérifications.
   Prérequis : `npm run build:site`, puis Playwright avec Chromium. */
import { chromium, devices } from 'playwright';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

export const SITE = fileURLToPath(new URL('../site/', import.meta.url));
const R = 44100;

/** fichier WAV mono contenant une note */
export function tone(seconds = 2, hz = 440) {
  const n = Math.round(R * seconds), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(R, 24); b.writeUInt32LE(R * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * hz * i) / R)), 44 + i * 2);
  return { name: `note${hz}.wav`, mimeType: 'audio/wav', buffer: b };
}

/** Pannes déclenchables depuis les tests : page.evaluate(() => window.panne.quota = true) */
function hooks() {
  window.panne = {};
  window.statuts = [];
  localStorage.setItem('ps-countin', localStorage.getItem('ps-countin') ?? '0');
  const put = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (value, key) {
    if (window.panne.quota && this.name === 'assets') throw new DOMException('plein', 'QuotaExceededError');
    return put.call(this, value, key);
  };
  const open = indexedDB.open.bind(indexedDB);
  indexedDB.open = (...args) => {
    if (window.panne.bloque || sessionStorage.getItem('bloque')) throw new DOMException('bloqué', 'SecurityError');
    const request = open(...args);
    request.addEventListener('success', () => { window.base = request.result; });
    return request;
  };
  const Context = window.AudioContext;
  window.AudioContext = class extends Context { constructor(...a) { super(...a); window.moteur = this; } };
  const media = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => (window.micro = await media(c));
  const Node = window.AudioWorkletNode;
  window.AudioWorkletNode = class extends Node {
    constructor(ctx, name, o) { super(ctx, name, o); if (name === 'ps-capture') window.capture = this; }
  };
  const Recorder = window.MediaRecorder;
  window.MediaRecorder = class extends Recorder { constructor(...a) { super(...a); window.secours = this; } };
  new MutationObserver(() => {
    const text = document.querySelector('.status')?.textContent;
    if (text && window.statuts.at(-1) !== text) window.statuts.push(text);
  }).observe(document, { subtree: true, childList: true, characterData: true });
}

export async function environment(port, { dir = SITE, mobile = false } = {}) {
  const state = { dir };
  const server = http.createServer((q, r) => {
    const name = q.url.split('?')[0].split('/').pop();
    const js = name.endsWith('.js');
    r.setHeader('content-type', js ? 'text/javascript' : 'text/html');
    try { r.end(readFileSync(state.dir + (js ? name : 'index.html'))); }
    catch { r.statusCode = 404; r.end(); }
  }).listen(port);
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  let failures = 0, checks = 0;
  return {
    state,
    errors,
    /** un contexte = un stockage ; ses pages sont des onglets du même navigateur */
    async context(touch = mobile) {
      const { defaultBrowserType, ...phone } = devices['iPhone 13'];
      const ctx = await browser.newContext({ ...(touch ? phone : { viewport: { width: 1280, height: 900 } }), permissions: ['microphone'], acceptDownloads: true });
      await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
      await ctx.addInitScript(hooks);
      return ctx;
    },
    async tab(ctx) {
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`http://localhost:${port}/`);
      return page;
    },
    ok(label, condition, detail = '') {
      checks++;
      if (!condition) failures++;
      console.log(condition ? 'ok   ' : 'ÉCHEC', label, condition ? '' : JSON.stringify(detail));
    },
    async end() {
      this.ok('aucune erreur dans la page', !errors.length, errors);
      console.log(`${checks - failures}/${checks} vérifications réussies`);
      await browser.close();
      server.close();
      if (failures) process.exitCode = 1;
    },
  };
}

export const projects = (page) => page.evaluate(() => new Promise((resolve) => {
  const open = indexedDB.open('project-studio');
  open.onsuccess = () => {
    const tx = open.result.transaction(['projects', 'assets']);
    const all = tx.objectStore('projects').getAll(), keys = tx.objectStore('assets').getAllKeys();
    tx.oncomplete = () => { open.result.close(); resolve(all.result.map((p) => ({ ...p, stored: keys.result }))); };
  };
}));
export const pause = (page, ms = 1200) => page.waitForTimeout(ms);
export const importer = async (page, file = tone()) => {
  const before = await page.locator('[data-clip]').count();
  // sur la nouvelle page d'accueil, l'import est derrière le bouton +
  const add = page.getByRole('button', { name: 'Créer ou importer un projet' });
  if (await add.count()) await add.click();
  await page.locator('input[type=file]').first().setInputFiles(file);
  await page.waitForFunction((n) => document.querySelectorAll('[data-clip]').length > n, before);
};
export const status = (page) => page.locator('.status').textContent();
export const toast = (page) => page.locator('.toast').textContent({ timeout: 3000 }).catch(() => '');
export const bpm = async (page, value) => { const input = page.locator('.bpm input'); await input.fill(String(value)); await input.press('Enter'); await input.blur(); };
export const hide = (page) => page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
export const comeBack = (page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));
export const studio = async (page) => {
  await page.locator('nav').getByRole('button', { name: 'Studio', exact: true }).click();
};
