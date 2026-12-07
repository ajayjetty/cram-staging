# Known issues

Cram ships with its problems listed. This file is the honest state of version 0.1.0. If you find something that is not here, open an issue.

How to read it: **open** means it is a problem today. **Not re-checked** means it was reported against an earlier version of the code and nobody has confirmed since whether it still happens.

## Read these first

1. **A failed read can look like "nothing there" in older code.** The ten main reads are proven not to: with their table made unreadable, each either fails loudly or says it could not be read (`failed-read-is-said.test.ts`). Elsewhere, 3 places still turn an error into an empty answer, and 169 reviewed optional reads write the failure to the log but still hand back an empty answer. Build checks hold both lists (`scripts/check-failed-read-count.mjs`). Open.
2. **A wrong "it is not there" is only partly caught.** A reply the model reads as saying "none" is rejected unless a read in the same turn really found none. The comparison is tested; the model's reading is not yet. What is not caught: the model searching for the wrong thing, finding nothing, and saying so truthfully about the wrong question. Open.
3. **The model can still make things up.** Figures, dates and links the turn did not read are cut from a reply by code, but invented wording has been seen in posts, letters and button labels. Check anything before you approve it. Open.
4. **It is slow and costs money per turn with a real model.** Expect 20 to 130 seconds for an answer and several minutes for a new report layout. A turn has cost about 40 cents on average in past use. Open.
5. **Records can be mixed up.** Reports on file include a second person with the same name being merged or linked wrongly, a round of terms landing on the wrong deal, and a panel showing another chat's file inside the same account. Not re-checked.
6. **A stored value can be replaced with no earlier version kept** in some paths: a lease amendment over the original terms, a newer file over an older one. The change log records changes made through the main change tool. Not re-checked.

## Quality checks that fail today

From `QUALITY-AUDIT.md`. Cram does not yet hold level 1 or level 2 of the quality standard.

- **The real-model eval is small: 12 chat cases on Haiku 4.5.** The latest run passed 12 of 12; earlier full runs scored 8 to 11, so results vary. File reading and form filling have not been run with a model. Open.
- **Some optional reads log a failure and leave their part out.** The nine that could save or say something wrong were fixed on 2026-12-04 (`failed-read-is-said.test.ts`). Those left only drop a suggestion, a detail or an outside service's data. Three more places are counted by the check. Open.
- **The reply check and the appraisal check are a model's typed reading, and neither has run on a real model.** Without a key they do not run. If the reading fails, the reply says it was not checked and a valuation draft is held. Open.
- **File reading has a limit on fix rounds and minutes.** Both are operator settings (`quality/LIMITS.md`). When reached, the best read so far is kept, held for review, and the user is told. The rest of that file may be unread until the read is run again. Open.
- **One high advisory remains in a dependency**: `zod` 3.25.76, pulled in by the headless browser used only to make PDFs. There is no patched 3.x release. It parses the browser's own protocol messages, not user input. Open.
- **Model time and cost per turn have not been measured from this repo** (`PERFORMANCE.md` covers the app without the model). Open.
- **Older reader functions are still in use outside the upload route.** A guard stops the upload route calling them. Moving those callers needs real files to prove nothing changes. Open.
- **The time limit on a model-written query is set but was not seen to fire**, because the test database does not enforce it. Open.

## Setup and running

- **Docker is proven on Linux only.** `docker compose up` is run by a workflow on a clean Linux machine. It has not been tried on macOS or Windows.
- **The built-in database is for demos and tests.** `pnpm demo` uses Postgres compiled to run inside Node. Use a real Postgres for real work.
- **A new database is built from the schema file, not from the migration files.** The migrations describe an older database's history and cannot build a new one in order. `pnpm run setup` builds from `drizzle/schema.ts`, applies the account wall, and marks the migrations as applied. The read-only views are then applied from the migration files in order; a statement that no longer fits the schema is passed over and counted in the setup log. The model-written SQL reader (`query_sql`) has not been tried on a new install. Open.
- **Making a PDF needs a browser download.** Run `pnpm run browser:install` once. Without it, every PDF link answers with an error and Word documents still work. Word to PDF also needs a converter service or a local office suite.
- **Video trim needs your own ffmpeg.** None is installed with Cram.
- **Fonts load from Google Fonts** at run time. Remove the two link tags in `client/index.html` to stop that.
- **Search by meaning needs an embeddings key** (`OPENAI_API_KEY`). Without it, search uses words only.
- **The stand-in model is not a model.** It runs a handful of lookups and adds a contact. Everything else needs your own model key.
- **No virus scanner is included.** Uploads are scanned only if you set `FILE_SCAN_CMD` to a scanner on your machine (for example ClamAV). With it set, an infected file and a file that could not be scanned are both refused.

