#!/bin/sh
# Installation de BetterRead sur Debian/Ubuntu (Docker + HTTPS automatique).
# Usage, depuis le dossier du dépôt:   sudo sh deploy/install.sh
# Ou sans dépôt déjà copié:            sudo BETTEREAD_REPO=<adresse git> sh install.sh
# Réponses possibles par variables (mode sans question): DOMAIN, GOOGLE_BOOKS_API_KEY.
set -eu

[ "$(id -u)" -eq 0 ] || { echo "Lancez ce script avec sudo (ou en root)." >&2; exit 1; }

ask() { # ask "question" VARIABLE : demande au clavier, même si le script est lu par un tube
  printf '%s ' "$1" >&2
  if [ -r /dev/tty ]; then read -r REPLY </dev/tty || REPLY=""; else REPLY=""; fi
}

# 1. Docker
if ! command -v docker >/dev/null 2>&1; then
  echo "Installation de Docker (dépôt officiel)..."
  command -v curl >/dev/null 2>&1 || { apt-get update && apt-get install -y curl ca-certificates; }
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null 2>&1 || { echo "Docker Compose (plugin) est introuvable: voir https://docs.docker.com/engine/install/" >&2; exit 1; }
command -v openssl >/dev/null 2>&1 || { apt-get update && apt-get install -y openssl; }

# 2. Code
DIR=$(cd "$(dirname "$0")" && pwd)
if [ -f "$DIR/../docker-compose.yml" ]; then
  cd "$DIR/.."
else
  [ -n "${BETTEREAD_REPO:-}" ] || { echo "Indiquez BETTEREAD_REPO=<adresse du dépôt git>." >&2; exit 1; }
  command -v git >/dev/null 2>&1 || { apt-get update && apt-get install -y git; }
  git clone "$BETTEREAD_REPO" /opt/betteread
  cd /opt/betteread
fi
echo "Dossier d'installation: $(pwd)"

# 3. Configuration (.env): jamais écrasée si elle existe
if [ -f .env ]; then
  echo ".env existe déjà: conservé tel quel."
else
  DOMAIN=${DOMAIN:-}
  if [ -z "$DOMAIN" ]; then
    ask "Nom de domaine qui pointe vers ce serveur (ex. livres.example.fr), sans https://:"
    DOMAIN=$REPLY
  fi
  [ -n "$DOMAIN" ] || { echo "Un nom de domaine est nécessaire pour le HTTPS." >&2; exit 1; }
  case "$DOMAIN" in *://*|*/*|*" "*) echo "Domaine invalide: sans https:// ni /." >&2; exit 1;; esac
  if [ -z "${GOOGLE_BOOKS_API_KEY+x}" ]; then
    ask "Clé Google Books (facultative, Entrée pour passer):"
    GOOGLE_BOOKS_API_KEY=$REPLY
  fi
  AUTH_SECRET=$(openssl rand -base64 32)
  INVITE_CODE=$(openssl rand -hex 12)
  umask 077
  {
    echo "# Généré par deploy/install.sh. Ne jamais publier ce fichier."
    echo "DOMAIN=\"$DOMAIN\""
    echo "AUTH_SECRET=\"$AUTH_SECRET\""
    echo "INVITE_CODE=\"$INVITE_CODE\""
    echo "GOOGLE_BOOKS_API_KEY=\"$GOOGLE_BOOKS_API_KEY\""
  } > .env
  chmod 600 .env
  echo "Fichier .env créé. Code d'invitation (à donner à vos proches): $INVITE_CODE"
  echo "Gardez une copie de .env en lieu sûr: si AUTH_SECRET est perdu, les sessions et jetons Goodreads sont invalidés."
fi

# 4. Démarrage
docker compose up -d --build

# 5. Vérification
echo "Attente du démarrage de l'application..."
i=0
while [ "$i" -lt 40 ]; do
  state=$(docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q app)" 2>/dev/null || echo "?")
  [ "$state" = "healthy" ] && break
  i=$((i + 1)); sleep 5
done
if [ "$state" = "healthy" ]; then
  echo "BetterRead fonctionne. Ouvrez https://$(sed -n 's/^DOMAIN="\(.*\)"$/\1/p' .env | head -n 1)"
  echo "Créez votre compte sur /register avec le code d'invitation du fichier .env."
else
  echo "L'application n'est pas encore saine. Voyez: docker compose logs app" >&2
  exit 1
fi
