# Security

## Scope and assurance

This deployment was reviewed on 10 December 2026. The upstream snapshot used to begin the review was `b532bb8dd844036ee4a75518e7e1f74db170bbaa`. Normal Compose builds resolve the current upstream commit and record it in `/app/.broke-upstream-revision`.

The review covered:

- Next.js middleware, session refresh, route authentication, and mutation origin checks.
- Supabase Auth, admin-client use, Postgres row-level security, grants, and security-definer functions.
- Plaid and other provider token handling, OAuth state, and callback behavior.
- AI privacy gates, subprocess execution, helper pairing, and temporary-chat behavior.
- Secret handling, Docker build context, runtime filesystem, user privileges, health checks, and proxy configuration.
- Direct and transitive npm advisories.

This was a code and configuration review, not a formal independent penetration test. No real bank account was needed for the unit tests. A live Supabase two-user/RLS test and each vendor's production sandbox should still be run before trusting a new deployment with real data. “Secure to self-host” always depends on keeping these controls configured and updated.

## Security controls

### Identity and data isolation

- Supabase Auth issues email-code/link sessions. Middleware refreshes claims and redirects unsigned users.
- Financial API routes check the current user. Admin mutations constrain rows by user ID or verify ownership first.
- Every migrated table enables row-level security. Browser grants expose only intended columns.
- Plaid access tokens, OpenRouter keys, helper tokens, and helper jobs are server-only, with no general browser policies.
- Production session cookies are explicitly `Secure` and `SameSite=Lax`. The browser Supabase client intentionally uses JavaScript-readable auth cookies.
- Sign-out uses full navigation to clear private Next.js client caches.

**Required owner action:** sign up once, then disable **Allow new users to sign up** in Supabase. Otherwise any visitor can create an account. RLS separates their rows, but they can use server-wide provider credentials and AI resources. Consider restricting network access too for a single-person installation.

### Request and browser hardening

