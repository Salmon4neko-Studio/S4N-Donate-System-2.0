# Production API image. Build stage installs the workspace, generates the
# Prisma client, then `pnpm deploy --prod` copies production dependencies only.
# The runtime runs that tree as the non-root `node` user. tsx stays a runtime
# dependency because the API and workspace packages are TypeScript source.

FROM node:22-bookworm-slim AS build

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@10.33.4 --activate

WORKDIR /src
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter s4n-donate-system-2.0-api db:generate
RUN pnpm --filter s4n-donate-system-2.0-api deploy --legacy --prod /out
RUN node -e "const fs=require('fs'); const version=JSON.parse(fs.readFileSync('/src/package.json','utf8')).version; fs.writeFileSync('/out/app-version.json', JSON.stringify({version}));"
RUN rm -rf /out/generated && cp -a apps/api/generated /out/generated
RUN mkdir -p /out/plugins && cp -a plugins/. /out/plugins/
COPY apps/api/docker-entrypoint.sh /out/docker-entrypoint.sh

FROM node:22-bookworm-slim

ENV NODE_ENV=production
ENV S4N_REPO_ROOT=/app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=build --chown=node:node /out /app
# Named volumes are first filled from these directories, so `node` can write them.
RUN mkdir -p /data/alert-sounds /data/donate-assets \
  && chown node:node /data/alert-sounds /data/donate-assets
ENV S4N_ALERT_SOUND_DIR=/data/alert-sounds
ENV S4N_DONATE_ASSET_DIR=/data/donate-assets
USER node
EXPOSE 8787
CMD ["sh", "/app/docker-entrypoint.sh"]
