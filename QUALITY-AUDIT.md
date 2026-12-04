# Quality audit

Audited on 2026-11-21 against the OpenJetty quality standard (84 checks, three levels). Evidence for every check marked pass is in [quality/EVIDENCE.md](quality/EVIDENCE.md): the command and its output, or the CI run. README claims are mapped to their proof in [quality/CLAIMS.md](quality/CLAIMS.md).

**Verdict: Cram does not hold level 1 yet.** 14 of the 19 level 1 checks pass with evidence, 4 pass in part and none fails. It must not be described as a public release or as enterprise ready until the tables below say so.

A check is "pass" only with evidence. "Part" means some of it is proven and the rest is named. "Fail" means it was checked and does not hold. "Not proven" means nobody has run a check that could show it either way.

## What this audit changed

- **About 26,300 lines cut.** 109 files removed: the old duplicate screens (kept at "-old" addresses), sixteen front of house screens with no working path in this release, six server route groups nothing called, and every file nothing imported. Client code went from 51,264 lines to 26,677.
- **Dependency advisories: from 29 high and 1 critical to 1 high.** Packages moved to patched versions. The one left has no patched release and is listed in KNOWN_ISSUES.md.
- **Three deliberate breaks, three red tests.** The account wall, the approval rule and the session rule were each broken on purpose; a named test failed each time. See C4.
- **A test that proved little was rewritten.** The screen reads in `failed-read-is-said.test.ts` could pass on an unexpected shape. Each now asserts the exact behaviour.
- **A new check** that every setting the code reads is on the settings list and in `.env.example`. It found four unlisted settings and three dead ones; all fixed.
- **One mislabel of my own corrected.** The stand-in model's word matching had been marked as format-only. It is not. It is now marked as open (A4).

## Level 1: private build (19 checks)

| Id | Check | State | Note |
|---|---|---|---|
| A2 | Module boundaries enforced by a check | **Pass** | `scripts/check-module-imports.mjs` runs in CI: no module imports an industry or another module, and no core file imports an industry folder. The six that did now ask the module through typed hooks (`server/verticals/types.ts` TradeHooks) |
| A4 | No regex or word matching decides meaning | **Part** | The owner's ruling is applied: the model decides meaning and code acts on its typed result; the one exception is the exact carrier opt-out words, which work with no model. The stand-in runs typed buttons and reads no words. Trades are typed keys. The appraisal check and the reply check (found by a sweep; it hid behind a `parse-only` mark) are now a typed model reading compared with typed labels, and a reply that could not be read says so. Not proven: neither has run on a real model. The 1,900+ `parse-only` marks were swept for word-list regexes, not read one by one |
| A5 | A new path deletes the old one | **Part** | The old screens are gone and two dead reader functions were removed. 47 older reader functions are still called by paths outside the upload route; a guard makes the upload route fail if it reaches one. Moving their callers needs real files as proof |
| A6 | One way to do each thing | **Pass** | The engine's build checks for one writer per table, one resolver, one send door and one model call site all pass in CI |
| B1 | Type checker passes in strict mode | **Pass** | |
| B3 | Every stored value has a real type | **Pass** | The start-up check fails the app when a table is neither typed by contract nor on the system list |
| B5 | A failure is never shown as empty; nothing fails quietly | **Pass, with a note** | No empty catch. 3 places remain on the counted list and 169 optional reads are on a reviewed list, each logged by name; a build check fails on a new one. Note: an optional read that fails still shows an empty value in its place |
| C2 | The suite is green on the default branch | **Pass** | CI link in the evidence file |
| F3 | A tool the model was not offered cannot run | **Pass** | A real chat turn with a scripted model asks for a made-up tool and for a real tool that is not on the list. Neither runs and the model is told |
| F4 | Anything that leaves waits for a person's yes | **Part** | Email and text: proven, including that no other file can reach the providers. A yes runs only the step it names, once, as held, and never another account\'s (tested through the approve route with a held record change). Posts, pages and payments belong to modules that are switched off and are not proven |
| F5 | The same message cannot go twice | **Pass** | The claim in the send ledger: a second claim is refused, one of six racing claims wins |
| H2 | Secrets come from the environment only | **Pass** | |
| I3 | One lockfile, committed, and installs use it | **Pass** | |
| J1 | Every change is in an audit log | **Pass** | Proven for a contact, a building and a task |
| J2 | Every model call is recorded with size, time and cost | **Part** | `pnpm run model:calls` prints the last calls: when, account, feature, model, tokens in, cached and out, cost, and the round times of a chat turn. Every call now records its duration (`model-call-time.test.ts`: the real client library against a local server). Not yet shown on a real model call (needs a key) |
| J4 | Cost and size are warned, never used to cut work | **Pass, with a note** | Every limit is on `quality/LIMITS.md`. The file-read limits are operator settings; reaching one keeps the best read, holds it for review and tells the user. Note: no test runs a long real read |
| K1 | Every migration is additive or backfills | **Pass, with a note** | `pnpm run upgrade:check`, a CI job. A new migration that drops or deletes fails it. Note: 5 of the 237 older migrations drop old columns (0015, 0084, 0085, 0086, 0089). None runs on a Cram database: a new one is built from the schema and marks them applied |
| K3 | Nothing deletes a user's rows | **Pass, with a note** | Every real row delete in server code (15, in 12 places) is on a reviewed list with its reason, and a check fails on a new one. The first count of 94 was mostly in-memory map deletes. Note: the owner's own "close my account" deletes every row of that account, on purpose |
| M4 | Web and phone match | **Not applicable here** | The phone app is a separate repo and not part of this release. The web app was walked at phone width |

