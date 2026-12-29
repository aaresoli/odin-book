# syntax=docker/dockerfile:1
# Odin Book API image. Build context: repository root
#   docker build -f odin-book-backend/Dockerfile -t odin-book-api .
#
# The container only starts the server. Database migrations and the demo-account
# upsert are a separate one-shot step (Fly `release_command`, compose `migrate`
# service):  node_modules/.bin/prisma migrate deploy && node dist/odin-book-backend/scripts/ensure-demo-user.js

FROM node:22.24-alpine AS deps
RUN apk add --no-cache openssl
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
  && npm cache clean --force
# The Prisma CLI is only here for `migrate`. Drop what Studio, `prisma dev` and `prisma generate`
# need (about 230 MB): their UI and bundled Postgres, TypeScript, and the query compilers of every
# database (the generated client in .prisma/client has its own copy). `validate` and the client
# import fail the build if a later version needs one of these files to start.
RUN cd node_modules \
  && rm -rf typescript @types react-dom elkjs @visx @electric-sql \
    @prisma/studio-core/dist/ui @prisma/studio-core/dist/metafile-*.json \
    @prisma/dev/dist/runtime-assets @prisma/query-plan-executor @prisma/streams-local \
    @prisma/client/runtime/query_compiler_* @prisma/client/runtime/*.map prisma/build/query_compiler_* \
  && cd .. \
  && node_modules/.bin/prisma validate \
  && DATABASE_URL=postgresql://build/check node -e 'import("./dist/odin-book-backend/src/db/prisma.js")'

FROM node:22.24-alpine AS runtime
RUN apk add --no-cache openssl tini
ENV NODE_ENV=production \
    PORT=3000 \
    NPM_CONFIG_UPDATE_NOTIFIER=false
WORKDIR /app
# Production dependencies only (the prisma CLI is a runtime dependency: it runs migrations).
COPY --from=build --chown=node:node /app/odin-book-backend/package.json /app/odin-book-backend/package-lock.json ./
COPY --from=build --chown=node:node /app/odin-book-backend/node_modules ./node_modules
COPY --from=build --chown=node:node /app/odin-book-backend/prisma ./prisma
# Tells the CLI where the schema, the migrations and DATABASE_URL are.
COPY --from=build --chown=node:node /app/odin-book-backend/prisma.config.ts ./
COPY --from=build --chown=node:node /app/odin-book-backend/dist ./dist
USER node
EXPOSE 3000
# Liveness only (no DB): readiness is /health/ready, used by Fly and the load balancer.
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/health" >/dev/null || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "--import", "./dist/odin-book-backend/src/instrument.js", "dist/odin-book-backend/src/server.js"]
