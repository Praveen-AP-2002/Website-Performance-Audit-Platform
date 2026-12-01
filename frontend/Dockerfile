FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
# Vite can use esbuild's platform package directly. Skip the postinstall
# rewrite of bin/esbuild, which can fail with ETXTBSY on Docker's filesystem.
RUN npm ci --include=optional --ignore-scripts
COPY . .
ENV VITE_API_BASE_URL=/api
RUN npm run build

FROM nginx:stable-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/ /usr/share/nginx/html/