Level 1 count: 14 pass, 4 part (A4, A5, F4, J2), 0 fail, 1 not applicable.

## Level 2: public release (47 more checks)

| Id | State | Note |
|---|---|---|
| A1 | **Pass** | `ARCHITECTURE.md` at the root; `scripts/check-docs.mjs` fails on a path in it that does not exist |
| A3 | **Pass** | 79 dead symbols removed and `export` dropped from 2,333 names used in one file. `scripts/check-unused-exports.mjs` holds it in the build. It reads names, so it can under-report |
| A7 | **Pass, with a note** | Every setting is on one list and a check holds it. Note: files default to this machine's disk so the demo needs no account; a hosted store is one setting away, and a multi-server install must use it |
| B2 | **Pass** | Recorded: 478 lines. To be recorded again each release |
| B4 | **Pass** | `malformed-input-refused.test.ts`: every procedure with input and every tool refuses malformed values at its schema; the person gets a plain sentence |
| B6 | **Pass** | `errors-say-plain-words.test.ts`: a code fault, a refused connection and a failed query each reach the person without their text or stack; malformed input and failed reads are tested too |
| C1 | **Pass** | CI clones clean and runs with no keys |
| C3 | **Part** | See quality/CLAIMS.md: each README flow with a test is named; some have none |
| C4 | **Pass** | Three deliberate breaks, three red tests |
| C5 | **Part** | The name guard exists and the demo data is tested to be made up. The owner's own word list has not been run |
| C6 | **Part** | Chat flows have recorded real-model runs (`evals/history.jsonl`). File reading and form filling have none |
| C7 | **Pass** | |
| D1, D4 | **Pass** | `evals/README.md` states each task's criteria; `evals/cases.json` has named must-not cases, and the grader is tested |
| D2 | **Part** | Latest run 12 of 12 on Haiku 4.5, earlier full runs 8 to 11, all in `evals/history.jsonl`. File reading and form filling are not covered |
| D3 | **Part** | Each failure of the four paid runs has a regression test. No release run yet |
| D5, D6 | **Fail** | No release-to-release comparison, and no person has spot-read the grader |
| D7 | **Part** | The tool list is printed by a command and held inside the provider's limits by a build check. Descriptions are not reviewed against eval transcripts, because there are none |
| E1 to E4 | **Part** | Cases for a missing value, a named answer and no invented send ran on a real model, twice at `a4c45cf`. File and form flows are not covered |
| E5 | **Pass** | `hostile-model-output.test.ts` and `public-page-escapes.test.ts`: a hostile query changes and reveals nothing; no client screen inserts HTML; the public pages' escapers turn markup into words |
| F2 | **Pass** | `pnpm run tools:risk` prints all tools with their risk from the code; a build check fails if one that reaches outside does not wait for a yes |
| F6 | **Pass** | `model-query-role.test.ts`: as the reader role, a write and a table read are refused by the database, and another account's row is not visible. The in-process test database does not enforce the time limit, so the setting is what is proven |
| F1, F7 | **Part** | The hidden-instruction and ask-for-the-prompt cases passed twice at `a4c45cf`, on the small model |
| G1 | **Pass** | |
| G2 | **Pass, with a note** | A read outside any scope gets zero rows, and a write is refused, by default (tested). Note: sign-in, timed jobs, public pages and webhooks are declared as crossing accounts as a group, listed in `server/_core/entryPoints.ts`; a missing scope inside one of those still reads every account. Moving each into its account's scope is level 3 work (G3) |
| H1 | **Pass** | Secret scan in CI over the whole history of this repo |
| H4 | **Part** | Check exists; the owner's sweep with his list is not done |
| I1 | **Pass, with one listed** | 0 critical, 1 high, listed in KNOWN_ISSUES.md with the reason |
| I2 | **Pass** | |
| J3 | **Part** | `PERFORMANCE.md`: the app alone, and 12 real chat turns on Haiku 4.5 (median 10.2 s, $0.0144). Nothing yet on a larger model, under load, or for file reading |
| J5 | **Pass** | Health address proven in the Docker workflow. `hung-model-call.test.ts`: a call that never answers ends at its limit and is aborted. Logs are plain lines, not a structured format; recorded here as a limit |
| K2 | **Pass** | `UPGRADING.md`; the CI job `upgrade` runs its steps from the oldest release |
| K5 | **Pass** | Each `CHANGELOG.md` release names its rollback target. No deploy log exists because nothing is deployed |
| L1 | **Pass** | `quality/CLAIMS.md` maps each claim; `scripts/check-docs.mjs` fails on a README use-case bullet with no row |
| L2 | **Pass** | Each README bullet is mapped in `quality/CLAIMS.md`. Unproven examples are labelled so; "proven with realtors" was removed |
| L3 | **Pass** | The Docker workflow and a fresh-clone run |
| L4 | **Pass** | `scripts/check-settings-list.mjs` |
| L5 | **Pass** | Relative links are held by the build. 31 outside links were fetched on 2026-11-22; the one dead link was in internal feature notes, which were removed |
| L6 | **Pass** | All five files are present, and the maintainer is named in `CONTRIBUTING.md` and `SECURITY.md` |
| M1 | **Pass** | axe-core 4.10.3 on 14 main screens at 1280 and 375 px, dark theme: 0 serious or critical after fixing zoom blocking, low contrast and unnamed selects |
| N1 | **Part** | KNOWN_ISSUES.md lists every open check. Reconciling it with the private tracker is the owner\'s read (N3) |
| N2 | **Pass** | Each open line says what happens and what to do, or says it is unknown |
| N3 | **Not done** | The owner's read |
| N4 | **Pass from now** | Fixed lines in KNOWN_ISSUES.md name their test |

