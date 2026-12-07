# Pawn ERP web UI (static build served by nginx; /api is proxied to the API container)
# Build: docker build -t pawn-erp-web ./pawn-erp
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi
COPY . .
# Same-origin API by default; override with --build-arg VITE_API_URL=https://api.example.com/api/v1
ARG VITE_API_URL=/api/v1
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
