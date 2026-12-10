# Self-hosting guide

This guide covers the Docker deployment in this repository. For application usage and country-specific bank support, see the [main README](../README.md).

## Architecture

```text
Browser
  |
  | HTTPS recommended
  v
Traefik or your reverse proxy
  |
  v
broke app container, Next.js on port 3000
  |--------------------> Supabase Auth and PostgREST
  |--------------------> Supabase Postgres session pooler, migrations only
  |--------------------> Bank providers, when configured
  |--------------------> OpenRouter, exchange rates and GitHub, when needed
  |--------------------> Configured OpenAI-compatible providers
```

Supabase stores users, sessions, financial rows, bank access tokens, OpenRouter keys, and helper jobs. The app container is replaceable. It has no mandatory named volume. Its Next image cache and temporary AI directory are tmpfs mounts and disappear on recreation.

Use one app replica. Agent tokens, some AI job state, and sync timers are in process memory. This is a self-hosted personal app, not a horizontally scaled cluster.

## Prerequisites

- Docker Engine with BuildKit and Docker Compose v2. A current release is recommended.
- Outbound HTTPS access to GitHub, Docker Hub, npm, Supabase, and configured providers.
- About 2 GB of free memory for a build and disk space for Node build layers.
- A Supabase project. A dedicated project for broke is recommended.
- A domain and public DNS only for internet-facing HTTPS.

The host does not need Node.js, npm, or Git for a normal build. Node.js 22.18 or newer is needed only to generate the optional self-hosted Supabase keys. The build itself uses the tools in the image and BuildKit's Git support.

## Initial setup

1. Create `.env` from `.env.example` and restrict its permissions.
2. Fill in all four required Supabase values.
3. Add bank-provider values only for feeds you use.
4. Configure Supabase Auth's Site URL and `/auth/callback` redirect URL.
5. Run `docker compose up -d` and inspect `docker compose logs app`.
6. Sign in, then disable new sign-ups in Supabase.
7. For an internet-facing service, configure Traefik or another HTTPS proxy.

The default `SUPABASE_DB_CA_FILE=/app/supabase-ca.crt` trusts Supabase's public Root 2021 CA. It expires on 26 April 2031. Its SHA-256 fingerprint is:

```text
80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA
```

The certificate is public, not a password. Download a replacement from **Supabase, Database Settings, SSL Configuration** when Supabase rotates it. For another Postgres server, mount its CA and change `SUPABASE_DB_CA_FILE`, or put PEM text in `SUPABASE_DB_CA_CERT`.

Keep the pooler hostname in `SUPABASE_DB_URL`. Node verifies that hostname against the certificate. Avoid `sslmode=disable` over untrusted networks. `sslmode=require` encrypts without authenticating the server, so prefer the default or `sslmode=verify-full`.

## Self-hosted Supabase

The default deployment can still use hosted Supabase. `compose.supabase.yaml` instead adds the Supabase services broke needs. It starts with a fresh database and does not copy hosted Supabase users or financial rows. Export and migrate that data separately before switching an existing installation.

- PostgreSQL with persistent named volumes.
- GoTrue Auth with ES256 session signing and a public JWKS endpoint.
- PostgREST with the existing RLS policies and RPC functions.
- Envoy, Supabase's default API gateway, for API-key validation and routing.
- Studio and postgres-meta for administration.
- Mailpit for local sign-in email testing.

Realtime, Storage, Edge Functions, analytics, and a database pooler are not needed by broke and are not included.

### Start the stack

Generate `.env.supabase` once with Node.js 22.18 or newer:

```bash
npm run supabase:init
```

The file contains the PostgreSQL password, dashboard password, private JWT signing key, legacy JWT API keys, and opaque publishable/secret API keys. It is ignored by git and created with mode `0600`. Rerunning the generator preserves it, so normal restarts do not rotate keys or invalidate sessions.

Start broke and Supabase:

```bash
docker compose \
  --env-file .env \
  --env-file .env.supabase \
  -f compose.yaml \
  -f compose.supabase.yaml \
  up -d
```

The second env file takes precedence. The overlay also sets `SUPABASE_SERVER_URL=http://supabase-gateway:8000`, so server-side clients use the private Compose network while browsers use `SUPABASE_PUBLIC_URL`.

