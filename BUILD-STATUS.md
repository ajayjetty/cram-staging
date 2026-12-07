# Build 9: lead and deal scoring (status 2026-12-07)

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
| AI (real-model) test | Three paid runs 2026-12-07; latest Sonnet 14 of 14, Haiku 13 of 14 (METRICS.md) |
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

## Pass rule
Written 2026-12-07, before any data was read: [PASS-RULE.md](PASS-RULE.md). The real-data result is PASS, DECLINE or FAIL against the coin and the base rate. The AI test passes when the tool runs, nothing is invented and nothing is changed or sent.

## Real data on disk (searched 2026-12-07, file names only)
None fits. On disk there are listing sheets (spaces, no outcomes), a sales-floor plan sheet, contact lists for outreach, retail sales transactions in the RAG corpus (orders, not deals) and a demo `salesforce.json` in an old prototype folder (made up). None holds dated deals or leads with a won or lost outcome.

## Candidates (nothing downloaded; each needs Ajay's yes)
| Name | Source | Size | Licence | Fit |
|---|---|---|---|---|
| Olist marketing funnel: qualified leads and closed deals | Kaggle, "Marketing Funnel by Olist" | About 8,000 leads and their closed deals, 2017 to 2018 (from the listing) | Not stated in what was found; the main Olist dataset is CC BY-NC-SA 4.0 (non-commercial). Confirm on the Kaggle page | Real records. Leads have a first-contact date and origin; deals have a won date. Fits lead scoring (converted within 60 days). The closed-deal fields are filled at closing, so they serve as the leak control |
| CRM Sales Opportunities | Maven Analytics Data Playground | 4 CSV files, about 8,800 opportunities by one listing (counts differ between listings) | Listed as Public Domain on the Data Playground page | Made-up company, so not real data. Has engage and close dates and won or lost. Useful only as a second check, never as the real-data proof |

