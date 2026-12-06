#!/bin/sh
# Démarrage du conteneur: vérifie la configuration, applique les migrations (idempotent), lance l'application.
set -eu

if [ "${NODE_ENV:-}" = "production" ]; then
  if [ "${#AUTH_SECRET}" -lt 32 ]; then
    echo "ERREUR: AUTH_SECRET est absent ou trop court (32 caractères minimum)." >&2
    echo "Générez-en un avec: openssl rand -base64 32, puis mettez-le dans .env" >&2
    exit 1
  fi
fi

echo "Migrations de la base..."
node_modules/.bin/prisma migrate deploy

echo "Démarrage de BetterRead sur le port 3000."
exec node_modules/.bin/next start -p 3000
