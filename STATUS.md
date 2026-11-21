# Status

Updated after every finished task, so anyone can continue from this repo alone. Last update: 2026-11-21.

## Progress by version

See [VERSIONS.md](VERSIONS.md). One version at a time; no later task is worked until the current gate passes.

| Version | Tasks | Ticked and counted | Gate | State |
|---|---|---|---|---|
| **V1** runs, honest, safe | 1 to 30 | 29 of 30 (26 needs a hosting account) | Quality level 2 | **Current. Gate not passed.** Level 1: 10 of 19 pass. G2 (level 2) moved from fail to part. See `QUALITY-AUDIT.md` |
| V2 trusted core, real inputs | 31 to 80 | 0 of 50 (13 done early, to re-verify) | Level 2 on real inputs | Not started |
| V3 depth and connections | 81 to 158 | 0 of 78 (1 early) | Level 2 for every module | Not started |
| V4 enterprise ready, 1.0 | 159 to 200 | 0 of 42 (4 early) | Level 3 | Not started |

V1 gate items waiting on the owner: a model key and budget for evals; the stand-in model decision; the file-reading limits decision; his name list through the name guard; a hosting account for task 26; a named maintainer; his read; publishing.

## What this is

Cram, the CRM you talk to. A cleaned, MIT copy of a private engine, being made ready for a first public release. This repo is a private staging backup. Nothing is public.

## How to run it

```bash
pnpm install
```

```bash
pnpm demo
```

Open http://localhost:3000. The demo logins print in the terminal and are saved in `data/demo-login.txt`. No keys are needed.

How to check it:

```bash
pnpm test
```

```bash
pnpm check
```

```bash
pnpm run checks
```

Tests take about 5 minutes on a laptop. Run one job at a time.

## Done and proven

| What | How it was proven |
|---|---|
| Cleaned export, no history, names and hosts rewritten | Term sweep and secret scanner return nothing |
| MIT licence, no GPL-only dependency | `pnpm run licences:check` |
| Account wall on by default | `tests/lifecycle/wall-accounts.test.ts`, and a browser check with two demo accounts |
| Nothing sent without a yes | `tests/lifecycle/no-send-without-yes.test.ts` |
| One-command demo with no keys | Fresh clone, `pnpm install --frozen-lockfile`, `pnpm demo`, demo login accepted |
| Stand-in model | `tests/lifecycle/stand-in-model.test.ts`, and a browser check |
| Local file storage and switched-off module addresses | `tests/lifecycle/local-files.test.ts` |
| Password change ends other sessions | `tests/lifecycle/password-ends-sessions.test.ts` |
| Contacts marked, not deleted | `tests/lifecycle/contacts-marked-not-deleted.test.ts` |
| Shipped tests and checks | 2026-11-21: `npx tsc --noEmit` exit 0; `pnpm test` 156 pass, 47 skipped, 0 fail; `pnpm run test:design` 21 pass; `pnpm run checks` 115 of 115; `pnpm audit --prod --audit-level high` 1 high, 0 critical. CI run 44944824352 green on commit c049d48 |
| `docker compose up` with no keys | The `docker` workflow, green on GitHub on 2026-11-21 (Linux): build, setup, health address ready and container healthy, wall on, demo login, wrong password refused, database not published, data kept across a restart |
| Checks workflow | The `checks` workflow, green on GitHub on 2026-11-21: types, tests, design tests, build checks, licence check, secret scan |
| A failed read is said as failed on the ten main reads | `tests/lifecycle/failed-read-is-said.test.ts` |
| Demo data is what the documents say | `tests/lifecycle/demo-data.test.ts` |
| Name guard | `pnpm run names:check`: passes with no terms, fails on a planted term, reports the term by number only |
| Hand test walked at desktop and at 375 px wide | Browser run on 2026-11-21 on demo data: sign in, three lookups, add a contact, unknown question, side menu, sign out, second account sees only its own |
| Screens of switched-off modules | Their addresses go to the app (browser run), and `tests/design/module-screens.test.ts` |
| Research, roadmap, 200 tasks | `docs/STATE-OF-THE-ART.md`, `ROADMAP.md`, `TASKS.md` |

## Not proven

- Nothing has been run with a real model key from this repo.
- The owner has not walked `MANUAL_TEST.md` yet.
- The owner's real-name sweep with his own word list has not been run.

## Quality level

Audited against the quality standard on 2026-11-21: **level 1 is not held yet** (10 of 19 level 1 checks pass with evidence; A4 and B5 fail; J2 and K1 are not proven). See `QUALITY-AUDIT.md`, `quality/EVIDENCE.md` (command and output for each check) and `quality/CLAIMS.md` (each README claim and its proof).

## In progress

The "worst first" list in `QUALITY-AUDIT.md`, in order: the rest of G2 (move each declared entry point into its account's scope), the module gate for public procedures, B5 (30 silent failures), J2 and K1, then A2. A4 waits on the owner.

## Next

After those: an eval set with recorded real-model runs (needs a model key), then back to `TASKS.md` at the first unticked task.

Ticked in `TASKS.md`: 1 to 25, 27 to 34, 37, 38, 42, 46 to 48, 58, 59, 61, 107, 161, 165, 185, 191. Part done, each with a note in `TASKS.md`: 35, 36, 39, 43, 49, 89, 104.

## Skipped for now, and why

| Task | Why it waits |
|---|---|
| 26, deploy button | Needs a hosting provider account to prove |
| 44, screenshots at phone width in `docs/screens/` | The phone-width walk was done in a browser (task 16); saving image files needs a person or a screenshot tool that writes files |
| 45, long chats keep the record in focus | Needs a real model key |
| Part 7 of `MANUAL_TEST.md` | Needs a real model key |
| The real-name sweep | Only the owner holds the word list: `NAME_GUARD_FILE=<list> pnpm run names:check` |
| The owner's hand test and the final `v0.1.0` tag | The owner's yes |
| 43, a true erase for uploaded files | The owner's decision: erasing a file would remove the source of typed values read from it |

## Rules for whoever continues

- Private only. Never create or push a public repo. Publishing is the owner's yes.
- Never touch the live app or its database. Made-up data only.
- No real names anywhere. No em dashes in anything a user reads.
- One job at a time on the laptop, at low priority.
- After each task: tick it in `TASKS.md`, update this file, commit, push.
