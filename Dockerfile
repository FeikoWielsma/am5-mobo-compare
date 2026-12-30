# Build the site. Its data and photos are committed under web/static.
FROM node:22-alpine AS builder
WORKDIR /app/web

RUN npm install -g pnpm@10
COPY web/package.json web/pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY web/ ./
RUN pnpm run build && node scripts/check-build.mjs

FROM caddy:2-alpine
COPY --from=builder /app/web/build /usr/share/caddy
COPY Caddyfile /etc/caddy/Caddyfile

ENV PORT=8080
EXPOSE 8080

CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
