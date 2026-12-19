# syntax=docker/dockerfile:1

ARG NODE_IMAGE=node:22-bookworm-slim

# ─── Base commune ────────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true \
    NEXT_TELEMETRY_DISABLED=1
# openssl : requis par le moteur de migration Prisma (absent de l'image slim).
RUN (command -v openssl >/dev/null || (apt-get update \
      && apt-get install -y --no-install-recommends openssl ca-certificates \
      && rm -rf /var/lib/apt/lists/*)) \
 && corepack enable
WORKDIR /app

# ─── Dépendances (couche mise en cache tant que les manifestes ne changent pas) ─
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/prisma.config.ts packages/db/
COPY packages/db/prisma packages/db/prisma
RUN pnpm install --frozen-lockfile

FROM deps AS source
COPY . .
RUN pnpm --filter @relances/db generate

# ─── API et worker (même image, commande différente) ─────────────────────────
FROM source AS api
ENV NODE_ENV=production
WORKDIR /app/apps/api
USER node
EXPOSE 4000
CMD ["node", "--import", "tsx", "src/server.ts"]

# ─── Front Next.js (sortie « standalone ») ───────────────────────────────────
FROM source AS web-build
RUN NEXT_OUTPUT_STANDALONE=1 pnpm --filter @relances/web build

FROM node:22-bookworm-slim AS web
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=web-build /app/apps/web/.next/standalone ./
COPY --from=web-build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=web-build /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
