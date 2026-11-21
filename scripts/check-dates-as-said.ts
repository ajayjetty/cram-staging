/**
 * A DAY AS EXACT AS HE SAID IT (L65, the owner 10-25: "'by spring', 'next June' -> June 30. Keep them as stated, with the anchor date, or
 * ask"). A build check ($0, no database, no model): fails with what it found.
 *  1. the move-in day (a client's search) and the day a deal's client needs the space by take, beside the day, a typed precision (day,
 *     month, season, quarter, year; the day is the period's first) and keep the day it was said; Claude is told never to give a day he
 *     did not say (the search form told it "by the end of May is May 31");
 *  2. every writer passes the precision through: the search's op, the client talk, the one writer of a deal's client needs, the deal's
 *     own update (its contract: a new day with no precision is a day, never the period kept before);
 *  3. it is said as the period with the day he said it, on every card and in the deal's risk line, and compared through the period's last day.
 * Not covered: whether Claude names the precision (a real turn); the brief's history rows keep no precision; other date facts.
 */
import { readFileSync } from "node:fs";
process.env.DOTENV_CONFIG_PATH = "/dev/null";
const fails: string[] = [];
const src = (f: string) => readFileSync(f, "utf8");
const { periodSaid, dateAsSaid, periodEndSql, PERIOD_DAY_RULE } = await import("../server/entities/datePrecision");

for (const [day, p, want] of [["2027-06-01", "month", "June 2027"], ["2027-03-01", "season", "spring 2027"], ["2027-04-01", "quarter", "Q2 2027"], ["2027-01-01", "year", "2027"], ["2026-12-01", null, "Dec 1, 2026"]] as const)
  if (periodSaid(day, p) !== want) fails.push(`${day} as ${p ?? "a day"} reads "${periodSaid(day, p)}", not "${want}"`);
if (dateAsSaid("2027-06-01", "month", "2026-10-25") !== "June 2027, said Oct 25, to confirm") fails.push(`a month said reads "${dateAsSaid("2027-06-01", "month", "2026-10-25")}"`);
if (dateAsSaid("2026-12-01", "day", "2026-10-25") !== "Dec 1, 2026") fails.push("a day given is not said as that day");
if (periodEndSql("d", "p").indexOf("when 'season' then") < 0) fails.push("a season is not compared through its last day");
if (PERIOD_DAY_RULE.indexOf("never a day he did not give") < 0) fails.push("Claude is not told never to give a day he did not say");

