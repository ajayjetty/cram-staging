# Build 9: lead and deal scoring (status 2026-12-05)

Worktree `OpenJetty-work/builds/b09-deal-scoring`, branch `build/b09-deal-scoring`, cut from Cram `main` at `b4c2ad7`. Pushed only to the private repo.

## What it does
Answers "which deals are likely to close?" and "which leads are likely to become deals?" from what was known at the time, never from data filled in after the outcome.
- `score_deals` (engine `server/dealScoring.ts`, history `server/verticals/realestate/dealScoringData.ts`) and `score_leads` (`server/leadScoring.ts`, `server/verticals/realestate/leadScoringData.ts`). Both are read-only: they write nothing.
- Every input is read as of a moment: a finished deal is learned from as it stood 14 days after opening, and only if it was still open then. Its outcome and closing date are never inputs. A lead is read as it stood 14 days after it was added; it counts as converted when first put on a deal within 60 days.
- Logistic regression, fitted on the older 75% of finished records and judged on the newest 25%. It scores nothing unless its ranking beats a coin by more than chance (lower 95% bound above 0.5) and beats the base rate's error. When it declines, the answer says why.

## Where it stands
| Item | State |
|---|---|
| Built | Yes, on Cram `main` |
| Free tests, made-up data | Pass (see below) |
| Real-data test | Not run. No licensed real deal or CRM data found yet |
| AI (real-model) test | Not run. Needs a paid run through the controller |
| Hand test | Not done |
| Open or closed | Open: real-data proof missing |

## Tests (free, made-up data only)
Last recorded run 2026-12-04 (Cram `STATUS.md`); not rerun in this worktree.
- `tests/design/deal-scoring.test.ts` (6 cases): plants an early real signal and a late leak. The model finds the signal, not the leak; declines on 19 or more of 20 random no-signal histories; later records leave the as-of facts unchanged.
- `tests/design/lead-scoring.test.ts` (4 cases): early tasks as the signal, an email and notes added after conversion as the leak. Uses the tasks, not the leak; declines on 19 or more of 20 no-signal histories.
- `tests/lifecycle/deal-scoring.test.ts` (2 cases) and `tests/lifecycle/lead-scoring.test.ts`: the tools on an account's own records. Too little history gives "No deal is scored"; with enough, the open deal with early showings ranks first; nothing is written either way.
- Run: `pnpm run test:design` and `pnpm test`, through `run-heavy.sh`, one at a time.

## Known limits
- The demo account has too little history to score.
- A lead that becomes a deal in its first two weeks cannot be learned from.

## What is next
1. Write the pass rule for the real-data proof before reading any data.
2. Look on disk for licensed public deal or CRM data. Any download needs Ajay's yes through the controller.
3. Run the proof as a free check, record the result in Cram's METRICS file, pass or fail.

## What only Ajay decides
- Any download of outside data, and which licence is acceptable.
- Any paid real-model test (command and cost go to the controller first).
- Merging into the product and anything going public.