Open:

- broke at `http://localhost:3000`.
- Studio at `http://localhost:8000`, using `DASHBOARD_USERNAME` and `DASHBOARD_PASSWORD` from `.env.supabase`.
- Mailpit at `http://localhost:8025` to read the first sign-in email.

After the first sign-in, set `DISABLE_SIGNUP=true` in `.env.supabase` and rerun the same Compose command. This is the self-hosted equivalent of disabling sign-ups in hosted Supabase.

### Public URLs and production email

For a public Traefik route, send a separate Supabase hostname to `supabase-gateway:8000` and update these values together in `.env.supabase`:

```dotenv
SUPABASE_PUBLIC_URL=https://supabase.example.com
API_EXTERNAL_URL=https://supabase.example.com/auth/v1
SITE_URL=https://money.example.com
ADDITIONAL_REDIRECT_URLS=https://money.example.com/auth/callback
```

Keep `SUPABASE_SERVER_URL` managed by the overlay. Studio uses HTTP basic authentication, while the Auth and REST routes use the generated API keys. Do not expose PostgreSQL or Mailpit publicly.

For an existing `containers_frontend` Traefik network, set `DOMAIN0=example.com` in `.env` and start with all three files:

```bash
docker compose \
  --env-file .env \
  --env-file .env.supabase \
  -f compose.yaml \
  -f compose.supabase.yaml \
  -f compose.traefik.yaml \
  up -d
```

This creates `broke.example.com` and `supabase.example.com`, attaches only the app and Supabase gateway to the external network, and removes the gateway's host-port mapping to avoid collisions with an existing service on port 8000. The other Supabase services stay on broke's private network. Adjust the network and CrowdSec labels in `compose.traefik.yaml` if your deployment differs.

Mailpit is only an email catcher. For production, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_ADMIN_EMAIL`, and `SMTP_SENDER_NAME` for a real SMTP provider. You can remove the `supabase-mail` service and its port in a small local Compose override if you no longer need it.

The app connects directly to PostgreSQL over the private network with `sslmode=disable`. This is intentional because that network does not expose PostgreSQL. Do not publish the database port or reuse that setting for a connection over an untrusted network.

### Backups and removal

Back up both the database and `.env.supabase`. The keys are required to decrypt existing configuration and keep existing API credentials working. For a logical database backup:

```bash
docker compose --env-file .env.supabase -f compose.yaml -f compose.supabase.yaml \
  exec -T supabase-db pg_dump -U postgres postgres > broke-supabase.sql
