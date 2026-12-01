# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS builder
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

RUN corepack enable && corepack prepare pnpm@12.14.0 --activate

COPY . .

ENV CI=true
RUN pnpm install --frozen-lockfile --ignore-scripts \
  && pnpm exec vp run --filter thesubject build \
  && pnpm install --prod --frozen-lockfile --ignore-scripts

FROM node:22-bookworm-slim AS runtime
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd --gid 1001 thesubject \
  && useradd --uid 1001 --gid 1001 --create-home --home-dir /home/thesubject thesubject \
  && mkdir -p /data \
  && chown -R thesubject:thesubject /data /app

COPY --from=builder --chown=thesubject:thesubject /app/package.json /app/package.json
COPY --from=builder --chown=thesubject:thesubject /app/apps/server/package.json /app/apps/server/package.json
COPY --from=builder --chown=thesubject:thesubject /app/apps/server/dist /app/apps/server/dist
COPY --from=builder --chown=thesubject:thesubject /app/node_modules /app/node_modules
COPY --from=builder --chown=thesubject:thesubject /app/apps/server/node_modules /app/apps/server/node_modules

ENV NODE_ENV=production \
  THESUBJECT_HOME=/data \
  PORT=3773 \
  HOST=0.0.0.0

EXPOSE 3773
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3773/health || exit 1

USER thesubject
ENTRYPOINT ["node", "/app/apps/server/dist/bin.mjs"]
CMD ["--host", "0.0.0.0", "--port", "3773", "--base-dir", "/data", "--no-browser"]
