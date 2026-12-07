# Changelog

Every release and what changed in it. Newest first. Nothing has been published yet; these are private release candidates.

## Unreleased

Rollback target: `v0.1.0-rc2`. One migration since it: `0238_usage_ms`, a new empty column, which the older code ignores.

- Two eval cases for deal and lead scoring: on too little history the reply must say nothing is scored, invent no chance, and change or send nothing.
- Deal and lead scoring: when nothing is scored, the tool says so as a typed "none", so a reply saying none are scored is no longer rejected by the reply check. Lead answers use lead words ("converted and not converted", "no lead is scored"), and deal answers say "finished deals (won or lost)". The two scoring eval cases also accept "aren't enough" and "are not enough" (rule v2, for runs after 2026-12-07).
- The eval grader can check typed facts from the turn's saved trace: that a tool ran (`ran`) and that it set a typed label (`labelled`). The two scoring cases now use these instead of phrases (rule v3), and each transcript saves the turn's tool steps.
- The deal and lead scoring tools' descriptions name the asks they serve (a chance, a score or a ranking) and say that a list or count is query_records, so "which leads are most likely to become deals" goes to lead scoring.
- The eval end-to-end check counts the cases in the set instead of assuming 12.

- The model decides meaning and code acts on its typed result. The stand-in runs four typed demo buttons and reads no words. A trade is a typed key. The appraisal check and the reply check are a typed model reading.
- A query that names no account reads nothing and cannot write.
- The core no longer imports an industry module.
- A switched-off module's no-login procedures answer "not found".
- Docs: a new README, verified from a clean clone, with a demo screenshot; issue and pull request templates; a docs index.
- A message that asks for no change cannot make one. A record answer keeps the model's words above its card. Every no-answer path logs its reason.
- Release hygiene: run instructions no longer read a key from a folder on one machine, the evidence file no longer names the staging repository, and a test checks every tracked text file for both. The quickstart says how to enable PDFs.
- Deal scoring: "which deals are likely to close" ranks open deals by a model learned from the account's own finished deals, each read as it stood two weeks in, so nothing filled in after an outcome is used. It is judged on the newest deals and scores nothing unless it beats the base rate beyond chance.
- Lead scoring: "which leads are likely to become deals" uses the same learner and rule. A lead is read as it stood two weeks after it was added; it counts as converted when it is first put on a deal within 60 days.
- A failed read no longer makes a name "not on file", starts a letter without its space or client, or leaves an email carrying an old letter with no word said.
- Signed-in file links, shared documents and building owners' pages read inside their own account only.
- A Word form sent in chat can be linked and filled: its blanks were not listed before, so every link was refused. Showing its map no longer hangs on the built-in database.
- Every model call records how long it took.
- The built-in database no longer gives a query the answer of the one before it after an error.
- New commands: `pnpm run model:calls`, `pnpm run tools:risk`, `pnpm run upgrade:check`, `pnpm run perf`, `pnpm run eval`, `pnpm run eval:broad`. A five-case hand test in `HAND-TEST.md`.

## 0.1.0-rc2 (2026-11-21, private)

Rollback target: `v0.1.0-rc1`. No migration between them.

Quality pass against the OpenJetty quality standard. See `QUALITY-AUDIT.md`.

- Removed 109 files and about 26,300 lines: old duplicate screens, front of house screens with no working path, route groups nothing called, and files nothing imported.
- Dependencies moved to patched versions. High and critical advisories went from 30 to 1 (listed in `KNOWN_ISSUES.md`).
- New checks: every setting the code reads is listed and documented; a module may not import an industry folder.
- A password change ends every other session. A server in production refuses to start without a sign-in secret.
- Contacts are marked, never deleted, on removal and merge.
- `SEND_APPROVERS=owner` limits send approval to each account's owner.
- `FILE_SCAN_CMD` adds an optional virus scan on uploads.
- Team notices no longer call a retired hosting service.
- README claims without proof were reworded; `quality/CLAIMS.md` maps each claim to its proof.

## 0.1.0-rc1 (2026-11-21, private)

Rollback target: none, first release.

First cleaned copy of the engine.

- Exported with no history. Internal files removed; names, addresses, hosts and account ids rewritten to made-up values.
- MIT licence. The GPL video package removed.
- The account wall is on by default, with a test.
- Nothing is sent without a yes; automatic replies are refused; inbox, phone answering and front of house are switched off.
- One-command demo with no keys: a database that runs inside Node, made-up demo data, a stand-in model, files on disk.
- `docker compose up` proven on Linux by a workflow.
