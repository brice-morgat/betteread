# Outils de développement

## Captures d'écran de l'interface: `npm run ui:shots`

Construit l'application dans `.next-test-shots`, la lance sur le port 3107 avec une base SQLite temporaire (dossier système) remplie de données de démonstration, se connecte par le formulaire `/login`, photographie les pages clés (Chrome ou Edge déjà installé, via `playwright-core`, rien à télécharger), puis supprime le serveur, la base et le build. Aucun appel réseau externe (bouchon `scripts/ui-shots.stub.cjs`). Ne touche ni `prisma/dev.db`, ni le port 3000, ni `.next`.

- Sortie par défaut: `<tmp>/betteread-shots/<horodatage>/` (chemin affiché à la fin). `index.md` liste les captures, les erreurs console/réseau et les contrôles automatiques (débordement horizontal, cibles tactiles < 44 px, champs < 16 px).
- Les fichiers `<page>__<viewport>__<theme>.png` montrent la première vue, et les fichiers `...__full.png` la page entière. Le script couvre la connexion, Découvrir, les listes, deux fiches livre, les réglages, le profil, les amis et les progrès. Il utilise un téléphone de 390 × 844 dans les trois thèmes, puis une tablette de 820 × 1180 et un bureau de 1 440 × 900 en clair.
- Les captures `scenario-*.png` vérifient l’ouverture d’un chapitre verrouillé après confirmation, le panneau de chapitre, le repli d’une section et l’enregistrement d’une séance.
- Options (après `--`): `--out <dossier>`, `--keep` (garde `.next-test-shots`), `--reuse` (saute le build s'il existe; à combiner avec `--keep` au tour précédent), `--dev-url http://localhost:3000` (vise un serveur déjà lancé: aucune donnée créée, donc seulement `/login`).
- Navigateur: variable `CHROME_PATH` pour forcer un chemin; sinon Chrome puis Edge aux emplacements Windows usuels.
- Premier lancement: environ 2 minutes (build). Le port 3107 doit être libre (sinon arrêt sans rien tuer).
- Les captures se lisent avec l'outil Read sur les PNG. L'accueil est pauvre sans réseau (catalogue vide): c'est normal.
- Les données sont dans `scripts/ui-shots.seed.mjs` (12 livres, chapitres, avis, listes, objectif 2026).
