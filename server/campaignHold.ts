/**
 * A HELD CAMPAIGN SAYS HOW MANY PEOPLE IT GOES TO, AND WHO (the desk's order, 10-10, from the test lane's run). A
 * campaign held for his yes had no note of its own: Claude was shown its arguments ("recipient: all_customers;
 * tags: open-house-test") and the card said only 'to everyone tagged "open-house-test"', so a reply could say "all
 * customers" beside a tag that narrowed it to three. Now, at the hold, the people it would go to are read from the
 * records exactly as the send takes them (routers.ts execSendCampaign: his tags, else the audience Claude passed by its #id,
 * else every customer; then who can take email), and said: how many, and by name when they
 * are five or fewer. That sentence is kept on the held step (`goesTo`), so the card says it too (heldPlainWords.ts).
 *
 * A check that cannot be made stops the hold and says what could not be read (the desk's rule): nothing is held
 * when his contacts, his campaigns or the campaign's audience could not be read. A hold that could only be refused
 * is not held (Bug 382): nothing is held when nobody it would reach can take email.
 *
 * Shared code: it names no trade. Nothing here reads his sentence.
 */
import { getBusinessById, getCampaignsByBusinessId, getCustomersByBusinessId, getDb } from "./db";
import { audienceById } from "./audiences";
import { registerHoldArgs, registerHoldNote, registerHoldRefusal } from "./holdNotes";
import { exclusionNote, partitionEmailable } from "./recipientHonesty";
import { DEFAULT_LAPSE_DAYS, filterBySegment, type SegmentCriteria } from "./segments";
import { carryingTags, matchTags, tagNamesOf } from "./tagAudience";

/** Names are said up to this many; past it, the count alone. */
const NAMED_UP_TO = 5;

type Audience =
  | { read: false; what: string }
  | { read: true; goesTo: string; /** The same without the names: for the card's title. */ who: string; reach: number; left: string; nobody: string };

const idOf = (v: unknown): number | null => {
  const n = Number(String(v ?? "").replace("#", "").trim());
  return Number.isInteger(n) && n > 0 ? n : null;
};

const named = (names: string[]): string =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";

/** True for a send to more than one named address: the only kind that is held for his yes with an audience. */
const isBulk = (args: Record<string, unknown>): boolean => args.recipient === "all_customers" || tagNamesOf(args.tags).length > 0 || idOf(args.audienceId) != null;

/** Who the held send would reach, read now, picked as the send picks them. */
async function audienceOf(businessId: number, args: Record<string, unknown>): Promise<Audience> {
  if (!(await getDb())) return { read: false, what: "your contacts" };
  // His lapse window decides who is lapsed (night #26); unread, who this goes to is not said.
  let lapseDays: number;
  try { lapseDays = (await getBusinessById(businessId))?.winbackLapseDays ?? DEFAULT_LAPSE_DAYS; } catch { return { read: false, what: "your lapse window" }; }
  let roster: Awaited<ReturnType<typeof getCustomersByBusinessId>>;
  try { roster = await getCustomersByBusinessId(businessId); } catch { return { read: false, what: "your contacts" }; }
  const asked = tagNamesOf(args.tags);
  let matching = roster;
  let whom = "";
  if (asked.length) {
    const { found, missing } = matchTags(asked, roster as never);
    if (missing.length) return { read: true, goesTo: "", who: "", reach: 0, left: "", nobody: `no contact is tagged ${missing.map((t) => `"${t}"`).join(" or ")}` };
    matching = carryingTags(roster as never, found) as typeof roster;
    whom = `tagged ${asked.map((t) => `"${t}"`).join(" or ")}`;
  } else if (idOf(args.audienceId) != null) {
    // The saved audience Claude passed by its #id (step 6, the owner's order 10-21), as the send takes it.
    let seg: Awaited<ReturnType<typeof audienceById>>;
    try { seg = await audienceById(businessId, idOf(args.audienceId)!); } catch { return { read: false, what: "the audience it goes to" }; }
    if (!seg || seg.businessId !== businessId) return { read: true, goesTo: "", who: "", reach: 0, left: "", nobody: "that audience is not one of his" };
    matching = filterBySegment(roster as never, seg.criteria as SegmentCriteria, lapseDays) as typeof roster;
    whom = `in your "${seg.name}" audience`;
  }
  const part = partitionEmailable(matching as never);
  const n = part.sendable.length;
  const people = `${n} ${n === 1 ? "person" : "people"}${whom ? ` ${whom}` : whom}`;
  const who = n === 0 ? "" : !whom && n === roster.length ? `all ${n} of your customers` : people;
  const goesTo = who && `${who}${n <= NAMED_UP_TO ? `: ${named(part.sendable.map((c) => c.name))}` : ""}`;
  const nobody = matching.length === 0
    ? (whom ? `nobody is ${whom} right now` : "there are no customers on file yet")
    : matching.length === 1
      ? `the one ${whom ? `person ${whom}` : "customer"} cannot take email`
      : `none of the ${matching.length} ${whom ? `people ${whom}` : "customers"} can take email`;
  return { read: true, goesTo, who, reach: n, left: exclusionNote(part), nobody };
}

