# Worked example: the real estate module

**What it is.** The first industry module, and the pattern for your own. It adds what a commercial real estate broker works with: buildings, spaces for lease, clients and what they need, deals, rounds of terms, letters, surveys, tenants and repairs. Cram was proven with realtors, and this module is why.

**Status in this release.** Switched on. Lookups and adding a contact work with the built-in stand-in. Matching, drafting and reading files need your own model key.

## The demo data

`pnpm demo` loads a made-up brokerage, "Juniper Street Commercial (demo)":

- 6 people and 3 client companies;
- 9 buildings in three towns and 10 spaces for lease in them, each with a size and an asking rent;
- 3 client searches: Wrenfield Coffee (2,500 to 3,500 square feet of retail in San Carlos), Kestrel Robotics (6,000 to 10,000 square feet of flex in Redwood City), Larch Bakery (1,800 to 2,500 square feet of retail in Belmont).

Every name, address, phone number and email is made up.

## Try it with no key

1. `pnpm demo`, sign in as `demo@example.com`.
2. Look at the panel on the right. Under "Coming up" it already lists spaces that suit each client, worked out by code from the typed sizes, towns and uses. No model was called.
3. Type `show my searches`. Three client searches.
4. Type `show my buildings`. Nine buildings.
5. Open Clients, Properties and Customers in the left list. Each is a plain screen over the same records.

## Try it with a model key

Steps 1 to 5 above were run in a browser on this release. Steps 6 to 9 describe what the engine does with a real model; they have not been re-run from this cleaned repo. If one behaves differently for you, that is a bug worth an issue.

6. `Which spaces fit Wrenfield Coffee?` The answer names the San Carlos retail spaces inside the size range, from records. A space with no size on file is said as "not stated", not left out silently.
7. `Wrenfield can go up to 4,000 feet now.` The search is updated, and the change log keeps the old value and your sentence.
8. `Open a deal for Wrenfield Coffee at 88 Kestrel Way Suite A.` A deal is opened on that space for that client.
9. `Email Dahlia Ferrante the two best options.` Cram prepares the email and holds it. Nothing is sent. Say who it reaches and under what name before you say yes.

## What this module shows a builder

- **Record kinds are contracts.** Each kind (a space, a search, a deal) is one definition that names its table, its facts and its links. Forms, filters and the read shape are generated from it. See `server/verticals/realestate/entities/`.
- **Tools are declared once.** Each tool has a name, a typed input and how it is approved. See `server/verticals/realestate/capabilities/`.
- **Typed values, not notes.** A rent is a number with a unit and a basis. A date keeps how exact it was said ("spring" is not a day).
- **The module plugs in through one object.** Shared code may not import this folder. See `server/verticals/types.ts` and `registry.ts`.

## Build your own industry module

1. Read `docs/VERTICAL_ARCHITECTURE.md`.
2. Copy the shape of two record kinds and one tool from this module.
3. Register your module beside this one. Switch it on with `CRAM_MODULES`.

A template and a second industry built from it are planned for October 2027 (ROADMAP.md). Today this needs code and a migration per record kind.

## Limits today

- Geography logic knows one region's towns and counties. A place outside it is handled by ZIP only.
- Market listing feeds are not included. They need local agreements.
- Real estate words still sit in some shared code. See KNOWN_ISSUES.md.
