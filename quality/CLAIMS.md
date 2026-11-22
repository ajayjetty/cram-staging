# README claims and their proof

Every claim the README makes about what Cram does, with the test or command that shows it. A claim with no proof says so here, and the README wording was changed to match. Last gone through on 2026-11-21.

"Test" means a file under `tests/`. Run all of them with `pnpm test` and `pnpm run test:design`.

| # | Claim in the README | Proof | State |
|---|---|---|---|
| 1 | One command runs the demo with no keys, no database and no Docker | A fresh clone, `pnpm install --frozen-lockfile`, `pnpm demo`, demo login accepted (2026-11-20, macOS) | Proven by a run |
| 2 | `pnpm demo` makes the tables, switches on the wall and loads two accounts, contacts, buildings, spaces and searches | `tests/lifecycle/demo-data.test.ts` | Proven |
| 3 | The demo data is made up | `tests/lifecycle/demo-data.test.ts` (every email on example.com, every number 555-01xx) | Proven |
| 4 | With no model key a stand-in answers a few requests through the real tools | `tests/lifecycle/stand-in-model.test.ts`, and a browser run on 2026-11-21 | Proven |
| 5 | `docker compose up` works with no keys | The `docker` workflow (Linux) | Proven on Linux only |
| 6 | The wall between accounts is on by default and one account cannot read another | `tests/lifecycle/wall-accounts.test.ts` | Proven |
| 7 | Nothing is sent to a contact without a typed approval; an automatic reply is never one | `tests/lifecycle/no-send-without-yes.test.ts` | Proven for email and text |
| 8 | No other file can hand a message to the mail or text provider | The same test, by reading the code | Proven |
| 9 | A server not marked live sends email only to your own inbox and sends no texts | In `server/sendDoor.ts` | **No test.** README says so |
| 10 | A module that is off has no public address | `tests/lifecycle/local-files.test.ts` (plain web addresses and no-login procedures) | Proven |
| 11 | A module that is off posts nothing outside | `tests/lifecycle/no-send-without-yes.test.ts` (social, Google profile) | Proven for those two |
| 12 | Files are kept on your disk by default; a private file needs a signed address that expires | `tests/lifecycle/local-files.test.ts` | Proven |
| 13 | Every change is logged with before, after, who asked and the sentence, and can be undone | `tests/lifecycle/change-log-and-undo.test.ts` | Proven for a contact, a building, a task |
| 14 | A per-account spend cap | `tests/lifecycle/spend-cap.test.ts` | Proven |
| 15 | The real estate module has 54 record kinds and 42 tools | Counted from the module object on 2026-11-21 (the command is in quality/EVIDENCE.md) | Proven by a count |
| 16 | Messy files become typed rows with unit, source words and page | `tests/lifecycle/b-two-reports.test.ts` and others run with a scripted reader | **Not proven with a real model** |
| 17 | Your own Word form is filled from records with no model call after linking | Engine build checks | **No end-to-end test in this repo, and not run with a real model** |
| 18 | Answers come from stored facts with the source named | Guards in code; `tests/design/none-is-checked.test.ts` covers one guard | **Not proven with a real model** |
| 19 | "Proven with realtors" | Could not be shown from this repo | Removed from the README, the home page and the launch draft |
| 20 | Inbox, phone answering and front of house are off and not proven | They answer 404 while off (claim 10) | Stated as not proven |
| 21 | No dependency is GPL, AGPL or LGPL only | `pnpm run licences:check` | Proven |
| 22 | A read-only connector for outside assistants | Code only | Removed from the README until it has a test |

## README use-case bullets

`scripts/check-docs.mjs` fails the build if a bullet has no row here.

| Bullet | Proof | State |
|---|---|---|
| README: Own your CRM | `tests/lifecycle/stand-in-model.test.ts`, `tests/lifecycle/change-log-and-undo.test.ts` | Proven |
| README: Build an industry product | Claim 15; `scripts/check-module-imports.mjs` | Counted. No second module has been built with it |
| README: Skip the hard parts | `wall-accounts`, `no-send-without-yes`, `same-message-once`, `change-log-and-undo` tests; `pnpm run model:calls` | Proven, except cost tracking on a real model |
| README: Example, not yet proven with a real model (needs a key) | None yet | **Not proven** |
| README: Isolation you can test | `tests/lifecycle/wall-accounts.test.ts`, `forgotten-scope-sees-nothing.test.ts` | Proven |
| README: Nothing leaves without approval | `no-send-without-yes.test.ts`, `a-yes-releases-one-step.test.ts`. The non-live rule is claim 9 | Proven, except claim 9 |
| README: An audit trail | `tests/lifecycle/change-log-and-undo.test.ts` | Proven for a contact, a building, a task |
| README: Your own keys and your own data | `spend-cap.test.ts`, `local-files.test.ts` | Proven |
| README: Example, not yet proven end to end | Claim 17 | **Not proven** |
| README: One install, many client accounts | `tests/lifecycle/wall-accounts.test.ts` | Proven for two accounts |
| README: Switch modules per install | `tests/lifecycle/local-files.test.ts` | Proven |
| README: Hand over safely | `tests/lifecycle/wall-accounts.test.ts`; staff access is in `server/_core/trpc.ts` | Proven for an account's login |
| README: Not there yet: | Stated as not built | Not built |

## What this table says plainly

Everything proven here is proven without a model. The three things a reader most wants to know about an AI CRM (does it read my files correctly, does it fill my forms, does it answer truthfully) are claims 16, 17 and 18, and none of them has a real-model run behind it in this repo. That is the first gap to close, and it needs a model key and a small budget.
