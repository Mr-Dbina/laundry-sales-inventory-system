# Full image, not slim: better-sqlite3 compiles from source and needs python and g++.
FROM node:24
WORKDIR /app
COPY package.json package-lock.json ./
# Dev dependencies stay: migrations run through tsx.
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build
ENV NODE_ENV=production
# Migrate at start, not in a pre-deploy step: Railway mounts the volume only for the running service.
CMD ["sh", "-c", "npm run db:migrate && exec node dist/server/index.js"]
