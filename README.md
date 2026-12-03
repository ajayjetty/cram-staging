# Cram

**The CRM you talk to.** Open source, MIT licensed, and yours to run.

Upload messy files, ask in plain language, and approve anything before it leaves. Cram keeps every value in a typed field with its unit, its basis and the words it came from.

![The Cram demo: a chat asking "Show my contacts", the answer "9 contacts" with a card, and the account's records beside it](docs/images/cram-demo.png)

*The demo running from a clean clone with no keys. All data is made up.*

> **Status: release candidate 0.1.0, not yet published.** Records, the account wall, approvals and setup are held by automated tests. The chat has a small real-model eval. File reading and form filling have **not** been run on a real model from this repo. Read [Limits](#limits) before you rely on it.

**Contents:** [Who it is for](#who-it-is-for) · [Quickstart](#quickstart) · [Configuration](#configuration) · [How it works](#how-it-works) · [Modules](#modules) · [Use cases](#use-cases) · [What has been proven](#what-has-been-proven) · [Limits](#limits) · [Development](#development) · [Project](#project)

## Who it is for

- **Builders and startups** who want an AI-first CRM they own, or a base for an industry product.
- **Engineering and security teams** who want to run it on their own servers and read how it isolates accounts and holds outgoing messages.
- **Agencies and IT providers** who want one install with a separate account for each client.

It is not yet for a team that needs a finished, supported product today.

## Quickstart

You need **Node 22** and **pnpm 10**. No keys, no database to install, and no Docker.

```bash
git clone <this repository's URL> cram
```

```bash
cd cram
```

```bash
pnpm install
```

```bash
pnpm demo
```

Open <http://localhost:3000> and sign in with the demo login printed in the terminal. It is also saved in `data/demo-login.txt`. Press **Show my contacts** above the message box: you should see a card with 9 contacts.

To use another port, run `PORT=3100 DEMO_DB_PORT=54330 pnpm demo`. Stop with Ctrl-C. Delete the `data` folder to start again.

`pnpm demo` starts a Postgres that runs inside Node, builds the tables, switches on the wall between accounts, loads two made-up accounts, and starts Cram with files on your disk.

**With no model key**, a built-in stand-in runs the chat. It is plain code and reads no words: four demo buttons run the real tools on the real records. Typing a question needs your own key.

**PDF links** need a browser that `pnpm install` does not fetch. Run `pnpm run browser:install` once. Until then the demo log warns at start that the browser is not found, and documents cannot be made as PDFs.

*Checked again on 2026-11-24 from a fresh clone (the page answered 200, and the log showed the browser warning above). First checked on 2026-11-23: a fresh `git clone` on macOS with Node 22.20 and pnpm 10.4, through sign-in and the button above. Packages came from the local pnpm cache.*

### With Docker

```bash
docker compose up
```

The demo logins are printed in the app's log on first start. The `docker` workflow proves this path on Linux: it builds the image, starts with no keys, signs in, refuses a wrong password, and keeps data across a restart. It has not been run on macOS or Windows.

## Configuration

All settings live in one file.

```bash
cp .env.example .env
```

| Setting | What it is |
|---|---|
| `DATABASE_URL` | Your Postgres, with the `vector` and `pg_trgm` extensions |
| `JWT_SECRET` | A long random string that signs sign-ins |
| `APP_URL` | Where people reach the app |
| `ANTHROPIC_API_KEY` | Your own model key. Empty means the stand-in runs |
| `FILE_STORAGE` | `local` (your disk) or `supabase` (hosted storage) |
| `CRAM_MODULES` | Which modules are on |
| `JOB_PLACE` | Set to `production` to allow real sends. Until then, email goes to `SUPPORT_EMAIL` and no text is sent |

Build an empty database, then start:

```bash
pnpm run setup -- --no-demo
```

```bash
pnpm dev
```

Run setup only against a new database of your own. Every other setting is described in [`.env.example`](.env.example). Before real use, follow "What you must do yourself" in [SECURITY.md](SECURITY.md). To move to a newer version, see [UPGRADING.md](UPGRADING.md).

## How it works

```
browser ── web routes ── account scope ── tools ── typed stores ── Postgres (row rules per account)
                              │
                          chat loop ── model client
                              │
                          send door ── mail and text providers (only on a person's yes)
```

Cram is one Node process (Express and tRPC) with a React client and one Postgres database.

- **The model decides meaning; code acts on its typed result.** The one exception is the exact carrier opt-out words such as STOP, which work with no model.
- **Accounts are walled off in the database.** A query inside an account's scope cannot reach another account's rows. A query that names no account reads nothing.
- **A message that asks for no change cannot make one.** Only reading tools run, and the database refuses their writes.
- **Anything that leaves waits for a yes.** Every email and text goes through one door that needs a typed approval. An automatic reply is never one.
- **Every change is logged** with before, after, who asked and their words, and can be undone.

Read [ARCHITECTURE.md](ARCHITECTURE.md) for where each part lives, and [docs/](docs/README.md) for the rest.

## Modules

The core is always on: typed records, links, search, chat, approvals, memory, tasks and accounts.

| Module | What it does | Default |
|---|---|---|
| File reading | Messy PDFs and spreadsheets into typed rows with unit, source words and page | On, not proven on a real model |
| Form filling | Link your own Word form's blanks once, then fill it from records | On, not proven end to end |
| Real estate | The worked industry example: deals, client searches, listings, letters, tenants | On |
| Inbox | Website chat, email and text in one list, with drafts that wait for your yes | Off, not proven |
| Phone answering | Takes a message from an inbound call and writes a summary | Off, not proven |
| Front of house | Website pages, campaigns, reviews, social posts | Off, not proven, no screens |

Choose with one setting, for example `CRAM_MODULES=file-reading,form-filling,real-estate,inbox`. A module that is off has no public address and posts nothing outside. To write your own, see [docs/build-your-own-module.md](docs/build-your-own-module.md).

## Use cases

### For startups

- **Own your CRM.** No licence fee and no lock-in. In the demo, press **Show my contacts**, then **Add a sample contact**. That is a typed record in your own Postgres, with a change log line saying who asked.
- **Build an industry product.** The real estate module is the worked example: 54 record kinds and 43 tools in one folder (`server/verticals/realestate/`), added through one module object. See [docs/examples/real-estate.md](docs/examples/real-estate.md).
- **Skip the hard parts.** Typed storage with units and sources, an approval gate, a send-once ledger, undo, an account wall, and size and cost recorded for each model call.
- **Example (needs a model key):** ask `Which spaces fit Wrenfield Coffee?` The demo client needs 2,500 to 3,500 square feet of retail in San Carlos. This question is a case in the real-model eval.

### For enterprises

- **Isolation you can test.** Sign in as `demo@example.com`, then as `second@example.com`. The second account sees none of the first account's contacts. The database enforces that, and `pnpm test` runs the proof.
- **Nothing leaves without approval.** Every email and text to a contact needs a typed approval, and a server not marked live sends only to your own inbox.
- **An audit trail.** Every change is logged with before, after, who asked and the sentence that asked for it, and can be undone.
- **Your own keys and your own data.** One model vendor today, with your key and a spend cap per account. Files stay on your disk by default.
- **Example, not yet proven end to end:** fill your own Word form from records with no model in the loop. See [docs/examples/form-filling.md](docs/examples/form-filling.md).

### For agencies and IT providers

- **One install, many client accounts.** Each client is an account behind the wall. The demo's two accounts show the pattern.
- **Switch modules per install.** `CRAM_MODULES` decides what runs.
- **Hand over safely.** A client's staff sign in to their own account only. Your staff logins work across accounts, so keep them few.
- **Not there yet:** a switcher for one login across many client accounts, and per-client branding. Both are on the [roadmap](ROADMAP.md).

More worked examples: [file reading](docs/examples/file-reading.md), [form filling](docs/examples/form-filling.md), [inbox](docs/examples/inbox.md).

## What has been proven

Every README claim is mapped to its test or command in [quality/CLAIMS.md](quality/CLAIMS.md), and the build fails on a use-case line with no entry.

| Area | Evidence |
|---|---|
| Account wall, approvals, undo, send-once, upgrades | Automated tests and CI on every push |
| Accessibility | axe-core on 14 main screens at desktop and phone width: 0 serious or critical issues |
| Chat on a real model | 12 made-up cases on Claude Haiku 4.5. The latest run passed 12 of 12; earlier full runs scored 8 to 11 while bugs were being fixed. Results vary. History: [evals/history.jsonl](evals/history.jsonl) |
| Speed and cost | [PERFORMANCE.md](PERFORMANCE.md): a median chat turn took about 10 seconds and $0.014 on Haiku 4.5, over 12 turns |

## Limits

- **File reading and form filling** have no real-model run from this repo.
- **The real-model eval is small:** 12 chat cases on one small model. One clean run does not show the chat is reliable.
- **Inbox, phone answering and front of house** are off and unproven.
- **Removing an uploaded file does not erase its bytes.** Uploads are not virus scanned unless you set `FILE_SCAN_CMD`.
- **The rule that a server not marked live sends only to your inbox** is in the code and has no test of its own.
- **Quality level:** the project's own bar for a public release is not yet met.

The full list is in [KNOWN_ISSUES.md](KNOWN_ISSUES.md). The check-by-check audit is in [QUALITY-AUDIT.md](QUALITY-AUDIT.md).

## Development

```bash
pnpm check
```

```bash
pnpm test
```

```bash
pnpm run test:design
```

```bash
pnpm run checks
```

Tests use a throwaway local database with the account wall on, and need no key or network. To test by hand, follow [MANUAL_TEST.md](MANUAL_TEST.md). Before opening a pull request, read [CONTRIBUTING.md](CONTRIBUTING.md).

| Folder | What is in it |
|---|---|
| `server/` | The chat loop, records, tools, approvals and accounts |
| `server/verticals/realestate/` | The real estate module, with most of file reading and form filling |
| `server/modules/` | Modules that stand alone |
| `client/` | The web app |
| `drizzle/` | Database schema and migrations |
| `evals/` | Real-model cases, grader and history |
| `scripts/` | Setup, the demo and build checks |
| `tests/` | Automated tests |

## Project

- [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md)
- **Security:** please report privately, as described in [SECURITY.md](SECURITY.md).
- **Maintainer:** Ajay, hello@openjetty.ai
- **Licence:** [MIT](LICENSE). Third-party licences are in [LICENSES.md](LICENSES.md); no dependency is GPL, AGPL or LGPL only.

Cram is part of OpenJetty, an open platform for finished open-source AI apps.
