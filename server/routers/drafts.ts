/**
 * HIS DRAFTS ON THE WEB LIBRARY (the desk's ask, 10-22): every draft Claude wrote, as it stands now (the newest version of each),
 * read only, in plain words: what it is, its title, where it stands, when it was made, a page's address and who can open it, and a
 * page's figures as they read now. Nothing here changes a draft: a change is asked in chat (draft makes a new version, act acts on
 * it on his yes). Read through the contracts' stores (entities/horizontal/draft.ts); the figures through draftValues.ts.
 */
import { protectedProcedure, router } from "../_core/trpc";
import { getBusinessByUserId } from "../db";
import type { DRAFT_STATUSES } from "../entities/horizontal/draft";

const KIND_WORD: Record<string, string> = { page: "Page", post: "Post", email: "Email", document: "Document", image: "Picture", reminder: "Reminder" };
const STATUS_WORD: Record<string, string> = { draft: "Draft", flagged: "Draft, a figure to check", held: "Waiting for your yes", done: "Done" };

/** Where a draft stands, typed, as stored (entities/horizontal/draft.ts DRAFT_STATUSES): draft, flagged, held or done on the shelf. */
export type DraftShelfStatus = (typeof DRAFT_STATUSES)[number];

export type DraftShelfRow = {
  id: number; kind: string; what: string; title: string; state: string; version: number; madeAt: string;
  /** Where it stands, typed (`state` says it in words); `publishedAt`: when this version was published (ISO), null when it is not. */
  status: DraftShelfStatus; publishedAt: string | null;
  link: string | null; open: string | null; account: string | null; picture: string | null; shows: string[]; words: string | null; toCheck: number;
  /** An email's recipients, in plain words. */ to: string | null;
};

export const draftsRouter = router({
  list: protectedProcedure.query(async ({ ctx }): Promise<DraftShelfRow[]> => {
    const biz = await getBusinessByUserId(ctx.user.id);
    if (!biz) return [];
    const { DRAFT_STORE, DRAFT_BINDING_STORE, DRAFT_FLAG_STORE } = await import("../entities/horizontal/draft");
    const { readBound } = await import("../draftValues");
    const { linesWithFigures } = await import("../draftWords");
    const { pageLink } = await import("../draftAct");
    const { platformName } = await import("../entities/horizontal/pageViews");
    const { recipientsOf } = await import("../drafts");
    const all = (await DRAFT_STORE.rows(biz.id)) as Array<Record<string, unknown>>;
    const now = all.filter((d) => d.supersededAt == null).sort((a, b) => Number(b.id) - Number(a.id));
    const bindings = (await DRAFT_BINDING_STORE.rows(biz.id)) as Array<Record<string, unknown>>;
    const flags = (await DRAFT_FLAG_STORE.rows(biz.id)) as Array<Record<string, unknown>>;
    const out: DraftShelfRow[] = [];
    for (const d of now) {
      const id = Number(d.id);
      const kind = String(d.kind);
      const mine = bindings.filter((b) => Number(b.draftId) === id).map((b) => ({ marker: String(b.marker), viewName: String(b.viewName), rowId: Number(b.rowId), columnName: String(b.columnName), extrasKey: (b.extrasKey as string | null) ?? null, format: b.format as "number" }));
      const shows = kind === "page" && mine.length ? linesWithFigures(String(d.content), (await readBound(biz.id, mine)).values) : [];
      out.push({
        id, kind, what: KIND_WORD[kind] ?? kind, title: String(d.title ?? "") || (d.platform ? `${platformName(String(d.platform))} post` : (KIND_WORD[kind] ?? kind)),
        // A flagged draft says what is to check, by its kept reasons (draftViews.ts flaggedSaid).
        state: String(d.status) === "flagged" ? (await import("../entities/horizontal/draftViews")).flaggedSaid(flags.filter((f) => Number(f.draftId) === id).map((f) => String(f.reason))) : STATUS_WORD[String(d.status)] ?? String(d.status), status: String(d.status) as DraftShelfStatus,
        publishedAt: d.publishedAt ? new Date(String(d.publishedAt)).toISOString() : null,
        version: Number(d.version), madeAt: new Date(String(d.createdAt)).toISOString(),
        link: kind === "page" || kind === "document" ? pageLink(d.slug as string | null) : null,
        open: kind === "page" || kind === "document" ? (d.publishedAt ? "Published: anyone can open it" : "Not published: only you can open it") : null,
        account: d.platform ? platformName(String(d.platform)) : null, picture: (d.imageUrl as string | null) ?? null,
        shows, words: kind === "page" || kind === "document" ? null : String(d.content), toCheck: flags.filter((f) => Number(f.draftId) === id).length,
        to: kind === "email" ? (await recipientsOf(biz.id, id)).map((r) => (r.email ? (r.name ?? r.email) : `${r.name ?? "someone"} (no email on file)`)).join(", ") : null,
      });
    }
    return out;
  }),
});
