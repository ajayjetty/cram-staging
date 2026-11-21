# Worked example: file reading

**What it does.** You give Cram a messy file: a market report as a PDF, a rent roll as a spreadsheet, a flyer. It comes back as typed rows. Every value has its unit, its basis, the words it was read from and the page it was on. A value the file does not state is stored as "not stated". It is never guessed.

**Status in this release.** Switched on. It needs your own model key: reading a new layout is the model's work, and the built-in stand-in cannot do it. The two-reports flow below is covered by an automated test that runs with no model (`tests/lifecycle/b-two-reports.test.ts`). The steps with a real model have not been re-run from this cleaned repo; see KNOWN_ISSUES.md.

## Try it

1. Put your model key in `.env` (`ANTHROPIC_API_KEY=`) and run `pnpm demo`.
2. Sign in as `demo@example.com`.
3. Press the paperclip and choose a PDF or spreadsheet. Make your own test file with made-up names and addresses. A good first file is a one-page list of spaces for lease: address, suite, size in square feet, asking rent, who to call.
4. Cram says what kind of file it thinks it is and starts reading. A new layout takes minutes, not seconds: the model writes a small parser for that layout and runs it.
5. When it finishes, ask `show my buildings`, then open one. Each value shows where it came from.
6. Upload a second file with the same layout. It reads much faster and makes no new parser: the parser is kept by layout.

## What to check by eye

- Pick two numbers in your file and find them in the records. The unit and basis should match the file ("$3.25 per square foot per month, NNN"), not a guess.
- Upload the same file twice. No record is doubled.
- Upload a newer file that disagrees with the first on one value. The newer value is current, and the older file's own reading keeps its own value. This is what the two-reports test proves.

## How it works, in four steps

1. **Text out.** PDFs, Word files and spreadsheets are read to text on your server. Nothing is cut.
2. **A parser per layout.** For a report, the model writes a small parser in a code sandbox and runs it, with at most three fix rounds. The parser is cached by a fingerprint of the layout.
3. **A checked hand-back.** Code checks that every value arrives as value, unit, basis, raw words and page. A value that fits no field goes to an extras store instead of being dropped.
4. **One save.** Contacts, places and rows save in one transaction per file. If too many pages fail, nothing is saved and the upload is held.

## Limits today

- It saves into the real estate module's record kinds only. Saving to any record kind is planned (ROADMAP.md, February 2027).
- A scanned page with no text is read only inside the report reader.
- No virus scan. Do not accept files from strangers.
- Old `.doc` files, slides and audio are refused.

## Where the code is

`server/modules/file-reading/` (page splitting and guards, the part that already stands alone), `server/verticals/realestate/uploadV2/` (the rest of the report reader), `server/documents.ts` (text out), `server/entities/units.ts` (units).
