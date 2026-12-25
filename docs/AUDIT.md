# Audit du 25/12/2026 (v0.2)

## Corrigé
- Capture du micro alignée sur l'horloge de lecture (AudioWorklet), repli MediaRecorder.
- Compensation des 6 ms du compresseur ; réglage manuel « Calage du micro ».
- Import bloqué pendant une prise (il relançait la lecture et désynchronisait).
- Après import d'une instrumentale, la prise va sur la piste « Voix » vide.
- Double gain du compresseur (presets proches de la saturation).
- Export : queues d'écho/réverbe non coupées ; niveau abaissé si saturation.
- Tactile : faire défiler ne déplace plus les blocs ; boutons de décalage.
- Micro libéré si la lecture échoue ; sauvegarde à la fermeture de la page.

## Vérifié (Chromium automatisé, micro factice)
Effets (rendu hors ligne), synchro multipiste à la milliseconde, BPM de 70 à 160 sur rythme synthétique,
export WAV/ZIP, sauvegarde/rechargement/suppression, affichages ordinateur, téléphone et tablette émulés,
`tsc --strict` (avec des déclarations React minimales locales), build esbuild.

## Non vérifié
Appareils réels, Safari/iOS, Firefox, vrai micro et casque, `@types/react` officiels, `vite build`.
