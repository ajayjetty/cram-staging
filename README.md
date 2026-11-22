# Cram

**The CRM you talk to.** Open source, MIT, yours to run.

You upload messy files. Cram reads them and pulls out people, companies, places and values. Every value lands in a typed field with its unit, its basis and the words it came from. Records are linked to each other. You ask in plain language and get answers from stored facts, and you ask for actions that wait for your yes before anything leaves.

It is a general tool with industry modules on top. Real estate is the first module and the worked example: Cram was proven with realtors.

Status: release candidate 0.1.0, not yet published. What is proven is proven without a real model: records, the account wall, approvals, setup and the demo. Nothing in this repo has been run with a real model key yet. Open problems are listed in [KNOWN_ISSUES.md](KNOWN_ISSUES.md), and [QUALITY-AUDIT.md](QUALITY-AUDIT.md) says which quality checks pass and which do not. Read both before you rely on it.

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

With no model key, a small built-in stand-in answers the chat. It is plain code, not a model. It reads no words. The chat shows four demo buttons (show my contacts, show my buildings, show my searches, add a sample contact), and each runs through the real tools, the real records and the real account wall. It cannot read a file with judgment, draft a letter or decide anything. Put your own model key in `.env` for that.

### With Docker

```bash
docker compose up
```

This builds the app image and starts it with a Postgres that has the vector extension. The demo logins are printed in the app's log on first start.

This path is proven on a clean Linux machine by the `docker` workflow in this repo (`.github/workflows/docker.yml`): it builds the image, starts both containers with no keys, checks that the tables were made and the wall is on, signs in with the demo login, refuses a wrong password, confirms the database port is not published, and restarts to confirm the data is kept. It has not been run on macOS or Windows. The path without Docker, above, was run on macOS from a fresh clone.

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

Three things are built in, not left to configuration. The first two are held by tests. The third is in the code (`server/sendDoor.ts`) and does not have a test of its own yet.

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
| Front of house | Website pages, campaigns, reviews, social posts | Off, not yet proven. Server code only: it has no screens in this release |

Switch modules with one setting, for example `CRAM_MODULES=file-reading,form-filling,real-estate,inbox`. A module that is off has no public address and posts nothing to any outside service.

## Use cases

Each example below runs on the demo data, so you can try it after `pnpm demo`. The ones marked "needs a model key" need your own key in `.env`; the others work with the built-in stand-in.

### For startups

You want an AI-first CRM you own, or a base to build an industry product on.

- **Own your CRM.** No licence fee and no lock-in. Sign in to the demo, press **Show my contacts**, then **Add a sample contact**. That is a typed record in your own Postgres, with a change log line saying who asked.
- **Build an industry product.** The real estate module is the worked example: 54 record kinds and 42 tools in one folder (`server/verticals/realestate/`), added through one module object. Copy its shape for your own trade. See [docs/examples/real-estate.md](docs/examples/real-estate.md).
- **Skip the hard parts.** Typed storage with units and sources, an approval gate, a send-once ledger, undo, an account wall and cost tracking per model call are already here. The account wall, the approval gate, the send-once ledger, undo and the change log are held by tests in this repo. Cost tracking has a command (`pnpm run model:calls`) and has not yet been run against a real model.
- **Example, not yet proven with a real model (needs a key):** ask `Which spaces fit Wrenfield Coffee?` The demo client needs 2,500 to 3,500 square feet of retail in San Carlos, and the answer names the demo spaces that fit, from records only.

### For enterprises

You want a pattern you can run on your own servers and defend in a review.

- **Isolation you can test.** Sign in as `demo@example.com`, then as `second@example.com`. The second account sees one contact and none of the first account's ten. The database enforces that, not the application: `pnpm test` runs the proof.
- **Nothing leaves without approval.** Every email and text to a contact needs a typed approval, an automatic reply is never an approval, and a server not marked live sends only to your own inbox.
- **An audit trail.** Every change is logged with before, after, who asked and the sentence that asked for it, and can be undone.
- **Your own keys and your own data.** One model vendor today, with your key and a spend cap per account. Files stay on your disk by default.
- **Example, not yet proven end to end:** fill your own Word form from records with no model in the loop. See [docs/examples/form-filling.md](docs/examples/form-filling.md).

### For agencies and IT providers

You run software for several clients and want one install.

- **One install, many client accounts.** Each client is an account behind the wall. The demo's two accounts show the pattern.
- **Switch modules per install.** `CRAM_MODULES` decides what runs. A client who only needs records, file reading and form filling gets exactly that.
- **Hand over safely.** A client's staff sign in to their own account only. Your staff logins work across accounts, so keep them few.
- **Not there yet:** a switcher for one login across many client accounts, and per-client branding. Both are on the roadmap for October 2027.

### Worked examples by module

| Module | Example | Runs with |
|---|---|---|
| File reading | [docs/examples/file-reading.md](docs/examples/file-reading.md) | A model key |
| Form filling | [docs/examples/form-filling.md](docs/examples/form-filling.md) | A model key to link blanks once; filling needs none |
| Inbox | [docs/examples/inbox.md](docs/examples/inbox.md) | Switched off by default; the example shows the approval path in a test |
| Real estate | [docs/examples/real-estate.md](docs/examples/real-estate.md) | The stand-in for lookups; a model key for matching |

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
| `server/modules/` | Modules that stand alone. A build check stops them importing an industry folder. File reading has started moving here |
| `server/verticals/realestate/` | The real estate module, still holding most of file reading and all of form filling |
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
