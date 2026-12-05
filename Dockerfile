# syntax=docker/dockerfile:1

FROM oven/bun:1-debian AS builder
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY . .

ENV CI=true
RUN bun install --frozen-lockfile \
  && bun x vp run --filter thesubject build \
  && bun install --production --frozen-lockfile --ignore-scripts \
  && mkdir -p /app/apps/server/node_modules

FROM oven/bun:1-debian AS runtime

LABEL org.opencontainers.image.title="The Subject" \
  org.opencontainers.image.description="Self-hosted The Subject server and Web UI" \
  org.opencontainers.image.source="https://github.com/A-L-L-A-H/the-subject" \
  org.opencontainers.image.licenses="MIT"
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
ENTRYPOINT ["bun", "/app/apps/server/dist/bin.mjs"]
CMD ["--host", "0.0.0.0", "--port", "3773", "--base-dir", "/data", "--no-browser"]
