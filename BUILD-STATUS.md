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

## What is next
1. Ajay's yes on a dataset (Olist is the only real-data fit), then a free adapter that turns it into the learner's histories, then the proof against PASS-RULE.md.
2. The free stand-in run of the 14 cases when load allows, then the paid run by the orchestrator.
3. Record every result in METRICS.md, pass or fail.

## What only Ajay decides
- Any download of outside data, and which licence is acceptable.
- Any paid real-model test (command and cost go to the controller first).
- Merging into the product and anything going public.
