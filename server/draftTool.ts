/**
 * THE DRAFT TOOL'S RUN (capabilities/horizontal/drafts.ts): his turn's reads handed to the draft door for the number check, the
 * draft saved (drafts.ts saveDraft), and the reply in his words: what it is, where it opens and who can open it, what it shows now,
 * figures first, and what was flagged. For Claude, the draft's #id and how a change or an action is made.
 * Shared code: it names no trade.
 */
import { optionalRead } from "./notRead";
import type { CapabilityCtx, CapabilityOut } from "./capabilities/define";
import { addTurnCard, addTurnPreview, draftsSavedThisTurn, noteDraftSaved, recordsReadThisTurn } from "./_core/turnPayload";
import { resultText, type NextStep } from "./sendResult";
import { ADDRESS_KINDS, LIVING_KINDS, NOT_ON_FILE, saveDraft, withMarkers, type DraftInput } from "./drafts";
import { linesWithFigures } from "./draftWords";
import { pageLink } from "./draftAct";
import { DRAFT_LOOKS } from "./entities/horizontal/draft";

const KIND_WORDS: Record<string, string> = { page: "page", post: "post", email: "email", document: "document", image: "picture", reminder: "reminder" };

/** What the draft tool takes beside the draft itself: a post's picture, drawn from words. */
export type DraftToolInput = DraftInput & { picture?: string | null };

/** A post's account, checked as every post's is (socialConnector.ts, socialPlatforms.ts): the words why not, or null. */
async function postAccountFault(platform: string): Promise<string | null> {
  const { notPostedHere } = await import("./socialConnector");
  const { DRAFTED_PLATFORMS, isDraftedPlatform } = await import("./socialPlatforms");
  const p = platform.trim().toLowerCase();
  const notHere = notPostedHere(p);
  if (notHere) return `Not saved: ${notHere}`;
  return isDraftedPlatform(p) ? null : `Not saved: a post is written for ${DRAFTED_PLATFORMS.join(", ")}; platform came as ${JSON.stringify(platform)}. Ask him which.`;
}

/**
 * A POST'S PICTURE, MADE AS EVERY POST'S PICTURE IS (the spec: image making stays as it is): drawn by the picture maker
 * (pictureMaker.ts makePicture) from Claude's words for it. (His own photo on a drafted post: not taken here yet; see the report of
 * 10-22: on the strict up-front tool the real model filled a photo #id on every call.) A picture that could not be made is said, and the
 * post is saved without one.
 */
async function postPicture(ctx: CapabilityCtx, input: DraftToolInput): Promise<{ url: string | null; said: string }> {
  const theme = String(input.picture ?? "").trim();
  if (!theme) return { url: null, said: "" };
  try {
    const { makePicture } = await import("./pictureMaker");
    const { url } = await makePicture(ctx.biz as never, { use: "post", theme, platform: String(input.platform ?? "") });
    return { url, said: "A picture was drawn for it." };
  } catch (e) {
    const why = (e as Error)?.message?.split("\n")[0] ?? String(e);
    console.error(`[draft] biz=${ctx.biz.id} the post's picture could not be drawn: ${why}`);
    return { url: null, said: `The picture could not be drawn just now (${why}); the post is saved without one.` };
  }
}

