# PROJECT STUDIO — version 0.2

Studio musical dans le navigateur (React + TypeScript + Web Audio). Aucun service payant.

Voir docs/AUDIT.md pour les vérifications.

## Lancer

    npm install
    npm run dev        # http://localhost:5173

Le micro exige `localhost` ou HTTPS.

## Architecture

    src/audio/     moteur, effets, enregistrement, analyse, export
    src/storage/   contrat ProjectRepository + IndexedDB (voir docs/SUPABASE.md)
    src/state/     useStudio : état et actions
    src/ui/        pages et composants
    src/ai/        contrat des futurs générateurs

## Fonctionne
Enregistrement, import, multipiste, lecture/pause/arrêt, volume, panoramique, muet/solo,
déplacement sur timeline, EQ, compression, delay, reverb, presets, détection du BPM,
profil sonore, propositions de réglages, export WAV, sauvegarde locale.

## Pas encore
Reconnaissance du style, génération de voix / harmonies / chœurs / ad-libs,
découpage de clips, annulation, synchronisation en ligne.

## Correction de justesse (0.2)
`src/dsp/` : détection YIN et transposition TD-PSOLA, écrites pour le projet.
Lecture et export utilisent la voix corrigée calculée à l'avance ; le direct au casque utilise `public/pitch-worklet.js`
(généré par `npm run build:site`, à relancer après toute modification de `src/dsp/`).

Testé dans Chromium avec des voix synthétiques. Pas encore testé : vraie voix, iPhone, Safari.
Limites : voix seule (monophonique) ; une voix soufflée, éraillée ou très bruitée peut produire des artefacts.
`site/` est la version construite que Netlify publie.
