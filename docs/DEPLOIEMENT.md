# Mettre BetterRead en ligne (guide « 10 minutes »)

Une commande pour installer, une pour mettre à jour. Docker s'occupe du reste : base SQLite conservée,
HTTPS automatique (Let's Encrypt via Caddy), redémarrage automatique, sauvegardes quotidiennes.

> Ces fichiers n'ont pas encore été essayés sur un vrai serveur : faites un premier essai, y compris une
> restauration (section 5), avant d'inviter vos proches.

## 1. Prérequis

- Un **VPS Linux** Debian ou Ubuntu, **1 Go de mémoire** minimum (ajoutez du swap si la construction s'arrête sur « Killed »).
- Un **nom de domaine** (ou sous-domaine, ex. `livres.example.fr`) avec un enregistrement **A** vers l'IP du serveur
  (un AAAA seulement si l'IPv6 est vraiment joignable).
- Les ports **80** et **443** ouverts (pare-feu du serveur et de l'hébergeur). **Ne pas** ouvrir le 3000.
- Le code sur le serveur : `git clone <adresse-de-votre-dépôt privé> /opt/betteread`.
  (Sans Git, copiez le dossier, mais pas `.env`, `node_modules`, `.next`.)

## 2. Installer (une commande)

```sh
cd /opt/betteread && sudo sh deploy/install.sh
```

Le script : installe Docker si absent, vous demande le **domaine** et la **clé Google Books** (facultative), crée
`.env` avec un `AUTH_SECRET` et un **code d'invitation** aléatoires (affiché à la fin), puis construit et démarre
tout. Sans question (automatisation) : `sudo DOMAIN=livres.example.fr GOOGLE_BOOKS_API_KEY= sh deploy/install.sh`.

Ouvrez ensuite `https://votre-domaine/register`, créez **votre** compte avec le code d'invitation, puis donnez à vos
proches l'adresse et le code. Pas de « mot de passe oublié » pour l'instant. Pour changer le code ou fermer les
inscriptions (code vide), modifiez `.env` puis `docker compose up -d`.

L'inscription est **fermée par défaut en production** tant que `INVITE_CODE` est vide.

Gardez une copie de `.env` (gestionnaire de mots de passe). Si `AUTH_SECRET` change, tout le monde est déconnecté
et les jetons de synchro Goodreads sont à régénérer.

## 3. Mettre à jour (une commande)

```sh
cd /opt/betteread && sudo sh deploy/update.sh
```

Sauvegarde la base, récupère le code (`git pull --ff-only`), reconstruit, applique les migrations au démarrage, puis
vérifie `/api/health`. En cas d'échec, le script affiche le retour arrière :
`git checkout <ancienne-version> && docker compose up -d --build`, et si la base a été modifiée,
`sudo sh deploy/restore.sh <sauvegarde>.db`.

## 4. Sauvegardes

- Le service `backup` fait une copie cohérente de la base (sans arrêt du site) au démarrage puis toutes les 24 h,
  et garde les 14 dernières (`BACKUP_KEEP` dans `.env`).
- `sudo sh deploy/backup.sh` en fait une à la demande et la recopie dans `./sauvegardes` sur le serveur.
- Planification supplémentaire (recopie quotidienne dans `./sauvegardes`), au choix :
  - minuteur systemd : `sudo cp deploy/betteread-backup.* /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now betteread-backup.timer`
  - ou cron (`sudo crontab -e`) : `30 3 * * * cd /opt/betteread && sh deploy/backup.sh >> /var/log/betteread-backup.log 2>&1`
- **Mettez-les à l'abri ailleurs** : elles sont sur le même disque que le site. Depuis votre PC :
  `scp -r utilisateur@serveur:/opt/betteread/sauvegardes ./sauvegardes-betterread`. Elles contiennent des données personnelles.

## 5. Restaurer

Tout ce qui a été saisi après la sauvegarde est perdu.

```sh
sudo sh deploy/restore.sh                       # liste les sauvegardes
sudo sh deploy/restore.sh betterread-AAAAMMJJ-HHMMSS.db
```

Le script demande confirmation, arrête l'application, remplace la base (l'ancienne reste dans les sauvegardes sous
`avant-restauration-….db`) et redémarre. Un fichier venu d'ailleurs : placez-le dans `./sauvegardes` puis donnez son nom.
Pour reprendre la base de votre PC (`prisma/dev.db`, `npm run dev` arrêté), renommez la copie en `betterread-manuel.db`,
mettez-la dans `./sauvegardes`, et restaurez-la ainsi.

**Ne lancez jamais `docker compose down -v`** : `-v` efface la base et les sauvegardes.

## 6. Journaux et état

```sh
docker compose ps                  # état (app doit être « healthy »)
docker compose logs -f app         # application
docker compose logs caddy          # HTTPS / certificat
curl -s https://votre-domaine/api/health     # {"status":"ok"}
```

## 7. Extension Goodreads et téléphone

- Téléphone : ouvrez le site, « Ajouter à l'écran d'accueil ».
- Extension (dossier `extension/`) : dans Chrome/Edge, `chrome://extensions` → mode développeur → « Charger l'extension
  non empaquetée ». Dans BetterRead (**sur l'adresse publique**), Réglages → générez le **code de connexion**, puis
  collez-le dans l'extension avec l'adresse `https://votre-domaine`. Un code créé sur `localhost` ne marche pas en ligne.
- Limite importante : la synchro **depuis le serveur** vers Goodreads part d'une IP de datacenter, que Goodreads peut
  bloquer ou défier : rien ne le garantit. Dans ce cas, la synchro **depuis le navigateur** (extension, favori ou
  script exécuté sur goodreads.com) reste possible, et l'export CSV est la solution de secours.
- La synchro n'est pas officielle et peut contrevenir aux conditions de Goodreads. Vous hébergez les lectures de vos
  proches : dites-leur que vous y avez techniquement accès.

## 8. Dépannage

| Symptôme | Piste |
|---|---|
| `port is already allocated` (80/443) | un autre service (Apache, nginx) écoute : `sudo ss -tlnp \| grep -E ':80\|:443'`, arrêtez-le. |
| Pas de HTTPS / erreur de certificat | le DNS ne pointe pas encore sur le serveur, ou 80/443 fermés : `docker compose logs caddy`. Let's Encrypt limite les essais ratés : corrigez avant de réessayer. |
| `app` redémarre en boucle, « AUTH_SECRET » | `AUTH_SECRET` absent ou de moins de 32 caractères dans `.env`. |
| Migration échouée | `docker compose logs app`. Restaurez la sauvegarde d'avant la mise à jour (section 5) et revenez à l'ancien code. |
| `database is locked` | une seule instance doit utiliser la base : pas deux `app`, et pas de restauration application démarrée. `docker compose restart app`. |
| Connexion impossible : « trop d'essais » | limite volontaire ; `docker compose restart app` remet les compteurs à zéro. |

## 9. Sécurité : à ne pas changer sans réfléchir

- L'application n'est joignable **que par Caddy**, qui écrit l'adresse des visiteurs (`X-Forwarded-For`) utilisée pour
  limiter les essais. Si vous publiez le port 3000, cette adresse peut être falsifiée.
- Si vous mettez un autre intermédiaire devant Caddy (Cloudflare…), tous les visiteurs auront la même adresse tant que
  `trusted_proxies` n'est pas configuré dans le `Caddyfile`.
- Les limites d'essais sont en mémoire : une seule instance de l'application.
- En production, l'application refuse de démarrer sans `AUTH_SECRET` d'au moins 32 caractères, le cookie de session est
  sécurisé derrière HTTPS (`AUTH_TRUST_HOST`, `AUTH_URL`) et le HSTS est posé par Caddy.
- Ne mettez jamais `.env` dans Git ; laissez `GOODREADS_CAPTURE_DIR` vide.
- Mettez à jour le serveur (`apt upgrade`) et, de temps en temps : `docker compose pull caddy && docker compose build --pull`.

## 10. Sans Docker (plus court)

Vous gérez vous-même Node, le HTTPS et la planification.

1. Installez Node 22 (par exemple `nvm install 22` ou le dépôt NodeSource) et un proxy HTTPS (Caddy ou nginx) qui
   redirige vers `127.0.0.1:3000` en réécrivant `X-Forwarded-For`.
2. `sudo useradd -r -m betteread && sudo mkdir -p /opt/betteread /var/lib/betteread`, placez le code dans `/opt/betteread`.
3. `.env` : `DATABASE_URL=file:/var/lib/betteread/betterread.db`, `AUTH_SECRET`, `AUTH_TRUST_HOST=true`, `INVITE_CODE`,
   `APP_URL` et `AUTH_URL` (même `https://…`), `TRUST_PROXY=true` (proxy sur la même machine uniquement).
4. `npm ci && npx prisma migrate deploy && npm run build` (en tant que `betteread`, droits sur les deux dossiers).
5. `sudo cp deploy/betteread.service /etc/systemd/system/ && sudo systemctl enable --now betteread` (adaptez
   `ExecStart` si `node`/`npm` sont dans un `nvm`). Logs : `journalctl -u betteread -f`.
6. Sauvegarde : `node --env-file=.env scripts/backup.mjs` à planifier (cron) ; restauration, application arrêtée :
   `node --env-file=.env scripts/restore.mjs <fichier>`.

## 11. Sur une machine à la maison

Redirigez les ports 80 et 443 de la box vers la machine (adresse locale fixe), utilisez un DNS dynamique si l'IP
change, vérifiez que vous n'êtes pas en CG-NAT, et empêchez la mise en veille.
