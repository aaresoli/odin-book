FROM node:22-alpine AS deps
WORKDIR /app
RUN apk add --no-cache openssl
COPY odin-book-backend/package*.json ./odin-book-backend/
COPY shared ./shared
WORKDIR /app/odin-book-backend
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
RUN apk add --no-cache openssl
COPY package.json ./package.json
COPY --from=deps /app/odin-book-backend/node_modules ./odin-book-backend/node_modules
RUN ln -s /app/odin-book-backend/node_modules /app/node_modules
COPY shared ./shared
COPY odin-book-backend ./odin-book-backend
WORKDIR /app/odin-book-backend
RUN npx prisma generate
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl
COPY --from=build /app/odin-book-backend/package*.json ./
COPY --from=build /app/odin-book-backend/dist ./dist
COPY --from=build /app/odin-book-backend/prisma ./prisma
COPY --from=build /app/odin-book-backend/node_modules ./node_modules
EXPOSE 3000
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/odin-book-backend/scripts/ensure-demo-user.js && node dist/odin-book-backend/src/server.js"]
