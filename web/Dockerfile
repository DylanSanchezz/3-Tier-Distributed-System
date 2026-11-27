# syntax=docker/dockerfile:1.7

ARG NGINX_VERSION=1.27-alpine
ARG APP_VERSION=2.1.0
ARG GIT_SHA=dev

FROM nginxinc/nginx-unprivileged:${NGINX_VERSION}

ARG APP_VERSION
ARG GIT_SHA

LABEL org.opencontainers.image.title="store-catalog-web" \
      org.opencontainers.image.description="Minimal non-root Nginx presentation tier for the 3-tier distributed store" \
      org.opencontainers.image.source="https://github.com/DylanSanchezz/3-Tier-Distributed-System" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${GIT_SHA}"

# Only substitute LISTEN_PORT and API_UPSTREAM so Nginx variables ($host, $uri, $hostname) stay intact
ENV LISTEN_PORT=8080 \
    API_UPSTREAM=http://store-api:8080 \
    NGINX_ENVSUBST_FILTER="^(LISTEN_PORT|API_UPSTREAM)$"

COPY --chown=101:101 nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --chown=101:101 site/index.html /usr/share/nginx/html/index.html
COPY --chown=101:101 catalog.js /usr/share/nginx/html/catalog.js
COPY --chown=101:101 catalog.css /usr/share/nginx/html/catalog.css

USER 101:101
EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:${LISTEN_PORT}/healthz || exit 1
