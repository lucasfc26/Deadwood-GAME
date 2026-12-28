# syntax=docker/dockerfile:1
# Build from the repository root: docker build -f infrastructure/docker/server.Dockerfile .

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm CI=1
ENV PATH="$PNPM_HOME:$PATH"
# Prisma's query engine links against OpenSSL.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/* \
  && corepack enable
WORKDIR /app

FROM base AS build
# Manifests first: dependencies are only reinstalled when they change.
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY apps/client/package.json apps/client/
COPY packages/shared/package.json packages/shared/
COPY packages/protocol/package.json packages/protocol/
COPY packages/game-data/package.json packages/game-data/
COPY packages/game-core/package.json packages/game-core/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter "@deadwood/server..."
COPY packages packages
COPY apps/server apps/server
RUN pnpm --filter @deadwood/server run build
# A self-contained folder with production dependencies only, and the Prisma client generated inside it.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm --filter @deadwood/server deploy --legacy --prod /out \
  && apps/server/node_modules/.bin/prisma generate --schema /out/prisma/schema.prisma

# One-shot container that applies pending migrations before the server starts.
FROM build AS migrate
WORKDIR /app/apps/server
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

FROM base AS runtime
ENV NODE_ENV=production PORT=4100
WORKDIR /srv
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 4100
HEALTHCHECK --interval=15s --timeout=4s --start-period=30s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:4100/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# Node is PID 1 and handles SIGTERM itself (graceful shutdown in main.ts).
CMD ["node", "--enable-source-maps", "dist/main.js"]
