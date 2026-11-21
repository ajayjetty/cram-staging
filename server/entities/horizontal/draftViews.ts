/**
 * HIS DRAFTS, READ (the owner's spec 10-22, HORIZONTAL-ONE-WAY): the draft door's views, run by query_records kind draft. A draft is
 * written only by the draft tool (a new version each time) and acted on only by act, so the door changes nothing: update and remove
 * are withheld. Named views:
 *  - drafts: every draft as it stands now (the newest version of each, by the kind's own filters): what it is, its title, where it
 *    stands, its address for a page and who can open it, the records it is about, its figures as they read now, what was flagged;
 *  - versions: one draft's line, every version, oldest first, with when each was made and published.
 * A read, nothing moves. A read that fails is said, never "none". Shared code: it names no trade.
 */
import { and, desc, eq, isNull } from "drizzle-orm";
import type { ListCard } from "../../../shared/cards";
import type { DoorOverlay } from "../../records/doors";
import type { ViewSpec } from "../../records/types";
import { draftLinks, drafts } from "../../../drizzle/schema";
import { shownZone } from "../../timezone";
import { DRAFT } from "./draft";

const KIND_WORD: Record<string, string> = { page: "page", post: "post", email: "email", document: "document", image: "picture", reminder: "reminder" };
/**
 * A FLAGGED DRAFT SAYS WHAT IS TO CHECK, BY ITS KEPT REASONS (the owner's LOI test 10-26: two drafts read "a figure to check" when one had no
 * figure at all, only no one to send it to). From the typed reasons of its flags (drafts.ts, draftFlags.reason), never its words. Pure.
 */
const FLAG_SAID: Record<string, string> = {
  not_read: "a figure not on file", not_on_file: "a value not on file", no_address: "no email address for someone on it",
  no_recipient: "no one to send it to", no_subject: "no subject", bad_recipient: "an address to check", no_review_link: "no review link on file",
};
export function flaggedSaid(reasons: string[]): string {
  const said = Array.from(new Set(reasons.map((r) => FLAG_SAID[r] ?? "something to check")));
  return said.length ? `Draft, to check: ${said.join("; ")}` : "Draft, something to check";
}

const STATUS_WORD: Record<string, string> = { draft: "Draft", flagged: "Draft, a figure to check", held: "Waiting for your yes", done: "Done", superseded: "Replaced by a newer version" };
const LINK_WORD: Array<[keyof typeof draftLinks.$inferSelect, string]> = [["propertyId", "building"], ["listingId", "space"], ["contactId", "contact"], ["dealId", "deal"], ["searchId", "client search"]];

const when = (d: Date | string | null | undefined, tz?: string | null): string => {
  const x = d ? new Date(d) : null;
  return x && !Number.isNaN(x.getTime()) ? x.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", ...shownZone(tz) }) : "";
};

async function dbOrThrow() {
  const { getDb } = await import("../../db");
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db;
}

/** The records each draft is about, by draft, for Claude: "space #1, building #1". */
async function aboutOf(businessId: number, ids: number[]): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  if (!ids.length) return out;
  const { draftLinksBy } = await import("../../drafts");
  const rows = await draftLinksBy(businessId, { draftId: ids });
  for (const r of rows) {
    const [col, word] = LINK_WORD.find(([c]) => r[c] != null) ?? [null, ""];
    if (!col) continue;
    if (!out.has(r.draftId)) out.set(r.draftId, []);
    out.get(r.draftId)!.push(`${word} #${r[col]}`);
  }
  return out;
}

