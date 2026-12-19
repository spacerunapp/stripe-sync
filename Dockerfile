# syntax=docker/dockerfile:1
ARG BUN_VERSION=1.4

FROM oven/bun:${BUN_VERSION} AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

FROM oven/bun:${BUN_VERSION}-slim
# The base image lags Debian security fixes; the CI scan fails on fixed HIGH/CRITICAL findings.
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production PORT=8445
COPY --from=deps /app/node_modules node_modules
COPY package.json ./
COPY src src
# Cached OpenAPI spec the engine generates tables from; mount a volume here to survive restarts.
RUN mkdir -p /data/openapi-cache && chown -R bun:bun /data
USER bun
EXPOSE 8445
HEALTHCHECK --interval=10s --timeout=5s --retries=5 --start-period=60s \
  CMD bun -e "fetch('http://localhost:8445/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["bun", "src/index.ts"]
