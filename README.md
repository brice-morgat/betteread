# BetterRead

Application web (PWA) pour découvrir des livres, suivre ses lectures et tenir son journal de lecture, avec une synchronisation optionnelle avec Goodreads.

- **Découvrir**: rangées de couvertures, recherche en français (Google Books, Open Library), notes et résumés.
- **Mes listes**: à lire, en cours (avec progression), lus, et listes personnelles.
- **Notes de lecture et avis**: écriture même hors ligne, envoyée au retour du réseau.
- **Goodreads** (optionnel, non officiel): lecture de votre bibliothèque et envoi de vos changements de statut, de note et de progression, avec votre propre session.

## Démarrage

```bash
cp .env.example .env     # puis renseigner AUTH_SECRET (npx auth secret) et, si possible, GOOGLE_BOOKS_API_KEY
npm install
npx prisma migrate deploy
npm run dev
```

Le service worker (hors ligne) n'est actif qu'en production: `npm run build && npm start`.

Tests: `npm test`. Contrôles: `npx tsc --noEmit` et `npm run lint`.

Mise en ligne sur un serveur Linux (Docker, HTTPS automatique, sauvegardes): voir [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md).

## Goodreads: avertissement

L'API officielle de Goodreads est fermée. La synchronisation utilise **votre** session Goodreads: soit confiée au serveur BetterRead (connexion directe, avec l'extension du dossier `extension/`), soit par un script ou un favori exécuté sur goodreads.com. C'est une approche non officielle, fragile, qui peut contrevenir aux conditions d'utilisation de Goodreads: à utiliser en connaissance de cause, sur votre propre compte. Elle est désactivée tant que vous ne l'activez pas dans les Réglages.

- Connexion directe: les cookies de session sont chiffrés en base (clé dérivée d'`AUTH_SECRET`) et envoyés uniquement à www.goodreads.com. Qui contrôle le serveur et son secret peut accéder au compte. «Oublier la session» les efface.
- Sans connexion directe, BetterRead ne stocke aucun cookie, mot de passe ni jeton de session Goodreads.
- Les formulaires d'écriture viennent des projets MIT [ShelfSync](https://github.com/Lyfts/ShelfSync) et [goodreads-sync](https://github.com/biggy-spoon/goodreads-sync).
- L'écriture vers Goodreads est désactivée par défaut.

## Notes de développement

- Node 20.5: Tailwind 3 (la version 4 demande un Node plus récent).
- `NEXT_DIST_DIR=.next-test npm run build` construit dans un dossier séparé sans écraser celui d'un `next dev`.
- Les pages Goodreads capturées pour le développement (`GOODREADS_CAPTURE_DIR`) contiennent des données personnelles: elles sont exclues de git.



Alternative : 
Gleeph - Babelio- StoryGraph -  Hardcover - Fable - LivreAddict  - Bookmory