export async function execDraft(ctx: CapabilityCtx, input0: DraftToolInput): Promise<CapabilityOut> {
  // THE SAME DRAFT CALLED AGAIN IN THE SAME TURN IS ITS NEW VERSION, NEVER A SECOND DRAFT (L60, the rerun's F7/10c: the picture could
  // not be drawn, Claude called again to retry it, and two identical posts were saved; L61, F7/10: an email saved with no link, then
  // again with its links, left the first one standing): a call with no revises that is the same draft as one this turn saved (the
  // same kind, account and recipients, and the same title, or with no title the same words) revises that draft, which is kept as
  // replaced by it. Typed fields compared whole, no word read.
  const toKey = (to: unknown) => JSON.stringify(Array.isArray(to) ? to.map((t) => ({ c: (t as { contact_id?: unknown }).contact_id ?? null, e: String((t as { email?: unknown }).email ?? "").trim().toLowerCase() })) : []);
  const title0 = String(input0.title ?? "").trim();
  const same = input0.revises == null ? draftsSavedThisTurn().filter((d) => d.kind === String(input0.kind ?? "").trim().toLowerCase()
    && d.platform === String(input0.platform ?? "").trim().toLowerCase() && d.to === toKey(input0.to)
    && (title0 ? d.title === title0 : d.content === String(input0.content ?? ""))).pop() : undefined;
  const input: DraftToolInput = same ? { ...input0, revises: same.id } : input0;
  const isPost = String(input.kind ?? "").trim().toLowerCase() === "post";
  if (isPost && input.platform) { const fault = await postAccountFault(String(input.platform)); if (fault) return { refused: fault }; }
  const picture = isPost ? await postPicture(ctx, input) : { url: null, said: "" };
  const reads = recordsReadThisTurn();
  // His business profile is a source too (the desk, 10-22): its name, address, phone, email and website as on file.
  const { getBusinessById } = await import("./db");
  const b = (await getBusinessById(ctx.biz.id)) as Record<string, unknown> | null;
  // His own words this turn are a source too (rule 3: what the user said), and his review page, which the app makes for him.
  const { reviewPageUrl } = await import("./reviewLinks");
  // A REVIEW LINK IS ON FILE only when his Google listing is connected (its Place ID): only then does a review ask carry one
  // (the desk's L42); otherwise its link is flagged and the ask cannot go.
  const site = String(input.review_site ?? "google").trim().toLowerCase() || "google";
  const reviewLinkOnFile = site === "google" && !!String(b?.googlePlaceId ?? "").trim();
  const profile = [
    ...(b ? ["name", "address", "city", "state", "postalCode", "phone", "email", "website"].map((k) => b[k]).filter((v) => v != null && String(v).trim()) : []),
    ctx.said, ...(reviewLinkOnFile ? [reviewPageUrl(ctx.biz.id, site)] : []),
  ].filter(Boolean).join("\n");
  const saved = await saveDraft(ctx.biz.id, input, { userId: ctx.userId ?? null, said: ctx.said, reads, profile, imageUrl: picture.url, reviewLinkOnFile });
  if ("refused" in saved) return { refused: saved.refused };
  const { draft, values, flagged, linked, linkNotes, recipientFrom, quoted = [] } = saved;
  noteDraftSaved({ id: draft.id, kind: draft.kind, title: String(input.title ?? "").trim(), content: String(input.content ?? ""), platform: String(input.platform ?? "").trim().toLowerCase(), to: toKey(input.to) });
  const what = KIND_WORDS[draft.kind] ?? draft.kind;
  const named = draft.title?.trim() ? ` "${draft.title.trim()}"` : "";
  const living = LIVING_KINDS.indexOf(draft.kind) >= 0;
  const link = ADDRESS_KINDS.indexOf(draft.kind) >= 0 ? pageLink(draft.slug) : "";
  const lines: string[] = [];
  // THE CARD THAT SHOWS IT (the owner's phone redesign, 10-22): its words as they go, who it goes to, and its one main action.
  let cardTitle = `Your ${what}${named}`;
  let cardCall = `my ${what}${named}`;
  let cardBody = draft.content;
  let cardTo: string | null = null;
  lines.push(draft.version > 1
    ? `Your ${what}${named} is changed: a new version, not published. The earlier version is kept.${link ? ` Same link, only you can open it: ${link}` : ""}`
    : `Your ${what}${named} is drafted, not published.${link ? ` Only you can open it: ${link}` : ""} Nothing has been sent or posted.`);
  if (draft.kind === "post") {
    const { platformName } = await import("./entities/horizontal/pageViews");
    lines[0] = `Your ${platformName(draft.platform)} post is drafted, not posted. Nothing has been sent or queued.`;
    lines.push(`It says: ${draft.content}`);
    if (picture.said) lines.push(picture.said);
    addTurnPreview({ kind: "social_post", title: `${platformName(draft.platform)} post`, text: draft.content, imageUrl: picture.url });
    cardTitle = `Your ${platformName(draft.platform)} post`;
    cardCall = `my ${platformName(draft.platform)} post`;
  }
  if (draft.kind === "email") {
    const { recipientsOf } = await import("./drafts");
    const to = await recipientsOf(ctx.biz.id, draft.id);
    const named = to.map((r) => (r.email ? `${r.name ?? r.email}${r.name ? ` (${r.email})` : ""}` : `${r.name ?? "a contact"} (no email on file)`));
    lines[0] = `Your email is drafted, not sent. Nothing has gone out.`;
    const could = (recipientFrom?.could ?? []).map((p) => `${p.name ?? "a contact"}${p.email ? ` (${p.email})` : " (no email on file)"}`);
    lines.push(named.length
      ? `To: ${named.length > 6 ? `${named.slice(0, 6).join(", ")} and ${named.length - 6} more` : named.join(", ")}.${recipientFrom?.filled ? " That is the one contact the records it is about name." : ""}`
      : `No one to send it to yet.${could.length ? ` It could go to ${could.join(", ")}.` : ""}`,
    `Subject: ${draft.title?.trim() ? draft.title : "none yet"}`,
    // {customer_name} as it goes: a one-person email's first name (personalizeEmail at send), else said as each person's.
    to.length === 1 ? (await import("./mail")).personalizeEmail(draft.content, to[0].name) : draft.content.split("{customer_name}").join("(each person's first name)"));
    cardTitle = draft.title?.trim() ? `Email: ${draft.title.trim()}` : "Your email";
    cardCall = draft.title?.trim() ? `my email "${draft.title.trim()}"` : "my email";
    cardBody = lines[lines.length - 1];
    cardTo = named.length ? (named.length > 6 ? `${named.slice(0, 6).join(", ")} and ${named.length - 6} more` : named.join(", ")) : null;
  }
  if (living) {
    const shown = linesWithFigures(draft.content, values);
    if (shown.length) lines.push(`On it now, read from your records each time it opens: ${shown.join("; ")}.`);
    // On the card, the page as it reads now: each figure from its record, never its marker.
    const now = new Map(values.map((v) => [v.marker, v.shown ?? NOT_ON_FILE] as const));
    cardBody = withMarkers(draft.content, (m) => now.get(m) ?? NOT_ON_FILE);
  }
  // The records it is kept with (F7/10): said by kind; their #ids are for Claude.
  const LINK_WORD: Record<string, [string, string]> = { deal: ["deal", "deals"], listing: ["space", "spaces"], property: ["building", "buildings"], contact: ["contact", "contacts"], search: ["client search", "client searches"], document: ["document", "documents"] };
  // WHAT IT IS KEPT WITH, BY NAME (the desk's F7/10, third run: the answer said nothing of the deal, and Claude told him three tries to
  // attach it had failed): each record as its store names it.
  const { storeFor } = await import("./entities/store");
  const STORES: Record<string, string[]> = { deal: ["deal", "listing"], listing: ["market_listing"], property: ["property"], contact: ["contact"], search: ["client_search"] };
  const nameOf = async (l: { kind: string; id: number }): Promise<string> => {
    for (const s of STORES[l.kind] ?? []) { const r = await storeFor(s)?.get(ctx.biz.id, l.id).catch((e) => optionalRead("get (an empty answer is used in its place)", e) ?? null); if (r?.label) return `the ${(LINK_WORD[l.kind] ?? [l.kind])[0]} ${r.label}`; }
    return `${(LINK_WORD[l.kind] ?? [l.kind])[0]} #${l.id}`;
  };
  const keptWith = await Promise.all(linked.filter((l) => l.kind !== "note").map(nameOf));
  lines.push(keptWith.length ? `Kept with: ${keptWith.join("; ")}.` : "Kept with no record yet.");
  // WHAT OF HIS KNOWLEDGE IT USES (the owner's knowledge feed, 10-22): every entry, and which become public only on his yes.
  if (quoted.length) {
    const onYes = quoted.filter((q) => q.usage !== "publishable").map((q) => q.summary);
    lines.push(`It uses what you told me: ${quoted.map((q) => q.summary).join("; ")}.${onYes.length ? ` ${onYes.length === 1 ? "That is" : "Those are"} kept internal now; your yes to this ${what} approves ${onYes.length === 1 ? "it" : "them"} for public use too.` : ""}`);
  }
  const notRead = flagged.filter((f) => f.reason === "not_read").map((f) => f.figure);
  const notOnFile = flagged.filter((f) => f.reason === "not_on_file");
  const noAddress = flagged.filter((f) => f.reason === "no_address").map((f) => f.figure);
  const noReviewLink = flagged.some((f) => f.reason === "no_review_link");
  if (noReviewLink) lines.push("Your Google listing is not connected, so no review link is on file: the ask cannot promise or carry one.");
  if (noAddress.length) lines.push(`No email address on file for ${noAddress.join(", ")}: it cannot go until there is one.`);
  if (notOnFile.length) lines.push(`Not on file, so the ${what} says "not on file" there: ${notOnFile.length} figure${notOnFile.length === 1 ? "" : "s"}.`);
  if (notRead.length) lines.push(`Before it goes, check ${notRead.join(", ")}: not on any of your records.`);
  if (ADDRESS_KINDS.indexOf(draft.kind) >= 0 && link) {
    addTurnPreview({ kind: "microsite", title: draft.title ?? "Your page", url: link, status: "draft" });
  }
  addTurnCard(draftCardOf(draft, { title: cardTitle, callIt: cardCall, body: cardBody, to: cardTo, link, flaggedCount: flagged.length }));
  // WHAT WAS SAVED AS DATA, AND WHAT CAN BE DONE NEXT AS DATA (2.6 S1, DECISIONS 1ar): the answer above is his; these are the typed facts of
  // the save and the jobs that act on it, by the draft's #id. No sentence tells Claude what to say.
  const data: Record<string, unknown> = {
    saved: true, draftId: draft.id, version: draft.version, kind: draft.kind,
    ...(draft.previousDraftId ? { revises: draft.previousDraftId } : {}),
    ...(same ? { sameCallAgain: true } : {}),
    // Its links as data, as every result about a page carries them (siteLinks.ts Links; tracker 21-25 W4): a draft opens only for him.
    living, ...(link ? { links: { draft: link, live: null } } : {}),
    linkedTo: linked.map((l) => ({ kind: l.kind, id: l.id })),
    ...(notRead.length ? { figuresOnNoRecord: notRead } : {}),
    ...(noReviewLink ? { reviewLinkOnFile: false } : {}),
    ...(noAddress.length ? { noEmailOnFile: noAddress } : {}),
    ...(quoted.length ? {} : { knowledgeEntriesUsed: 0 }),
    ...(flagged.length ? { flagged: flagged.map((f) => ({ reason: f.reason, figure: f.figure })) } : {}),
    ...((recipientFrom?.could ?? []).length ? { recipientsFromReads: (recipientFrom?.could ?? []).map((p) => ({ contactId: p.contactId, hasEmail: !!p.email })) } : {}),
    ...(notOnFile.length ? { boundFiguresNotOnFile: notOnFile.map((f) => f.figure) } : {}),
    ...(linkNotes.length ? { linkNotes } : {}),
  };
  const next: NextStep[] = [
    ...(ADDRESS_KINDS.indexOf(draft.kind) >= 0 ? [{ job: "act", ids: { draftId: draft.id }, args: { action: "publish" } }] : []),
    ...(draft.kind === "email" ? [{ job: "act", ids: { draftId: draft.id }, args: { action: "send" } }] : []),
    ...(draft.kind === "post" ? [{ job: "act", ids: { draftId: draft.id }, args: { action: "post" } }] : []),
    { job: "draft", ids: { revises: draft.id } },
  ];
  return resultText(lines.join("\n"), data, next);
}

