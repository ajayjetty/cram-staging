# Quality audit

Audited on 2026-11-21 against the OpenJetty quality standard (84 checks, three levels). Evidence for every check marked pass is in [quality/EVIDENCE.md](quality/EVIDENCE.md): the command and its output, or the CI run. README claims are mapped to their proof in [quality/CLAIMS.md](quality/CLAIMS.md).

**Verdict: Cram does not hold level 1 yet.** 11 of the 19 level 1 checks pass with evidence, 7 pass in part and none fails. It must not be described as a public release or as enterprise ready until the tables below say so.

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
| A5 | A new path deletes the old one | **Part** | The old duplicate screens are gone. The engine still carries guarded calls to older upload readers; not counted in this audit |
| A6 | One way to do each thing | **Pass** | The engine's build checks for one writer per table, one resolver, one send door and one model call site all pass in CI |
| B1 | Type checker passes in strict mode | **Pass** | |
| B3 | Every stored value has a real type | **Pass** | The start-up check fails the app when a table is neither typed by contract nor on the system list |
| B5 | A failure is never shown as empty; nothing fails quietly | **Part** | No empty catch block is left. The places that turn an error into an empty answer went from 30 to 3: nine were parse guards and are marked, seven background writes now log their failure, two that showed a wrong state now fail the request. Ten optional reads now log the failure, but the user still sees the empty answer; that is what keeps this at part. The 3 left: two in the answer delivery poll, where the user is told, and one a build check pins by its exact text. The ten main reads are proven to say a failure |
| C2 | The suite is green on the default branch | **Pass** | CI link in the evidence file |
| F3 | A tool the model was not offered cannot run | **Pass** | A real chat turn with a scripted model asks for a made-up tool and for a real tool that is not on the list. Neither runs and the model is told |
| F4 | Anything that leaves waits for a person's yes | **Part** | Email and text: proven, including that no other file can reach the providers. A yes runs only the step it names, once, as held, and never another account\'s (tested through the approve route with a held record change). Posts, pages and payments belong to modules that are switched off and are not proven |
| F5 | The same message cannot go twice | **Pass** | The claim in the send ledger: a second claim is refused, one of six racing claims wins |
| H2 | Secrets come from the environment only | **Pass** | |
| I3 | One lockfile, committed, and installs use it | **Pass** | |
| J1 | Every change is in an audit log | **Pass** | Proven for a contact, a building and a task |
| J2 | Every model call is recorded with size, time and cost | **Part** | `pnpm run model:calls` prints the last calls: when, account, feature, model, tokens in, cached and out, cost, and the round times of a chat turn. Shown on planted rows. Not yet shown on a real model call (needs a key), and a call outside a chat turn has no duration recorded |
| J4 | Cost and size are warned, never used to cut work | **Part** | The spend cap is an operator setting and the user is told (pass). File reading has a hard limit of fix rounds and minutes that stops a read mid-task; that is against the rule as written and needs the owner's decision |
| K1 | Every migration is additive or backfills | **Part** | `pnpm run upgrade:check`, also a CI job: the oldest release builds a database with the demo data, this tree migrates it, and no table, column, row or wall rule may be lost. A new migration that drops or deletes fails it. No migration has landed between releases yet, so the upgrade itself changed nothing; the 237 older migrations were not reviewed one by one |
| K3 | Nothing deletes a user's rows | **Pass, with a note** | Every real row delete in server code (15, in 12 places) is on a reviewed list with its reason, and a check fails on a new one. The first count of 94 was mostly in-memory map deletes. Note: the owner's own "close my account" deletes every row of that account, on purpose |
| M4 | Web and phone match | **Not applicable here** | The phone app is a separate repo and not part of this release. The web app was walked at phone width |

Level 1 count: 11 pass, 7 part, 0 fail, 1 not applicable.

## Level 2: public release (47 more checks)

