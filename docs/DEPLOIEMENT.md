# Mettre BetterRead en ligne pour vos proches

Ce guide installe BetterRead sur un petit serveur, avec HTTPS et une sauvegarde par jour.
Comptez une à deux heures la première fois.

> Les fichiers Docker de ce dépôt n'ont pas encore été essayés sur un vrai serveur. Faites un premier essai
> (y compris une restauration de sauvegarde, section 8) avant d'inviter vos proches.

## 1. Ce qu'il vous faut

- **Une machine toujours allumée**, avec un disque qui conserve les données :
  - un petit serveur loué (VPS) sous Debian ou Ubuntu, avec de préférence 2 Go de mémoire (le plus simple) ;
  - ou un ordinateur à la maison (voir la section 11).
- **Un nom de domaine** (ou un sous-domaine), par exemple `livres.example.fr`. Sans lui, pas de HTTPS,
  et sans HTTPS ni installation sur téléphone ni synchro Goodreads.
- **Docker** avec Docker Compose : suivez la page officielle <https://docs.docker.com/engine/install/>.

Les hébergements « serverless » (Vercel, Netlify…) ne conviennent pas : la base de données est un fichier.

## 2. Préparer le réseau

1. Chez le vendeur du nom de domaine, créez un enregistrement **A** : `livres.example.fr` → adresse IP du serveur
   (et un **AAAA** seulement si le serveur a vraiment une adresse IPv6 joignable).
2. Dans le pare-feu du serveur et de l'hébergeur, ouvrez les ports **80** et **443**, plus celui de votre accès SSH.
   N'ouvrez **pas** le port 3000.

## 3. Copier le code sur le serveur

Le plus pratique est un dépôt Git **privé** : enregistrez (commit) et envoyez (push) vos changements depuis votre PC,
puis sur le serveur :

```sh
git clone <adresse-de-votre-dépôt> betterread
cd betterread
```

Si vous copiez le dossier à la main, ne copiez ni `.env`, ni `node_modules`, ni `.next`, ni `.captures`.

Toutes les commandes suivantes se lancent depuis ce dossier. Selon l'installation, il faut les préfixer par `sudo`.

## 4. Remplir la configuration

```sh
cp .env.example .env
chmod 600 .env
openssl rand -base64 32     # à recopier dans AUTH_SECRET
openssl rand -hex 12        # à recopier dans INVITE_CODE
nano .env
```

| Variable | À mettre |
|---|---|
| `DOMAIN` | votre nom de domaine, sans `https://` |
| `AUTH_SECRET` | la première valeur générée |
| `INVITE_CODE` | la seconde : c'est le code à donner à vos proches |
| `GOOGLE_BOOKS_API_KEY` | votre clé Google Books (recommandée pour la recherche en français) |

Laissez `APP_URL`, `AUTH_URL` et `TRUST_PROXY` commentés : Docker Compose les règle lui-même.

Gardez une copie de ce fichier en lieu sûr (gestionnaire de mots de passe). Si `AUTH_SECRET` change, tout le monde
est déconnecté et chacun doit recréer ses favoris et son script Goodreads.

## 5. Démarrer

```sh
docker compose up -d --build
docker compose ps
```

La première construction prend plusieurs minutes. Les services `app`, `backup` et `caddy` doivent finir par être
« running » (`app` : « healthy »). Ouvrez ensuite `https://livres.example.fr`.

En cas de problème :

```sh
docker compose logs app
docker compose logs caddy     # souvent : le domaine ne pointe pas encore vers le serveur, ou port 80/443 fermé
```

Si la construction s'arrête sans message clair (« Killed »), la mémoire manque : ajoutez un fichier d'échange (swap).

## 6. Comptes et invitations

- Créez d'abord **votre** compte sur `/register`, avec le code d'invitation.
- Donnez à vos proches l'adresse du site et le code.
- Pour changer le code (ou fermer les inscriptions en le vidant), modifiez `.env`, puis `docker compose up -d`.
  Les comptes existants ne sont pas touchés.
- Il n'y a **pas encore de « mot de passe oublié »** : demandez à chacun de conserver le sien.

Les essais sont limités : 5 mots de passe faux par adresse et par compte sur 15 minutes, 10 essais d'inscription par
adresse et par heure. Redémarrer l'application (`docker compose restart app`) remet les compteurs à zéro.

## 7. Téléphone et Goodreads

- **Installer l'application** : ouvrez le site sur le téléphone, puis « Ajouter à l'écran d'accueil » (menu de partage
  sur iPhone, menu du navigateur sur Android).
- **Synchro Goodreads** : dans Réglages, sur l'adresse en ligne, chacun génère son jeton puis crée ses favoris ou
  installe le script. Les favoris et scripts créés sur `localhost` ne fonctionnent pas pour le site en ligne.
  Il en va de même si vous changez un jour de nom de domaine.
- **Prévenez vos proches** : la synchro n'utilise pas d'interface officielle. Elle peut cesser de fonctionner et peut
  contrevenir aux conditions d'utilisation de Goodreads. L'export CSV reste la solution de secours.
