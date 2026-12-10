#!/bin/sh
set -eu

# Docker Compose secrets and bind-mounted files can supply any sensitive value.
# A _FILE value takes precedence over the corresponding environment variable.
secret_names="
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
SUPABASE_SERVICE_ROLE_KEY
SUPABASE_DB_URL
SUPABASE_DB_CA_CERT
PLAID_CLIENT_ID
PLAID_SECRET
AKAHU_APP_TOKEN
AKAHU_USER_TOKEN
ENABLE_BANKING_PRIVATE_KEY
OPENAI_COMPATIBLE_API_KEY
OPENAI_API_KEY
BASIQ_API_KEY
BELVO_SECRET_ID
BELVO_SECRET_PASSWORD
"

for name in $secret_names; do
  eval "file=\${${name}_FILE-}"
  if [ -n "$file" ]; then
    if [ ! -f "$file" ] || [ ! -r "$file" ]; then
      echo "broke: $name_FILE must point to a readable file: $file" >&2
      exit 1
    fi
    export "$name=$(cat "$file")"
  fi
done

# Compose builds the public values into the client bundle. The other values stay runtime-only.
for name in NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY SUPABASE_SERVICE_ROLE_KEY SUPABASE_DB_URL; do
  if [ -z "$(printenv "$name" 2>/dev/null || true)" ]; then
    echo "broke: $name is required. Set it in .env or provide ${name}_FILE where supported." >&2
    exit 1
  fi
done

# Fail before the HTTP server starts when unattended migrations cannot complete.
# Instrumentation still provides the same behavior for non-Docker Next.js starts.
if [ "${BROKE_MIGRATE_ON_START:-1}" = "1" ]; then
  node /app/scripts/migrate.mjs
fi

exec "$@"
