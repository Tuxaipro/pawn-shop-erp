# Pawn ERP admin panel (static build served by nginx; /v1 is proxied to the admin API container)
# Build: docker build -t pawn-admin-web ./admin-web
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi
COPY . .
# Same-origin API by default; override with --build-arg VITE_ADMIN_API_URL=https://admin-api.example.com/v1
ARG VITE_ADMIN_API_URL=/v1
ENV VITE_ADMIN_API_URL=$VITE_ADMIN_API_URL
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