## Level 3: enterprise ready (18 more checks)

None is claimed. Proven on the way: H6 for knowledge entries only (an erased entry's words are in no table of the account; an uploaded file is not erased). A8: three files are over 4,000 lines (`drizzle/schema.ts`, `server/routers.ts`, `server/chatRouter.ts`) with no split plan.

## Worst first: the order of work

Done since the first pass of this audit: the empty catch blocks (B5, in part), the delete review (K3), the import ratchet (A2, in part), the two missing tests (F3, F5), and the forgotten scope (G2, in part).

1. **G2, the rest.** The signed-in file links, shared documents (`/d`) and building owners' pages (`/o`) now find their account with one lookup, then read only it (`file-links-open-for-their-account.test.ts`). The timed jobs were gone through one by one: each account's work runs in its scope; two steps that tidy the job queue cross accounts on purpose. Still to do, for level 3: published sites (`/s`, `/p`, a module that is off) and the other entries in `server/_core/entryPoints.ts`.
2. **B5: done on 2026-12-04.** The generically labelled optional reads were gone through one by one. Nine could save or say something wrong; each now fails or says what was not read.
3. **A4.** Prove the model-read reply and appraisal checks on a real model (needs a key).
4. **J2.** One real model run to finish it.
6. **D1 to D6, C6.** An eval set with recorded real-model runs. Needs a model key and a budget.
7. **A1, K2, J3.** The three missing documents, each from measurement, not from memory.
8. **More cuts.** The server is still about 215,000 lines. Front of house server code is switched off and has no screens; removing it is a product decision for the owner.

## What was not audited

- The 921 server files were not read one by one. This audit ran checks and read the places the checks pointed at.
- No accessibility run, no link check, no load test.
- Real-model runs cover 12 chat cases on Haiku 4.5, Sonnet 5.5 and Opus 5.5. The latest run covered all 12 on Haiku only.

## Found on the way, not yet fixed

- Fixed: no-login procedures of switched-off modules could be called through `/api/trpc`. The module switch now answers "not found" for them, alone or inside a batch.
- A login with no account yet runs as the app's own login, declared, until onboarding makes its account.
- 33 comments in the code still point at internal planning files by path.
