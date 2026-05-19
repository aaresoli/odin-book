FROM node:22-alpine AS deps
WORKDIR /app
COPY odin-book-frontend/package*.json ./odin-book-frontend/
COPY shared ./shared
WORKDIR /app/odin-book-frontend
RUN npm ci --ignore-scripts

FROM node:22-alpine AS build
WORKDIR /app
ARG VITE_API_URL
ARG VITE_TOKEN=token
ENV VITE_API_URL=${VITE_API_URL}
ENV VITE_TOKEN=${VITE_TOKEN}
COPY --from=deps /app/odin-book-frontend/node_modules ./odin-book-frontend/node_modules
COPY shared ./shared
COPY odin-book-frontend ./odin-book-frontend
WORKDIR /app/odin-book-frontend
RUN npm run build

FROM nginx:1.27-alpine AS runtime
WORKDIR /usr/share/nginx/html
COPY --from=build /app/odin-book-frontend/dist /usr/share/nginx/html
COPY odin-book-frontend/nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
