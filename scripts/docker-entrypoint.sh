#!/bin/sh
# Start of the Cram container: a sign-in secret of its own if none was given, the tables and demo data on first
# start, then the server. Safe to run again: setup leaves a database that is already built as it is.
set -e

DATA="${CRAM_DATA_DIR:-/data}"
mkdir -p "$DATA/files"

if [ -z "$JWT_SECRET" ]; then
  if [ ! -f "$DATA/secret.txt" ]; then
    node -e "process.stdout.write(require('node:crypto').randomBytes(48).toString('base64url'))" > "$DATA/secret.txt"
    chmod 600 "$DATA/secret.txt"
  fi
  JWT_SECRET="$(cat "$DATA/secret.txt")"
  export JWT_SECRET
fi

if [ "$CRAM_DEMO_DATA" = "off" ]; then
  SCHEDULER_DISABLED=1 pnpm exec tsx scripts/setup.ts --no-demo
else
  SCHEDULER_DISABLED=1 pnpm exec tsx scripts/setup.ts
fi

exec node dist/index.js
