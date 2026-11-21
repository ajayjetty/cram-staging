# Cram: the app in one image. Used by docker-compose.yml; works on its own with any Postgres that has the
# vector and pg_trgm extensions.
FROM node:22-bookworm-slim

ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH PUPPETEER_SKIP_DOWNLOAD=1
RUN corepack enable

WORKDIR /app

# Dependencies first, so a code change does not reinstall them.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
RUN pnpm install --frozen-lockfile

COPY . .

# The web app and the server bundle. (The typecheck is a job for the checks workflow, not for the image.)
RUN pnpm exec vite build \
 && pnpm exec esbuild server/_core/index.ts --platform=node --packages=external --bundle --format=esm --outdir=dist

ENV NODE_ENV=production PORT=3000 FILE_STORAGE=local FILE_STORAGE_DIR=/data/files CRAM_DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 3000

# Makes the tables and loads the made-up demo data on first start, then runs the server.
CMD ["sh", "scripts/docker-entrypoint.sh"]
