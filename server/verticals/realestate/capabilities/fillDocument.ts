/**
 * FILL_DOCUMENT: ONE TOOL FOR EVERY DOCUMENT THE BROKERAGE MAKES (step 5 of the owner's order, 10-21: "Claude does interpretation
 * and reasoning; the app does typed persistence, retrieval, calculation and execution"). Claude says WHICH document (`document`,
 * a typed choice) and passes that document's own typed inputs under the key of the same name; this tool validates them and runs
 * the work that makes that document:
 *
 *   addendum         changes to a contract in place, as a PDF         dealWork.ts execDraftAddendum
 *   packet           several of his forms filled from one deal        packetWork.ts execFillPacket (askFirst packetAskFirst)
 *   merged_packet    documents merged into one PDF; lender/investor   propertyWork.ts execBuildPacket
 *   agreement        his representation or listing agreement, a lead  entities/leadOps.ts fillLeadAgreement
 *   listing_package  a listing's marketing package                    listingPackage.ts execMakeListingPackage
 *   client_page      a client's page of the listings passed           clientPageWork.ts execMakeClientPage
 *   owner_statement  a building's owner statement for a month         ownerStatement.ts execOwnerStatement
 *   web_form         the web form for a valuation, statement, memo... deskWork.ts execOpenDesk / execOpenLeaseFromApplication
 *
 * The work underneath decides nothing: each record is the one Claude passes by #id (no deal, client, form, letter or listing
 * taken from the conversation, the newest one or a ranking), and nothing is written to the deal, its terms or its parties here:
 * terms, prices and people are written first by change_record, and the document is made from what is on file. Every run is
 * inside the trade's rules (call.ts brokerageRun / brokerageAsk). A call may carry several documents: each is made on its own,
 * in order, and each answer returned. The flyer is every business's make_flyer. A letter of intent or a purchase offer is
 * fill_letter's (S7, plan 11-02: the deal and his form only, filled by code); a letter already drafted is opened by open_letter; a
 * tenant notice holds an email, and is the send's. A send is asked of email_letter or email_document once the document is made.
 */
import { z } from "zod";
import { choice, defineCapability, factOf, ref, type CapabilityCtx, type CapabilityOut } from "../../../capabilities/define";
import { brokerageAsk, brokerageRun } from "./call";
import { resultLine } from "../../../sendResult";