/** A draft's one main action, by its kind, in his words: it moves the draft to his yes (act holds it); nothing goes from the card. */
const MAIN_ACTION: Record<string, { label: string; say: (callIt: string) => string }> = {
  email: { label: "Send", say: (c) => `Send ${c}` },
  post: { label: "Post", say: (c) => `Post ${c}` },
  page: { label: "Publish", say: (c) => `Publish ${c}` },
  document: { label: "Publish", say: (c) => `Open ${c} to anyone with the link` },
};

/**
 * THE CARD A DRAFT IS SHOWN ON (the owner's phone redesign, 10-22): its title, who it goes to, its words as they go, and which
 * draft and version it is (`draft`: a follow-up's card says the version it revises, so the thread folds the earlier one, kept).
 * One main action by its kind (Send, Post, Publish), which holds it for his yes. Pure.
 */
export function draftCardOf(
  draft: { id: number; kind: string; version: number; previousDraftId?: number | null },
  /** `callIt`: what his sentence calls it ("my email \"Rent at 659 Broadway\""). */
  shown: { title: string; callIt: string; body: string; to: string | null; link: string; flaggedCount: number },
): import("../shared/cards").DraftCard {
  const main = MAIN_ACTION[draft.kind];
  const look = Object.hasOwn(DRAFT_LOOKS, draft.kind) ? DRAFT_LOOKS[draft.kind as keyof typeof DRAFT_LOOKS] : undefined;
  return {
    kind: "draft",
    title: shown.title,
    ...(look ? { look } : {}),
    subtitle: [draft.version > 1 ? `Version ${draft.version}; ${draft.version === 2 ? "version 1 is kept" : `versions 1 to ${draft.version - 1} are kept`}` : "", shown.to ? `To ${shown.to}` : ""].filter(Boolean).join(" · ") || undefined,
    body: shown.body,
    note: shown.flaggedCount ? "Nothing has gone out. Check what is flagged before it does." : "Nothing has gone out.",
    ...(shown.link ? { links: [{ label: "Open", url: shown.link, primary: true, icon: "open" as const }] } : {}),
    // Its one main action sends, posts or publishes: it goes out (held for his yes), the send colour (shared/looks.ts).
    ...(main ? { actions: [{ label: main.label, prompt: main.say(shown.callIt), look: "send" as const }] } : {}),
    draft: { id: draft.id, version: draft.version, revises: draft.previousDraftId ?? null },
  };
}
