# Cram

**The CRM you talk to.** Open source, MIT, yours to run.

You upload messy files. Cram reads them and pulls out people, companies, places and values. Every value lands in a typed field with its unit, its basis and the words it came from. Records are linked to each other. You ask in plain language and get answers from stored facts, and you ask for actions that wait for your yes before anything leaves.

It is a general tool with industry modules on top. Real estate is the first module and the worked example: Cram was proven with realtors.

Status: first public release, version 0.1.0. It works on the main flows and has real open problems. They are listed in [KNOWN_ISSUES.md](KNOWN_ISSUES.md). Read that file before you rely on it.

## Try the demo

You need Node 22 and pnpm 10. Nothing else: no keys, no database, no Docker.

```bash
pnpm install
```

```bash
pnpm demo
```

Open http://localhost:3000 and sign in with the demo login printed in the terminal (it is also saved in `data/demo-login.txt`).

What `pnpm demo` does:

- starts a Postgres that runs inside Node, with its data kept in `data/pg`;
- makes the tables and switches on the wall between accounts;
- loads made-up demo data: two accounts, contacts, buildings, spaces for lease and client searches;
- starts Cram with the built-in stand-in model and with files kept on your disk.

Nothing leaves your machine. Stop it with Ctrl-C. Delete the `data` folder to start again from nothing.

### What the demo can and cannot do

With no model key, a small built-in stand-in answers the chat. It is plain code, not a model. It understands a few requests ("show my contacts", "show my buildings", "show my searches", "add a contact Priya Nair, priya@example.com") and runs them through the real tools, the real records and the real account wall. It cannot read a file with judgment, draft a letter or decide anything. Put your own model key in `.env` for that.

### With Docker

```bash
docker compose up
```

This builds the app image and starts it with a Postgres that has the vector extension. The demo logins are printed in the app's log on first start.

**Plainly: the Docker path has not been run.** The compose file and the Dockerfile were written on a machine with no Docker. What has been run and proven, on 2026-11-20, is the path above: a fresh clone into an empty folder, `pnpm install --frozen-lockfile`, then `pnpm demo`, which built the database, loaded the demo data, started the server and accepted the demo login. The production build that the image runs (`vite build`, the server bundle, then `node dist/index.js`) was also run that way, without Docker. If you run `docker compose up` and it fails, please open an issue with the log.

## Set it up with your own keys

There is one place for your keys: the `.env` file.

```bash
cp .env.example .env
```

The first block of `.env.example` is all most installs need:

| Setting | What it is |
|---|---|
| `DATABASE_URL` | Your Postgres, with the `vector` and `pg_trgm` extensions |
| `JWT_SECRET` | Any long random string. It signs sign-ins |
| `APP_URL` | Where people reach the app |
| `ANTHROPIC_API_KEY` | Your own model key. Empty means the stand-in answers |
| `FILE_STORAGE` | `local` (your disk) or `supabase` (hosted storage) |
| `CRAM_MODULES` | Which modules are on |

Then build the database and start:

```bash
pnpm run setup
```

```bash
pnpm dev
```

`pnpm run setup` makes the tables on an empty database and loads the demo data once. Use `pnpm run setup -- --no-demo` for an empty install. Run it only against a new database of your own.

Every model call goes to one model vendor, with your key. Other services (email, text messages, maps, payments, search) are optional, each with its own key, and each feature says plainly when its key is missing.

## The promises in the code

Three things are built in and tested, not left to configuration.

1. **The wall between accounts is on by default.** Every signed-in request runs inside its own account's scope, and the database itself refuses another account's rows. Only the exact setting `TENANT_RLS=off` turns it off. `tests/lifecycle/wall-accounts.test.ts` proves one account cannot read, change, remove or plant another account's rows.
2. **Nothing is sent without a yes.** Every email or text to a contact goes through one door that needs a typed approval. An automatic reply is never a yes. `tests/lifecycle/no-send-without-yes.test.ts` proves it, and proves no other file can hand a message to the mail or text provider.
3. **A server that is not marked live sends only to your own inbox.** Until you set `JOB_PLACE=production`, every email goes to `SUPPORT_EMAIL` with the real recipient named in the subject, and no text is sent at all.

## Modules

Cram is one product with modules inside. The core is always on: typed records, links between records, search, the chat, actions with approval, memory, tasks and accounts.

| Module | What it does | First release |
|---|---|---|
| File reading | Messy PDFs and spreadsheets into typed rows, each value with its unit, source words and page | On |
| Form filling | You upload your own Word form once, link its blanks to fields once, and it is filled from records after that | On |
| Real estate | The worked example of an industry module: deals, client searches, listings, letters, tenants, repairs | On |
| Inbox | Website chat, email and text conversations in one list, with drafts that wait for your yes | Off, not yet proven |
| Phone answering | Takes a message from an inbound call and writes a summary | Off, not yet proven |
| Front of house | Website pages, campaigns, reviews, social posts | Off, not yet proven |

Switch modules with one setting, for example `CRAM_MODULES=file-reading,form-filling,real-estate,inbox`. A module that is off has no public address and posts nothing to any outside service.

## For startups

- A working AI-first CRM you own and can change, with no licence fee and no lock-in.
- A base for an industry product: copy the real estate module's shape (`server/verticals/`) and add your own record kinds and tools.
- The parts you would otherwise spend months on are here: typed storage with units and sources, an approval gate, a send-once ledger, undo, an account wall, cost tracking per model call.

## For enterprises

- A working pattern for typed records, links, approvals and audit trails behind a chat, on your own servers and your own database.
- Account isolation enforced by the database (row rules per account), not by application code alone.
- Every change is logged with before, after, who asked and the sentence that asked for it.
- One model vendor, your own key, and a per-account spend cap.
- A read-only connector (MCP) so an outside AI assistant can read an account's records.

## Tests

```bash
pnpm test
```

The tests run real flows against a throwaway local database with the account wall on. They call no model and reach no network, so they need no key. A list of what is covered and what is not is in KNOWN_ISSUES.md.

```bash
pnpm check
```

```bash
pnpm run checks
```

```bash
pnpm run licences:check
```

To test by hand, follow [MANUAL_TEST.md](MANUAL_TEST.md) from start to finish.

## Where things are

| Folder | What is in it |
|---|---|
| `server/` | The server: the chat loop, records, tools, approvals, accounts |
| `server/entities/`, `server/records/` | Typed records: one contract per kind, the store, queries, the one change tool |
| `server/verticals/realestate/` | The real estate module, including file reading and form filling today |
| `server/_core/` | Settings, the model client, the stand-in model, module switches, sign-in |
| `client/` | The web app |
| `drizzle/` | The database schema and migrations |
| `scripts/` | Setup, the demo command, and build checks |
| `tests/` | The automated tests |
| `docs/` | Architecture notes and feature notes |

## Licence and trust

MIT, for good. See [LICENSE](LICENSE). Third-party licences are in [LICENSES.md](LICENSES.md); no dependency is GPL, AGPL or LGPL only.

Security reports: [SECURITY.md](SECURITY.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md).

Cram is part of OpenJetty, an open platform for finished open-source AI apps.
