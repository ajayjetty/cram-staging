/**
 * A TERM IS ON THE LETTER WHEN THE BLANKS OF ITS FACTS PRINT IT (the release lane's finding, 10-31: "Not on the letter: Premises: Suite 100A,
 * 3,050 square feet" said on forms whose Suite and size blanks print both). generate.ts termsPrintedByParts, the one rule the fill reads,
 * over each case it decides; a wrong answer fails the build. $0, no database, no model.
 */
import { homeForEveryTerm, termsPrintedByParts } from "../server/verticals/realestate/generate";

const premises = { premises: { $suite: "Suite 100A", $spaceSf: "3050" } };
const printing = { $suite: "100A", $spaceSf: "3,050" };
const cases: Array<{ said: string; got: string[]; want: string[] }> = [
  { said: "suite and size each on a placed blank that prints", got: termsPrintedByParts(premises, [{ field: "$suite" }, { field: "$spaceSf" }], printing), want: ["premises"] },
  { said: "the size's blank not on the form", got: termsPrintedByParts(premises, [{ field: "$suite" }], printing), want: [] },
  { said: "a placed blank that prints nothing here", got: termsPrintedByParts(premises, [{ field: "$suite" }, { field: "$spaceSf" }], { $suite: "100A" }), want: [] },
  { said: "a fact not on file needs no blank", got: termsPrintedByParts({ premises: { $suite: undefined, $spaceSf: "3050" } }, [{ field: "$spaceSf" }], printing), want: ["premises"] },
  { said: "a term with no facts kept", got: termsPrintedByParts({ premises: {} }, [{ field: "$suite" }, { field: "$spaceSf" }], printing), want: [] },
];
const fails = cases.filter((c) => JSON.stringify(c.got) !== JSON.stringify(c.want)).map((c) => `${c.said}: got ${JSON.stringify(c.got)}, want ${JSON.stringify(c.want)}`);
// Carried into homeForEveryTerm: a term printed by its facts' blanks is not said as off the letter.
const terms = { premises: "Suite 100A, 3,050 square feet", term: "5 years" } as never;
const placed = [{ field: "$suite" }, { field: "$spaceSf" }, { field: "term" }];
const on = homeForEveryTerm(placed, terms, false, termsPrintedByParts(premises, placed, printing));
if (on.homeless.length) fails.push(`homeForEveryTerm still says off the letter: ${JSON.stringify(on.homeless)}`);
const off = homeForEveryTerm([{ field: "term" }], terms, false, termsPrintedByParts(premises, [{ field: "term" }], printing));
if (!off.homeless.some((l) => l.startsWith("Premises"))) fails.push(`homeForEveryTerm no longer says the premises off a form with no blank for them: ${JSON.stringify(off.homeless)}`);
console.log(`term-parts: ${cases.length + 2} case(s); ${fails.length} finding(s) (0 before a release)`);
for (const f of fails) console.log(`  ${f}`);
if (fails.length) process.exit(1);
