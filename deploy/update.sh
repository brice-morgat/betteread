#!/bin/sh
# Mise à jour de BetterRead: sauvegarde, nouveau code, reconstruction, migrations (au démarrage), vérification.
# Usage: sh deploy/update.sh        (depuis n'importe où; sudo si Docker l'exige)
# Retour arrière: voir la fin de ce fichier et docs/DEPLOIEMENT.md.
set -eu
cd "$(dirname "$0")/.."

OLD=$(git rev-parse HEAD)
echo "Version actuelle: $OLD"

echo "1/4 Sauvegarde de la base..."
sh deploy/backup.sh

echo "2/4 Récupération du nouveau code..."
git pull --ff-only
NEW=$(git rev-parse HEAD)
[ "$OLD" != "$NEW" ] || echo "Déjà à jour (le code n'a pas changé)."

echo "3/4 Reconstruction et redémarrage (les migrations s'appliquent au démarrage)..."
docker compose up -d --build

echo "4/4 Vérification..."
i=0; state="?"
while [ "$i" -lt 40 ]; do
  state=$(docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q app)" 2>/dev/null || echo "?")
  [ "$state" = "healthy" ] && break
  i=$((i + 1)); sleep 5
done
if [ "$state" = "healthy" ]; then
  echo "Mise à jour réussie."
  exit 0
fi

cat >&2 <<MSG
ÉCHEC: l'application n'est pas saine (docker compose logs app).
Retour arrière:
  git checkout $OLD
  docker compose up -d --build
Si une migration a modifié la base, restaurez aussi la sauvegarde faite à l'étape 1:
  sh deploy/restore.sh        (sans argument: liste les sauvegardes)
MSG
exit 1
