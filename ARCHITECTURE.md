# Architecture

One page: where a request enters, where data is stored, and where the model is called. Every path below is checked to exist by `scripts/check-docs.mjs`.

## The shape

Cram is one Node process (Express and tRPC) in front of one Postgres database, with a React client. Shared code knows no trade. An industry is a module that plugs in through a typed contract.

```
browser ── tRPC / web routes ── account scope ── tools ── typed stores ── Postgres (row rules per account)
                                     │
                                  chat loop ── model client
                                     │
                                 send door ── mail and text providers (only on a person's yes)
```

## Where a request enters

| What | File |
|---|---|
| The server's start and every route's mounting order | `server/_core/index.ts` |
| A module that is off answers 404 here, first | `server/_core/modules.ts` |
| Web routes that start with no account, on purpose | `server/_core/entryPoints.ts` |
| Sign-in and sessions | `server/_core/auth.ts` |
| A signed-in request is put in its account's scope | `server/_core/trpc.ts` |
| The app's procedures | `server/routers.ts` |
| Timed jobs | `server/_core/scheduler.ts` |

## Where data is stored

| What | File |
|---|---|
| Every table | `drizzle/schema.ts` |
| Changes to an existing database | `drizzle/migrations/meta/_journal.json`, applied by `scripts/db-migrate.ts` |
| A new database | `scripts/setup/freshDatabase.ts` |
| The wall between accounts | `server/tenant.ts`, `server/tenantPolicies.ts` |
| The one writer for a record | `server/entities/store.ts` |
| Read views for the model's own queries | `server/answers/querySql.ts` |
| Files | `server/storage.ts`, `server/_core/localFiles.ts` |

A query inside an account's scope runs as a restricted database role. A query with no scope reads nothing, unless the code said it crosses accounts on purpose.

## Where the model is called

| What | File |
|---|---|
| The one call site | `server/_core/llm.ts` |
| The provider client | `server/_core/claudeClient.ts` |
| No key: typed demo buttons, no model | `server/_core/standInModel.ts` |
| The chat's tool loop | `server/chatRouter.ts` |
| The tools a turn may be offered | `server/router/jobs.ts`, `server/capabilities/registry.ts` |
| A reply's claims checked against the turn's results | `server/judgmentCheck.ts` |

The model decides meaning and code acts on its typed result. The one exception is the exact carrier opt-out words in `server/customerText.ts`. `scripts/no-word-code.mjs` holds this in the build.

## Where anything leaves

| What | File |
|---|---|
| The only door to the mail and text providers | `server/sendDoor.ts` |
| Each message goes once | `server/sendLedger.ts` |
| Steps waiting for a yes | `server/heldSteps.ts` |
| Every tool and its risk | `pnpm run tools:risk` (`scripts/tool-risks.ts`) |

## Modules

The contract is `server/verticals/types.ts`; shared code reaches a trade through `server/verticals/registry.ts`. The worked example is `server/verticals/realestate/index.ts`. `scripts/check-module-imports.mjs` fails the build if shared code imports an industry folder. To add one, read `docs/build-your-own-module.md`.
