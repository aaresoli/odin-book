FROM node:22-alpine AS deps
WORKDIR /app
RUN apk add --no-cache openssl
COPY package*.json ./
COPY odin-book-backend/package.json ./odin-book-backend/
COPY odin-book-frontend/package.json ./odin-book-frontend/
COPY e2e/package.json ./e2e/
COPY shared ./shared
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
RUN apk add --no-cache openssl
COPY package.json ./package.json
COPY --from=deps /app/package-lock.json ./package-lock.json
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/odin-book-backend/node_modules ./odin-book-backend/node_modules
COPY shared ./shared
COPY odin-book-backend ./odin-book-backend
WORKDIR /app/odin-book-backend
RUN npm exec prisma generate
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl
COPY --from=build /app/package*.json ./
COPY --from=build /app/odin-book-backend/package.json ./odin-book-backend/package.json
COPY --from=build /app/odin-book-backend/dist ./dist
COPY --from=build /app/odin-book-backend/prisma ./odin-book-backend/prisma
COPY --from=build /app/odin-book-backend/prisma.config.ts ./odin-book-backend/prisma.config.ts
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/odin-book-backend/node_modules ./odin-book-backend/node_modules
EXPOSE 3000
CMD ["sh", "-c", "npm -w odin-book-backend exec prisma migrate deploy && node dist/odin-book-backend/scripts/ensure-demo-user.js && node dist/odin-book-backend/src/server.js"]
