# syntax=docker/dockerfile:1
# Odin Book API image. Build context: repository root
#   docker build -f odin-book-backend/Dockerfile -t odin-book-api .
#
# Uses Debian slim (glibc) rather than Alpine (musl) so the optional CPU ONNX embedding
# runtime (onnxruntime-node, ADR-018) loads native prebuilt binaries on both linux/amd64
# and linux/arm64.
#
# The container only starts the server. Database migrations and the demo-account
# upsert are a separate one-shot step (Fly `release_command`, compose `migrate`
# service):  node_modules/.bin/prisma migrate deploy && node dist/odin-book-backend/scripts/ensure-demo-user.js

FROM node:22.24-slim AS deps
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app/odin-book-backend
COPY odin-book-backend/package.json odin-book-backend/package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
WORKDIR /app
# The root package.json ("type": "module") makes tsc (NodeNext) emit shared/ as ESM.
COPY package.json ./package.json
COPY shared ./shared
COPY odin-book-backend ./odin-book-backend
# shared/*.ts resolve their imports (zod) from /app/node_modules.
RUN ln -s /app/odin-book-backend/node_modules /app/node_modules
WORKDIR /app/odin-book-backend
RUN npx prisma generate \
  && npm run build \
  && npm prune --omit=dev --no-audit --no-fund \
  && npm cache clean --force \
  && rm -rf node_modules/onnxruntime-node/bin/napi-v6/darwin \
            node_modules/onnxruntime-node/bin/napi-v6/win32 \
            node_modules/onnxruntime-web/dist/*.jsep.*

FROM node:22.24-slim AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl tini ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    PORT=3000 \
    NPM_CONFIG_UPDATE_NOTIFIER=false
WORKDIR /app
# Production dependencies only (the prisma CLI is a runtime dependency: it runs migrations).
COPY --from=build --chown=node:node /app/odin-book-backend/package.json /app/odin-book-backend/package-lock.json ./
COPY --from=build --chown=node:node /app/odin-book-backend/node_modules ./node_modules
COPY --from=build --chown=node:node /app/odin-book-backend/prisma ./prisma
COPY --from=build --chown=node:node /app/odin-book-backend/dist ./dist
USER node
EXPOSE 3000
# Liveness only (no DB): readiness is /health/ready, used by Fly and the load balancer.
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "--import", "./dist/odin-book-backend/src/instrument.js", "dist/odin-book-backend/src/server.js"]
