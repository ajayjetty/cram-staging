# Tasks: 200 steps to the most complete open-source CRM you talk to

These follow [ROADMAP.md](ROADMAP.md), month by month. Each task is one piece of work a session can finish and prove. A task is ticked only when its proof has been run and seen. The first unticked task is the next one. The owner changes this list as he goes.

Format: what to build, then **Proof**: how it is shown to be done.

> **One version at a time (owner, 2026-11-21).** See [VERSIONS.md](VERSIONS.md). V1 is tasks 1 to 30 and its gate is quality level 2. No task after 30 is worked until that gate passes. A task ticked before its version is marked early and does not count. A task is ticked only with evidence in `STATUS.md` or `quality/EVIDENCE.md`.

## December 2026: first public release, honest and safe (1 to 30)

- [x] **1.** Export the code with no history and remove every internal file. **Proof**: file manifest of kept, rewritten and removed files.
- [x] **2.** Rewrite every real name, address, phone, email, host and account id to made-up values. **Proof**: sweep for the known terms returns nothing.
- [x] **3.** Secret scan and licence check; remove the GPL package; add `LICENSE`. **Proof**: scanner reports 0; `pnpm run licences:check` passes.
- [x] **4.** Account wall on by default. **Proof**: `wall-accounts.test.ts` passes, including every table with an account column.
- [x] **5.** Nothing sent without a yes; automatic replies refused. **Proof**: `no-send-without-yes.test.ts` passes.
- [x] **6.** `pnpm demo`: one command, no keys, no database server. **Proof**: fresh clone to accepted demo login.
- [x] **7.** Stand-in model so the demo answers with no key. **Proof**: `stand-in-model.test.ts` and a browser run.
- [x] **8.** Local-disk file storage as the default. **Proof**: demo runs with no storage key; private file needs a signed address.
- [x] **9.** Shipped tests green; failing ones removed and listed. **Proof**: `pnpm test` passes; `tests/REMOVED.md` lists the rest.
- [x] **10.** A password change ends other sessions; production refuses a missing sign-in secret. **Proof**: `password-ends-sessions.test.ts`.
- [x] **11.** Contacts are marked, never deleted, and same-name people are never joined unasked. **Proof**: `contacts-marked-not-deleted.test.ts`.
- [x] **12.** State-of-the-art research, 12-month roadmap and this task list. **Proof**: the three files, every research fact sourced.
- [x] **13.** `STATUS.md` at the root, updated after every task. **Proof**: file exists and names the next task.
- [x] **14.** A test for local file storage: put, read back, signed address, expired address refused, path escape refused, private bucket never public. **Proof**: test passes.
- [x] **15.** A test that a module switched off answers 404 on its addresses through the real server routes. **Proof**: test passes.
- [x] **16.** Walk `MANUAL_TEST.md` at desktop and 375 px width; fix what breaks. **Proof**: every box checked in a browser run, noted in `STATUS.md`.
- [x] **17.** Hide or remove the older standalone pages of switched-off modules. **Proof**: their addresses redirect to the app; test on the route list.
- [x] **18.** Use cases in the README for startups, enterprises and agencies. **Proof**: three sections, each with a concrete example on demo data.
- [x] **19.** Worked example per module in `docs/examples/` (file reading, form filling, inbox, real estate). **Proof**: each example runs on demo data or says which key it needs.
- [x] **20.** Draft launch post in the owner's voice in `docs/` (not published). **Proof**: file exists, no em dashes, known issues named.
- [x] **21.** A test that the demo data loader makes exactly the records the README and hand test claim. **Proof**: test passes on a throwaway database.
- [x] **22.** A name-guard check: the build fails if a term from a private list (given by setting) appears. **Proof**: check fails on a planted term, passes when empty.
- [x] **23.** Replace the retired hosting service behind team notices (logged, and mailed to the team inbox when email is set up) and remove its two settings. **Proof**: grep finds no reference to the old service; typecheck and tests pass.
- [x] **24.** Rename files named for old vendors (the email file) and update imports. **Proof**: typecheck passes; no old name in `server/`.
- [x] **25.** Strip private tracker numbers and dates from comments in the 50 most-read files. **Proof**: a script counts them before and after.
- [ ] **26.** A deploy button config for one hosting provider, with only the builder's own keys. **Proof**: config validates against the provider's schema; marked "not run" until tried.
- [x] **27.** Run `docker compose up` on a machine with Docker. **Proof**: the owner or a CI job reaches the sign-in page; README updated.
- [x] **28.** CI workflow runs on the private repo. **Proof**: one green run of types, tests, checks, licence check and secret scan.
- [x] **29.** Bring back the most valuable removed tests against the current tools. **Proof**: 21 files restored through a helper that uses the current tools; passing tests went from 79 to 125; `tests/REMOVED.md` lists what is still skipped or removed.
- [x] **30.** Release checklist file and a release-candidate tag `v0.1.0-rc1` on the private repo (the final `v0.1.0` tag is the owner's, on the day). **Proof**: `RELEASE_CHECKLIST.md` filled in; tag exists.

## January 2027: core you can trust (31 to 48)

- [ ] **31.** *Early, re-verify at V2 (was ticked; does not count yet).* List the ten main read flows and make each say "could not be read" on a failed read. **Proof**: a test per flow with a forced read failure.
- [ ] **32.** *Early, re-verify at V2 (was ticked; does not count yet).* A build check that counts places a failed read becomes an empty list; the count may only go down. **Proof**: check passes at today's count and fails when one is added.
- [ ] **33.** *Early, re-verify at V2 (was ticked; does not count yet).* Cut the count from task 32 (137 on 2026-11-21) to under 70. **Proof**: the check now reads 30. 47 places now log what failed through `optionalRead`; 60 were guards on parsing a URL or JSON, which are not reads and are no longer counted; 30 remain. Tests and checks pass.
- [ ] **34.** *Early, re-verify at V2 (was ticked; does not count yet).* A guard for a false "it is not on file": a reply that says none is rejected unless a read of the same turn found none. **Proof**: the guard was already in the engine; it is now held by `tests/design/none-is-checked.test.ts` and by the last test in `failed-read-is-said.test.ts`.
- [ ] **35.** Undo for every change kind that lacks one. **Proof**: a test per kind that change then undo restores the row. *Progress 2026-12-08 (v2 branch, counts at V2): `every-kind-undoes.test.ts` changes every fact of every kind in the registry through its own store and undoes it: 188 of 197 kinds proven (links to other records are not tried), and an undo that says it put a change back always leaves the row as it was. It found and fixed two faults: a fact only the app's own code writes (a deal's archived day, a send's time) was not taken off by undo, and a day's said-on stamp was written again over the one undo put back. 4 kinds refuse, in words, to put back an old value today's rules refuse; 5 could not be changed by the test.*
- [ ] **36.** Version check on every update so two edits cannot silently overwrite each other. **Proof**: test with two stale writers. *Progress 2026-11-21: proven for tasks in `stale-write-refused.test.ts`. Kinds with a version column (tasks, notes, drafts, tenancies, closings) have the check; contacts, buildings, listings, searches and deals have no version column yet.* *Progress 2026-12-08 (v2 branch): migration 0239 gives contacts, buildings, listings, client searches and deals a version, and `stale-write-refused.test.ts` proves the second of two edits on the same reading is refused for each, through its own store. Still open: the chat's edits and the web's edit screens do not yet pass the version they read, so for them the last write still wins.*
- [ ] **37.** *Early, re-verify at V2 (was ticked; does not count yet).* A stored value is never replaced without its earlier value kept. **Proof**: `change-log-and-undo.test.ts` shows the value before, the value after and the asking sentence on the record of changes for a contact and a building. (Lease terms and a re-uploaded file are covered by the engine's own tests `t-bug3-lease-all-or-nothing` and `b-two-reports`.)
- [ ] **38.** *Early, re-verify at V2 (was ticked; does not count yet).* Stage writes on a deal keep every typed column. **Proof**: test that sets a stage and reads all columns back.
- [ ] **39.** Rewrite 15 more removed tests against current tools. **Proof**: they pass. *Progress 2026-11-21: the helper now also corrects a listing through the current tool; passing tests are at 145, with 45 still skipped and 44 files removed. The rest need a rewrite one by one.*
- [ ] **40.** Rewrite 15 more removed tests. **Proof**: they pass.
- [ ] **41.** Rewrite the remaining removed tests or delete each with a reason. **Proof**: `tests/REMOVED.md` is empty or explains every line.
- [ ] **42.** *Early, re-verify at V2 (was ticked; does not count yet).* Who may approve a send, by role (owner, member). **Proof**: `who-may-approve.test.ts`: with `SEND_APPROVERS=owner` a member's yes is refused and the owner's sends. The setting is for the whole install; a per-account switch is later work.
- [ ] **43.** Erase that reaches uploads, search index, drafts and earlier replies. **Proof**: test that a planted phrase is gone from every store. *Progress 2026-11-21: proven for a knowledge entry in `erase-reaches-everywhere.test.ts` (the phrase is in no table of the account afterwards). An uploaded file is only taken off the list: its bytes and text are kept on purpose, because typed values point back at them. A true erase for uploads needs the owner's decision on what happens to those values.*
- [ ] **44.** Phone-width pass on the shell: chat, cards, panels, settings. **Proof**: screenshots at 375 px in `docs/screens/`.
- [ ] **45.** Long chats keep the record in focus. **Proof**: a 40-message scripted chat still resolves "that deal".
- [ ] **46.** *Early, re-verify at V2 (was ticked; does not count yet).* Duplicate contacts by phone format are caught. **Proof**: test with three formats of one number.
- [ ] **47.** *Early, re-verify at V2 (was ticked; does not count yet).* Docs: "How Cram stores a fact" with unit, basis, source words. **Proof**: page in `docs/`, example from demo data.
- [ ] **48.** *Early, re-verify at V2 (was ticked; does not count yet).* Blog draft: "Why a failed read must never look like none". **Proof**: draft in `docs/blog/`.

## February 2027: file reading as its own module (49 to 64)

- [ ] **49.** Create `server/modules/file-reading/` and move the report reader into it. **Proof**: typecheck; a check that it imports nothing from an industry folder. *Progress 2026-11-21: the folder exists with the three files that stand alone (page splitting, the guard, ZIP lookup), and `scripts/check-module-imports.mjs` holds the boundary. The other ten files cannot move yet: the hand-back shape and the prompt name real estate fields. They move once the hand-back shape is passed in by the industry (task 50).*
- [ ] **50.** A save step that writes to any record kind through its contract. **Proof**: test saving rows as contacts and as a custom kind.
- [ ] **51.** A recorded-model harness: replay saved model replies in tests, no key. **Proof**: one reader test runs from a recording.
- [ ] **52.** Three made-up layouts (a price list, a rent roll, a contact sheet) with expected rows. **Proof**: reader test passes on each.
- [ ] **53.** Scanned PDF path with a clear refusal when no text and no vision model. **Proof**: test on an image-only PDF.
- [ ] **54.** Parser cache by layout fingerprint, shown to the user. **Proof**: second upload of a layout makes no model call.
- [ ] **55.** A review screen: each value with its source words and page before saving. **Proof**: browser run on a demo file.
- [ ] **56.** Cost and time ceiling per upload, with a plain message when hit. **Proof**: test with a ceiling of one round.
- [ ] **57.** Optional Docling adapter for layout and tables. **Proof**: adapter test behind a setting; licence noted.
- [ ] **58.** *Early, re-verify at V2 (was ticked; does not count yet).* Spreadsheet import of contacts. **Proof**: `contact-file-import.test.ts`: 100 made-up contacts import; a duplicate by email, a duplicate by phone in another format, a bad email and a person taken off the list are each named with the reason. (The column-mapping step is on the Customers screen and was not walked in a browser.)
- [ ] **59.** *Early, re-verify at V2 (was ticked; does not count yet).* Same file twice, and same text in different bytes, never doubles records. **Proof**: the engine's own tests, now running again: `f-failures.test.ts` F3 (the same file imported twice makes no duplicate listing) and F9 (two imports of one space at once make one listing), and `t-d1-same-text.test.ts` (the same text in other bytes marks the earlier reading off).
- [ ] **60.** A file that changes a stored value asks instead of overwriting. **Proof**: test with a conflicting second file.
- [ ] **61.** *Early, re-verify at V2 (was ticked; does not count yet).* Virus scan hook (optional local scanner). **Proof**: a test file with the standard test signature is refused.
- [ ] **62.** Cut the module as a tool: its own README and example. **Proof**: example runs alone on a made-up file.
- [ ] **63.** Docs: file reading guide with the three layouts. **Proof**: page in `docs/`.
- [ ] **64.** Blog draft: "Every number with its unit and its page". **Proof**: draft in `docs/blog/`.

## March 2027: form filling as its own module (65 to 80)

- [ ] **65.** Create `server/modules/form-filling/` and move blank finding, linking and filling into it. **Proof**: import check and typecheck.
- [ ] **66.** Fill from any record kind through contracts. **Proof**: a form filled from a contact and from a custom kind.
- [ ] **67.** PDF form fields: read, link and fill. **Proof**: a made-up PDF form filled in a test.
- [ ] **68.** Flat PDF (no fields): place text by position after one linking pass. **Proof**: test on a made-up flat form.
- [ ] **69.** The where-from report for every blank, problems first. **Proof**: test that an empty blank is listed first.
- [ ] **70.** Optional clauses by code rules. **Proof**: test with a rule on and off.
- [ ] **71.** Word to PDF with a local converter, no outside service. **Proof**: test when the converter is present; clear message when not.
- [ ] **72.** A form library screen: upload, link, fill, download. **Proof**: browser run.
- [ ] **73.** Website forms: fill a web form's fields from a record and show them for a yes before submit. **Proof**: test on a local made-up form page; nothing submitted without approval.
- [ ] **74.** Signature blocks and dates as typed blanks. **Proof**: test.
- [ ] **75.** A blank that cannot be filled stops the send to outsiders and stamps DRAFT for the owner. **Proof**: test.
- [ ] **76.** Bulk fill: one form for many records, each checked. **Proof**: ten filled forms from ten demo records.
- [ ] **77.** Cut the module as a tool with a CSV example. **Proof**: example fills a sample form from a CSV.
- [ ] **78.** Three sample forms (made up) in `docs/examples/forms/`. **Proof**: each fills from demo data.
- [ ] **79.** Docs: form filling guide. **Proof**: page in `docs/`.
- [ ] **80.** Blog draft: "Fill your own forms, with no model in the loop". **Proof**: draft.

## April 2027: any model, lower cost, faster answers (81 to 96)

- [ ] **81.** A model interface with the one vendor behind it, no behaviour change. **Proof**: all tests pass.
- [ ] **82.** A second vendor adapter. **Proof**: recorded chat tests pass on it.
- [ ] **83.** An adapter for local models through an OpenAI-style address. **Proof**: tests pass against a local stub server.
- [ ] **84.** Model choice per account in settings. **Proof**: two accounts on two models in a test.
- [ ] **85.** Shrink the change tool's description below 15,000 characters. **Proof**: size check.
- [ ] **86.** Send only the tools an account's modules need. **Proof**: tool count test per module set.
- [ ] **87.** Answer simple lookups by code with no model call. **Proof**: ten demo questions answered with zero calls.
- [ ] **88.** A timing test on ten demo questions with a target of 15 seconds on a recorded model. **Proof**: test.
- [ ] **89.** Cost per turn shown to the owner, with a monthly cap. **Proof**: cap test stops chat at the cap. *Progress 2026-11-21: the cap is tested in `spend-cap.test.ts` (a turn is stopped at the cap, alert mode lets it run, another account's spending does not count). The standing is read at most once a minute, so an account can run slightly past its cap. Showing the cost of a turn to the owner is not checked yet.*
- [ ] **90.** Embeddings from any vendor or a local model. **Proof**: search test with a local embedder stub.
- [ ] **91.** Record fields in the search index, not only passages. **Proof**: search finds a contact by a field value.
- [ ] **92.** Make the stand-in model answer counts and simple filters. **Proof**: stand-in test.
- [ ] **93.** Streaming replies end to end at phone width. **Proof**: browser run.
- [ ] **94.** A benchmark script: questions, time, cost, per model. **Proof**: a results table in `docs/`.
- [ ] **95.** Docs: "Bring your own model". **Proof**: page.
- [ ] **96.** Blog draft: "One CRM, any model". **Proof**: draft.

## May 2027: inbox, proven (97 to 112)

- [ ] **97.** Move inbox code into `server/modules/inbox/`. **Proof**: import check.
- [ ] **98.** Website chat end to end on a local page. **Proof**: test: visitor message in, draft held, yes sends.
- [ ] **99.** Email in through a local mail stub. **Proof**: test: message in, draft held.
- [ ] **100.** Text in through a provider stub. **Proof**: test.
- [ ] **101.** One list of conversations with channel, state and who has it. **Proof**: browser run.
- [ ] **102.** Drafts answer only from the knowledge base and records, with the source shown. **Proof**: test that an unknown question says so.
- [ ] **103.** Standing permission for one kind of reply, saved, listed and actually consulted. **Proof**: test on and off.
- [ ] **104.** Opt-outs across channels. **Proof**: a stop word on text blocks email too when set. *Progress 2026-11-21: per channel, opt-outs are proven in `opt-outs-are-kept.test.ts` (a person who said no to texts is left out even with a yes, in any number format; an unreadable opt-out list sends nothing). One opt-out covering both channels is not built.*
- [ ] **105.** Hand off to a person with a note. **Proof**: test.
- [ ] **106.** A conversation becomes a contact and a task. **Proof**: test.
- [ ] **107.** *Early, re-verify at V3 (was ticked; does not count yet).* Spam and auto-replies never get a draft. **Proof**: `tests/design/mail-never-answered.test.ts`: automatic mail, bulk mail, a mailing list, a no-reply sender, a failed domain check and the owner's own address get no reply; a plain message from a person does.
- [ ] **108.** Confidential documents are never quoted in a reply. **Proof**: test with a flagged document.
- [ ] **109.** Switch the module on in the demo behind a setting, with demo conversations. **Proof**: demo run.
- [ ] **110.** Cut the approval gate and send-once ledger as a tool. **Proof**: example runs alone.
- [ ] **111.** Docs: inbox guide. **Proof**: page.
- [ ] **112.** Blog draft: "A draft is not a send". **Proof**: draft.

## June 2027: research agent and AI fields (113 to 128)

- [ ] **113.** A field kind "kept filled": a prompt, a source rule and a schedule. **Proof**: contract test.
- [ ] **114.** A research run that reads a page and writes a typed value with its link. **Proof**: test against a local made-up page.
- [ ] **115.** Confidence and reasoning stored with each researched value. **Proof**: test.
- [ ] **116.** Researched values wait for a yes unless the field allows it. **Proof**: test both ways.
- [ ] **117.** A trail per record: tried, kept, discarded and why. **Proof**: browser run on a demo record.
- [ ] **118.** A research budget per account and per run. **Proof**: run stops at the budget.
- [ ] **119.** Scheduled rechecks. **Proof**: scheduler test with a moved clock.
- [ ] **120.** Never research a person's private details; a written rule in code. **Proof**: refused test cases.
- [ ] **121.** Company enrichment from public pages only. **Proof**: test on local pages.
- [ ] **122.** Conflicts between researched and stated values become a question. **Proof**: test.
- [ ] **123.** A web search adapter interface with two providers and a stub. **Proof**: tests on the stub.
- [ ] **124.** Summaries of a record's history as an AI field. **Proof**: test with a recorded model.
- [ ] **125.** Classify records by the owner's own rule. **Proof**: test.
- [ ] **126.** Demo: three AI fields on the demo account, filled by the stub. **Proof**: demo run.
- [ ] **127.** Docs: research and AI fields guide. **Proof**: page.
- [ ] **128.** Blog draft: "A CRM field that keeps itself true". **Proof**: draft.

## July 2027: analysis over time (129 to 142)

- [ ] **129.** A history table: one row per record per change, queryable by time. **Proof**: test.
- [ ] **130.** A made-up two-year history generator with planted effects. **Proof**: script and a fixed seed.
- [ ] **131.** Correlation and simple regression in code (JavaScript). **Proof**: unit test against hand-worked values.
- [ ] **132.** "Going quiet" analysis: survival curves over contact gaps. **Proof**: planted median recovered inside a margin.
- [ ] **133.** Repeated-measures analysis across clients (mixed effects) through an optional Python worker. **Proof**: planted effect inside the interval.
- [ ] **134.** A causal check with a placebo test for one question. **Proof**: placebo effect near zero on planted data.
- [ ] **135.** Every analysis answer says how many records it rests on, and "related", not "caused", unless a causal test ran. **Proof**: reply test.
- [ ] **136.** Refuse an analysis on too few records. **Proof**: test under the floor.
- [ ] **137.** An analysis tool in chat with a fixed list of questions. **Proof**: recorded chat test.
- [ ] **138.** Charts for a result, printed by code. **Proof**: browser run.
- [ ] **139.** Fast aggregates over a large account with an in-process engine. **Proof**: one million made-up rows inside a stated time.
- [ ] **140.** Export an analysis with its inputs. **Proof**: file round trip.
- [ ] **141.** Docs: analysis guide with method, use case and limits. **Proof**: page.
- [ ] **142.** Blog draft: "Correlation over two years of deals, and what it cannot tell you". **Proof**: draft.

## August 2027: connect anything (143 to 158)

- [ ] **143.** MCP server: every read tool. **Proof**: an MCP client test lists and reads.
- [ ] **144.** MCP write tools, each held for approval. **Proof**: a write shows as held.
- [ ] **145.** MCP over a local address as well as https. **Proof**: test.
- [ ] **146.** REST API for records, generated from contracts. **Proof**: API test per kind.
- [ ] **147.** API keys per account with scopes. **Proof**: scope test.
- [ ] **148.** Webhooks on record changes, signed. **Proof**: test with a local receiver.
- [ ] **149.** CSV and spreadsheet export for every kind. **Proof**: round trip test.
- [ ] **150.** Import from two other CRMs' export formats. **Proof**: test on made-up export files.
- [ ] **151.** Calendar connection (read, and write with a yes). **Proof**: stub test.
- [ ] **152.** Email sync (read) through a stub provider. **Proof**: test.
- [ ] **153.** A new record kind from a YAML or JSON file, no code. **Proof**: a kind added and used in a test.
- [ ] **154.** A plugin folder for tools. **Proof**: an example tool loads.
- [ ] **155.** Rate limits and audit log for API and MCP. **Proof**: test.
- [ ] **156.** OpenAPI document generated. **Proof**: validates.
- [ ] **157.** Docs: API, MCP and webhooks. **Proof**: pages.
- [ ] **158.** Blog draft: "Let your assistant use your CRM, with a yes on every write". **Proof**: draft.

## September 2027: phone answering and front of house, proven (159 to 172)

- [ ] **159.** Move phone code into `server/modules/phone-answering/`. **Proof**: import check.
- [ ] **160.** An inbound call end to end on a provider stub: message taken, summary written. **Proof**: test.
- [ ] **161.** *Early, re-verify at V4 (was ticked; does not count yet).* A caller never hears a confidential document. **Proof**: `callers-never-hear-confidential.test.ts`: of four files, only the ordinary, named one kept in knowledge reaches the phone prompt; a confidential kind, an unnamed file and a file only sent with a message do not.
- [ ] **162.** Booking a time from a call, held for a yes. **Proof**: test.
- [ ] **163.** Move front of house into its module folder. **Proof**: import check.
- [ ] **164.** Campaign from chat, held, sent once. **Proof**: test.
- [ ] **165.** *Early, re-verify at V4 (was ticked; does not count yet).* A campaign whose audience is gone is not held for everyone. **Proof**: test.
- [ ] **166.** Review asks and replies, held. **Proof**: test.
- [ ] **167.** Pages and a simple site from records, with figures bound to records. **Proof**: browser run.
- [ ] **168.** Social posts by hand-off only until a connector is approved. **Proof**: test.
- [ ] **169.** Each of these reachable from chat. **Proof**: recorded chat test per tool.
- [ ] **170.** Wording rule: the product is never described as a receptionist or a chatbot. **Proof**: a check on user-facing strings.
- [ ] **171.** Docs: both modules, with what needs outside approval. **Proof**: pages.
- [ ] **172.** Blog draft: "What we switched off, and why". **Proof**: draft.

## October 2027: a second industry and many clients (173 to 186)

- [ ] **173.** Move every real estate table into the module's own schema file. **Proof**: shared schema has no real estate table.
- [ ] **174.** Remove real estate imports from the web shell. **Proof**: import check on `client/src/shell`.
- [ ] **175.** A module template: `pnpm new:module`. **Proof**: a generated module passes its own test.
- [ ] **176.** A second industry module (trades and field service) from the template. **Proof**: no line added to shared code.
- [ ] **177.** Its record kinds: job, quote, visit, invoice. **Proof**: contract tests.
- [ ] **178.** Its tools from chat. **Proof**: recorded chat tests.
- [ ] **179.** Its demo data and hand test. **Proof**: demo run.
- [ ] **180.** Agency mode: one login, many client accounts, a switcher. **Proof**: wall test per account from an agency login.
- [ ] **181.** Per-client branding and settings. **Proof**: test.
- [ ] **182.** Usage and cost per client account. **Proof**: report test.
- [ ] **183.** Roles: agency staff, client owner, client member. **Proof**: permission tests.
- [ ] **184.** Use cases page for agencies and IT providers. **Proof**: page.
- [ ] **185.** *Early, re-verify at V4 (was ticked; does not count yet).* Docs: "Build your own industry module". **Proof**: page that follows the template.
- [ ] **186.** Blog draft: "A second industry in a week". **Proof**: draft.

## November 2027: version 1.0 (187 to 200)

- [ ] **187.** Migrations that build a new database in order, replacing the build-from-schema path. **Proof**: fresh build by migrations equals the schema.
- [ ] **188.** Upgrade from 0.1 to 1.0 on demo data. **Proof**: no row lost; test.
- [ ] **189.** Backup and restore commands. **Proof**: restore test equals the source.
- [ ] **190.** An admin screen: accounts, modules, keys, health. **Proof**: browser run.
- [ ] **191.** *Early, re-verify at V4 (was ticked; does not count yet).* Health and readiness addresses. **Proof**: `GET /api/health` (ready: the database is reached) and `GET /api/health/live` were already in the engine. The compose file uses the first as the container health check, and the `docker` workflow, green on 2026-11-21, checks the address answers ready and the container becomes healthy.
- [ ] **192.** Security review of sign-in, files, API and MCP, with fixes. **Proof**: review file with each finding closed or listed.
- [ ] **193.** Load test: 50 accounts, 20 chats at once on a recorded model. **Proof**: results in `docs/`.
- [ ] **194.** Accessibility pass on the shell. **Proof**: an automated audit with no serious finding.
- [ ] **195.** A docs site built from `docs/`. **Proof**: builds locally.
- [ ] **196.** Every line in `KNOWN_ISSUES.md` fixed or listed with a reason. **Proof**: the file.
- [ ] **197.** Ten worked examples across all modules. **Proof**: each runs.
- [ ] **198.** A one-year changelog. **Proof**: `CHANGELOG.md`.
- [ ] **199.** Blog draft: "One year of an open CRM you talk to". **Proof**: draft.
- [ ] **200.** Tag 1.0 on the private repo and hand the release checklist to the owner. **Proof**: tag and filled checklist.
