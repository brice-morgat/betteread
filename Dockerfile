# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS base
# openssl: nécessaire au moteur Prisma
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Valeurs factices, propres à la construction: les vraies sont fournies au démarrage.
RUN npx prisma generate \
 && DATABASE_URL="file:/tmp/build.db" AUTH_SECRET="valeur-factice-de-construction" npm run build \
 && rm -rf .next/cache

# Les dépendances de développement sont gardées: la CLI Prisma (migrations) et TypeScript (next.config.ts)
# sont nécessaires au démarrage.
FROM base AS run
ENV NODE_ENV=production PRISMA_HIDE_UPDATE_MESSAGE=1 CHECKPOINT_DISABLE=1
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/docker-entrypoint.sh ./docker-entrypoint.sh
COPY --from=build /app/package.json /app/next.config.ts /app/tsconfig.json ./
# Base et sauvegardes appartiennent à l'utilisateur non privilégié (les volumes neufs en héritent).
RUN mkdir -p /data /backups .next/cache && chown node:node /data /backups .next/cache
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# Le script d'entrée vérifie AUTH_SECRET, applique les migrations en attente, puis démarre.
ENTRYPOINT ["sh", "/app/docker-entrypoint.sh"]
