# ==============================================================================
# SIMBA Production Dockerfile (Node.js 26 + Linux Alpine 3.22 + Native SQLite)
# ==============================================================================

# --- Stage 1: Build Frontend (React + Vite) & Bundle Server (esbuild) ---
FROM node:26-alpine3.22 AS builder

WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build && npm prune --omit=dev

# --- Stage 2: Production Runtime Image ---
FROM node:26-alpine3.22 AS runner

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    SQLITE_DB_PATH=/app/data/simba.db

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server
COPY --from=builder /app/public ./public
COPY --from=builder /app/sql ./sql

# Siapkan direktori permanen untuk file database SQLite (WAL + SHM + DB)
RUN mkdir -p /app/data && chown -R node:node /app

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r)=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "dist-server/server.mjs"]
