<img src="assets/icon.svg" width="64" height="64" alt="">

# broke, self-hosted with Docker

See where your money goes, get a plan for it, and ask your own AI about it. Your financial rows stay in your own [Supabase](https://supabase.com) project. This repository adds a security-reviewed Docker deployment for [nextwork-projects/broke](https://github.com/nextwork-projects/broke).

The app uses Next.js 15, Supabase Auth and Postgres, Plaid and other optional bank feeds. AI can use OpenRouter, an AI app on your computer, a local Ollama model, or an OpenAI-compatible provider such as llmman.

## Quick start

### 1. Prepare Supabase

Create a [Supabase project](https://supabase.com/dashboard/new), then collect:

- Project URL and publishable key under **Project Settings, API Keys**.
- A secret key on the same page. This is the `SUPABASE_SERVICE_ROLE_KEY`. Never expose it as `NEXT_PUBLIC_`.
- The **Session pooler** URI under **Connect**. Replace `[YOUR-PASSWORD]` with the database password, URL-encoded if necessary.

Plaid is optional. Manual accounts and statement imports work without it. For test banks, create a [Plaid account](https://dashboard.plaid.com/signup) and use the sandbox secret.

### 2. Configure Docker

Requirements: a current Docker Engine with Docker Compose v2, internet access during builds, and at least 2 GB of free memory for the build.

```bash
cp .env.example .env
chmod 600 .env
```

Edit `.env`. The four Supabase values are required. Do not commit `.env`.

For a local-only installation, keep `BROKE_BIND_ADDRESS=127.0.0.1`. For HTTPS, use your existing reverse proxy and point its public DNS name at your server.

### 3. Start broke

```bash
docker compose up -d
docker compose ps
docker compose logs -f app
```

Open [http://localhost:3000](http://localhost:3000). Startup fetches the upstream commit, checks production dependencies, builds the app, applies database migrations, and then starts the web server. The first build can take several minutes.

In Supabase, open **Authentication, URL Configuration**:

- For local use, set **Site URL** to `http://localhost:3000`.
- For HTTPS, set it to `https://your-domain`.
- Add the corresponding `/auth/callback` URL to **Redirect URLs**.

Sign in with your email. **Then disable “Allow new users to sign up” under Authentication, Sign In / Providers, Email.** Until you do, anyone who can reach the site can create an account.

## Automatic security updates

Plain `docker compose up -d` is intentionally enough to update the application:

1. `pull_policy: build` rebuilds even when `broke:local` already exists.
2. BuildKit resolves `BROKE_UPSTREAM_REF`, normally `main`, against the upstream Git repository.
3. `build.pull: true` refreshes the Node base image.
4. `no_cache: true` rechecks advisories even when the Git commit has not changed. BuildKit cache mounts reduce repeated downloads and compilation.
5. The build applies available npm security fixes and fails on high or critical production advisories.
6. The entrypoint applies pending Supabase migrations before starting Next.js.

BuildKit caches avoid repeating unchanged downloads and compilation. A failed build leaves the old container and its local image available. Financial data is in Supabase, not in the container.

For a reproducible or more controlled deployment, set `BROKE_UPSTREAM_REF` to a reviewed full commit SHA. For offline recovery with the existing image:

```bash
docker compose up -d --no-build
```

The Compose files in this deployment repository are not rewritten by the app container. Run `git pull` in this repository when you want deployment-wrapper updates too. For an unattended server, schedule the same Compose command daily with systemd or cron.

Read [Updates and rollback](docs/self-hosting.md#updates-and-rollback) for audit failures, pinning, and recovery.

## Put it behind HTTPS

Use your existing Traefik instance or another reverse proxy. If the proxy runs in Docker, attach it and the app to a shared network and route to `app:3000`.

The proxy must pass the public `Host`, `X-Forwarded-Host`, and `X-Forwarded-Proto`, allow request bodies of at least 64 MB and five-minute streaming requests, and disable response buffering for AI routes. Restrict the virtual host to your domain and keep the app port private.

Set Supabase's Site URL and `/auth/callback` redirect URL to the public HTTPS address before signing in. See the [reverse-proxy guidance](docs/self-hosting.md#https-and-reverse-proxies).

## Secrets and configuration

The default is Compose environment interpolation from `.env`. For Docker file-based secrets:

```bash
mkdir -p secrets
chmod 700 secrets
# Put one value in each file, with no surrounding quotes.
chmod 600 secrets/supabase_service_role_key secrets/supabase_db_url
```

Set host paths in `.env`:

```dotenv
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_DB_URL=
SUPABASE_SERVICE_ROLE_KEY_FILE=./secrets/supabase_service_role_key
SUPABASE_DB_URL_FILE=./secrets/supabase_db_url
```

Then include the secrets overlay:

```bash
docker compose -f compose.yaml -f compose.secrets.yaml up -d
```

Every sensitive setting also has a `<NAME>_FILE` runtime equivalent. A file value wins over the plain environment value. The two `NEXT_PUBLIC_SUPABASE_*` values are public browser configuration, so supply their normal values for the build even if the publishable key also uses a file at runtime.

See the [full configuration reference](docs/self-hosting.md#configuration-reference).

## Self-hosted Supabase

The optional Supabase overlay runs PostgreSQL, Auth, PostgREST, Studio, postgres-meta, and the default Envoy API gateway. Realtime, Storage, Edge Functions, analytics, and a pooler are not needed by broke. Mailpit captures sign-in emails locally. Your hosted Supabase values in `.env` can stay unchanged because the overlay supplies the app's self-hosted connection settings.

Generate keys and passwords once. This requires Node.js 22.18 or newer and does not print secrets:

```bash
npm run supabase:init
docker compose \
  --env-file .env \
  --env-file .env.supabase \
  -f compose.yaml \
  -f compose.supabase.yaml \
  up -d
```

- broke remains at `http://localhost:3000`.
- Supabase Studio is at `http://localhost:8000`. Its username and generated password are in `.env.supabase`.
- Mailpit is at `http://localhost:8025`. Open the sign-in email there.
- PostgreSQL is private to the Compose network. Its data and configuration use named volumes.

After your first sign-in, set `DISABLE_SIGNUP=true` in `.env.supabase` and rerun the same Compose command. For production email, replace the Mailpit SMTP settings with your real SMTP provider. Do not expose Mailpit publicly.

The default public Supabase URL is `http://localhost:8000`. When using Traefik, route a separate Supabase hostname to `supabase-gateway:8000`, then update `SUPABASE_PUBLIC_URL`, `API_EXTERNAL_URL`, `SITE_URL`, and `ADDITIONAL_REDIRECT_URLS` in `.env.supabase`. Keep the generated keys unchanged.

For an existing `containers_frontend` Traefik network, set `DOMAIN0=example.com` in `.env` and also include `-f compose.traefik.yaml`. This attaches only the app and Supabase gateway to Traefik, creates `broke.example.com` and `supabase.example.com`, and removes the gateway's host port so it cannot conflict with another service on port 8000. Adjust the network and CrowdSec labels in that file if your deployment differs.

Use this full overlay command for updates too, rather than plain `docker compose up -d`. See [Self-hosted Supabase operations](docs/self-hosting.md#self-hosted-supabase) for backups, switching back to hosted Supabase, and removal.

## Optional OpenAI-compatible AI

Use llmman, LM Studio, or a hosted provider you trust by setting its API root and model in `.env`:

```dotenv
OPENAI_COMPATIBLE_BASE_URL=http://host.docker.internal:8080/v1
OPENAI_COMPATIBLE_MODEL=your-model-id
OPENAI_COMPATIBLE_NAME=llmman
# Optional, or use OPENAI_COMPATIBLE_API_KEY_FILE at runtime:
OPENAI_COMPATIBLE_API_KEY=
```

The address is resolved from the app container. For llmman running as another Compose service, use its service name, such as `http://llmman:8080/v1`, and put both services on the same network. For a hosted provider, use its HTTPS API root. An explicit model also works when the provider does not implement `/models`.

Restart with `docker compose up -d`, then select the provider under **Connect your AI** or in the chat model picker. Custom providers receive redacted summaries only. Full detail remains limited to the local-model provider.

## Security review

The review covered authentication and route authorization, Supabase row-level security and grants, secret exposure, AI data flow, command execution, OAuth state, dependency advisories, reverse-proxy behavior, and container privileges. The Docker image runs as a non-root user with a read-only root filesystem, no Linux capabilities, `no-new-privileges`, resource limits, a health check, and bounded logs.

This is a point-in-time review, not a guarantee or an independent penetration test. Read [SECURITY.md](SECURITY.md) for findings, remaining responsibilities, and reporting.

## Operations

```bash
# Status and liveness
docker compose ps
curl --fail http://127.0.0.1:3000/api/health

# Logs, without printing .env
docker compose logs --tail=100 app

# Update and restart
docker compose up -d

# Stop, preserving Supabase
docker compose down
```

Use one app replica. Some short-lived AI and sync state is in process memory. Bank syncs are triggered by an open browser, not a separate scheduler. Back up Supabase using its own backup tools and keep a secure copy of `.env` and secret files.

The [self-hosting guide](docs/self-hosting.md) covers upgrades, backups, custom proxies, every bank provider, AI networking, health checks, troubleshooting, and removal.

## Desktop development without Docker

The upstream installer remains available on macOS and Linux:

```bash
curl -fsSL https://raw.githubusercontent.com/nextwork-projects/broke/main/install.sh | sh
```

Or clone the app, install Node.js 22.18 or newer, and run `npm run app`. The setup page can write local keys on localhost.

Useful checks in this repository:

```bash
npm ci
npm run lint
npx tsc --noEmit
npm run build
npm audit
node src/lib/format.test.ts
node src/lib/llm/config.test.ts
```

## Privacy and banks

Cloud AI and custom OpenAI-compatible providers receive a summary with rounded amounts and tokenized names. Full detail goes only to a local model. AI can be disabled in Settings.

Plaid supports the US and Canada. Optional feeds also support Akahu in New Zealand, Enable Banking in the UK and Europe, Basiq in Australia, and Belvo in Brazil. CSV, OFX, QIF, and PDF statement imports are available elsewhere. Verify each provider's sandbox and production terms before connecting real accounts.

## Licence

MIT. See [LICENSE](LICENSE).
