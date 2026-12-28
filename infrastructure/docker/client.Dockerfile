# syntax=docker/dockerfile:1
# Build from the repository root: docker build -f infrastructure/docker/client.Dockerfile .

FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm CI=1
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY apps/client/package.json apps/client/
COPY packages/shared/package.json packages/shared/
COPY packages/protocol/package.json packages/protocol/
COPY packages/game-data/package.json packages/game-data/
COPY packages/game-core/package.json packages/game-core/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter "@deadwood/client..." --filter deadwood
COPY packages packages
COPY apps/client apps/client
# Folder of the public address where the game is served (docker-compose.masel.yml).
ARG VITE_BASE=/
ENV VITE_BASE=$VITE_BASE
RUN pnpm run build:packages && pnpm --filter @deadwood/client run build

# `resolve` in upstream (web.conf) needs 1.27.3 or newer.
FROM nginx:1.27.5-alpine
# Our file replaces the main configuration, so that Nginx can run without root on a read-only filesystem.
COPY infrastructure/nginx/web.conf /etc/nginx/nginx.conf
COPY --from=build /app/apps/client/dist /usr/share/nginx/html
USER nginx
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=4s --retries=4 CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/healthz"]
CMD ["nginx", "-g", "daemon off;"]
