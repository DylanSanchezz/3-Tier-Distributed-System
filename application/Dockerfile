# syntax=docker/dockerfile:1.7

ARG NODE_VERSION=22.14-alpine
ARG APP_VERSION=2.1.0
ARG GIT_SHA=dev

FROM node:${NODE_VERSION} AS deps
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

FROM node:${NODE_VERSION} AS runtime
ARG APP_VERSION
ARG GIT_SHA

LABEL org.opencontainers.image.title="store-catalog-api" \
      org.opencontainers.image.description="12-factor Node.js API with OpenTelemetry & RabbitMQ publisher" \
      org.opencontainers.image.source="https://github.com/DylanSanchezz/3-Tier-Distributed-System" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${GIT_SHA}"

ENV NODE_ENV=production \
    APP_VERSION=${APP_VERSION} \
    PORT=8080 \
    HOST=0.0.0.0 \
    NODE_OPTIONS="--max-old-space-size=128"

WORKDIR /app
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json config.js telemetry.js queue.js index.js init-db.js ./

USER 1000:1000
EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "index.js"]
