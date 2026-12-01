# syntax=docker/dockerfile:1
# Odin Book SPA served by unprivileged nginx. Build context: repository root
#   docker build -f odin-book-frontend/Dockerfile \
#     --build-arg VITE_API_URL=https://api.example.com -t odin-book-web .
# Runtime env: API_ORIGIN (optional; defaults to the VITE_API_URL origin) — see docs/deployment.md.

ARG NODE_IMAGE=node:22.23-alpine
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.29-alpine

FROM ${NODE_IMAGE} AS deps
WORKDIR /app/odin-book-frontend
COPY odin-book-frontend/package.json odin-book-frontend/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

FROM deps AS build
ARG VITE_API_URL
ARG VITE_TOKEN=odin_book_token
ARG VITE_SENTRY_DSN=
ARG VITE_GIPHY_API_KEY=
ENV VITE_API_URL=${VITE_API_URL} \
    VITE_TOKEN=${VITE_TOKEN} \
    VITE_SENTRY_DSN=${VITE_SENTRY_DSN} \
    VITE_GIPHY_API_KEY=${VITE_GIPHY_API_KEY}
RUN test -n "$VITE_API_URL" || (echo "build arg VITE_API_URL is required" >&2; exit 1)
WORKDIR /app
COPY shared ./shared
COPY odin-book-frontend ./odin-book-frontend
WORKDIR /app/odin-book-frontend
RUN npm run build \
  && node -e 'console.log(new URL(process.env.VITE_API_URL).origin)' > /tmp/api-origin

FROM ${NGINX_IMAGE} AS runtime
# Our server block replaces the stock one; it is rendered from a template at start.
USER root
RUN rm -f /etc/nginx/conf.d/default.conf
USER nginx
COPY --chown=nginx:root odin-book-frontend/nginx.conf /etc/nginx/templates/default.conf.template
COPY --chown=nginx:root odin-book-frontend/nginx/security-headers.conf.template /etc/nginx/templates/snippets/security-headers.conf.template
COPY --chmod=0755 odin-book-frontend/nginx/10-odin-csp.envsh /docker-entrypoint.d/10-odin-csp.envsh
COPY --from=build /tmp/api-origin /etc/nginx/odin/api-origin
COPY --from=build /app/odin-book-frontend/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
