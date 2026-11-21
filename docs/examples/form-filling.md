# Worked example: form filling

**What it does.** You upload your own Word form once. Cram finds its blanks from the layout. A model proposes which field each blank wants, and you confirm that map once. After that the form is filled from your records by code alone, with no model call, and you get a report of what went into each blank and where the value came from.

**Status in this release.** Switched on. Word (`.docx`) forms only. Linking the blanks the first time needs your own model key. Filling does not. These steps have not been re-run from this cleaned repo with a real model; see KNOWN_ISSUES.md.

## Try it

1. Make a short Word form of your own, with made-up content. For example a one-page "Letter of interest":

   ```
   Date: ____________
   To: ____________ (landlord)
   Re: ____________ (address), Suite ______
   Tenant: ____________
   Size: ______ square feet
   Proposed rent: $______ per square foot per month
   ```

2. Put your model key in `.env`, run `pnpm demo`, and sign in as `demo@example.com`.
3. Upload the form with the paperclip and say `this is my letter of interest form`.
4. Cram lists the blanks it found and proposes a field for each. Read the list. Correct any that are wrong. Say yes to the map.
5. Ask `fill my letter of interest for Wrenfield Coffee at 88 Kestrel Way Suite A`.
6. Open the filled document. Then ask for the blanks report.

## What to check by eye

- Every blank is either filled from a record or listed as empty, with the reason. Problems come first in the report.
- A blank with nothing on file stays blank. It is not filled with a guess.
- Fill it again for another demo client. No model call is made the second time: watch the terminal, there is no model line for the fill.
- A document with a blank left empty goes only to you, stamped DRAFT, until the blank is filled.

## Why no model in the loop matters

A filled form is a document someone signs. Once you have confirmed which field each blank takes, the same input always gives the same output, it costs nothing per fill, and nothing in it was written by a model.

## Limits today

- Word forms only. PDF forms are planned (ROADMAP.md, March 2027).
- Turning the Word file into a PDF needs a converter service or a local office suite.
- The linking and filling code lives inside the real estate module's folder. It will move into its own module.

## Where the code is

`server/templates/docx.ts` (finding blanks), `server/templates/verify.ts` (the report), `server/templates/clauses.ts` (optional clauses), `server/verticals/realestate/formLinks.ts` and `generate.ts` (linking and filling).
