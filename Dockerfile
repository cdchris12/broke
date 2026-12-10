# syntax=docker/dockerfile:1.7

ARG BROKE_NODE_IMAGE=node:24-bookworm-slim
# Resolve the Git ref on every Compose build. A moving branch therefore updates on
# plain `docker compose up -d` with pull_policy: build, while a commit SHA stays reproducible.
FROM ${BROKE_NODE_IMAGE} AS source
ARG BROKE_UPSTREAM_REPOSITORY=https://github.com/nextwork-projects/broke.git
ARG BROKE_UPSTREAM_REF=main
ADD --keep-git-dir=true ${BROKE_UPSTREAM_REPOSITORY}#${BROKE_UPSTREAM_REF} /app
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/* \
    && git rev-parse HEAD > /app/.broke-upstream-revision
COPY docker/prepare-upstream.mjs /tmp/prepare-upstream.mjs
RUN --mount=type=cache,target=/root/.npm node /tmp/prepare-upstream.mjs \
    && npm install --package-lock-only --ignore-scripts \
    && npm audit fix --package-lock-only --ignore-scripts

FROM ${BROKE_NODE_IMAGE} AS dependencies
WORKDIR /app
COPY --from=source /app/package.json /app/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM source AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=dependencies /app/node_modules ./node_modules

# Deployment-repository changes overlay the freshly fetched upstream source.
# Add changed application files here explicitly rather than replacing upstream with a stale full copy.
COPY next.config.ts ./next.config.ts
COPY src/middleware.ts ./src/middleware.ts
COPY src/app/api/health ./src/app/api/health
COPY src/lib/llm/providers.ts ./src/lib/llm/providers.ts
COPY src/lib/llm/agent-auth.ts ./src/lib/llm/agent-auth.ts
COPY src/lib/llm/config.ts ./src/lib/llm/config.ts
COPY src/lib/llm/models.ts ./src/lib/llm/models.ts
COPY src/lib/llm/openai-compat.ts ./src/lib/llm/openai-compat.ts
COPY src/lib/llm/gate.ts ./src/lib/llm/gate.ts
COPY src/lib/privacy.ts ./src/lib/privacy.ts
COPY src/lib/envfile.ts ./src/lib/envfile.ts
COPY src/lib/request-security.ts ./src/lib/request-security.ts
COPY src/lib/plan-prompt.ts ./src/lib/plan-prompt.ts
COPY src/lib/migrate.ts ./src/lib/migrate.ts
COPY src/lib/setup.ts ./src/lib/setup.ts
COPY src/app/api/assistant/route.ts ./src/app/api/assistant/route.ts
COPY src/app/api/models/route.ts ./src/app/api/models/route.ts
COPY src/app/api/plan/route.ts ./src/app/api/plan/route.ts
COPY src/app/api/setup/env/route.ts ./src/app/api/setup/env/route.ts
COPY src/app/api/setup/first-run/route.ts ./src/app/api/setup/first-run/route.ts
COPY src/utils/supabase/client.ts ./src/utils/supabase/client.ts
COPY src/utils/supabase/config.ts ./src/utils/supabase/config.ts
COPY src/utils/supabase/admin.ts ./src/utils/supabase/admin.ts
COPY src/utils/supabase/server.ts ./src/utils/supabase/server.ts
COPY src/utils/supabase/middleware.ts ./src/utils/supabase/middleware.ts
COPY src/components/Nav.tsx ./src/components/Nav.tsx
COPY src/components/Assistant.tsx ./src/components/Assistant.tsx
COPY src/components/ConnectAI.tsx ./src/components/ConnectAI.tsx
COPY src/app/(app)/settings/Settings.tsx ./src/app/(app)/settings/Settings.tsx
COPY src/components/SignOut.tsx ./src/components/SignOut.tsx
COPY public/broke-connect.cjs ./public/broke-connect.cjs

# NEXT_PUBLIC_* values are compiled into the browser bundle. They are identifiers,
# not server secrets. Compose supplies them from the same .env file used at runtime.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG BROKE_AUDIT_LEVEL=high
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
RUN --mount=type=cache,target=/root/.npm --mount=type=cache,target=/app/.next/cache \
    npm audit --omit=dev --audit-level=$BROKE_AUDIT_LEVEL && npm run build && npm prune --omit=dev

FROM ${BROKE_NODE_IMAGE} AS runner
LABEL org.opencontainers.image.title="broke" \
      org.opencontainers.image.description="Private personal finance on your own Supabase project" \
      org.opencontainers.image.source="https://github.com/nextwork-projects/broke" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    BROKE_HOSTED=1 \
    SUPABASE_DB_CA_FILE=/app/supabase-ca.crt

COPY --from=builder --chown=node:node /app/.next/standalone ./
# Raw migration/helper scripts resolve packages independently of Next's traced server chunks.
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/.broke-upstream-revision ./.broke-upstream-revision
# These files are read from process.cwd(), not necessarily traced into the standalone output.
COPY --from=builder --chown=node:node /app/supabase/migrations ./supabase/migrations
COPY --from=builder --chown=node:node /app/scripts/migrate.mjs ./scripts/migrate.mjs
COPY --from=builder --chown=node:node /app/scripts/broke-mcp.mjs ./scripts/broke-mcp.mjs
COPY --from=builder --chown=node:node /app/src/lib/migrate.ts ./src/lib/migrate.ts
COPY --from=builder --chown=node:node /app/src/lib/supabase-mcp.ts ./src/lib/supabase-mcp.ts
COPY --from=builder --chown=node:node /app/src/data ./src/data
COPY --chown=node:node docker/supabase-ca.crt ./supabase-ca.crt
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/broke-entrypoint

USER 1000:1000
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/broke-entrypoint"]
CMD ["node", "server.js"]
