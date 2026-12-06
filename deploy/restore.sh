#!/bin/sh
# Restaure une sauvegarde. Tout ce qui a été saisi après elle est perdu.
# Usage: sh deploy/restore.sh                 liste les sauvegardes
#        sh deploy/restore.sh <nom>.db        restaure (arrête puis relance l'application)
# Le fichier peut venir de ./sauvegardes ou des sauvegardes du conteneur. La base remplacée est gardée
# sous le nom avant-restauration-….db.
set -eu
cd "$(dirname "$0")/.."

if [ $# -eq 0 ]; then
  echo "Sauvegardes du conteneur:"
  docker compose run --rm --no-deps -T backup node scripts/restore.mjs
  echo "Sauvegardes dans ./sauvegardes:"; ls -1 sauvegardes 2>/dev/null || echo "(aucune)"
  exit 0
fi

FILE=$(basename "$1")
if [ -f "sauvegardes/$FILE" ]; then
  # Dépose le fichier local dans le volume (le service backup doit exister).
  docker compose up -d backup >/dev/null 2>&1 || true
  docker compose cp "sauvegardes/$FILE" "backup:/backups/$FILE"
fi

printf 'Restaurer %s ? Les données plus récentes seront perdues. [o/N] ' "$FILE"
read -r REP </dev/tty 2>/dev/null || REP=${RESTORE_YES:-n}
case "$REP" in o|O|y|Y) ;; *) echo "Annulé."; exit 1;; esac

docker compose stop app backup
docker compose run --rm --no-deps -T backup node scripts/restore.mjs "$FILE"
docker compose up -d
echo "Restauration terminée. Régénérez au besoin les jetons Goodreads dans Réglages."