- Cookie-authenticated `POST`, `PUT`, `PATCH`, and `DELETE` routes have a central Origin, Host, scheme, and Fetch Site check.
- Bearer-authenticated agent/helper routes and OAuth callbacks have their own appropriate handling.
- Responses include `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, a restrictive Permissions Policy, Cross-Origin Opener Policy, and HSTS.
- Your reverse proxy should restrict the virtual host, pass the public scheme, limit request bodies, and support long streaming responses.
- The default app port is loopback-only. A public deployment should expose only the HTTPS proxy.

There is not yet a strict Content Security Policy. React escaping and AI-link validation reduce XSS risk, but a nonce/hash-based CSP remains useful hardening.

### Database transport and migrations

- Startup migrations run before the server and use an advisory lock and per-file transactions.
- Postgres TLS verifies the certificate and hostname by default.
- The image pins Supabase's public Root 2021 CA. It is replaceable without rebuilding.
- `sslmode=require` remains available when compatibility requires encryption without verification. The documented default is stronger.
- Migration failure is visible in logs and prevents entrypoint completion.
- The optional self-hosted Supabase stack keeps PostgreSQL on the private Compose network, requires API keys at the gateway, protects Studio with basic authentication, and binds its gateway and Mailpit UI to loopback by default.

Supabase row-level security is not a substitute for protecting the service-role key. That key bypasses RLS and must never appear in a `NEXT_PUBLIC_` variable, client bundle, screenshot, or public log.

### AI privacy and execution

- Cloud models receive rounded, tokenized summaries through the shared AI gate. Local models can receive full detail.
- Custom money-plan goals now use the summarized placeholder list in the final prompt, not raw full-fact goals.
- Free-form notes and messages are best-effort masked. Arbitrary account numbers or names not known to the masking map can still appear.
- CLI execution uses argument arrays, not shell interpolation.
- Hosted Claude and opencode helpers run with restricted/no tools. Their logins stay on the user's computer.
- Helper pair codes expire and bearer tokens are stored as hashes server-side.
- Helper opencode sessions are deleted after answers, matching the local temporary-chat behavior.
- Local model URLs are explicit in hosted Docker mode. A remote “local” endpoint receives full detail and should use HTTPS.

### Container

- Node runs as UID/GID 1000, not root.
- The root filesystem is read-only. Only bounded tmpfs paths are writable.
- All Linux capabilities are dropped and `no-new-privileges` is enabled.
- PID and memory limits reduce resource exhaustion. Logs are bounded.
- No Docker socket is mounted into the app. A compromised app does not automatically control the host daemon.
- `.env` files are excluded from build context. Runtime secret files avoid image-layer secrets.
- The health endpoint reveals only liveness and does not require Supabase credentials.

A container is not a complete sandbox for a malicious upstream build. Package scripts and Next builds execute upstream code with build-container access. Runtime compromise is further constrained by the non-root, read-only configuration.

## Findings resolved in this deployment

| Finding | Resolution |
| --- | --- |
| Upstream Next.js 15.5.4 had critical React Server Components and other advisories | Next.js 15.5.29, React 19.1.10, a patched PostCSS override, and updated transitive dependencies. Build-time npm audit blocks high/critical production findings by default. |
| Custom goal names could bypass money-plan cloud masking | `plan-prompt.ts` uses privacy-gated goals and has a regression test. |
| Production Supabase cookies did not explicitly set `Secure` | Browser, server, and middleware clients set it in production. The timezone cookie sets it on HTTPS. |
| Mutation CSRF checks varied by route | Central middleware now applies the shared origin policy. |
| Database TLS could use `rejectUnauthorized: false` without making that choice obvious | Verified TLS is the default, with a pinned public CA and explicit compatibility modes. |
| Setup writes could remain unsigned for previously unset keys after users existed | Any setup write now requires sign-in once a user exists. |
| Hosted opencode helper retained sessions | The helper captures and deletes its session ID. |
| Sign-out could leave private pages in the client router cache | Full navigation replaces the router-only redirect. |
| Hosted mode hid an explicitly configured local model | Docker hosted mode includes it while preserving helper and OpenRouter options. |
| Host port mapping could break local AI MCP callbacks | The internal `PORT` takes precedence inside the container. |
| Missing health, security headers, and production standalone output | Added a dedicated liveness route, response headers, and a slim standalone image. |

## Remaining risks and owner responsibilities

### Open sign-up is the largest initial exposure

A fresh public site allows account creation until you disable it. The first visitor can become the first user. Complete this step immediately. There is no separate application-level email allowlist, and direct Supabase REST access also depends on Supabase's sign-up setting and RLS.

### Rate and concurrency limits are not exhaustive

Configure body-size limits in your reverse proxy. Direct app access and expensive-route concurrency still need attention. Add proxy rate limits for login, pairing, and AI endpoints. Keep the app port private. The assistant bounds message count and images, but free-form text, helper chunks, and concurrent requests can still consume resources. Run one replica and watch memory.

### Vendor pagination is trusted input

Basiq and Belvo pagination can provide absolute URLs. A compromised vendor response could direct authenticated follow-up requests to another origin. Prefer vendor defaults, review custom base URLs, and keep provider credentials scoped. Further origin allowlisting and page/response caps are worthwhile upstream hardening.

### Host headers are part of local-only checks

Some setup and local-agent checks use Host as a localhost signal. Configure your proxy's virtual-host restriction or Host allowlist. Do not expose a development server with setup writes enabled to arbitrary Host headers.

### Automatic updates trade review for speed

`main` can change without your review. A compromised upstream repository, npm package, base image, or DNS/TLS trust path can affect the next build. Use a full reviewed commit SHA for reproducibility and calmer deployment windows. `npm audit` knows published advisories only and cannot detect every supply-chain issue.

This deployment overlays specific reviewed files onto fresh upstream source. A future upstream rename or behavior change may require updating those overlays. Check the build and the resolved revision instead of assuming every update is drop-in safe.

### Backups and migrations matter

An image rollback does not reverse SQL migrations. Back up Supabase, test restores, and retain `.env` and secret files securely. Back up your reverse-proxy certificates and configuration separately according to its own documentation.

### App-specific limitations

- Bank sync is browser-triggered, not a dedicated scheduler.
- Some in-memory state disappears on restart.
- Provider integrations beyond Plaid rely partly on documented APIs and stand-in tests. Test each vendor sandbox yourself.
- A strict CSP, exhaustive request schemas, more concurrency controls, and a complete live two-user RLS matrix remain valuable follow-up work.
- `rules.account_id` ownership is an integrity hardening opportunity. Current rule application filters transactions by user, and no direct cross-user disclosure was found in the reviewed path.

## Verification performed

The repository checks include:

- `npm run lint`, with no errors and six pre-existing warnings at the initial review.
- `npx tsc --noEmit`.
- `npm run build`, including all App Router routes.
- `npm audit` and `npm audit --omit=dev`, both reporting zero vulnerabilities after updates.
- All pure `src/**/*.test.ts` test files, including new origin, TLS, and plan-prompt regression tests.
- `git diff --check`, shell and JavaScript syntax checks.
- A live PostgreSQL STARTTLS handshake with the pinned Supabase CA, returning `Verify return code: 0 (ok)`.
- Compose rendering, self-hosted key-generation tests, and [GitHub Actions run 48507914210](https://github.com/cdchris12/broke/actions/runs/48507914210): two consecutive plain `docker compose up -d` builds, health and header checks, UID 1000, a read-only root filesystem, and the expected upstream revision. The current workflow also starts self-hosted Supabase and tests Auth, browser/server SSR session cookies, ES256 claims, PostgREST, migrations, and app health with a throwaway user.

Available live tests, requiring throwaway Supabase users and sandbox credentials:

```bash
node --env-file=.env --env-file-if-exists=.env.local scripts/e2e-sandbox.mjs
node src/lib/format.test.ts
node src/lib/llm/config.test.ts
```

The sandbox script creates and deletes a throwaway `@broke.test` user. Never run tests against a real person's rows. Some existing sandbox checks print findings rather than asserting every result, so read the output.

## Reporting a vulnerability

Open an issue in the relevant repository with the resolved upstream SHA, deployment-repository commit, Docker/Compose versions, and minimal reproduction. For a deployment-specific issue, include your reverse-proxy type and whether file secrets are enabled.

Do not publish real access tokens, the service-role key, database password, full bank statements, helper bearer tokens, or sign-in cookies. Redact logs before sharing. Rotate any secret that was accidentally exposed.
