# MMI Ressources

Une sélection d'outils, de banques de ressources et d'inspirations pour les étudiants en MMI : typo, couleurs, UI/UX, 3D, son, dev web, accessibilité…

**Site :** https://sacez53.github.io/MMI_Ressources/

## Fonctionnalités

- Pensé pour les débutants : message d'accueil en 3 étapes, raccourcis « Je veux… » (trouver une police, choisir des couleurs…), exemples de recherche, vocabulaire simple
- Page « Guide et lexique » : comment utiliser le site, signification des prix, licences, open source, mockup…
- Recherche plein texte (nom, description, catégorie, type), raccourci <kbd>/</kbd>
- Filtres combinables : catégorie, tarif, langue du site, type de ressource
- Filtres, recherche et tri enregistrés dans l'URL : une recherche se partage par lien
- Vues « Toutes », « Favoris » (enregistrés dans le navigateur, sans compte) et « Nouveautés »
- Tri par catégorie, alphabétique ou par date d'ajout ; affichage en cartes ou en liste
- Thème clair ou sombre selon l'appareil, modifiable (même système visuel que le projet To-Do List)
- Bouton « Proposer un lien » qui ouvre un formulaire d'issue GitHub

## Développement

Prérequis : Node.js 22.23 ou plus (24 recommandé).

```bash
npm install
npm run dev      # http://localhost:4321/MMI_Ressources/
npm run build    # génère le site dans dist/
npm run check    # vérifie data.json (ajouter -- --links pour tester les liens)
```

Chaque push sur `main` lance le workflow [`deploy.yml`](.github/workflows/deploy.yml) : vérification des données, build Astro, puis publication sur GitHub Pages.

## Ajouter une ressource

Toutes les données sont dans [`src/data/data.json`](src/data/data.json). Ajoutez un objet dans `resources` :

```json
{
  "id": "coolors",
  "name": "Coolors",
  "url": "https://coolors.co/",
  "description": "Générateur rapide de palettes de couleurs.",
  "category": "couleurs",
  "tags": ["outil", "generateur"],
  "pricing": "freemium",
  "lang": "en",
  "addedAt": "2026-12-16"
}
```

- `category` : un `id` de la liste `categories`
- `tags` : des clés de l'objet `tags`
- `pricing` : `gratuit`, `freemium` ou `payant`
- `lang` : langue du site, `fr` ou `en`
- `addedAt` : date d'ajout ; le badge « Nouveau » s'affiche pendant 60 jours

Lancez `npm run check` avant de committer.

## Structure

```
src/
  data/data.json          Catégories, tags, tarifs et ressources
  lib/data.ts             Types et fonctions utilitaires
  layouts/Base.astro      En-tête, pied de page, métadonnées
  components/             Carte de ressource, icônes
  pages/                  Accueil, Guide, À propos, 404
  scripts/explorer.ts     Recherche, filtres, favoris (côté navigateur)
  styles/global.css       Styles et thèmes
public/                   Favicon et image de partage
scripts/check-data.mjs    Validation des données
```

## Tech

[Astro](https://astro.build/) · TypeScript · CSS · IBM Plex Mono · GitHub Pages

## Licence

MIT. Fait par [@sacez53](https://github.com/sacez53/).
