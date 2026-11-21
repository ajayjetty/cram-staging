# Versions

Cram moves one version at a time. Each version solves more of the user's problem than the one before. No task of a later version is started until the current version's gate passes. The gate is pass or fail, and it is tied to a level of the OpenJetty quality standard (QUALITY.md: level 1 private build, level 2 public release, level 3 enterprise ready).

A task ticked before its version is marked "early, re-verify at that version" in [TASKS.md](TASKS.md). Its code stays. It does not count until it is proven again when its version comes.

Each passed version is tagged in git (`v1`, `v2`, `v3`, `v4`). Progress by version is at the top of [STATUS.md](STATUS.md).

**Current version: V1. Its gate has not passed.**

## V1: it runs, it is honest, it is safe (December 2026)

**The user's problem.** "I want to try a CRM I can talk to, on my own machine, without signing up for anything, and I need to know what it really does before I trust it with a contact."

**After V1 a user can:**
- Clone the repo and run the demo with one command, with no keys, no database to install and no Docker.
- Sign in, ask for contacts, buildings and searches in plain words, add a contact, and see every change in a log they can undo.
- Trust that one account cannot read another, that nothing is sent to a contact without a typed yes, and that a failed read is said, not shown as empty.
- Read a README where every claim points to a test, and a list of known issues that hides nothing.

**Tasks:** 1 to 30.

**Exit gate (pass or fail): QUALITY.md level 2, public release.** That means every level 1 and level 2 check passes with evidence in `quality/EVIDENCE.md`, the audit in `QUALITY-AUDIT.md` says so, and CI is green on the tagged commit.

Gate items that need the owner or a key. These block the gate; they are not skipped:

| Item | Needs | Checks it holds up |
|---|---|---|
| A model key and a small budget for an eval set with recorded real-model runs | Owner | C6, D1 to D6, E1 to E5 |
| The decision on the stand-in model: keep it as a marked exception, or replace it with fixed demo buttons | Owner | A4 |
| The decision on the hard limits in file reading | Owner | J4 |
| The owner's own name list run through the name guard | Owner | C5, H4 |
| A hosting account to try the deploy button (task 26) | Owner | Task 26 |
| A named maintainer | Owner | L6 |
| The owner's read of the release | Owner | N3 |
| Publishing | Owner's yes | |

Gate items this build session can do without anyone: G2, B5, J2, K1, A2, A5, A1, A3, B4, B6, F1, F2, F6, F7, J3, J5, K2, K5, L1, L5, M1, N1, N2.

## V2: a core you can trust, on real inputs (January to March 2027)

**The user's problem.** "I want to hand it my real files and my real forms and get back records and documents I do not have to check line by line."

**After V2 a user can:**
- Undo any kind of change, and never lose an edit to a second person writing at the same time.
- Erase a person's data and have it gone from files, the search index, drafts and replies.
- Drop in their own messy files and get typed rows with the unit, the source words and the page, measured against an eval set.
- Fill their own Word form from records, proven end to end.
- Use file reading and form filling as modules on their own.

**Tasks:** 31 to 80.

**Exit gate: QUALITY.md level 2 still holds, on real inputs.** Every level 2 check passes again on the V2 commit; the eval set covers file reading, form filling and answering with real-model runs recorded; every README claim about those three maps to a passing test or eval.

Gate items that need the owner or a key: the model key and budget for the eval runs; real sample files and forms the owner is free to publish, or made-up ones he accepts as fair.

## V3: depth and connections (April to August 2027)

**The user's problem.** "I want it to work with the model I choose, at a cost I can see, and with the tools I already use."

**After V3 a user can:**
- Run it on any supported model, see what each answer cost, and get faster answers.
- Turn on the inbox and have replies drafted and held for their yes.
- Ask a research agent to fill fields from outside sources, with each source named.
- Ask questions over time ("what changed since March") and get answers from stored history.
- Connect outside tools through documented connectors.

**Tasks:** 81 to 158.

**Exit gate: QUALITY.md level 2 holds for every module that is switched on by default or documented as working,** with each new module covered by the eval set, and `PERFORMANCE.md` measured on the V3 commit.

Gate items that need the owner or a key: keys for each model provider and each outside service that is tested; a mail domain for the inbox.

## V4: enterprise ready, 1.0 (September to November 2027)

**The user's problem.** "My company's security and engineering teams must be able to review this and say yes."

**After V4 a user can:**
- Turn on phone answering and front of house, each proven.
- Run a second industry and many client accounts on one server.
- Hand the repo to a security review: signed releases, a recorded mutation score, an accessibility pass, upgrade and rollback notes that were run.

**Tasks:** 159 to 200.

**Exit gate: QUALITY.md level 3, enterprise ready.** All 84 checks pass with evidence. The tag is `v4` and the release is 1.0.0.

Gate items that need the owner or a key: phone and messaging provider accounts; signing keys; an outside security read if the owner wants one.
