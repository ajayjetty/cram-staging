# Roadmap: December 2026 to November 2027

The goal: the most complete open-source CRM you talk to. Messy files in, typed records, relationships, search, answers from stored facts, actions with approval, and analysis over time, all MIT, all runnable with one command.

**Every month below is a target, not a promise.** The owner changes this file as he goes. Nothing is published without his yes. The work to reach each month is in [TASKS.md](TASKS.md), 200 numbered tasks. The reasons for the order are in [docs/STATE-OF-THE-ART.md](docs/STATE-OF-THE-ART.md).

"Proof" means what a person can run or see. A green test alone is not proof for a user-facing outcome; a walk through the hand test is.

| Month | Theme | What a user can see | Proof for "done" |
|---|---|---|---|
| **Dec 2026** | **First public release, honest and safe** | A cleaned repo that starts with one command, with and without Docker. Known issues listed. Use cases for startups, enterprises and agencies | Fresh clone to signed-in demo in one command on two machines, one with Docker. The owner walks `MANUAL_TEST.md` and says yes. Secret scan, licence check, name sweep clean |
| **Jan 2027** | **Core you can trust** | A failed read is said as failed on the main flows. Every change can be undone. Record screens are fast and tidy at phone width | Tests for failed-read wording on the ten main flows. Undo test per record kind. Hand test at 375 px wide |
| **Feb 2027** | **File reading as its own module** | Upload a PDF or spreadsheet of any kind and get typed rows with unit, source words and page, saved to any record kind | `modules/file-reading` with no import from the real estate folder. Three made-up layouts read correctly in a test with a recorded model |
| **Mar 2027** | **Form filling as its own module, Word and PDF** | Upload your own form once, link its blanks once, fill it from any record. PDF forms too | `modules/form-filling` standing alone. A Word form and a PDF form filled from demo records in a test, with the where-from report |
| **Apr 2027** | **Any model, lower cost, faster answers** | Pick your model vendor in settings, or a local model. Answers on the demo in under 15 seconds | The same chat test suite passes on two vendors and one local model. A timing test on ten demo questions |
| **May 2027** | **Inbox, proven** | Website chat, email in and text in one list, each with a draft that waits for your yes | One message in on each channel, end to end, on a test account, with nothing sent before approval. Module switched on by default only after that |
| **Jun 2027** | **Research agent and AI fields** | A field that keeps itself filled from the web with a citation and a confidence. A trail on each record of what the agent tried | A made-up company page served locally is read into a typed field with its source link. The trail shows the steps. Every write waits for a yes unless the user allowed that field |
| **Jul 2027** | **Analysis over time** | Ask "which clients are going quiet" or "do deals close faster after a tour" and get a number computed by code, with how many records it rests on | Planted effects in made-up histories are recovered inside a stated margin. The reply says correlation, not cause, unless a causal test was run |
| **Aug 2027** | **Connect anything** | A full MCP server (read and write, with approvals), a REST API, webhooks, CSV and spreadsheet import and export | An outside assistant adds a contact through MCP and the write is held for approval. Import and export round-trip test |
| **Sep 2027** | **Phone answering and front of house, proven** | Inbound call takes a message and books a time. Campaigns, reviews and pages work from chat, each behind a yes | One call on a test number end to end. Each front of house tool has a held-send test. Modules stay off by default until the owner says otherwise |
| **Oct 2027** | **A second industry and many clients** | A second industry module built only from public docs, proving the module contract. One install that serves many client accounts for an agency | The new module adds no line to shared code. An agency login switches between client accounts and the wall test passes for each |
| **Nov 2027** | **Version 1.0** | Upgrade path, backups, an admin screen, docs site, a year of known issues closed or listed | Upgrade from 0.1 to 1.0 on a copy of demo data with no loss. Backup and restore test. Every line in `KNOWN_ISSUES.md` is fixed, or listed with a reason |

## What stays true every month

- MIT, for good. No dependency that is GPL, AGPL or LGPL only.
- The account wall is on by default and tested. Nothing is sent without a yes. Demo data is made up.
- One command to run. The command is tested on every release.
- `KNOWN_ISSUES.md` is current. `STATUS.md` says what is done, what was proven and what is next.
- No real names, addresses, phone numbers or account data anywhere in the repo.

## What is not on this roadmap

- A hosted service. That is a business decision for the owner.
- Market listing feeds that need local agreements.
- Clinical or regulated uses.
