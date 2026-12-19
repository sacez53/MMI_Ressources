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

## Gérer les ressources (gestionnaire)

Double-cliquez sur **`gerer-ressources.bat`** (Windows, Node.js 22 ou plus). Le gestionnaire s'ouvre dans le navigateur à l'adresse `http://127.0.0.1:4920/manager/`. Il n'est accessible que depuis cet ordinateur.

- **Ressources** : ajouter, modifier ou supprimer un lien, avec un formulaire guidé. Le bouton « Remplir automatiquement » lit le nom, la description et la langue sur le site. Les doublons sont signalés, et un aperçu montre la carte telle qu'elle apparaîtra. Une suppression peut être annulée juste après. Raccourcis : <kbd>/</kbd> pour chercher, <kbd>n</kbd> pour un nouveau lien.
- **Fiches à compléter** : les liens sans type de ressource, avec une description trop courte (« A completer »…) ou en anglais sont signalés en haut de la liste et peuvent être affichés seuls.
- **Propositions** : les liens proposés avec le bouton « Proposer un lien » du site (issues GitHub dont le titre commence par « [Ressource] ») s'affichent ici. « Accepter » pré-remplit le formulaire puis ferme l'issue avec un remerciement ; « Refuser » la ferme avec un message (déjà présent, hors sujet, lien cassé…). Nécessite [GitHub CLI](https://cli.github.com) connecté (`gh auth login`).
- **Catégories** : renommer, décrire, réordonner, ajouter. La liste du formulaire GitHub « Proposer une ressource » suit automatiquement. Une catégorie ne peut être supprimée que si elle est vide.
- **Vérifier les liens** : repère les sites fermés ou déplacés en une vingtaine de secondes.
- **Sauvegardes** : une copie de `data.json` est faite avant chaque modification. Les 60 dernières sont gardées dans `.manager/backups/`, qui n'est pas versionné. Chaque copie peut être restaurée en un clic.
- **Mettre en ligne** : valide les données puis enregistre et envoie sur GitHub uniquement `src/data/data.json` et le formulaire de proposition. Le site se reconstruit tout seul.

Le code est dans [`_manager/`](_manager), sans dépendance : serveur Node, interface HTML/CSS/JS. Les règles de validation sont partagées avec `npm run check` (`scripts/validate.mjs`).

## Vérification automatique des liens

Chaque lundi, le workflow [`verifier-liens.yml`](.github/workflows/verifier-liens.yml) teste tous les liens (les erreurs sont revérifiées une minute plus tard pour écarter les pannes passagères). S'il en trouve qui ne répondent plus, il ouvre un ticket « Liens cassés » (étiquette `lien-cassé`), le met à jour les semaines suivantes et le ferme tout seul quand tout répond. On peut aussi le lancer à la main depuis l'onglet **Actions** de GitHub, ou en local : `node scripts/check-links.mjs`.

## Ajouter une ressource à la main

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
scripts/check-data.mjs    Validation des données (npm run check)
scripts/validate.mjs      Règles de validation partagées
scripts/check-links.mjs   Vérification des liens (rapport Markdown)
_manager/                 Gestionnaire local (serveur, interface)
gerer-ressources.bat      Lanceur du gestionnaire
```

## Tech

[Astro](https://astro.build/) · TypeScript · CSS · IBM Plex Mono · GitHub Pages

## Licence

MIT. Fait par [@sacez53](https://github.com/sacez53/).
