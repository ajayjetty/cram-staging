# Contributing

Thank you for looking. Cram is MIT and stays MIT. Anything you send is taken under the same licence.

## Get it running

```bash
pnpm install
```

```bash
pnpm demo
```

That is the whole setup. See the README for running with your own database and keys.

## Before you open a pull request

```bash
pnpm check
```

```bash
pnpm test
```

```bash
pnpm run licences:check
```

All three must pass. Maintainers also run `pnpm run names:check` with a private word list, which fails the build if a real name slips in. The same checks, plus a secret scan, run on every pull request.

## Rules that are not negotiable

1. **The account wall stays on by default.** A new table that holds an account's rows gets a `businessId` column and a row rule in the same change. `tests/lifecycle/wall-accounts.test.ts` fails if it does not.
2. **Nothing reaches a contact without an approval.** Every email and text goes through `sendToContacts` in `server/sendDoor.ts`. No other file may call the mail or text provider. `tests/lifecycle/no-send-without-yes.test.ts` fails if one does.
3. **No real data.** No real names, addresses, phone numbers, emails or account ids in code, tests, fixtures or comments. Use made-up names, `example.com` addresses and 555-01xx phone numbers.
4. **No keys in the repository.** Settings go in `.env`. A new setting is added to `server/_core/settings.ts`, then `pnpm run env:example` rewrites `.env.example`.
5. **No test may need a live key or the network.** The tests refuse every outside request.
6. **No dependency under GPL, AGPL or LGPL only.**
7. **Be honest in what a user reads.** A failed read is said as failed, never as "none". A thing that was not sent is never said as sent.

## How the code is laid out

- `server/_core/modules.ts` lists the modules and which are on. A module's public address is registered in `PATHS` there.
- One contract per kind of record, in `server/entities/` and `server/verticals/<industry>/entities/`.
- One definition per tool, in `server/capabilities/` and `server/verticals/<industry>/capabilities/`.
- Shared code may not import an industry's folder.

## Writing

Plain words. Short sentences. No em dashes in anything a user sees.

## Reporting a bug

Say what you did, what you expected and what happened. Add the version or commit. Check [KNOWN_ISSUES.md](KNOWN_ISSUES.md) first. For a security problem, see [SECURITY.md](SECURITY.md) instead of opening an issue.

## Maintainer

Ajay, hello@openjetty.ai