```

The `supabase-db-data` volume holds PostgreSQL data. `supabase-db-config` holds database configuration and encryption material. Back up both for a volume-level recovery, and test restores.

To stop the self-hosted stack without deleting its data, use the full overlay command:

```bash
docker compose --env-file .env --env-file .env.supabase -f compose.yaml -f compose.supabase.yaml down
```

Include `-f compose.traefik.yaml` in the same position if you enabled that overlay.

To return to hosted Supabase, stop that stack first, restore the hosted values in `.env`, and run plain `docker compose up -d`.

**`down -v` permanently deletes the self-hosted PostgreSQL volumes, including Auth users and financial data.** Use it only after a verified backup and when you intentionally want a fresh installation.

## Updates and rollback

When using `compose.supabase.yaml`, replace each plain `docker compose up -d` in this section with the full self-hosted overlay command shown above. This keeps the Supabase services in the same Compose project and applies their pinned-image updates too.

### What plain `docker compose up -d` updates

- **App source:** BuildKit resolves `BROKE_UPSTREAM_REPOSITORY` and `BROKE_UPSTREAM_REF`. The default is the upstream `main` branch.
- **Deployment security overlays:** the Dockerfile copies this repository's reviewed files over that fresh source.
- **Dependencies:** `npm audit fix --package-lock-only` applies compatible fixes. `docker/prepare-upstream.mjs` raises known-vulnerable direct dependencies to minimum patched versions without lowering newer upstream versions.
- **Base OS and Node:** `build.pull: true` checks the mutable `node:24-bookworm-slim` tag.
- **Fresh advisory data:** `no_cache: true` reruns npm audit even when the upstream commit is unchanged. npm and Next retain BuildKit cache mounts.
- **Database:** the entrypoint runs pending migrations before the HTTP server.

`pull_policy: build` is what makes Compose rebuild without an explicit `--build`. BuildKit cache mounts make an unchanged update faster than the first build.

Builds require network access even when the commit has not changed, because Compose checks base images and BuildKit resolves the Git ref. An unreachable registry or repository fails the build. It does not erase the existing container.

### Schedule regular updates

Updates apply only when Compose runs. For an unattended server, run the same command daily from a systemd timer or cron. This cron example uses `flock` to avoid overlapping builds. Adjust the repository and binary paths for your host, and direct logs somewhere with rotation:

```cron
17 4 * * * cd /opt/broke-docker && /usr/bin/flock -n /tmp/broke-compose.lock /usr/bin/docker compose up -d >> /var/log/broke-update.log 2>&1
```

Watch failed builds and container health. A daily command is not a monitoring system. Keep automatic database backups and pin a SHA if your change window requires review before every deployment.

### Check the deployed revision

```bash
docker compose exec app cat /app/.broke-upstream-revision
git ls-remote https://github.com/nextwork-projects/broke.git refs/heads/main
```

The first command is the exact Git commit BuildKit resolved. It is not a signature verification. Review upstream changes and use a full SHA when you need reproducibility.

### Pin a release or recover from a bad upstream commit

Set a full commit in `.env`:

```dotenv
BROKE_UPSTREAM_REF=b532bb8dd844036ee4a75518e7e1f74db170bbaa
```

Then run `docker compose up -d`. The SHA is an example, not a promised stable release. Choose a commit you have reviewed.

To restart the last successfully built local image without contacting source repositories:

```bash
docker compose up -d --no-build
```

Do not use `docker compose down` before a routine update. Compose recreates the app only after its new image builds successfully.

### Dependency audit failures

The default build fails for high or critical advisories in production dependencies. Read the npm output rather than hiding every warning. Choices:

- Wait for a fixed upstream release.
- Raise the affected package in `docker/prepare-upstream.mjs` after checking compatibility.
- Set `BROKE_AUDIT_LEVEL=critical` temporarily to accept a high advisory.
- Use `--no-build` temporarily to keep the previous image running.

A clean audit does not prove there are no unknown vulnerabilities. Development-only advisories do not block the production image, but `npm audit` checks them in this repository.

### Database rollback caution

Migrations run automatically and are mostly additive. Rolling the image back does not roll back SQL. Make a Supabase backup before a major update. Test restores, and do not assume an old app version understands a newer schema.

The migration runner uses a Postgres advisory lock and one transaction per SQL file. A migration failure prevents the entrypoint from starting Next.js. Inspect:

```bash
docker compose logs --tail=200 app
docker compose ps
```

A running old container can remain available if the image build failed. If the entrypoint fails during container recreation, restore the database or fix configuration before repeatedly restarting.

## Configuration reference

Values in `.env` are used by Compose interpolation. They are not automatically copied into the image as a `.env` file. `.dockerignore` keeps local environment files out of build layers.

For a literal `$` in a Compose `.env` value, use `$$`. URL-encode special characters in the Postgres password. A secret file is often simpler for a password containing `$`, `@`, `:`, `/`, or `#`.

### Required app settings

| Variable | Build or runtime | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Both | Supabase project URL, reachable by browser and server. Public, not secret. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Both | Supabase browser key. Public, not the service-role secret. |
| `SUPABASE_SERVICE_ROLE_KEY` | Runtime | Server admin key. Full database privileges. Never expose in browser code. |
| `SUPABASE_DB_URL` | Runtime | Postgres session-pooler URI used for migrations. Contains the database password. |

The two `NEXT_PUBLIC_` values are compiled into the browser bundle. Changing them and running plain `up -d` rebuilds the bundle. Server secrets remain runtime-only.

