/**
 * A WEBSITE'S OR A PAGE'S LINKS, AS DATA (tracker 21-25 W4; DECISIONS 1ck, 1cl): the one source every result about them, the answer
 * and the panel (the bug lane's openOf) read, so "where is the link?" always has one.
 *  - draft: its draft's address, which opens only for him and his crew signed in (draftAccess.ts); null when nothing is drafted.
 *  - live: its public address once published; null until then. A published post lives on his blog (blogPages.ts postUrlOf).
 * By the records' own typed columns; a read that fails throws.
 */
import { ENV } from "./_core/env";

export type Links = { draft: string | null; live: string | null };

const base = () => String(ENV.appUrl ?? "").replace(/\/$/, ""); // parse-only: URL syntax

/** The links of his website (kind website, id = the business) or of one of his pages (kind page, id = the page's #id). */
export async function linksOf(businessId: number, kind: "website" | "page", id: number): Promise<Links> {
  const { getBusinessById, getMicrositeById } = await import("./db");
  if (kind === "website") {
    if (id !== businessId) throw new Error(`website #${id} is not business #${businessId}'s`);
    const biz = await getBusinessById(businessId);
    if (!biz) throw new Error(`business #${businessId} is not on file`);
    const { draftUrl, readStore, siteUrl } = await import("./siteBuilder");
    const site = biz as unknown as Parameters<typeof readStore>[0] & { id: number; siteSlug?: string | null };
    const store = readStore(site);
    const addressed = !!site.siteSlug;
    return { draft: addressed && store.draft ? draftUrl(site) : null, live: addressed && store.live ? siteUrl(site) : null };
  }
  const page = await getMicrositeById(businessId, id);
  if (!page) throw new Error(`page #${id} is not on file`);
  const own = `${base()}/s/${page.slug}`;
  if (page.status !== "published") return { draft: own, live: null };
  const live = page.templateType === "post" ? await (await import("./blogPages")).postUrlOf(base(), businessId, page.slug) : own;
  return { draft: null, live };
}