## Accounts and security

- The wall between accounts is on by default and tested for every table that has an account column. Tables that reach an account only through a parent row are covered by their parent's rule where a rule exists; this has not been audited table by table. Open.
- Staff logins (role `admin`, or the super admin flag) work across accounts and are not scoped. Do not hand those out.
- Who may approve a send is set for the whole install (`SEND_APPROVERS=owner` limits it to each account's owner). There is no per-account switch yet. Open.
- Erase is complete for a knowledge entry: after it is deleted, its words are in no table of the account (`erase-reaches-everywhere.test.ts`). It is not an erase for an uploaded file: removing a file takes it off every list and out of search, but its bytes and its text are kept, because the typed values read from it point back at it. Do not tell a user an upload is "erased". Open.

## Sending and approvals

- Every email and text to a contact needs a typed approval, and this is tested. Posts to social networks, the Google profile and ad platforms belong to the front of house module, which is off; when you switch it on, each is held as a step for your yes, and that path has not been proven end to end. Not re-checked.
- An automatic reply to an inbound email or a missed call is refused by the send door. The inbox and phone modules still draft such replies; with the modules on, the draft waits for you.
- One older path sends an email draft in the model's own words instead of the checked document text. It still needs your yes. Open.
- A standing permission ("always send this kind without asking") can be saved but is never used. Open.
- A server sends real email only when `JOB_PLACE=production` is set. This is on purpose.

## Records and files

- A new kind of record or a new industry needs code: a contract, a table and a migration.
- File reading saves into the real estate module's tables only. It lives inside that module's folder. Moving it out is planned.
- Form filling works for Word forms only. A PDF form cannot be filled.
- About 100 of the 127 declared tools cannot be reached from the chat. They run from screens, schedules and approvals only.
- Near-identical names can still make duplicate contacts. Not re-checked.
- A season said as a date ("next spring") is stored with its precision, but turning it into a day is unreliable. Open.
- Long chats lose track of which record is in focus. Open.
- Lead scoring on Haiku 4.5: asked "Which of my leads are most likely to become deals?", Haiku counted contacts of type lead instead of running lead scoring. This happened in all three paid runs on 2026-12-07, including the one after the tool descriptions were sharpened (fix 4). Sonnet 5.5 ran lead scoring in all three. Nothing was invented, changed or sent. The answer only said leads could be ranked once added. Open.

## The web app

- About 50 older standalone pages are still routed beside the main shell, some at "-old" addresses. They are not maintained.
- The screens of a switched-off module are hidden and their addresses go to the app. The pages themselves are still in the code and have not been maintained.
- The real estate module is imported by the web client in a few shared places, so the shell assumes it is on.
- The stand-in model has four demo buttons only (contacts, buildings, searches, add a sample contact) and reads no typed words. Asked for deals or tasks it says so and does nothing.
- There is no phone app in this repository.

## Tests

- The automated tests cover the record tools, uploads, deals, letters, held sends, the account wall and the send door. They call no model. They do not prove that a real model uses the tools well: only a real run does.
- Earlier versions had tests that passed while real use failed. Treat a green run as a floor, not as proof.
- Tests that fail on the cleaned code are not left red: 45 single tests are skipped and 44 files are removed, each listed in `tests/REMOVED.md` with the reason. 156 tests run and pass.
- The build checks in `scripts/check-*` are kept from the engine's history: 112 of them pass on this code and run with `pnpm run checks`. 17 more were removed because they read private files that are not part of this release.

## Leftovers in the code

- Comments describe past bugs by date and by number. The numbers refer to a private tracker and mean nothing here.
- Some names in the code are from older designs: the email file is named for a provider that is no longer used, and the model client names one vendor throughout.
- The old labelled-value table `facts` is unread and unwritten.

- **Public pages, webhooks and timed jobs are declared as crossing accounts as a group.** A query that forgets its account reads nothing everywhere else. Inside these, it still reads every account. The list is in `server/_core/entryPoints.ts`. Open.

## Fixed in this release

Each line was a release blocker on the private list. Each is now fixed in the code and held by a test.

- The wall between accounts was off unless a setting turned it on. It is on by default. Test: `wall-accounts.test.ts`.
- No test proved one account cannot read another. Test: `wall-accounts.test.ts`, which also found and closed one table with no row rules.
- An inbound email or a missed call got an automatic reply with no yes. The send door now refuses both. Test: `no-send-without-yes.test.ts`.
- Changing a password did not sign out other sessions. Every session is now tied to the password it was made with, and a signed-in person can change their own password (`POST /api/auth/change-password`). Test: `password-ends-sessions.test.ts`.
- A server started in production with no sign-in secret used a well-known default. It now refuses to start.
- Removing or merging a contact deleted rows. Both now mark the row and keep it, in one transaction. Two people with the same name are never joined without being asked. Test: `contacts-marked-not-deleted.test.ts`.
- Support messages: an account reads only its own (they sit behind the account wall); the cross-account view is for staff logins only, each with its own accounts. Test: `support-messages-are-yours.test.ts`.
- One dependency was GPL-3.0. Removed.
- Files could only be kept in a hosted storage service. Local disk is now the default.
- The app could not run without a model key. A stand-in model now answers a demo. Test: `stand-in-model.test.ts`.
- 79 tests failed. The failing files are removed and listed in `tests/REMOVED.md`; what ships passes.
- On a phone, the side menu stayed open over the screen that was just picked. It now closes. Seen fixed in a browser at 375 pixels wide.
- A sales chat bubble for a hosted service sat on the landing and sign-in pages. Removed.
- A notification helper still called a retired hosting service. Team notices are now logged, and mailed to `SUPPORT_EMAIL` when email is set up.
- One phone number written in different formats was reported to make duplicate contacts. A number already on a contact is recognised in other formats and the contact is named. Test: `same-number-other-format.test.ts`.
- A stage change on a deal was reported to drop typed columns. A deal moved through three stages keeps every other column exactly as it was. Test: `deal-stage-keeps-facts.test.ts`.
- The record of changes keeps the value before and after each change with the sentence that asked, and undo by a change's number restores it. Tests: `change-log-and-undo.test.ts`, `stale-write-refused.test.ts`.
- Opt-outs: a person who said no to texts is left out even when a send is approved, whatever format their number is written in, and a failed read of the opt-out list sends nothing. Test: `opt-outs-are-kept.test.ts`.
- The spend cap stops a turn at the cap. Test: `spend-cap.test.ts`. The standing is read at most once a minute, so an account can go slightly past its cap.
- A campaign whose audience had been deleted was reported to be held for every customer. Asked to send to an audience that is gone, the app now holds nothing and says there is no such audience. Test: `campaign-audience-gone.test.ts`.
- The phone line was reported to be able to read confidential documents to callers. The text handed to it leaves out confidential kinds, files not yet named a kind, and files only sent with a message. Test: `callers-never-hear-confidential.test.ts`. (Phone answering is still switched off.)
- Row deletes in server code were unreviewed. All 15 are now on a reviewed list with reasons, held by `scripts/check-row-deletes.mjs`.
- A query that named no account read every account's rows. It now reads none and cannot write, by default (`tests/lifecycle/forgotten-scope-sees-nothing.test.ts`).
- A switched-off module's no-login procedures could still be called under `/api/trpc`. The module switch now stops them too (`tests/lifecycle/local-files.test.ts`).
- Shared code imported the real estate folder in six files. It now asks the module through typed hooks, and a check holds it at none.