- Vous hébergez les notes et les lectures d'autres personnes : dites-leur que vous y avez techniquement accès.

## 8. Sauvegardes

Le service `backup` copie la base au démarrage puis toutes les 24 heures, et garde les 14 dernières copies
(`BACKUP_KEEP` dans `.env` pour en changer). La copie se fait sans arrêter le site.

```sh
docker compose exec backup node scripts/restore.mjs         # liste les sauvegardes
docker compose exec backup node scripts/backup.mjs          # sauvegarde immédiate
docker compose logs backup                                  # vérifier que tout va bien
```

### Les mettre à l'abri ailleurs (important)

Ces copies sont **sur le même disque** que le site : elles ne protègent pas d'une panne ou de la perte du serveur.
Régulièrement (chaque semaine par exemple), sur le serveur :

```sh
docker compose cp backup:/backups/. ./sauvegardes
```

puis, depuis votre PC :

```sh
scp -r utilisateur@livres.example.fr:betterread/sauvegardes ./sauvegardes-betterread
```

Ces fichiers contiennent des données personnelles : rangez-les en conséquence.

**Ne lancez jamais `docker compose down -v`** : l'option `-v` efface la base et les sauvegardes.

### Restaurer une sauvegarde

Tout ce qui a été saisi après la sauvegarde choisie sera perdu.

```sh
docker compose exec backup node scripts/restore.mjs                  # 1. repérer le nom du fichier
docker compose stop app backup                                       # 2. arrêter (obligatoire)
docker compose run --rm --no-deps backup node scripts/restore.mjs betterread-AAAAMMJJ-HHMMSS.db
docker compose up -d                                                 # 3. redémarrer
```

La base remplacée est conservée dans les sauvegardes sous le nom `avant-restauration-….db`
(les heures dans les noms de fichiers sont en temps universel).

Pour restaurer un fichier venu d'ailleurs, déposez-le d'abord avec les sauvegardes :

```sh
docker compose cp ./mon-fichier.db backup:/backups/mon-fichier.db
```

puis suivez les mêmes étapes avec `mon-fichier.db`.

### Reprendre les données de votre PC

Arrêtez `npm run dev` sur le PC, copiez `prisma/dev.db` sur le serveur, puis restaurez-le comme un fichier venu
d'ailleurs. Régénérez ensuite votre jeton Goodreads dans Réglages.

## 9. Mettre à jour

```sh
docker compose exec backup node scripts/backup.mjs
git pull
docker compose up -d --build
```

Les évolutions de la base (migrations) sont appliquées automatiquement au démarrage. Si une mise à jour se passe mal :
revenez à l'ancienne version du code **et** restaurez la sauvegarde faite juste avant.

Pensez aussi aux mises à jour du serveur, et de temps en temps à `docker compose pull caddy` et
`docker compose build --pull`.

## 10. Sécurité : ce qu'il ne faut pas changer sans réfléchir

- L'application n'est joignable **que par Caddy**. L'adresse des visiteurs est lue dans un en-tête que Caddy écrit ;
  si vous publiez le port 3000, n'importe qui pourrait l'inventer et contourner la limite des essais.
- Si vous ajoutez un autre intermédiaire devant Caddy (Cloudflare, autre proxy), tous les visiteurs sembleront avoir
  la même adresse tant que Caddy n'est pas configuré pour lui faire confiance (réglage `trusted_proxies`).
- La limite des essais est gardée en mémoire : elle suppose une seule instance de l'application.
- Ne mettez jamais `.env` dans Git, et laissez `GOODREADS_CAPTURE_DIR` vide.

## 11. Sur une machine à la maison

En plus de ce qui précède :

- Sur votre box, redirigez les ports **80** et **443** vers cette machine, et donnez-lui une adresse locale fixe.
- Si votre adresse publique change, utilisez un service de « DNS dynamique ».
- Certains fournisseurs d'accès ne donnent pas d'adresse publique à vous seul (CG-NAT) : la redirection ne marchera
  pas. Demandez une adresse « full stack » à votre fournisseur ou prenez un VPS.
- La machine ne doit pas se mettre en veille. Sous Windows, Docker Desktop doit démarrer avec la session.
- Certaines box ne permettent pas d'ouvrir son propre domaine depuis le Wi-Fi de la maison : testez en 4G.

## Sans Docker

Possible avec Node 22, mais le HTTPS, le démarrage automatique et la planification des sauvegardes sont alors à
votre charge. Dans `.env` : `DATABASE_URL`, `AUTH_SECRET`, `AUTH_TRUST_HOST=true`, `INVITE_CODE`, `APP_URL` et
`AUTH_URL` (même adresse publique), et `TRUST_PROXY=true` seulement derrière un proxy inverse sur la même machine.

```sh
npm ci
npx prisma migrate deploy
npm run build
npm start -- -H 127.0.0.1                      # joignable seulement par le proxy local
node --env-file=.env scripts/backup.mjs        # à planifier une fois par jour (écrit dans ./sauvegardes)
node --env-file=.env scripts/restore.mjs <fichier>   # application arrêtée
```