| Id | State | Note |
|---|---|---|
| A1 | **Pass** | `ARCHITECTURE.md` at the root; `scripts/check-docs.mjs` fails on a path in it that does not exist |
| A3 | **Part** | No file is unreachable (checked by an import walk; 4 exceptions listed with reasons). Unused exports are not checked |
| A7 | **Part** | Every setting is on one list and a check holds it. Files default to this machine's disk, which a strict reading of "no state on its own disk" does not allow; the hosted storage option exists |
| B2 | **Pass** | Recorded: 478 lines. To be recorded again each release |
| B4 | **Not proven** | Routes and tools have schemas. No test sends a malformed input to each |
| B6 | **Not proven** | |
| C1 | **Pass** | CI clones clean and runs with no keys |
| C3 | **Part** | See quality/CLAIMS.md: each README flow with a test is named; some have none |
| C4 | **Pass** | Three deliberate breaks, three red tests |
| C5 | **Part** | The name guard exists and the demo data is tested to be made up. The owner's own word list has not been run |
| C6 | **Fail** | No AI flow has a recorded real-model run. Everything proven here is proven without a model |
| C7 | **Pass** | |
| D1 to D6 | **Fail** | There is no eval set. This is the largest gap for an AI product |
| D7 | **Part** | The tool list is printed by a command and held inside the provider's limits by a build check. Descriptions are not reviewed against eval transcripts, because there are none |
| E1 to E4 | **Not proven** | The guards exist in code (figures the turn did not read are cut; "none" is checked against the turn's reads, which is tested). No eval case exercises them with a real model |
| E5 | **Not proven** | |
| F2 | **Pass** | `pnpm run tools:risk` prints all tools with their risk from the code; a build check fails if one that reaches outside does not wait for a yes |
| F6 | **Pass** | `model-query-role.test.ts`: as the reader role, a write and a table read are refused by the database, and another account's row is not visible. The in-process test database does not enforce the time limit, so the setting is what is proven |
| F1, F7 | **Not proven** | Each needs an eval case on a real model |
| G1 | **Pass** | |
| G2 | **Pass, with a note** | A read outside any scope gets zero rows, and a write is refused, by default (tested). Note: sign-in, timed jobs, public pages and webhooks are declared as crossing accounts as a group, listed in `server/_core/entryPoints.ts`; a missing scope inside one of those still reads every account. Moving each into its account's scope is level 3 work (G3) |
| H1 | **Pass** | Secret scan in CI over the whole history of this repo |
| H4 | **Part** | Check exists; the owner's sweep with his list is not done |
| I1 | **Pass, with one listed** | 0 critical, 1 high, listed in KNOWN_ISSUES.md with the reason |
| I2 | **Pass** | |
| J3 | **Part** | `PERFORMANCE.md`: dated figures for the app without the model, with the command. Model time and cost per turn are not measured (needs a key) |
| J5 | **Pass** | Health address proven in the Docker workflow. `hung-model-call.test.ts`: a call that never answers ends at its limit and is aborted. Logs are plain lines, not a structured format; recorded here as a limit |
| K2 | **Pass** | `UPGRADING.md`; the CI job `upgrade` runs its steps from the oldest release |
| K5 | **Pass** | Each `CHANGELOG.md` release names its rollback target. No deploy log exists because nothing is deployed |
| L1 | **Pass** | `quality/CLAIMS.md` maps each claim; `scripts/check-docs.mjs` fails on a README use-case bullet with no row |
| L2 | **Part** | Claims without proof were reworded or marked in this audit |
| L3 | **Pass** | The Docker workflow and a fresh-clone run |
| L4 | **Pass** | `scripts/check-settings-list.mjs` |
| L5 | **Part** | Every relative link is checked in the build. Outside links have not been fetched |
| L6 | **Part** | All files present after this audit added `CHANGELOG.md`. No named maintainer yet: that is the owner's to add |
| M1 | **Not run** | |
| N1 | **Part** | KNOWN_ISSUES.md lists every failing check in this audit. The private tracker has not been reconciled line by line |
| N2 | **Part** | |
| N3 | **Not done** | The owner's read |
| N4 | **Pass from now** | Fixed lines in KNOWN_ISSUES.md name their test |

## Level 3: enterprise ready (18 more checks)

None is claimed. Proven on the way: H6 for knowledge entries only (an erased entry's words are in no table of the account; an uploaded file is not erased). A8: three files are over 4,000 lines (`drizzle/schema.ts`, `server/routers.ts`, `server/chatRouter.ts`) with no split plan.

## Worst first: the order of work

Done since the first pass of this audit: the empty catch blocks (B5, in part), the delete review (K3), the import ratchet (A2, in part), the two missing tests (F3, F5), and the forgotten scope (G2, in part).

1. **G2, the rest.** Move each declared entry point to "find the account with one lookup, then enter its scope", starting with the timed jobs and the public share pages.
2. **B5, the rest.** Ten optional reads log a failure but still show an empty answer. Each needs its screen or reply to say what was not read.
3. **A4.** Prove the model-read reply and appraisal checks on a real model (needs a key).
4. **J2.** One real model run to finish it.
6. **D1 to D6, C6.** An eval set with recorded real-model runs. Needs a model key and a budget.
7. **A1, K2, J3.** The three missing documents, each from measurement, not from memory.
8. **More cuts.** The server is still about 215,000 lines. Front of house server code is switched off and has no screens; removing it is a product decision for the owner.

## What was not audited

- The 921 server files were not read one by one. This audit ran checks and read the places the checks pointed at.
- No accessibility run, no link check, no load test.
- Nothing was run with a real model key.

## Found on the way, not yet fixed

- Fixed: no-login procedures of switched-off modules could be called through `/api/trpc`. The module switch now answers "not found" for them, alone or inside a batch.
- A login with no account yet runs as the app's own login, declared, until onboarding makes its account.
- 33 comments in the code still point at internal planning files by path.