const draftsNow: ViewSpec = {
  describe: "every draft as it stands now (the newest version of each): what it is, its title, where it stands, a page's address and who can open it, the records it is about, its figures as they read now and anything flagged",
  one: false,
  filtered: true,
  run: async (businessId, _row, _args, ctx) => {
    const db = await dbOrThrow();
    const rows = (await db.select().from(drafts)
      .where(and(eq(drafts.businessId, businessId), isNull(drafts.supersededAt)))
      .orderBy(desc(drafts.id))).filter((d) => !ctx.only || ctx.only.ids.has(d.id));
    if (!rows.length) return { text: ctx.only ? `No draft on file matches ${ctx.only.said.join(", ")}.` : "No drafts on file yet." };
    const { bindingsOf, flagsOf, recipientsOf } = await import("../../drafts");
    const { readBound } = await import("../../draftValues");
    const { linesWithFigures } = await import("../../draftWords");
    const { pageLink } = await import("../../draftAct");
    const about = await aboutOf(businessId, rows.map((r) => r.id));
    const flags = await flagsOf(businessId, rows.map((r) => r.id));
    const text: string[] = [];
    const cardRows: ListCard["rows"] = [];
    for (const d of rows) {
      const what = KIND_WORD[d.kind] ?? d.kind;
      const link = d.kind === "page" || d.kind === "document" ? pageLink(d.slug) : "";
      const open = d.kind === "page" || d.kind === "document" ? (d.publishedAt ? "published: anyone can open it" : "not published: only he can open it") : "";
      const figures = d.kind === "page" ? linesWithFigures(d.content, (await readBound(businessId, await bindingsOf(businessId, d.id))).values) : [];
      const flagged = flags.filter((f) => f.draftId === d.id).map((f) => f.figure);
      const state = d.status === "flagged" ? flaggedSaid(flags.filter((f) => f.draftId === d.id).map((f) => f.reason)) : STATUS_WORD[d.status] ?? d.status;
      text.push([
        `- draft #${d.id} (${what}${d.platform ? ` for ${d.platform}` : ""}, version ${d.version}): "${d.title ?? ""}", ${state}, made ${when(d.createdAt, ctx.tz)}`,
        d.imageUrl ? "; with a picture" : "",
        link ? `; at ${link}, ${open}` : "",
        about.get(d.id)?.length ? `; about ${about.get(d.id)!.join(", ")}` : "",
        figures.length ? `; shows now: ${figures.join("; ")}` : "",
        flagged.length ? `; flagged: ${flagged.join(", ")}` : "",
        d.kind === "email" ? `; to: ${(await recipientsOf(businessId, d.id)).map((r) => `${r.name ?? ""}${r.contactId ? ` (contact #${r.contactId})` : ""} ${r.email ? r.email : "email not on file"}`).join(", ")}; for: ${d.purpose ?? "not on file"}` /* Rule 4 */ : "",
        d.kind !== "page" && d.kind !== "document" ? `; words: ${d.content}` : "",
      ].join(""));
      cardRows.push({ name: d.title ?? what, meta: [figures.join("; "), link].filter(Boolean).join(" · "), right: state });
    }
    const card: ListCard = { kind: "list", title: "Your drafts", rows: cardRows, total: cardRows.length, agent: "microsites" };
    return { card, text: [`**Your drafts** (${rows.length}):`, ...text].join("\n"), listed: rows.map((r) => r.id) };
  },
};

const versions: ViewSpec = {
  describe: "one draft's versions, oldest first: when each was made and published, and which is newest",
  one: true,
  run: async (businessId, row, _args, ctx) => {
    const db = await dbOrThrow();
    const all = await db.select().from(drafts).where(eq(drafts.businessId, businessId));
    const byId = new Map(all.map((d) => [d.id, d] as const));
    let first = byId.get(row!.id);
    if (!first) return { text: `There is no draft #${row!.id} on file.` };
    while (first.previousDraftId != null && byId.has(first.previousDraftId)) first = byId.get(first.previousDraftId)!;
    const line = [first];
    for (;;) {
      const next = all.find((d) => d.previousDraftId === line[line.length - 1].id);
      if (!next) break;
      line.push(next);
    }
    return { text: line.map((d) => `- version ${d.version}, draft #${d.id}: made ${when(d.createdAt, ctx.tz)}${d.publishedAt ? `, published ${when(d.publishedAt, ctx.tz)}` : ""}, ${STATUS_WORD[d.status] ?? d.status}`).join("\n") };
  },
};

/** The draft contract's door: read only (a draft changes by a new version from the draft tool, and acts by act). */
export const draftDoor: DoorOverlay = {
  entities: [DRAFT.name], madeBy: { by: "tool", tool: "draft" },
  withhold: {
    update: "a draft is changed by writing a new version with the draft tool (revises), never in place",
    remove: "a draft is never taken off; a newer version takes its place",
  },
  views: { drafts: draftsNow, versions },
};
