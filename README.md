# PROJECT STUDIO — version 0.1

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
Correction de justesse, reconnaissance du style, génération de voix / harmonies / chœurs / ad-libs,
découpage de clips, annulation, synchronisation en ligne.