### Update and startup settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `BROKE_UPSTREAM_REPOSITORY` | `https://github.com/nextwork-projects/broke.git` | Git source fetched by BuildKit. |
| `BROKE_UPSTREAM_REF` | `main` | Branch, tag, or commit SHA. Use a full SHA for reproducibility. |
| `BROKE_NODE_IMAGE` | `node:24-bookworm-slim` | Base image for build and runtime. Pin a digest for reproducibility. |
| `BROKE_AUDIT_LEVEL` | `high` | Minimum npm production advisory severity that fails the build. |
| `BROKE_NO_CACHE` | `true` | Re-run audit/update/build layers every time. npm and Next retain BuildKit cache mounts. |
| `BROKE_MIGRATE_ON_START` | `1` | Run migrations before Next.js. Keep enabled for normal deployments. |
| `BROKE_HOSTED` | `1` | Hosted AI and first-run behavior. Required for the external helper. |

Changing the upstream repository to a fork is allowed. Review that fork as carefully as upstream. BuildKit executes package lifecycle scripts and the Next build, so source code is build-time code execution.

### Network and resource settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `BROKE_BIND_ADDRESS` | `127.0.0.1` | Host interface for app publication. |
| `BROKE_PORT` | `3000` | Host port mapped to container port 3000. |
| `BROKE_MEMORY_LIMIT` | `1g` | Docker memory limit for the app. Increase only if logs show memory pressure. |

The app also has a 256-process limit, a 30-second stop grace period, no capabilities, and a read-only root filesystem. AI responses can continue for up to five minutes, but stopping a container interrupts them.

### TLS settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `SUPABASE_DB_CA_FILE` | `/app/supabase-ca.crt` | CA file inside the container. |
| `SUPABASE_DB_CA_CERT` | Empty | Inline PEM. Takes precedence over the CA file. `\n` sequences are accepted. |
| `SUPABASE_DB_CA_CERT_FILE` | Empty | Optional file secret whose contents become `SUPABASE_DB_CA_CERT`. |

You can also put `sslmode=verify-full` and `sslrootcert=/path/in/container` in `SUPABASE_DB_URL`. Do not put `sslmode=disable` in the example by accident and assume verification is still active.

### Bank settings

No bank feed is required for manual accounts and statement imports.

| Provider | Variables |
| --- | --- |
| Plaid | `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV=sandbox|production`, `PLAID_PRODUCTS`, `PLAID_COUNTRY_CODES` |
| Akahu | `AKAHU_APP_TOKEN`, `AKAHU_USER_TOKEN` |
| Enable Banking | `ENABLE_BANKING_APP_ID`, `ENABLE_BANKING_PRIVATE_KEY` |
| Basiq | `BASIQ_API_KEY` |
| Belvo | `BELVO_SECRET_ID`, `BELVO_SECRET_PASSWORD`, `BELVO_ENV`, `BELVO_TERMS_URL` |
| Initial country | `BROKE_COUNTRY`, a two-letter ISO code |

`ENABLE_BANKING_BASE`, `BASIQ_BASE`, `BASIQ_CONSENT_URL`, `BELVO_BASE`, and `BELVO_WIDGET_URL` are advanced endpoint overrides, mainly for test stand-ins. Leave them empty for vendor defaults. Treat every HTTPS endpoint as trusted with the corresponding credentials.

For OAuth bank consent pages, register the public callback:

```text
https://your-domain/api/bank/connect/<provider>/callback
```

Replace `<provider>` with `enablebanking`, `basiq`, or `belvo`. Plaid Link uses its own dashboard configuration and products.

### AI settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENAI_COMPATIBLE_BASE_URL` | Empty | OpenAI-compatible API root for llmman, LM Studio or a hosted provider. Include `/v1` when the provider uses it. |
| `OPENAI_COMPATIBLE_API_KEY` | Empty | Optional bearer key. Use `OPENAI_COMPATIBLE_API_KEY_FILE` for a file-based secret. |
| `OPENAI_COMPATIBLE_MODEL` | Empty | Model ID. Empty selects the first model reported by `/models`. Set it explicitly if the server has no model-list endpoint. |
| `OPENAI_COMPATIBLE_NAME` | `OpenAI compatible` | Optional display name in the model picker. |
| `LOCAL_LLM_BASE_URL` | Empty, app fallback is localhost | OpenAI-compatible local model endpoint. Set explicitly in hosted mode. |
| `LOCAL_LLM_MODEL` | Empty | Local model ID. Empty selects the first model reported by the server. |
| `OPENROUTER_BASE` | Empty | Advanced OpenRouter-compatible test endpoint. Production normally leaves it empty. |

