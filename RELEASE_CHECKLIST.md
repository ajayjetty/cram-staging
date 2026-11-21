# Release checklist

Fill this in for every release. A box is ticked only when the thing was run and seen, with the date and who ran it. Nothing is published until every box in "Must" is ticked and the owner has said yes.

Release: **0.1.0** (first public release). State on 2026-11-21: not published.

## Must

| Check | How | State |
|---|---|---|
| No history from the private repo | The public repo is created empty and filled from this folder's files | Not done (publishing is the owner's step) |
| Real-name sweep | The owner runs `NAME_GUARD_FILE=<his list> pnpm run names:check` | Not done (only the owner holds the list) |
| Secret scan | A secret scanner over the whole folder | Done 2026-11-20, 0 findings. Run again on the day |
| Licence check | `pnpm run licences:check` | Done 2026-11-20, passes |
| Account wall on by default, tested | `pnpm test` (`wall-accounts.test.ts`) | Done, passes |
| Nothing sent without a yes, tested | `pnpm test` (`no-send-without-yes.test.ts`) | Done, passes |
| One command, no keys | Fresh clone, `pnpm install --frozen-lockfile`, `pnpm demo`, sign in | Done 2026-11-20 on one machine |
| Tests that ship are green | `pnpm test`, `pnpm run test:design`, `pnpm run checks`, `pnpm check` | See STATUS.md for the last run |
| Hand test | The owner follows `MANUAL_TEST.md` start to finish | Not done by the owner. Walked by the build session at desktop and phone width on 2026-11-21 |
| Known issues current | `KNOWN_ISSUES.md` re-read against the code | Done 2026-11-21 |
| Demo data is made up | `pnpm test` (`demo-data.test.ts`) | Done, passes |
| Keys rotated | Any key that ever touched a commit of the private repo | Not done (the owner's accounts) |

## Should

| Check | How | State |
|---|---|---|
| Docker path | The `docker` workflow | Done 2026-11-21 on Linux, green |
| Checks workflow | One green run on GitHub | Done 2026-11-21 |
| A run with a real model key | Part 7 of `MANUAL_TEST.md` | Not done |
| Second machine | The one-command path on a different computer | Done in part: install, tests and the Docker path ran on GitHub's Linux machines |
| README read by someone new | They get to a signed-in demo with no help | Not done |

## On the day

1. Run every "Must" check again and write the date.
2. Create the public repo empty. First commit is this folder's files. Add the description, topics and the MIT licence.
3. Tag the release.
4. Publish the launch post (`docs/blog/launch-post-draft.md`, after the owner's edit).
5. Submit the listings.
6. Watch issues for a week. Answer each inside the stated time.

## After

- Tag every change. Re-test the one-command setup on each release.
- Keep `KNOWN_ISSUES.md` and `STATUS.md` current.
