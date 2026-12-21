FROM postgres@sha256:e7642ac3e515e24afb33f63eb6a21f3326e4c0ae6110129f5ef206ee48502c93 AS migrations
COPY db/migrate.sh db/[0-9]*.sql /migrations/

FROM node:22-bookworm-slim AS dependencies
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
FROM dependencies AS operations
ENV NODE_ENV=production
COPY --chown=node:node admin ./admin
COPY --chown=node:node public ./public
COPY --chown=node:node app/*.mjs ./app/
COPY --chown=node:node reconcile.mjs push.mjs ./
USER node
CMD ["node", "reconcile.mjs"]

FROM dependencies AS builder
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