For llmman or another custom provider:

```dotenv
OPENAI_COMPATIBLE_BASE_URL=http://host.docker.internal:8080/v1
OPENAI_COMPATIBLE_MODEL=your-model-id
OPENAI_COMPATIBLE_NAME=llmman
OPENAI_COMPATIBLE_API_KEY=
```

The standard aliases `OPENAI_BASE_URL`, `OPENAI_MODEL`, and `OPENAI_API_KEY` also work. The canonical `OPENAI_COMPATIBLE_*` values take precedence. Custom providers receive redacted summaries only, even in Full detail mode.

`localhost` means the app container, not the Docker host. For a model on the host, use an address such as `http://host.docker.internal:11434/v1` and configure the model server to accept connections from Docker. The Compose host-gateway mapping works on Linux and Docker Desktop. Do not expose an unauthenticated model server to the public internet.

Only the `LOCAL_LLM_*` provider can receive full financial detail. If you point it at a remote URL, that server receives full detail too. Use HTTPS off-host. Use the custom `OPENAI_COMPATIBLE_*` provider instead when the endpoint must stay summary-only.

### Development and setup settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `ALLOW_SETUP_WRITES` | `0` | Allow `/setup` to write `.env.local` only with a localhost Host and a writable filesystem. Environment-managed Docker normally leaves this off. |
| `DEV_LOGIN_EMAIL` | Empty | Development-only skip-login account. Ignored with `NODE_ENV=production`. |

The production root filesystem is read-only. Setup-page writes are therefore a local development convenience, not the recommended Docker configuration path. Prefer `.env` and secret files.

## File-based secrets

The entrypoint supports these `_FILE` variables:

```text
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY_FILE
SUPABASE_SERVICE_ROLE_KEY_FILE
SUPABASE_DB_URL_FILE
SUPABASE_DB_CA_CERT_FILE
PLAID_CLIENT_ID_FILE
PLAID_SECRET_FILE
AKAHU_APP_TOKEN_FILE
AKAHU_USER_TOKEN_FILE
ENABLE_BANKING_PRIVATE_KEY_FILE
OPENAI_COMPATIBLE_API_KEY_FILE
OPENAI_API_KEY_FILE
BASIQ_API_KEY_FILE
BELVO_SECRET_ID_FILE
BELVO_SECRET_PASSWORD_FILE
```

Each file must be readable by UID 1000 in the container. Contents replace the corresponding plain variable. Command substitution removes trailing newlines but preserves multiline PEM content. Do not add dotenv quotes inside a secret file.

`compose.secrets.yaml` handles the two required server secrets. You can combine overlays:

```bash
docker compose \
  -f compose.yaml \
  -f compose.secrets.yaml \
  up -d
```

For another provider, either add a Compose `secrets:` entry and matching `_FILE` variable in an override, or use a read-only bind mount. Secret files are mounted at runtime and are not Docker build layers. Docker secrets protect values at rest on the host with filesystem permissions; they are not a complete secret-management system.

Remember that public build values still need their normal Compose build args. A runtime `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY_FILE` cannot rewrite an already compiled browser bundle by itself.

## HTTPS and reverse proxies

Use your existing Traefik instance or another reverse proxy. If Traefik runs in Docker, attach it and the app to a shared Docker network and route to `app:3000`. This repository does not include proxy configuration.

Use these requirements:

- Redirect HTTP to HTTPS and enable modern TLS.
- Pass the original `Host`, `X-Forwarded-Host`, and `X-Forwarded-Proto`.
- Restrict accepted Host values to your domain. Some local-only setup checks use the Host header.
- Allow at least 64 MB request bodies if using AI images.
- Set read and idle timeouts above 300 seconds for AI routes.
- Disable response buffering for `/api/assistant`, `/api/plan`, and `/api/checkins`.
- Add sensible request-rate limits, especially for login, `/api/ai/helper/pair`, and AI routes.

Keep port 3000 on loopback unless you intentionally allow direct HTTP access. Supabase's Site URL and the browser origin must be the same HTTPS address.

Session cookies are `Secure` in production. HTTPS is required for normal non-localhost use. Browsers treat localhost as a secure context, but a plain HTTP LAN address can vary by browser.

