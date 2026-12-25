# Images for a Lumio server. Build from the repository root:
#   docker build -f deploy/Dockerfile --target api .
# Targets: api (also runs migrations), agent (transcription), web (Caddy with the built web app).

FROM node:24-slim AS workspace
RUN npm install --global pnpm@11.17.0
WORKDIR /repo
# Manifests first, so dependencies are only installed again when one of them changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/agent/package.json apps/agent/
COPY apps/web/package.json apps/web/
COPY apps/desktop/package.json apps/desktop/
COPY packages/db/package.json packages/db/
COPY packages/shared/package.json packages/shared/
COPY packages/ui/package.json packages/ui/

FROM workspace AS api-build
RUN pnpm install --frozen-lockfile --filter "@lumio/api..."
COPY packages packages
COPY apps/api apps/api
RUN pnpm --filter @lumio/api build && pnpm --filter @lumio/api deploy --legacy --prod /out

FROM node:24-slim AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=api-build /out/node_modules node_modules
COPY --from=api-build /out/package.json ./
COPY --from=api-build /repo/apps/api/dist dist
COPY packages/db/drizzle drizzle
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3001/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "--enable-source-maps", "dist/index.js"]

FROM workspace AS agent-build
RUN pnpm install --frozen-lockfile --filter "@lumio/agent..."
COPY packages packages
COPY apps/agent apps/agent
RUN pnpm --filter @lumio/agent build && pnpm --filter @lumio/agent deploy --legacy --prod /out

FROM node:24-slim AS agent
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=agent-build /out/node_modules node_modules
COPY --from=agent-build /out/package.json ./
COPY --from=agent-build /repo/apps/agent/dist dist
USER node
CMD ["node", "--enable-source-maps", "dist/index.js", "start"]

FROM workspace AS web-build
RUN pnpm install --frozen-lockfile --filter "@lumio/web..."
COPY packages packages
COPY apps/web apps/web
COPY deploy/security-headers.mjs deploy/
RUN pnpm --filter @lumio/web build \
  && node deploy/security-headers.mjs apps/web/dist/index.html > /security-headers.caddy \
  && find apps/web/dist -name "*.map" -delete

# Caddy with the layer 4 module, which lets TURN over TLS share port 443 with the website.
FROM caddy:2-builder AS caddy-build
RUN xcaddy build --with github.com/mholt/caddy-l4

FROM caddy:2-alpine AS web
COPY --from=caddy-build /usr/bin/caddy /usr/bin/caddy
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=web-build /security-headers.caddy /etc/caddy/security-headers.caddy
COPY --from=web-build /repo/apps/web/dist /srv
