## What this changes and why

## How it was checked

Paste the result of what you ran. For a change a person sees, say how you tried it.

- [ ] `pnpm check`
- [ ] `pnpm test`
- [ ] `pnpm run test:design`
- [ ] `pnpm run checks`

## The rules

- [ ] A new table with an account's rows has a `businessId` column and a row rule
- [ ] Anything sent to a person goes through `sendToContacts` with an approval
- [ ] A question or read writes nothing
- [ ] A failed read is said as failed, never as "none"
- [ ] A migration only adds or backfills
- [ ] No real names, addresses, numbers, emails, keys or files
- [ ] New settings are in `server/_core/settings.ts`, and `.env.example` is regenerated
- [ ] README, `quality/CLAIMS.md`, `KNOWN_ISSUES.md` and `CHANGELOG.md` are updated if what is true changed