## External AI helpers

The external helper supports Claude Code and opencode on your own computer. It polls outward, so no inbound firewall port is needed on that computer. Read `public/broke-connect.cjs` before running it. Pair codes last ten minutes. Its bearer token stays in your home directory with owner-only permissions. Claude and opencode run with restricted tools, and temporary opencode sessions are deleted after each answer.

Cloud AI receives summaries, not every raw transaction. Free-form notes and messages are best-effort masked. Avoid putting account numbers or other identifiers in free text if they should never leave your machine.

## Backups and data lifecycle

Back up:

- Supabase Postgres with Supabase's backup or point-in-time recovery features.
- `.env`, `.env.supabase` when present, and the `secrets` directory in an encrypted backup.
- `supabase-db-data` and `supabase-db-config` when using the self-hosted Supabase overlay.
- `src/data/card-referrals.json` if you customized referral links.

Statement PDFs are parsed in the browser. They are not a required container volume. AI agent tokens and Next caches are disposable.

`docker compose down` does not delete Supabase. Remove Supabase users and data separately when retiring the project. Back up and remove your reverse-proxy configuration separately.

## Health, logs, and monitoring

```bash
docker compose ps
curl --fail --silent http://127.0.0.1:3000/api/health
docker compose logs --tail=100 app
```

`GET /api/health` is public, returns only `{ "status": "ok" }`, and bypasses authentication. It is a liveness check, not proof that every bank provider works. The server starts only after the entrypoint migration succeeds, so it also indicates startup migrations completed for this container process.

Logs are bounded to three 10 MB files per service. Avoid running `docker compose config` in public output if your environment values contain secrets, because it resolves and prints them. Never paste `.env` into an issue without redacting it.

Monitor container health, disk space, Supabase backups, and certificate renewal. Also watch upstream security advisories. Automatic updates do not replace monitoring.

## Troubleshooting

### The browser reaches setup but cannot sign in

Check all three public/server Supabase values and the Site URL. If you changed a `NEXT_PUBLIC_` value, let Compose rebuild. Confirm `/auth/callback` is in Supabase's allowed redirect URLs.

### The email link uses HTTP or the wrong domain

Correct the reverse proxy Host and forwarded scheme, then correct Supabase's Site URL and redirect list. Send a new sign-in email. Old emails retain the old callback.

### The container restarts during migrations

Read `docker compose logs app`. Check the session-pooler URI, database password, CA certificate, and outbound port 5432. Do not switch to `sslmode=disable` before checking whether the CA or hostname is wrong.

### TLS says the certificate is not trusted

Verify that `/app/supabase-ca.crt` exists and the CA has not rotated. For another Postgres server, use its CA. Do not set `rejectUnauthorized=false` permanently unless you accept encryption without server authentication.

### Requests fail with “Request didn't come from this page”

The `Origin` host and scheme must match the public Host and forwarded scheme. Same-origin browser fetches normally handle this. CLI scripts using cookie authentication must send a matching `Origin`. Bearer helper/agent routes do not require a browser Origin.

### Local AI is not listed

In hosted mode, set `LOCAL_LLM_BASE_URL` or `OPENAI_COMPATIBLE_BASE_URL` explicitly. Confirm the app can resolve and reach that address. If the provider does not implement `/models`, set its model explicitly with `LOCAL_LLM_MODEL` or `OPENAI_COMPATIBLE_MODEL`.

### A build fails after an upstream change

Check the Dockerfile overlay list. Upstream may have renamed or replaced one of the reviewed files. Pin the previous SHA while updating the overlay. Do not blindly copy the whole old local tree over upstream, because that hides newer upstream files.

### Setup says the server manages keys

This is expected in production. Edit `.env` or secret files and rerun `docker compose up -d`. `ALLOW_SETUP_WRITES=1` alone does not make the read-only root filesystem persistent or allow a non-localhost Host.

## Removal

```bash
docker compose down
# Include compose.secrets.yaml too if you use it:
docker compose -f compose.yaml -f compose.secrets.yaml down
```

Keep `.env` and secret files if you may redeploy. Delete Supabase data and revoke bank/OpenRouter access separately for a complete retirement. Remove the app's route from your reverse proxy separately.