/**
 * HOW MANY A DRAFT CAMPAIGN REACHES, WHEN THAT IS KNOWN (D15, the owner's yes 10-21: the card of a campaign to 5 past clients said
 * "17 contacts", every contact of the account): its saved audience (segmentId), else the send held for his yes, counted as the
 * send counts it (those who can take email). Null when neither is on file: who it goes to is chosen when it is sent, never guessed.
 */
export async function campaignReach(businessId: number, campaign: { id: number; segmentId?: number | null }): Promise<number | null> {
  if (campaign.segmentId != null) {
    const a = await audienceOf(businessId, { audienceId: campaign.segmentId });
    return a.read ? a.reach : null;
  }
  const db = await getDb();
  if (!db) return null;
  const { aiTasks } = await import("../drizzle/schema");
  const { and, eq, desc } = await import("drizzle-orm");
  const { heldStepOf } = await import("./heldSteps");
  const rows = await db.select({ payload: aiTasks.payload }).from(aiTasks)
    .where(and(eq(aiTasks.businessId, businessId), eq(aiTasks.status, "awaiting_approval"))).orderBy(desc(aiTasks.id));
  for (const r of rows) {
    const h = heldStepOf(r.payload);
    if (h?.tool !== "send_campaign" || idOf(h.args.campaignId) !== campaign.id || !isBulk(h.args)) continue;
    const a = await audienceOf(businessId, h.args);
    return a.read ? a.reach : null;
  }
  return null;
}

// The sentence is kept on the step, so the card and its words say it, read once at the hold: who and how many (goesTo),
// the same without the names for the card's title (goesWho), and who is left out (goesLeft; the desk, 10-11, row N6).
registerHoldArgs("send_campaign", async (businessId, args) => {
  if (!isBulk(args)) return args;
  const a = await audienceOf(businessId, args);
  return a.read && a.goesTo ? { ...args, goesTo: a.goesTo, goesWho: a.who, ...(a.left ? { goesLeft: a.left } : {}) } : args;
});

registerHoldRefusal("send_campaign", async (businessId, args) => {
  if (!isBulk(args)) return null;
  const a = await audienceOf(businessId, args);
  if (!a.read) return `Nothing is held: ${a.what} could not be read just now, so who this campaign would go to is not known. Nothing was sent. Ask again in a moment.`;
  if (a.reach === 0) return `Nothing is held: ${a.nobody}, so this campaign would go to nobody.${a.left ? ` ${a.left}` : ""} Nothing was sent and nothing is waiting.`;
  return null;
}, "audience");

// What he is shown before the yes, and what Claude is told in place of the arguments: who, how many, who is left out.
registerHoldNote("send_campaign", async (businessId, args) => {
  if (!isBulk(args)) return "";
  const a = await audienceOf(businessId, args);
  if (!a.read || !a.goesTo) return "";
  return `This campaign goes to ${a.goesTo}.${a.left ? ` ${a.left}` : ""}`;
}, { whole: true });

/**
 * WHO EACH HELD CAMPAIGN GOES TO, by the campaign's id (the desk, 10-12, night #12 and case 104's rule: a held campaign
 * says who it goes to). Read from the send held for his yes, as the hold reads it: "2 people tagged "regulars": Odile
 * Farrant and Bram Kettlewell", or why nobody it reaches can take email. A campaign with no send held is not in the map:
 * who it goes to is chosen when it is sent, and nothing is guessed. A failed read is THROWN, never an empty map (G8):
 * the caller says who it goes to could not be read.
 */
export async function heldAudiences(businessId: number): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const { aiTasks } = await import("../drizzle/schema");
  const { and, eq } = await import("drizzle-orm");
  const { heldStepOf } = await import("./heldSteps");
  const rows = await db.select({ payload: aiTasks.payload }).from(aiTasks)
    .where(and(eq(aiTasks.businessId, businessId), eq(aiTasks.status, "awaiting_approval")));
  for (const r of rows) {
    const h = heldStepOf(r.payload);
    const id = h?.tool === "send_campaign" ? idOf(h.args.campaignId) : null;
    if (id == null || out.has(id)) continue;
    const a = await audienceOf(businessId, h!.args);
    if (!a.read) throw new Error(`who held campaign #${id} goes to could not be read: ${a.what}`);
    out.set(id, a.goesTo || `nobody: ${a.nobody}`);
  }
  return out;
}
