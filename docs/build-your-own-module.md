# Build your own industry module

Cram's core knows nothing about any trade. Everything a trade needs (its record kinds, its tools, its file kinds, its screens) is added by one module object. Real estate is the only module today, and it is the worked example. This page shows the shape, so you can add your own.

**Honest status.** One module exists. Adding a second has not been done yet, so expect rough edges: some real estate words still sit in shared code (see KNOWN_ISSUES.md), and a new record kind needs a table and a migration. A template command is planned for October 2027 (ROADMAP.md).

## The rule

Shared code may not import an industry's folder. An industry plugs in through the module contract and is asked through it. If you find yourself editing a shared file to make your trade work, stop: the contract is missing a field, and that is the change to make.

## The four files to read first

| File | What it is |
|---|---|
| `server/verticals/types.ts` | The module contract: every field a module may fill in, each with a comment saying when shared code calls it |
| `server/verticals/registry.ts` | The list of modules. Adding a trade is one line in the array, plus one spread for its routes |
| `server/verticals/realestate/index.ts` | The real estate module filling in the contract |
| `docs/VERTICAL_ARCHITECTURE.md` | The reasoning behind the split |

## What a module provides

Only `id`, `recordLabel` and `package` are required. Everything else is optional: a module that leaves a field out simply has nothing to say there.

| Field | What you put in it |
|---|---|
| `id` | Your trade's key, for example `fieldservice` |
| `recordLabel` | What your main record is called in plain words |
| `entities` | Your record kinds, each one a contract (see below) |
| `capabilities` | Your tools, each declared once with a typed input |
| `routers` | Your own screens' server routes |
| `fileKinds` | The kinds of file your trade uploads, each with one plain line describing it |
| `onDocument` | What to do when a file of one of your kinds arrives |
| `heldSends`, `fireHeld`, `skipHeld` | Your own messages that wait for a yes, how to send one, how to drop one |
| `contactRemoved`, `contactMerged` | What your records do when a contact is taken off the list or merged |
| `todayContext`, `todayRow` | What your trade adds to the Today screen |
| `recordName` | How one of your records is named in a sentence |

There are about fifty optional fields in all. Read `types.ts` top to bottom once; each field's comment names the bug or the need that created it.

## A record kind is a contract

One definition names the table, the account column and the facts. From it the app generates the form a model fills, the search filters, the read shape and the rules.

```ts
// server/verticals/fieldservice/entities/job.ts (a sketch, not code in this repo)
export const JOB = defineEntity({
  name: "job",
  label: "job",
  plural: "jobs",
  owner: "fieldservice",          // the module that owns this kind
  table: jobs,                    // your table, with a businessId column
  idColumn: jobs.id,
  tenantColumn: jobs.businessId,  // the account column: the wall is built on it
  facts: {
    title: fact.text({ label: "title", column: jobs.title, maxLength: 200 }),
    scheduledFor: fact.date({ label: "scheduled for", column: jobs.scheduledFor }),
    quoteUsd: fact.money({ label: "quote", column: jobs.quoteUsd, unit: "usd" }),
    customerId: fact.ref({ label: "customer", column: jobs.customerId, to: "contact" }),
  },
});
```

Look at `server/verticals/realestate/entities/` for real ones, and at `docs/how-a-fact-is-stored.md` for what a fact keeps.

Every new table needs three things, or the build and the tests will tell you:

1. A `businessId` column.
2. A row rule for the account wall in the same migration (copy the four statements from `drizzle/migrations/0237_facts_wall.sql`). `tests/lifecycle/wall-accounts.test.ts` fails if a table with an account column has no rule.
3. A contract, or a place on the list of system tables. A startup check fails the app when a table is neither.

## A tool is declared once

```ts
// a sketch
const SCHEDULE_VISIT = defineCapability({
  name: "schedule_visit",
  label: "Scheduling the visit",
  module: "fieldservice",
  catalog: "Use when the owner sets a day for a visit to a customer.",
  input: { jobIds: z.array(ref("job")).max(1), day: STRICT_PERIOD },
  tier: "record",
  why: "Puts a visit on his book; sends nothing",
  run: async (ctx, input) => { /* write through your record's store */ },
});
```

Rules a tool must keep:

- Write through the record's store, never straight to the table. The store checks the contract, writes the change log line and makes undo possible.
- A tool that sends anything to a person goes through `sendToContacts` in `server/sendDoor.ts` with a typed approval. No other file may call the mail or text provider; a test fails if one does.
- Say what happened from what was written, not from what was asked.

See `server/verticals/realestate/capabilities/saveListing.ts` for a complete one.

## Steps

1. Make `server/verticals/<yourtrade>/` with `entities/`, `capabilities/` and an `index.ts` that exports your module object.
2. Add your tables to the schema, with a migration that also adds each table's row rule.
3. Register the module in `server/verticals/registry.ts`: one line in the array, one spread for routes.
4. Give a demo account your trade's `industry` value so the app loads your module for it.
5. Write a test in `tests/lifecycle/` that makes one of your records through your tool and reads it back, the way `tests/lifecycle/demo-data.test.ts` does for the demo.
6. Run `pnpm check`, `pnpm test` and `pnpm run checks`.

## What to copy, and what not to

Copy the shape of two record kinds and one tool from real estate. Do not copy its geography logic, its report reader's hand-back shape or its letter flows: those are real estate's own.

## Where this will get easier

- `pnpm new:module`, a template that generates the folder (October 2027).
- A record kind from a YAML or JSON file with no code (August 2027).
- Real estate tables moved out of the shared schema file, so a second trade's tables have an obvious home (October 2027).
