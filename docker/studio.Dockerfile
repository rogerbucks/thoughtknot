# ThoughtKnot Studio — zero-dependency Node 24 container (Linux amd64 / arm64)
FROM node:24-slim

ENV NODE_ENV=production \
    STUDIO_BIND_HOST=0.0.0.0 \
    STUDIO_PORT=8787 \
    STUDIO_VAULT_ROOT=/vault

WORKDIR /app/packages/studio

COPY packages/studio/package.json ./package.json
COPY packages/studio/src ./src
COPY packages/studio/web ./web

RUN mkdir -p /vault && chown -R node:node /app /vault

USER node
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/server.mjs"]
