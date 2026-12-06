#!/bin/sh
# Sauvegarde cohérente de la base (VACUUM INTO + contrôle d'intégrité, sans arrêter le site).
# La copie est faite dans le volume « backups » (14 dernières gardées) PUIS recopiée dans ./sauvegardes
# sur le serveur (mêmes 14 gardées). Pensez à copier ./sauvegardes AILLEURS (autre machine).
# Usage: sh deploy/backup.sh      Planification: voir deploy/betteread-backup.timer ou la ligne cron du guide.
set -eu
cd "$(dirname "$0")/.."
KEEP=${BACKUP_KEEP:-14}

docker compose ps --status running backup | grep -q backup || { echo "Le service backup ne tourne pas: docker compose up -d" >&2; exit 1; }
docker compose exec -T backup node scripts/backup.mjs

mkdir -p sauvegardes
chmod 700 sauvegardes
docker compose cp backup:/backups/. sauvegardes/ 2>/dev/null || {
  echo "Copie vers ./sauvegardes impossible (le service backup doit tourner): docker compose up -d" >&2
  exit 1
}
# Rotation locale (les noms contiennent la date: l'ordre alphabétique est chronologique).
ls -1 sauvegardes/betterread-*.db 2>/dev/null | sort | head -n "-$KEEP" | while read -r f; do rm -f "$f"; done
echo "Sauvegardes dans $(pwd)/sauvegardes:"
ls -1 sauvegardes
