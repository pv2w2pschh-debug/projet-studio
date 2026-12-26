# PROJECT STUDIO — version 0.5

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
    src/edit/      opérations de montage (fonctions pures)
    src/ui/        pages et composants
    src/ai/        contrat des futurs générateurs

## Fonctionne
Enregistrement, import, multipiste, lecture/pause/arrêt, volume, panoramique, muet/solo,
déplacement sur timeline, EQ, compression, delay, reverb, presets, détection du BPM,
profil sonore, propositions de réglages, export WAV, sauvegarde locale.

## Montage (0.4)
Plusieurs clips par piste : couper, supprimer une zone, déplacer (aussi vers une autre piste), raccourcir et
rallonger (dans la limite de l'audio enregistré), dupliquer, sélection multiple, zoom, annuler/rétablir.
Le montage ne modifie jamais les fichiers audio. L'historique d'annulation est vidé à la fermeture du projet.
Testé dans Chromium (souris et gestes tactiles), pas encore dans Safari.

## Tempo, mixage, voix (0.5)
- Métronome (jamais exporté), décompte de 1 ou 2 mesures, tap tempo, calage des clips sur les temps (sans étirement).
- Égaliseur 7 bandes, compresseur réglable, limiteur sur le volume général, vumètres par piste.
- Doublages, harmonies et chœurs fabriqués à partir d'une voix enregistrée (`src/dsp/harmony.ts`), piste d'ad-libs.
Testé dans Chromium avec des sons synthétiques ; pas encore avec une vraie voix ni sur Safari.

## Pas encore
Reconnaissance du style, génération de voix par IA,
synchronisation en ligne.

## Correction de justesse (0.2)
`src/dsp/` : détection YIN et transposition TD-PSOLA, écrites pour le projet.
Lecture et export utilisent la voix corrigée calculée à l'avance ; le direct au casque utilise `public/pitch-worklet.js`
(généré par `npm run build:site`, à relancer après toute modification de `src/dsp/`).

Testé dans Chromium avec des voix synthétiques. Pas encore testé : vraie voix, iPhone, Safari.
Limites : voix seule (monophonique) ; une voix soufflée, éraillée ou très bruitée peut produire des artefacts.
`site/` est la version construite que Netlify publie.
