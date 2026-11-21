#!/bin/zsh
# THE LIFECYCLE REGRESSION TESTS (tests/lifecycle, the owner's order 10-20): a throwaway local Postgres (PGlite) built from
# drizzle/schema.ts plus the tenant wall, the app's own code paths, no model, no network, no .env.
#   scripts/lifecycle-tests.sh                 every scenario
#   scripts/lifecycle-tests.sh d-deal          one file (a name filter vitest takes)
# Waits while the machine's 1-minute load is 4.5 or more (the lanes' load rule), runs at nice 15.
cd "$(dirname "$0")/.." || exit 1
[ -e .env ] && { echo "a .env is in this folder; the tests never run beside real keys. Move it first."; exit 1; }
export PATH="$HOME/.local/node/bin:$PATH"
while :; do
  load=$(uptime | sed -E 's/.*load averages?: ([0-9.]+).*/\1/')
  awk -v l="$load" 'BEGIN { exit !(l >= 4.5) }' || break
  echo "load $load: waiting 60 s"; sleep 60
done
exec env -i PATH="$PATH" HOME="$HOME" TZ="America/Los_Angeles" NODE_OPTIONS="--max-old-space-size=6144" \
  nice -n 15 npx vitest run --config tests/lifecycle/vitest.config.ts "$@"
