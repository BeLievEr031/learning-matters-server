# Stage 1: Install all dependencies (including devDependencies for build)
FROM node:26-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# Stage 2: Build the TypeScript application
FROM node:26-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# Stage 3: Install production dependencies only
FROM node:26-slim AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
# husky is a devDependency, so its "prepare" hook cannot run in this stage
RUN npm pkg delete scripts.prepare && npm ci --omit=dev

# Stage 4: Production runtime
FROM node:26-slim AS runtime
WORKDIR /app

# Install tini for signal handling and curl for container health check
RUN apt-get update && apt-get install -y --no-install-recommends \
    tini \
    curl \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV PORT=3000

# Copy production artifacts and dependencies
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/drizzle ./drizzle
COPY --chown=node:node package.json ./
# Assessment prompts are read from disk at runtime (resolved as dist/../prompts)
COPY --from=build --chown=node:node /app/src/modules/assessment/prompts ./prompts

# Uploaded files land here; must be writable by the non-root user
RUN mkdir -p uploads && chown node:node uploads

# Switch to non-root node user
USER node

EXPOSE 3000

# Container healthcheck on /health endpoint
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD curl -f http://localhost:3000/health || exit 1

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/server.js"]