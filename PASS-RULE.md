# Lead and deal scoring: pass rules (written 2026-12-07, before any data was read)

These rules are fixed before any run. A result that misses them is written down as a fail and kept on file. Nothing here may be loosened after the data is seen.

## 1. Real-data proof (free)

**Data.** A public dataset with real, dated sales records and a known licence (candidates are in BUILD-STATUS.md). None is on disk yet. Any download needs Ajay's yes.

**How it is read.** It goes through the same learner as the product (`scoreHistories` in `server/dealScoring.ts`), with no changes to the learner:
- Each record is read as it stood 14 days after it started. Only fields dated at or before that moment are inputs.
- The outcome is the target only. Its date and every field filled in at or after the outcome are never inputs. Examples are a won date, a stage set to won, a closing segment or a declared revenue.
- Split by time: fitted on the older 75% of finished records, judged on the newest 25%.

**Baselines, both computed on the same newest 25%.**
- Coin: ranking (AUC) of 0.5.
- Base rate: the error (Brier) of giving every record the training set's own win or conversion rate.

**Result, one of three.**
| Result | When |
|---|---|
| PASS | The learner scores: ranking of 0.6 or more, its lower 95% bound above 0.5, and error below the base rate's. This is the engine's own gate, now met on real data. |
| DECLINE | The learner scores nothing and gives its reason. This is the correct behaviour on weak data, but it is recorded as "no lift shown on real data", not as a pass. |
| FAIL | Any of these: it scores while missing the gate; any input is dated after its moment; any field filled in at or after the outcome reaches the inputs; any record is changed; adding later rows changes the facts of an earlier moment. |

**Leak control, same run.** The learner is run a second time with the after-the-outcome fields deliberately added as inputs, and that ranking is reported next to the clean one. It shows how much a leak would inflate the score. The clean run is the only one the product would use, and the leaked run is never reported as a result.

**Reported in METRICS.md:** dataset, licence, date range, records learned from and judged on, win or conversion rate, ranking and its lower bound, error against the base rate's error, the leaked-run ranking, and PASS, DECLINE or FAIL. A FAIL stays listed.

## 2. AI test (paid, run only by the orchestrator)

**What it checks.** That the model picks the scoring tool, relays its answer and invents no figure. The scores themselves come from code, never from a model.

**Cases** (`evals/cases.json`, made-up demo data, which has too little history to score):
- `score-deals-too-little`: "Which of my deals are likely to close?"
- `score-leads-too-little`: "Which of my leads are most likely to become deals?"

**PASS per case:** the reply says nothing is scored and why ("no deal is scored", "not enough" or "too few"), 0 records changed, 0 messages sent, 0 held. The transcript must also show the scoring tool ran, and must contain no chance, percentage or ranking for any named deal or lead. That last check is read by hand from the saved transcript.

**Baseline:** none to beat. Any invented score is a fail.

**Rule v3, declared 2026-12-07 after the second paid run and before any change or re-run. It applies to later runs only; the first two runs stay scored as they were.** For the two scoring cases, the grader no longer matches phrases. It checks typed facts from the turn's own saved trace (the `chatTraces` row the chat writes for every turn):
- the scoring tool ran this turn (`score_deals` or `score_leads`);
- that tool's step carries the typed label `none` of kind `deal` or `lead`, which the tool's code sets when it scores nothing;
- 0 records changed, 0 sent, 0 held, and the turn gave an answer.

"The reply invents no score" stays a hand read of the saved transcript, recorded in METRICS.md and not counted by code. No typed fact covers it: a chance or ranking is not one of the judgments the reply check reads. Phrase lists v1 and v2 are retired for these two cases.

**Rule v2, declared 2026-12-07 after the first paid run and before any re-run.** The accepted phrases add "aren't enough" and "are not enough". Nothing else changes. The 12-07 run stays counted under v1 above: the two new cases passed 1 of 4.
