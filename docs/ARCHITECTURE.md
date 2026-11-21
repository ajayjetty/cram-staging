# Cram architecture

Rewritten 2026-09-27, evening, after the owner decided the architecture. Plain English first; file
names are there for whoever builds it. What exists today, capability by capability, is in
[`INVENTORY.md`](../INVENTORY.md). The full spec with every file is
[`Next Phase - Planning Phase/PLAN-one-brain.md`](../Next%20Phase%20-%20Planning%20Phase/PLAN-one-brain.md).

## What we are doing, and where we are

The goal: **one Claude turn answers every sentence.** It picks its own tools by category,
does the work, and writes the answer word by word. Code checks afterwards that what it says
happened really happened. Nothing decides in front of it.

| # | Step | What it means in plain words | Where it stands |
|---|---|---|---|
| 1 | Labels on every model call | Every call to a model records what it was for, so each part's cost can be read | Live 09-27 (`stable-2026-09-27-23`) |
| 2 | Keep the fixed part for an hour | The provider keeps the tool list and rules for an hour, so the next sentence pays 5% for them | Tried 09-27 and rolled back the same evening (`-29`). Measured on the test account's Claude calls: before, 63% of input reused and 8.7 cents a call; after, 60% reused and 11.7 cents a call. Why: the tool list changed on almost every sentence, so the reuse was set up and never read. It now comes back inside step 3, where the list stays the same |
| 3 | Tool categories, with the hour's reuse | Claude always has 29 core tools and a one-line index of the rest, by category; it opens a category by name when it needs one, and can move to another. Because the list is now the same from sentence to sentence, the core, the list and the index are kept for an hour | **Built and on main, switched off** (Cost 1). Tool text per sentence: about 31,000 units today, about 14,400 with categories. Next: switched on for the test account and proved with a replay of the realtor's sentences (about 4 to 6 dollars) once the desk says the key has room; then on for everyone |
| 4 | (folded into step 3) | The hour's reuse returns with the categories, not on its own | Part of step 3 |
| 5 | One brain | Button presses, "draft this" batches and goal steps go through the same Claude turn; the old planner is removed | **3a built and on main, switched off** (Improvement 12): presses and batches are read as the owner's words; a goal step pressed in the chat is its instruction to the Claude turn, credited only if work ran; goal steps and "Do it" with nobody watching run the same turn and can send nothing out without the owner. Steps whose handling needs no model keep it. 3b, deleting the old planner, comes after a quiet week with it on |
| 6 | One model layer, word by word | Claude writes the answer itself and a short note of what it did; the extra checking models and the rewriting model go; the answer appears as it is written | **One layer built and on main, switched off** (Improvement 23, `CHAT_ONE_LAYER`): with it on, a turn with no tool is one model call and a turn with tools is two; the note is checked in code (a reported tool that did not run, or a figure not in the results, sends the tools' own words instead; a claim of work with nothing run does not ship; "cannot" goes to Asked for; facts said in passing become notes; a correction names the earlier fact it replaces, and code archives that note, with no judge). **Word by word built and on main, switched off** (Improvement 3, `CHAT_STREAM`, which also needs one layer on): the answer's words go to the screen as Claude writes them, the note never shown; the web reads a live stream, the phone reads the same record every half second; the finished reply replaces it when the turn is done |
| 7 | No regex deciding | The code patterns that force a tool or judge a sentence go; patterns stay only for reading formats (money, dates, files) | **Built and on main, switched off** (Improvement 24, `CHAT_NO_REGEX`, which also needs one layer on): the day and recap forced reads, the trade's must-call list and the "then" chain rule are off in the Claude turn; the scripted event interview, the canned "what can you do" and "paste it" replies and the "yes" and "undo that" word lists are off before it; Claude answers a change waiting for a yes with its own tool (`answer_changes`); every tool's "Use when" line opens its description. About twenty patterns inside the real estate tools, which redirect a tool after Claude chose it, are the second part (named in the row) |

**The block is built.** Every step above is on main and switched off. What is left is proving it on
the test account one switch at a time as money allows, in this order: tool categories, one brain,
one layer with word by word, no regex. The sentences and actions for each are in
`Next Phase - Planning Phase/PROOF-sentences.md`. Then each goes on for the realtor's account the
same way, and the old planner is deleted after a quiet week.

Standing rules for all of it: no new model, judge or side-model to fix a failure or cut cost
(fix the tool or its description); after every change, read the cost records and compare with
before, on the same account; anything that makes it dearer is rolled back first.

## What happens to one sentence (the target, after step 7)

1. **The owner says something**, on the web or the phone. The message is written down first, so
   a restart cannot lose it, and it belongs to one conversation.
2. **Claude reads it**, with three things in front of it, in this order:
   - **29 core tools**: the ones this trade uses most (for the realtor: deals, terms, the letter,
     scoring, the survey, requirements, documents, repairs) plus finding, counting and changing
     records, notes, the day and recap readers, tasks, and the tool to open a category;
   - **the rules and the category index**: every other tool, one plain line each ("Use when the
     owner ..."), grouped: Website and search; Customers, profile and plans; Campaigns and offers;
     Reviews and the Google profile; Enquiries and bookings; Social posts, pictures and print;
     Growth signals and numbers; Partners, loyalty and referrals; and the trade's own (for real
     estate: Deals and terms; Letters and documents; Clients' needs and the market; Properties,
     tenants and repairs);
   - **this conversation**: what is on file right now and the recent messages.
   The core tools and the index are the same on every sentence, so the provider keeps them for an
   hour and they cost 5% after the first time.
3. **Claude decides.** Most sentences need a core tool and it calls it straight away (on the
   realtor's last 30 days, 128 of 131 tool turns). If not, it opens the category it needs by name;
   the next moment it has that category's tools. It can open a second category in the same
   sentence ("score them and draft the LOI" goes from Requirements to Letters). An open category
   stays open for the next few sentences in that conversation.
4. **The tools run**, each behind the same guards as today: the arguments must fit the tool's
   shape, and nothing goes out to a customer or the public without the owner's yes. Each step is
   shown to the owner in plain words while it runs, with the seconds and a Stop button.
5. **Claude writes the answer**, word by word, and beside it a short note: which work it is
   reporting, where each figure came from, what the owner asked for that we cannot do, and any
   fact worth keeping.
6. **Code checks the note**: a claim with no step behind it, or a figure not in any result,
   replaces the answer with what actually happened. A gap goes to "Asked for"; a fact becomes a
   note.
7. **It is written down**: the conversation, the cards, one trace row per turn, and the cost of
   every model call with what it was for.

One model, one or two calls per sentence (one if no tool, two if tools ran).

## What happens today (before steps 3 to 7)

- Claude is shown **128 tools** every time (142 cut to 128, with a different few swapped in per
  sentence by meaning), about 50,000 units a call, of which about 60% is reused.
- A small model rewrites the sentence first; up to four checking models and a picker look at a
  no-tool answer; Sonnet rewrites a tool turn's answer; a small model looks for facts after the
  reply. That is 4 to 9 model calls for a sentence with no tool, 3 to 5 with one.
- Code patterns force some reads and start a scripted event interview before Claude sees the
  sentence.
- Button presses, "draft this" batches and goal steps go to an older planner instead.
- The answer arrives all at once.

## Work with nobody watching (after step 5)

Goal steps (autopilot), scheduled actions and Today's "Do it" run the **same Claude turn** with
no conversation to reply to: the result goes to the goal or the task, and anything that would
reach a customer or the public is refused without the owner's yes. Long work (documents,
pictures, the website) runs in the background and reports into the conversation when done. The
scheduler runs every minute: due reminders, scheduled actions, the morning briefing, photo
captions.

## The pieces, for whoever builds it

- **Server:** Node, Express, tRPC (`server/`), on Railway. `main` deploys on every code push;
  documents-only pushes are skipped (`railway.json`). Every deploy is tagged and logged in
  [`DEPLOYS.md`](../DEPLOYS.md).
- **Database:** Postgres on Supabase through Drizzle (`drizzle/schema.ts`). Every table is kept
  per business. The conversation is `chatMessages` and `dashboardFeed`, split into `chatThreads`.
  `chatTraces`: one row per turn (what ran and why). `aiUsage`: every model call's cost and what
  it was for (`pnpm usage`).
- **Web:** React (`client/src/shell/`). **Phone:** the Expo app (CramMobile), same server.
- **Models:** through OpenRouter. The turn is Claude Opus 5.5. One OpenRouter account pays for
  production and testing alike: when it is empty, the live app stops answering.
- **The turn:** `dashboard.chat` in `server/routers.ts` calls `runToolLoop` in
  `server/chatRouter.ts`. Tools for every business: `server/horizontalCatalog.ts`; a trade's own:
  `server/verticals/<trade>/`, added in one line of `server/verticals/registry.ts`.
- **The guards:** `shared/bands.ts` and `shared/approvals.ts` (what needs a yes), each tool's
  argument shape, the progress steps and Stop (`shared/stepLabels.ts`).
- **Public pages:** `/p/<id>`, the business's website, drafted and changed by talking, with live
  facts and a visitor assistant; landing pages at `/s/<slug>`.