/** Every document this tool makes, as Claude names it. */
export const DOCUMENT_KINDS = [
  "addendum", "packet", "merged_packet", "agreement",
  "listing_package", "client_page", "owner_statement", "web_form",
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

// ── Shared pieces of the inputs ─────────────────────────────────────────────────────────────────────────────────────

const LISTINGS = (say: string) => z.array(ref("market_listing")).describe(say);

// ── Each document's own inputs ────────────────────────────────────────────────────────────────────────────────────

const ADDENDUM = {
  dealId: ref("deal?", "The deal whose contract it changes"),
  contractTitle: z.string().optional().describe("optional, e.g. the lease"),
  amended: z.array(z.object({
    label: z.string(), from: z.string().optional(), to: z.string(),
    field: z.string().optional().describe("The term's field key, as a round of terms names it (baseRate, freeRent...), when it has one"),
  })).optional().describe("[{\"label\":\"Base Rate\",\"from\":\"<optional current>\",\"to\":\"<new, VERBATIM>\"}]"),
  struck: z.array(z.object({ reference: z.string(), text: z.string().optional() })).optional()
    .describe("[{\"reference\":\"<clause NUMBER, e.g. 14.2>\",\"text\":\"<optional pasted clause text>\"}]"),
  added: z.array(z.string()).optional().describe("[\"<a new agreed term, in plain words>\"]"),
};

const PACKET = {
  dealId: ref("deal?", "The deal the forms are filled from; without it nothing is filled and the deals are listed"),
  forms: z.array(ref("template")).optional().describe("Each of his forms (templates) by #id, a list even for one; without them nothing is filled and his forms are listed"),
  templateId: ref("template?", "One form, as the other documents take it: the same as forms holding that id"),
  uploadId: ref("upload?", "A Word form he just sent, when that is the form to fill"),
};

const MERGED_PACKET = {
  documents: z.array(z.string()).optional().describe("[\"<each document he asked for, in his words>\"]: said back with the list; never picks one"),
  pieces: z.array(z.object({ uploadId: ref("upload?"), documentId: ref("document?") })).optional()
    .describe("The pieces in order, each an upload or a made document by its #id, from the list this document gives. Without them nothing is built (a lender or investor packet is built from the records and needs none)."),
  // The packet's name is the title of the document it files (propertyWork.ts execBuildPacket: title: name), so its description is that fact's (2.11).
  name: factOf("document", "title", z.string().optional()),
  propertyId: ref("property?", "The building it is for"),
  kind: choice(["lender", "investor"]).describe("lender or investor: a packet built from the portfolio's records; leave it out for an ordinary packet."),
  for: z.string().optional().describe("Who the lender or investor packet is for, in his words."),
  ownerContactId: ref("contact?", "One owner, for that owner's buildings"),
};

const AGREEMENT = {
  leadId: ref("lead", "The lead"),
  templateId: ref("template?", "His agreement form; without it his forms are listed"),
};

const LISTING_PACKAGE = {
  dealId: ref("deal?", "The listing's deal; without it nothing changes and the deals are listed"),
  draftLabel: z.string().optional().describe("optional: the line printed at the top, his words, e.g. Internal draft, not for distribution"),
  title: z.string().optional().describe("optional: its title as he named it"),
  sections: z.array(z.object({
    heading: z.string(),
    facts: z.array(z.object({
      label: z.string().optional(),
      value: z.string().optional(),
      source: z.enum(["on_record", "landlord_provided", "seller_provided", "unverified", "unresolved"]),
      note: z.string().optional(),
    })),
  })).describe("[{\"heading\":\"<e.g. The space>\",\"facts\":[{\"label\":\"<e.g. Size>\",\"value\":\"<as on record or as given, e.g. 3,200 RSF>\",\"source\":\"on_record|landlord_provided|seller_provided|unverified|unresolved\",\"note\":\"<optional: one line, e.g. what is still to confirm>\"}]}]"),
};

const CLIENT_PAGE = {
  searchId: ref("client_search?", "The client's search the page is for"),
  listings: LISTINGS("The listings to put on it by their #ids, in order; the page is exactly these."),
  page: choice(["separate", "published"]).describe("optional: 'separate' ONLY when they ask for another page beside the one this client has; 'published' ONLY when they say to update the page the client already has; omit otherwise: made again, it is the same private page at the same link"),
  look: z.string().max(40).optional().describe("optional: classic_broker, editorial or modern_dark ONLY when he names a look (\"the Editorial template\"; \"make it darker\" = modern_dark); omit and it keeps the page's look"),
};

const OWNER_STATEMENT = {
  propertyId: ref("property?", "The building"),
  month: z.string().describe("YYYY-MM, worked out from his words and the NOW you are told"),
};

/** What the web form makes: an opinion of value, an owner statement, a memorandum, a survey from a file, a lease from an application. */
const FORM_KINDS = ["bov", "property_report", "offering_memorandum", "availability_survey", "lease"] as const;
const WEB_FORM = {
  kind: z.enum(FORM_KINDS).describe("bov (what it is worth, an opinion of value) | property_report (an owner's monthly statement) | offering_memorandum | availability_survey (a survey made from a file) | lease (fill the lease from a rental application)"),
  fileId: ref("upload?", "When they sent a file to make it from: on the attachment's line"),
  dealId: ref("deal?", "For a memorandum: the deal it is for"),
};

/** Each document's inputs, under the key of the same name. */
const INPUTS = {
  addendum: ADDENDUM, packet: PACKET, merged_packet: MERGED_PACKET,
  agreement: AGREEMENT, listing_package: LISTING_PACKAGE, client_page: CLIENT_PAGE,
  owner_statement: OWNER_STATEMENT, web_form: WEB_FORM,
} satisfies Record<DocumentKind, z.ZodRawShape>;

const SAYS: Record<DocumentKind, string> = {
  addendum: "document addendum: an addendum recording changes to a contract already in place",
  packet: "document packet: several of the firm's own forms filled from one deal, as one packet",
  merged_packet: "document merged_packet: several documents into one PDF, or a lender or investor packet",
  agreement: "document agreement: his representation or listing agreement filled for a lead",
  listing_package: "document listing_package: a listing's marketing package",
  client_page: "document client_page: a client-facing page of the listings passed",
  owner_statement: "document owner_statement: a building's owner statement for a month",
  web_form: "document web_form: the web form where a valuation, a statement from a file, a memorandum, a survey from a file or a lease from an application is made",
};

/** Each document's own form, strict: an input that is not that document's is refused with its name. */
const FORMS = Object.fromEntries(DOCUMENT_KINDS.map((k) => [k, z.strictObject(INPUTS[k])])) as unknown as Record<DocumentKind, z.ZodObject<z.ZodRawShape>>;

const input = {
  document: z.enum(DOCUMENT_KINDS).describe(`Which document: ${DOCUMENT_KINDS.join("|")}. Its inputs go under the key of the same name.`),
  ...Object.fromEntries(DOCUMENT_KINDS.map((k) => [k, FORMS[k].optional().describe(`${SAYS[k]}. Only with document ${k}.`)])),
} as { document: z.ZodEnum<{ [K in DocumentKind]: K }> } & { [K in DocumentKind]: z.ZodOptional<z.ZodObject<(typeof INPUTS)[K]>> };

/** The chosen document's own inputs ({} when none were passed). Pure. */
const ownOf = (args: Record<string, unknown>, kind: DocumentKind): Record<string, unknown> => {
  const v = args[kind];
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
};

// ── Each document's run ─────────────────────────────────────────────────────────────────────────────────────────────

type Run = (ctx: CapabilityCtx, args: Record<string, unknown>) => Promise<CapabilityOut | null>;

const RUNS: Record<DocumentKind, Run> = {
  addendum: (ctx, a) => brokerageRun(ctx, a, async (biz) => (await import("../dealWork")).execDraftAddendum(biz, a as never, ctx.said)),
  packet: (ctx, a) => brokerageRun(ctx, a, async (biz) => (await import("../packetWork")).execFillPacket(biz, a, ctx.said)),
  merged_packet: (ctx, a) => brokerageRun(ctx, a, async (biz) => (await import("../propertyWork")).execBuildPacket(biz, a as never, ctx.said)),
  agreement: (ctx, a) => brokerageRun(ctx, a, async (biz) => (await import("../entities/leadOps")).fillLeadAgreement(biz.id, a.leadId as number, (a.templateId as number | undefined) ?? null, ctx.said)),
  listing_package: (ctx, a) => brokerageRun(ctx, a, async (biz) => (await import("../listingPackage")).execMakeListingPackage(biz, a, ctx.said)),
  client_page: (ctx, a) => brokerageRun(ctx, a, async (biz) => (await import("../clientPageWork")).execMakeClientPage(biz, a, ctx.said)),
  owner_statement: (ctx, a) => brokerageRun(ctx, a, async (biz) => (await import("../ownerStatement")).execOwnerStatement(biz, a)),
  web_form: (ctx, a) => brokerageRun(ctx, a, async (biz) => {
    const desk = await import("../deskWork");
    const fileId = (a.fileId as number | undefined) ?? null;
    const kind = a.kind as (typeof FORM_KINDS)[number];
    if (kind === "lease") return desk.execOpenLeaseFromApplication(fileId);
    // A memorandum on a deal says what is on file for it and what it lacks (the test lane's T5 16, 10-13).
    if (kind === "offering_memorandum" && a.dealId != null) {
      const { memorandumOnFile } = await import("../entities/documentViews");
      return `${desk.execOpenDesk(biz, "offering_memorandum", ctx.said, fileId)}\n\n${await memorandumOnFile(biz.id, a.dealId as number)}`;
    }
    return desk.execOpenDesk(biz, kind, ctx.said, fileId);
  }),
};

/** What a slow document would only have said (which deal, which form, which listings), asked in the turn; null for the others. */
const ASKS: Partial<Record<DocumentKind, (ctx: CapabilityCtx, a: Record<string, unknown>) => Promise<string | null>>> = {
  packet: (ctx, a) => brokerageAsk(ctx, a, async (biz) => (await import("../packetWork")).packetAskFirst(biz, a, ctx.said)),
};

/** Which documents run behind the conversation (their old tools' `slow`): the packet with its card. */
export const SLOW_DOCUMENTS: Partial<Record<DocumentKind, { card?: true }>> = { packet: { card: true } };

/** Every document this call carries, in order: the one `document` names first, then each other whose inputs the call carries. Pure. */
const kindsOf = (args: Record<string, unknown>): DocumentKind[] => {
  const first = typeof args.document === "string" && (DOCUMENT_KINDS as readonly string[]).indexOf(args.document) >= 0 ? (args.document as DocumentKind) : null;
  return first ? [first, ...DOCUMENT_KINDS.filter((k) => k !== first && args[k] !== undefined)] : [];
};

/** One document of the call: its own form checked (a required input refused with its name), then its work. */
async function runOne(ctx: CapabilityCtx, args: Record<string, unknown>, kind: DocumentKind): Promise<CapabilityOut | null> {
  const parsed = FORMS[kind].safeParse(ownOf(args, kind));
  if (!parsed.success) return { refused: `Nothing was made: document ${kind} needs ${parsed.error.issues.map((i) => `${kind}.${i.path.join(".") || "(its inputs)"} (${i.message})`).join(", ")}.` };
  return RUNS[kind](ctx, parsed.data as Record<string, unknown>);
}

/** Each document's answer, in the call's order, as one answer: refused only when every one was. Pure. */
function together(outs: Array<CapabilityOut | null>): CapabilityOut | null {
  if (outs.length === 1) return outs[0];
  const words = (o: CapabilityOut | null): string => (o == null ? "That could not be run." : typeof o === "string" ? o : "refused" in o ? o.refused : o.note);
  const text = outs.map(words).filter((t) => t.trim()).join("\n\n");
  if (outs.every((o) => o == null || (typeof o === "object" && "refused" in o))) return { refused: text };
  const pending = outs.find((o): o is { note: string; pending: NonNullable<Extract<CapabilityOut, { pending: unknown }>["pending"]> } => o != null && typeof o === "object" && "pending" in o);
  return pending ? { note: text, pending: pending.pending } : text;
}

export const FILL_DOCUMENT = defineCapability({
  name: "fill_document",
  label: "Making your document",
  module: "realestate",
  catalog: "Use when the owner wants a document drafted, filled or made: an addendum, his forms as a packet, an agreement, a marketing package, a client's page, an owner statement, or the web form for a valuation.",
  input,
  tier: "draft",
  why: "A document made from his records for him to read first; nothing is sent",
  // Behind the conversation exactly when a document of the call ran behind it before (SLOW_DOCUMENTS); the card if any has one.
  slowFor: (inputs) => {
    const slow = kindsOf(inputs as Record<string, unknown>).flatMap((k) => (SLOW_DOCUMENTS[k] ? [SLOW_DOCUMENTS[k]!] : []));
    return slow.length ? (slow.some((x) => x.card) ? { card: true } : {}) : undefined;
  },
  askFirst: async (ctx, inputs) => {
    const args = inputs as Record<string, unknown>;
    const kinds = kindsOf(args);
    const asked: Array<{ kind: DocumentKind; text: string }> = [];
    for (const kind of kinds) {
      const parsed = FORMS[kind].safeParse(ownOf(args, kind));
      // A form that does not parse is refused by the run, in the turn: nothing to ask here.
      const text = parsed.success && ASKS[kind] ? await ASKS[kind]!(ctx, parsed.data as Record<string, unknown>) : null;
      if (text) asked.push({ kind, text });
    }
    if (!asked.length) return null;
    // An ask answers the whole call in the turn: nothing of it was made; the documents that wait for the call again, as data.
    const waiting = kinds.filter((k) => !asked.some((a) => a.kind === k));
    return [...asked.map((a) => a.text), ...(waiting.length ? [resultLine({ made: false, waiting }, waiting.map((k) => ({ job: "fill_document", kind: k })))] : [])].join("\n\n");
  },
  run: async (ctx, inputs) => {
    const args = inputs as Record<string, unknown>;
    const kinds = kindsOf(args);
    if (!kinds.length) return { refused: `Nothing was made: document is one of ${DOCUMENT_KINDS.join(", ")}.` };
    // Each document of the call on its own, in order; each answer returned.
    const outs: Array<CapabilityOut | null> = [];
    for (const kind of kinds) outs.push(await runOne(ctx, args, kind));
    return together(outs);
  },
});

export const FILL_DOCUMENT_CAPABILITIES = [FILL_DOCUMENT];
