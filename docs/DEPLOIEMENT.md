# Déploiement gratuit

`npm run build:site` (ou `node scripts/build-page.mjs`) produit `dist/site/`
(`index.html` + `capture-worklet.js`). Ces deux fichiers suffisent.

## Netlify Drop
1. https://app.netlify.com/drop : déposer le dossier ou le zip.
2. Revendiquer le site dans l'heure avec un compte gratuit.
3. Mise à jour : projet > Deploys > déposer le nouveau zip (l'adresse ne change pas).

## GitHub Pages (dépôt public)
Settings > Pages > Deploy from a branch > main / root.

Les projets sont stockés dans le navigateur, par adresse : changer d'adresse les fait repartir de zéro.
