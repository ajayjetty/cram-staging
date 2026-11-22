# Every limit on a user's work

QUALITY.md J4: a limit is a setting the operator chooses, the user is told, and work is never lost to it.

| Limit | Setting | When it is reached |
|---|---|---|
| Spend per account per month | The spend cap setting | The turn is refused and the user is told (`tests/lifecycle/spend-cap.test.ts`) |
| Fix rounds of a file read | `UPLOAD_FIX_ROUNDS_MOST`, default 3 | The best read so far is kept, the file is held for review, the user is told |
| Fix minutes of a file read | `UPLOAD_FIX_MINUTES_MOST`, default 12 | The same |
| A model call that never answers | Fixed, 5 minutes | Ended with an error (`tests/lifecycle/hung-model-call.test.ts`) |
| A model-written query | Fixed: 5 seconds, 500 rows | Refused, or the rows say more are on file |
| A chat turn's time and cost | `CHAT_TURN_SECONDS`, `CHAT_TURN_USD` | Warned and logged; the turn goes on |

Decision recorded 2026-11-22: the file-read limits stay as settings with their defaults, because an uncapped repair loop spends the owner's money with no end.