const ops = src("server/verticals/realestate/entities/searchOps.ts"), talk = src("server/verticals/realestate/entities/clientTalkOps.ts"), needs = src("server/verticals/realestate/entities/dealClientNeeds.ts");
const deal = src("server/verticals/realestate/entities/deal.ts"), search = src("server/verticals/realestate/entities/search.ts"), views = src("server/verticals/realestate/entities/dealViews.ts"), display = src("server/entities/display.ts");
if (ops.indexOf("by the end of May is May 31") >= 0) fails.push("the search form still tells Claude to turn a month into its last day");
if (ops.indexOf("moveInByPrecision: z.enum(DATE_PRECISIONS)") < 0 || ops.indexOf("await moveInAsSaid(businessId, patch, w.after, ctx.reason)") < 0) fails.push("the search's op does not take or keep the move-in day's precision");
if (talk.indexOf("clientNeedsByPrecision: z.enum(DATE_PRECISIONS)") < 0 || talk.indexOf("needsByPrecision: typeof patch.clientNeedsByPrecision") < 0) fails.push("the client talk does not pass the precision");
if (needs.indexOf("patch.clientNeedsByPrecision = precGiven") < 0) fails.push("the one writer of a deal's client needs does not keep the precision");
if (deal.indexOf("clientNeedsByPrecision: fact.enum(") < 0 || deal.indexOf("clientNeedsBySaidOn: todayIso()") < 0 || deal.indexOf('changed.indexOf("clientNeedsByPrecision") < 0 ? { clientNeedsByPrecision: null }') < 0) fails.push("the deal's contract does not keep the precision and the day said, or keeps a period over a new day");
if (search.indexOf("moveInByPrecision: fact.enum(") < 0 || search.indexOf("moveInBySaidOn: fact.date(") < 0) fails.push("the search's contract has no precision or day said");
if (views.indexOf(`periodEndSql('d."clientNeedsBy"', 'd."clientNeedsByPrecision"')`) < 0 || views.indexOf(`periodEndSql('s."moveInBy"', 's."moveInByPrecision"')`) < 0 || views.indexOf("dateAsSaid(r.needs_first, r.needs_precision, r.needs_said_on)") < 0) fails.push("the deal's risk line does not compare through the period's end or say it as stated");
// The one formatter of a stored day (display.ts storedDaySaid, T6 11-02) says a period day as stated, and the card goes through it.
if (display.indexOf("dateAsSaid(day, prec,") < 0 || display.indexOf("at(storedDaySaid(c, k, v, p.facts));") < 0) fails.push("a card does not say a period day as stated");
// EVERY PATH THAT SAVES A DATE TAKES A PERIOD AS SAID (L148, the third time: "next June" passed as "2027-06" was refused as no day and
// passed again as "2027-06-30"). The typed period forms are read as the period's first day and its precision; each writer of a day that
// can be a period takes them: the search (open, add), the client talk, the deal (update, open), the one writer of a deal's client needs;
// the search's requirement says it as said; a task's due day and time tell Claude a period is no day (it asks).
{
  const { asPeriod } = await import("../server/entities/datePrecision");
  for (const [v, day, p] of [["2027-early", "2027-01-01", "third"], ["2027-H1", "2027-01-01", "half"], ["2027-06", "2027-06-01", "month"], ["2027-Q3", "2027-07-01", "quarter"], ["2027-spring", "2027-03-01", "season"], ["2027", "2027-01-01", "year"], ["2027-06-30", "2027-06-30", "day"]] as const) {
    const got = asPeriod(v);
    if (got?.day !== day || got?.precision !== p) fails.push(`"${v}" reads as ${JSON.stringify(got)}, not ${day} ${p}`);
  }
  if (periodSaid("2027-01-01", "third") !== "early 2027" || periodSaid("2027-07-01", "half") !== "second half of 2027") fails.push("early next year, or a half, is not said as said");
  if (periodEndSql("d", "p").indexOf("when 'third' then") < 0 || periodEndSql("d", "p").indexOf("when 'half' then") < 0) fails.push("early next year, or a half, is not compared through its end");
  if (asPeriod("next June") !== null) fails.push("words are read as a period (only the typed forms are)");
  const req = src("server/verticals/realestate/requirement.ts"), facts = src("server/entities/facts.ts"), task = src("server/entities/horizontal/task.ts");
  if (ops.indexOf('moveInBy: periodSchema("The day they must be in by.").optional(),') < 0) fails.push("the search form does not take a period for the move-in day");
  if ((ops.match(/periodOnPatch\(patch, "moveInBy"\)/g) ?? []).length < 2) fails.push("the search's open or add does not make a period its first day with its precision");
  if (talk.indexOf('clientNeedsBy: periodSchema(') < 0 || talk.indexOf('periodOnPatch(patch, "clientNeedsBy")') < 0) fails.push("the client talk does not take a period");
  const dops = src("server/verticals/realestate/entities/dealOps.ts");
  if ((dops.match(/periodOnPatch\((raw)?[pP]atch, "clientNeedsBy"\)/g) ?? []).length < 2) fails.push("the deal's update or open does not take a period");
  // F3 (BUILD-1030): a record's day fact takes the typed period; FIX3 (0218): every date does, with its precision column, and a day said
  // ahead (this one) refuses a period that had already ended
  if (deal.indexOf("clientNeedsBy: fact.date({ ahead: true,") < 0 || deal.indexOf("precision: deals.clientNeedsByPrecision") < 0 || facts.indexOf("schema: periodFactSchema(o.describe)") < 0) fails.push("the deal's needed-by fact does not take a period");
  if (needs.indexOf("asPeriod(needs.needsBy)") < 0) fails.push("the one writer of a deal's client needs does not take a period");
  if (req.indexOf('precision && precision !== "day" ? dateAsSaid(day, precision, saidOn)') < 0 || search.indexOf("moveInCriterion(t.moveInBy, t.moveInByPrecision, t.moveInBySaidOn)") < 0) fails.push("the search's requirement does not say a period as said");
  // THE OWNER 10-28 (0182): a period he said is kept as said, never asked for a day (it was "ask him for the day", L148).
  if (task.indexOf("it is kept in dueDay as the period, never a day he did not give, and never asked for (0182)") < 0 || task.indexOf("is kept as he said it, never asked for a day") < 0) fails.push("a task's due day or time does not keep a period as said");
}
// A change line says a period as said, in one line, never a day he did not give (the deal's card read "client needs it by nothing ->
// Mar 1, 2027, needed by, exact to nothing -> season").
{
  const { changeLines } = await import("../server/entities/display");
  const { DEAL } = await import("../server/verticals/realestate/entities");
  const lines = changeLines(DEAL as never, ["clientNeedsBy", "clientNeedsByPrecision", "clientNeedsBySaidOn"], {}, { clientNeedsBy: "2027-03-01", clientNeedsByPrecision: "season", clientNeedsBySaidOn: "2026-10-25" });
  if (lines.length !== 1 || lines[0].after !== "spring 2027, said Oct 25, to confirm") fails.push(`a change of a period day reads ${JSON.stringify(lines)}`);
}
if (fails.length) { console.error(`check-dates-as-said: FAIL\n  ${fails.join("\n  ")}`); process.exit(1); }
console.log("check-dates-as-said: a month, season, quarter or year he said is kept as said with the day he said it, said so everywhere, compared through its end");