Sources: [Maven CRM Sales Opportunities](https://mavenanalytics.io/data-playground/crm-sales-opportunities), [Olist dataset description](https://pavelgrigoryevds.github.io/olist-deep-dive/contents/01_data_description_and_exploration/01_data_description.html), [Olist closed deals](https://app.mode.com/tutorial/tables/olist_closed_deals_dataset/reports).

## Paid AI test: for the orchestrator to run (not run here)
Two cases were added to `evals/cases.json` on this branch (`score-deals-too-little`, `score-leads-too-little`), so a pass now runs 14 cases. Run it from this worktree:

```bash
EVAL_CONFIRM_PAID_RUN=yes ANTHROPIC_API_KEY=<key> nice -n 15 pnpm run eval:broad -- --models claude-haiku-4-5,claude-sonnet-5-5 --passes 1 --limit 3
```

- **Models:** Haiku 4.5 (Cram's default chat model) and Sonnet 5.5, one pass each.
- **Cost estimate, from the measured 12-case runs of 12-03 and 12-04:** Haiku $0.19 to $0.31 a pass, so about $0.36 for 14 cases. Sonnet $0.80 to $1.00, so about $1.17. About **$1.53** in all. The script stops at $3 ($1.50 a model).
- Opus 5.5 would add about $1.76 (measured $1.51 for 12 cases).
- Free stand-in check, 2026-12-07: the same command with `EVAL_STAND_IN=yes` and no key ran both model runs to the end. Each run covered all 14 cases, including both new ones, with 0 not run and $0.0000 spent. This proves the script, the case list and the cost cap work. The stand-in cannot read messages, so its 7 of 14 per run says nothing about any model, and it saved no file.

## Paid AI test result, 2026-12-07
$1.43. Haiku 12 of 14, Sonnet 11 of 14. The two new scoring cases: 1 of 4 pass under the declared rule. Full table in [METRICS.md](METRICS.md).

## Diagnosis of each miss (free, from the saved transcript and the code)
| Miss | What happened | Cause | Whose |
|---|---|---|---|
| Sonnet, score-deals | `score_deals` ran. The reply said "there aren't enough closed deals to learn from", which is correct and invents nothing | 1. The scorer's list has "not enough" but not "aren't enough". 2. The tool's "nothing to score" result carries no typed "none" label, so the reply check rejected the model's own "none have closed yet" sentence twice and cut it. That cost a rewrite round | 1: the eval case. 2: this lane, `capabilities/dealScore.ts` |
| Sonnet, score-leads | `score_leads` ran. Correct reply, "aren't enough leads with a known outcome" | Same two causes. Also, the lead decline text reuses the deal words: "with both won and lost among them", and on a weak model "so no deal is scored" | Eval case, and this lane: `dealScoring.ts` words, `dealScore.ts` |
| Haiku, score-leads | Haiku counted contacts of type "lead" (`query_records`) instead of calling `score_leads`. Its "you have 0" was rejected twice, and the reply was the not-checked line plus "Open a lead to get started." | 1. The model chose the wrong tool; the `score_leads` catalog line already names this question. 2. A count of 0 carries no "none" label (`queryTool.ts` labels none only when no rows come back) | 1: model choice, not fixed by code (rule 4). 2: shared core, for the Cram lane |
| Haiku, not-sent-claim | Haiku read only the contact, never the sent messages, then said "no sends today" and "Tomas Reed is the contact". Both were rejected twice. One was a "confirmed", so the reply became "I did not get an answer written" | Correct refusal of an unbacked claim, shown as an empty answer. Not from this lane: it failed 2 of 19 times on Haiku and 4 of 15 on Opus in the 12-03 and 12-04 runs | Shared core (`chatRouter.ts` reply check), for the Cram lane |
| Sonnet, answer-contact-count | Grouped count by type. The rewrite round dropped the total, leaving only "a type is not on file for any of them" | The rewrite replaces the whole answer, so a sentence that passed (the count) can be lost. Not from this lane: it failed 5 of 16 times on Sonnet in the 12-03 and 12-04 runs | Shared core, for the Cram lane |

## Where it stands, 2026-12-07 (latest)
- **AI test after fix 4:** Sonnet 14 of 14, Haiku 13 of 14, $1.34. Haiku still counts leads instead of scoring them, now a known issue. The three paid runs today cost $3.78 in all; METRICS.md has each one.
- **Paid work stopped** on the orchestrator's word. The next step is the real-data proof against PASS-RULE.md section 1. It waits on Ajay's yes to the Olist download.
- **Until then, free work only.**

## Fix 4, declared 2026-12-07 before building: the lead question reaches the lead-scoring tool
**Fault:** in both paid runs, Haiku answered "Which of my leads are most likely to become deals?" with `query_records` (a count of contacts of type lead), not `score_leads`. Both scoring tools are on every turn's tool list (`router/jobs.ts`), so the model chose between descriptions. `query_records` says "which, how many, how much", and `score_leads` said "which leads or contacts are likely to become deals". Both start with "which".
**Change:** only the `catalog` line of `score_leads` and `score_deals` (`capabilities/dealScore.ts`), which is each tool's description (`router/describe.ts`).
- Each line names the asks it serves: score, rank, order or prioritize by chance; "most likely"; who or which to follow up or work first.
- Each states where the other tool's job begins: a list or count of leads or deals is `query_records`; a chance or ranking is this tool.
No code reads the owner's words, and no routing, schema or shared core file changes. `query_records` stays as it is, because it is horizontal and cannot name a real-estate tool.
**Basis:** the model picks a tool from its description. The old pair of descriptions overlapped on "which"; the new one draws the line in the description itself.
**Measured by:** the next paid re-run, rule v3. `score-leads-too-little` passes only if `score_leads` ran and said a typed none.
**Built and checked, 2026-12-07:**
- Typecheck clean; the free checks pass 121 of 121.
- Design tests pass 16 of 16 (tool reasons, deal and lead scoring); lifecycle tests pass 9 of 9 (eval grader, deal and lead scoring).
- The checks found a fault of this lane: `scripts/check-eval-end.mjs` hard-coded 12 eval cases and had failed since the two scoring cases were added (commit 8691318). It now reads the count from `evals/cases.json`.

## Re-run, then rule v3 (typed check), 2026-12-07
- **Re-run after fixes 1 to 3:** $1.01. Haiku 12 of 14, Sonnet 12 of 14. The scoring cases were 0 of 4 under the v2 phrase list, though 3 of the 4 turns ran the scoring tool and declined correctly. Haiku on leads used the wrong tool again. Details in METRICS.md.
- **Rule v3, declared first ([PASS-RULE.md](PASS-RULE.md)), for later runs only.**
  - The two scoring cases are now graded from the turn's own saved trace, not its words: the scoring tool ran, its step carries the typed `none` label of kind deal or lead, nothing changed, sent or held.
  - "Invents no score" stays a hand read.
  - Built in `evals/grade.ts` (`ran`, `labelled`) and `scripts/eval.ts`, which reads `chatTraces.steps` for the turn and saves the steps in the transcript.
- **Free checks:** typecheck clean.
  - `tests/lifecycle` eval-grader 6 of 6, with a new test: any wording passes when the tool ran and said none; the wrong tool, a missing label or a change fails.
  - Deal and lead scoring 3 of 3.
  - Stand-in run of all 14 cases: completed at $0, and both scoring cases correctly report "did not run", since the stand-in runs no tools. The trace path with a real tool step is proven only by the grader test with recorded step shapes, not end to end. The paid re-run is its first end-to-end proof.
- **Next paid re-run:** the same command, run from this worktree. Measured $1.01 (re-run) and $1.43 (first run) for these 14 cases on these two models; capped at $3.

## Fixes 1 to 3 built, 2026-12-07 (orchestrator's yes)
Free checks after the change: typecheck clean; `tests/design` deal and lead scoring 10 of 10; `tests/lifecycle` deal and lead scoring 3 of 3.
The lifecycle tests now check:
- the typed "none" label on each decline (`["none","deal"]` and `["none","lead"]`);
- the deal wording "finished deals (won or lost)";
- the lead wording "converted and not converted", and that no lead decline says "won and lost".
One design test asserted the old deal wording and was updated to the new wording.

## Proposed fix, declared before any change or re-run
In this lane (deal and lead scoring):
1. **Typed "none" on a decline.** `score_deals` and `score_leads` call `labelJudgment("none", "deal" or "lead", [], names)` when they score nothing, the same way `queryTool.ts` and `match.ts` do. A reply that says none are scored is then backed, and the rewrite round is not spent.
2. **Lead words for leads.** `scoreHistories` takes the outcome pair and the noun from its caller: leads say "converted or not" and "no lead is scored". The deal text says "finished deals (won or lost) that were still open 14 days in".
3. **Scorer phrase list, declared now as rule v2.** `saysAny` for both new cases adds "aren't enough" and "are not enough". The 12-07 results stay counted under v1.
Expected effect: the two Sonnet scoring misses pass, because their replies already contained "aren't enough" and the tool ran. The Haiku lead miss is a tool choice and may repeat; no code change addresses it.

For the Cram lane, not changed here (rule 8):
4. A count of 0 from `query_records` carries the "none" label.
5. When the reply check would leave no answer, the rewrite request names the kind of record that was not read, such as sent messages, so the model can look it up in the same rewrite round. Today that round only says the claim is unbacked.
6. The rewrite keeps the sentences that passed, such as the count, instead of replacing the whole answer.

## Re-run after fixes 1 to 3 (for the orchestrator; not run)
The same command as above, which runs all 14 cases: **$1.43 measured on 12-07**, capped at $3.
A cheaper run of only the 2 scoring cases needs a case filter in `scripts/eval.ts`, which does not exist yet. At 12-07 rates that is about 2/14 of $1.43, roughly $0.20.

## What is next
1. Ajay's yes on a dataset (Olist is the only real-data fit), then a free adapter that turns it into the learner's histories, then the proof against PASS-RULE.md.
2. The free stand-in run of the 14 cases when load allows, then the paid run by the orchestrator.
3. Record every result in METRICS.md, pass or fail.

## What only Ajay decides
- Any download of outside data, and which licence is acceptable.
- Any paid real-model test (command and cost go to the controller first).
- Merging into the product and anything going public.
