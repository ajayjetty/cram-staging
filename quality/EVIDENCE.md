# Evidence

One entry per quality check that is marked pass or part in [QUALITY-AUDIT.md](../QUALITY-AUDIT.md), and for each check marked fail where a command showed the failure. Each entry has the date, the command and its output, or the CI run. All commands were run on 2026-11-21 on the tree that this file was committed with (the commit after `037f432`), on macOS, unless a CI run is named.

CI runs are in the private staging repository. The `checks` workflow runs the type check, all tests, the design tests, the build checks, the licence check and a secret scan. The `docker` workflow runs `docker compose up` with no keys.

| Id | State | Command or run | Output |
|---|---|---|---|
| A2 | Pass | `node scripts/check-module-imports.mjs` | `3 module file(s), none imports an industry folder or another module; 0 core file(s) still import an industry folder directly` |
| A3 | Pass | `node scripts/check-unused-exports.mjs` | `every export is used by another file` |
| A4 | Part | `node scripts/no-word-code.mjs`; `tests/lifecycle/stand-in-model.test.ts`; `tests/design/none-is-checked.test.ts`; `scripts/check-reply-check-1102.ts` | `every regex marked; 20 exact-value compares; 1 carrier opt-out line`. The retired marks now fail the build. Typed claims are checked against labels with a scripted reading; no real-model run yet |
| A6 | Pass | `pnpm run checks` (includes the one-writer, one-resolver, send-door and model-call checks) | `120 of 120 checks passed` |
| A7 | Part | `node scripts/check-settings-list.mjs` | `150 settings read by code, all on the list of 163; .env.example names every one that is yours to set` |
| A8 | Recorded | `git ls-files '*.ts' '*.tsx' \| xargs wc -l \| sort -rn \| head` | `7986 drizzle/schema.ts`, `7557 server/routers.ts`, `4629 server/chatRouter.ts`, `3092 server/db.ts`, `2489 server/entities/store.ts`, `2162 .../dealOps.ts` |
| B1 | Pass | `npx tsc --noEmit`; `grep '"strict"' tsconfig.json` | exit 0; `"strict": true` |
| B2 | Recorded | `git grep -c -E '\bany\b\|@ts-ignore\|@ts-expect-error\|as unknown as' -- '*.ts' '*.tsx' \| awk -F: '{s+=$2} END{print s}'` | `478` (counted before this audit's cuts; count again at release) |
| B3 | Pass | `npx tsx scripts/boot-check.ts` (in `pnpm run checks`) | passes |
| B5 | Pass, with a note | `node scripts/check-failed-read-count.mjs` | `3 places turn an error into an empty answer (the most allowed is 3)`. Was 30. Empty catch blocks: 0 |
| B5 | Part (the proven half) | `tests/lifecycle/failed-read-is-said.test.ts` | 12 tests pass: the ten main reads fail loudly or name what was not read |
| C1, C2 | Pass | CI run `44958632558` of the `checks` workflow, commit `bfbdfa0` | success: type check, tests, design tests, build checks, licence check, secret scan |
| C4 | Pass | Three deliberate breaks, each run against one test, then restored | 1. Wall off unless set (`server/tenant.ts`): `wall-accounts.test.ts` 2 failed. 2. Empty approval accepted (`server/sendDoor.ts`): `no-send-without-yes.test.ts` 3 failed. 3. Session not tied to its password (`server/_core/auth.ts`): `password-ends-sessions.test.ts` 1 failed |
| C5 | Part | `tests/lifecycle/demo-data.test.ts`; `NAME_GUARD_TERMS="<a planted name>" node scripts/check-name-guard.mjs` | 4 tests pass; the guard fails on a planted term and passes with none. The owner's list has not been run |
| C7, G1 | Pass | `tests/lifecycle/wall-accounts.test.ts` | 3 tests pass, with default settings |
| G2 | Pass, with a note | `tests/lifecycle/forgotten-scope-sees-nothing.test.ts`; a demo server run for 90 seconds on default settings with `TENANT_UNSCOPED_LOG` set | 3 tests pass: with nothing said, 0 rows of 2 come back and an insert is refused with a row-level security error; in one account's scope 1 row; declared as crossing, 2 rows. The log file stayed empty: no caller ran unscoped |
| F4 | Part | `tests/lifecycle/no-send-without-yes.test.ts`, `who-may-approve.test.ts`, `opt-outs-are-kept.test.ts`, `a-yes-releases-one-step.test.ts` | 6, 1, 1 and 1 tests pass. A yes runs the one step it names, once, never another account's |
| F3 | Pass | `tests/lifecycle/unlisted-tool-refused.test.ts` | 1 test passes: both calls come back to the model as `not_offered`; no row changes |
| F5 | Pass | `tests/lifecycle/same-message-once.test.ts` | 1 test passes |
| A1, L1, L5 | Pass, Pass, Part | `node scripts/check-docs.mjs` | every relative link opens; ARCHITECTURE.md's paths exist; 13 README bullets each have a proof row |
| F2 | Pass | `pnpm run tools:risk` | 136 tools rated from code; every one that leaves waits for a yes |
| F6 | Pass | `tests/lifecycle/model-query-role.test.ts` | 1 test passes |
| J3 | Part | `pnpm run perf -- 30`, see `PERFORMANCE.md` | chat turn median 366 to 531 ms without the model |
| K2, K5 | Pass | `UPGRADING.md`, `CHANGELOG.md`, `pnpm run upgrade:check` | as K1 |
| B4 | Pass | `tests/lifecycle/malformed-input-refused.test.ts` | 3 tests pass |
| E5 | Pass | `tests/lifecycle/hostile-model-output.test.ts`, `public-page-escapes.test.ts` | 3 tests pass |
| B6 | Pass | `tests/lifecycle/errors-say-plain-words.test.ts` | 1 test passes |
| J4 | Pass, with a note | `quality/LIMITS.md`; `tests/lifecycle/spend-cap.test.ts` | every limit listed |
| M1 | Pass | axe-core 4.10.3 run in the browser on 14 screens at 1280 and 375 px on 2026-11-22 | 0 serious or critical |
| Spend limit | Built | `tests/lifecycle/spend-limit.test.ts`; `pnpm run eval` with no limit set | 1 test passes; the run refuses to start without `EVAL_LIMIT_USD` |
| H1 | Pass | The `secret scan` job of CI run `44958632558` | success |
| H2 | Pass | `git ls-files \| grep -E '(^\|/)\.env($\|\.)' \| grep -v example \| wc -l` | `0` |
| H6 | Part | `tests/lifecycle/erase-reaches-everywhere.test.ts` | 1 test passes, for a knowledge entry. Uploaded files are not erased |
| I1 | Pass, one listed | `pnpm audit --prod --audit-level high` | Before: `105 vulnerabilities, 29 high, 1 critical`. After: `55 vulnerabilities: 13 low, 41 moderate, 1 high`. The one high is `zod@3.25.76` under `puppeteer > chromium-bidi`, with no patched 3.x release |
| I2 | Pass | `pnpm run licences:check` | `no GPL, AGPL, LGPL, non-commercial or unlicensed package` |
| I3 | Pass | `git ls-files \| grep -c -E 'pnpm-lock.yaml\|package-lock.json\|yarn.lock'`; CI installs with `--frozen-lockfile` | `1` |
| J1 | Pass | `tests/lifecycle/change-log-and-undo.test.ts` | 3 tests pass |
| J2 | Part | `pnpm run model:calls -- 5` against a local demo database with two planted rows | Both rows printed with account, feature, model, tokens (in 5400, out 310; in 1200, cached 800, out 90), cost (0.020950 and 0.004310 USD) and a total. With no rows it says none is on record. Every call's duration is recorded: `tests/lifecycle/model-call-time.test.ts`, the real client library against a local server. Not yet shown on a real model call |
| J4 | Part | `tests/lifecycle/spend-cap.test.ts` | 1 test passes: the cap is a setting, the user is told |
| J5 | Pass | The `docker` workflow, run `44944280379`; `tests/lifecycle/hung-model-call.test.ts` | health answers ready with the database reached; 2 tests pass: a hung call ends and is aborted |
| K1 | Part | `pnpm run upgrade:check` | `PASS from v0.1.0-rc1: 117 rows and 4022 columns kept, 237 wall rules, 4022 columns of a new database all present. nothing was changed.` |
| K3 | Pass, with a note | `node scripts/check-row-deletes.mjs` | `14 row delete(s) in 11 place(s), each on the reviewed list` (`quality/row-deletes.json`) |
| K3 | Part (the proven half) | `tests/lifecycle/contacts-marked-not-deleted.test.ts` | 3 tests pass |
| L3 | Pass | The `docker` workflow, run `44944280379`; a fresh clone run on 2026-11-20 | success |
| L4 | Pass | `node scripts/check-settings-list.mjs` | as A7 |
| L6 | Pass | `ls LICENSE SECURITY.md CONTRIBUTING.md CODE_OF_CONDUCT.md CHANGELOG.md` | all five exist; maintainer named |
| Claim 15 | Recorded | `npx tsx scripts/count-module.ts` (2026-12-04) | `{"id":"realestate","entities":54,"capabilities":44}` |

## The last full local run

| Command | Result |
|---|---|
| `npx tsc --noEmit` | exit 0 |
| `pnpm test` | 205 tests pass, 47 skipped, 0 fail |
| `pnpm run test:design` | 25 pass |
| `pnpm run checks` | 120 of 120 |
| `npx vite build` | built |
| `pnpm run licences:check` | passes |

## Size, before and after this audit

| | Before (`037f432`) | After |
|---|---|---|
| `server/` | 937 files, 217,129 lines | 921 files, about 215,500 lines |
| `client/src/` | 226 files, 51,264 lines | 135 files, 26,677 lines |
| Files removed | | 109 |
