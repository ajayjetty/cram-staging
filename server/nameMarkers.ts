/**
 * A PERSON'S OR COMPANY'S NAME IN AN ANSWER IS WRITTEN BY CODE FROM THEIR RECORD (L57, the owner 10-25: "two brokers' names mixed in one
 * answer: contact and broker names render from the record by id"; Flow 9 named "Avery Chen" as 282 Industrial's broker, and the record
 * holds Avery Garcia). Claude names a record of his in its answer by the marker {{<kind>:<#id>}}, with the kind and #id a tool's result gave it;
 * code puts in the name as the record holds it now (B5: any kind). A marker for no record on file says so in words, by its kind. Answers only: a draft's own
 * {{marker}} bindings are the draft door's (drafts.ts). While the answer streams, a marker is shown as its name once known and a marker
 * not yet closed is held back, so no marker ever reaches a screen.
 */
// parse-only: our own protocol's marker, never his words: {{<record kind>:<#id>}}
const MARKER = /\{\{([A-Za-z_]+):(\d+)\}\}/g;
// parse-only: a marker of ours begun at the end of the words streamed so far, not closed yet
const OPEN_TAIL = /\{\{[A-Za-z_]*(?::[^{}]*)?\}?$/;
// parse-only: our own fact markers: {{<kind>:<#id>:<field>}}, {{link:<kind>:<#id>}}, {{count:<kind>}}
const FIELD_MARKER = /\{\{([A-Za-z_]+):(\d+):([A-Za-z_]+)\}\}/g;
const LINK_MARKER = /\{\{link:([A-Za-z_]+):(\d+)\}\}/g;
// parse-only: our own marker with words where its #id belongs ({{contact:wrenfield}})
const WORD_MARKER = /\{\{([A-Za-z_]+):([^{}]*)\}\}/g;
const COUNT_MARKER = /\{\{count:([A-Za-z_]+)\}\}/g;

/**
 * The rule Claude is given for its answer. ANY RECORD BY ITS OWN KIND (B5, the owner's build-1030: survey turn d58996b1 said "started the survey
 * for a contact not on file" for <client>, on file: the marker said contact with an #id of another kind, and only contacts were looked
 * up). The kind is the one the tool's result gave with the #id (contact, deal, client_search, document, property, market_listing ...).
 */
/**
 * THE MARKERS A RECORD FACT IS WRITTEN WITH, EACH RENDERED BY CODE (item 2.13; IMPACT-2.13 v2): given to Claude as data every turn
 * (chatRouter.ts stateBlock, `recordFactMarkers`), never as a new instruction line (desk 1dm: the instruction count does not rise).
 */
export const MARKER_FORMS = [
  { form: "{{<its kind>:<#id>}}", writes: "its name", example: "{{contact:2705}}, {{client_search:1744}}" },
  { form: "{{<its kind>:<#id>:<field>}}", writes: "one fact of it, as the record keeps it", example: "{{market_listing:3110:rent}}" },
  { form: "{{link:<its kind>:<#id>}}", writes: "its own link (a document, a page, the website)", example: "{{link:website:12}}" },
  { form: "{{count:<kind>}}", writes: "how many this message's last read of that kind found", example: "{{count:market_listing}}" },
] as const;

/**
 * The rule Claude is given for its answer (L57, B5), as it was before item 2.13: unchanged, so the instruction count does not rise.
 */
export const NAME_MARKER_RULE = "In your answer to him, name a record of his (a person, a company, a client's search, a deal, a document, a building, a listing) by the marker {{<its kind>:<#id>}}, the kind and #id as a tool's result gave them this turn ({{contact:2705}}, {{client_search:1744}}, {{deal:422}}): its name is written in from the record as it is now. Never type such a name yourself. Not in drafts (they bind their own figures).";

type Named = { name: string } | { notOnFile: string } | { unread: true };
const cache = new Map<string, string>();
const key = (businessId: number, kind: string, id: number) => `${businessId}:${kind}:${id}`;

/** A record's name by its kind and #id; a record of a kind or #id not on file is said as not on file, by its own kind's word; a failed read is never said to be not on file. */
async function nameOf(businessId: number, kind: string, id: number): Promise<Named> {
  const { allEntities } = await import("./entities/registry");
  const c = (await allEntities()).get(kind) as { label?: string } | undefined;
  if (!c) return { notOnFile: "a record not on file" };
  try {
    const { recordName } = await import("./stepActions");
    const n = await recordName(businessId, { type: kind, id });
    if (n) { cache.set(key(businessId, kind, id), n); return { name: n }; }
    // THE SAME ROW UNDER ITS TABLE'S OTHER CONTRACT (TRACE item 13: {{deal:408}}, a lease listing, read "a deal not on file"; the listing
    // contract keeps that row): the record by its #id on its table, every contract on it, before anything is said not on file.
    const { contractsOnTableOf } = await import("./entities/store");
    for (const other of contractsOnTableOf(c as never)) {
      if (other.name === kind) continue;
      const m = await recordName(businessId, { type: other.name, id });
      if (m) { cache.set(key(businessId, kind, id), m); return { name: m }; }
    }
    return { notOnFile: `a ${c.label ?? "record"} not on file` };
  } catch (e) {
    console.error(`[nameMarkers] biz=${businessId} ${kind} #${id}: its name could not be read: ${(e as Error)?.message?.split("\n")[0] ?? String(e)}`);
    return { unread: true };
  }
}

/** A name, or its stand-in in words: a record not on file by its kind; one whose read failed, said so (never said to be not on file). Pure. */
const said = (n: Named): string => ("name" in n ? n.name : "notOnFile" in n ? n.notOnFile : "a name that could not be read just now");

/** Each record kind an argument of our tools names by #id (our own argument names, typed). */
const ARG_KINDS: Record<string, string> = { dealId: "deal", contactId: "contact", clientId: "contact", companyId: "contact", searchId: "client_search", propertyId: "property", documentId: "document", listingId: "market_listing" };

/** The records this turn's tool calls named by #id, as "<kind>:<id>": our own typed arguments, nested ones too ({"survey":{"searchId":1744}}),
 *  and a call's {kind, targetId} or {kind, ids}. Pure. */
export function recordsNamed(steps: Array<{ args?: unknown }>): string[] {
  const out = new Set<string>();
  const idOf = (v: unknown) => Number(String(v ?? "").replace(/^#/, "").trim()); // parse-only: our own #id
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    for (const [k, x] of Object.entries(o)) {
      if (ARG_KINDS[k] && Number.isInteger(idOf(x)) && idOf(x) > 0) out.add(`${ARG_KINDS[k]}:${idOf(x)}`);
      else walk(x);
    }
    if (typeof o.kind === "string") for (const x of [o.targetId, ...(Array.isArray(o.ids) ? o.ids : [])]) if (Number.isInteger(idOf(x)) && idOf(x) > 0) out.add(`${o.kind}:${idOf(x)}`);
  };
  for (const s of steps) walk(s.args);
  return Array.from(out);
}

/**
 * The answer with every name marker written as the record's name now. A marker whose kind holds no record by that #id, while exactly one
 * record this turn's calls named has that #id (`named`, recordsNamed), is that record: its name is written, never "not on file" (B5).
 */
export async function withNames(businessId: number, text: string, named: string[] = []): Promise<string> {
  // parse-only: our own protocol marker
  const found = Array.from(text.matchAll(MARKER)).map((m) => ({ kind: m[1], id: Number(m[2]) }));
  if (!found.length) return text;
  const names = new Map<string, string>();
  for (const { kind, id } of found) {
    if (names.has(`${kind}:${id}`)) continue;
    let n = await nameOf(businessId, kind, id);
    if ("notOnFile" in n) {
      const same = named.filter((k) => k.endsWith(`:${id}`) && k !== `${kind}:${id}`);
      if (same.length === 1) {
        const other = await nameOf(businessId, same[0].slice(0, same[0].lastIndexOf(":")), id);
        if ("name" in other) { console.log(`[nameMarkers] biz=${businessId} {{${kind}:${id}}} named no ${kind}; the turn's ${same[0]} is named`); n = other; }
      }
    }
    names.set(`${kind}:${id}`, said(n));
  }
  return text.replace(MARKER, (_m, kind: string, id: string) => names.get(`${kind}:${Number(id)}`) ?? "");
}

/** The words streamed so far, for the screen: a marker whose name is known written as it, one not known yet asked for and left out until it is, and a marker not closed yet held back. Sync. */
export function liveNames(businessId: number, text: string): string {
  const shown = text.replace(MARKER, (_m, kind: string, id: string) => {
    const n = cache.get(key(businessId, kind, Number(id)));
    if (n == null) void nameOf(businessId, kind, Number(id));
    return n ?? "";
  });
  // A field, link or count marker is written by code when the answer is finished (renderMarkers); while it streams it is held back.
  return shown.replace(FIELD_MARKER, "").replace(LINK_MARKER, "").replace(COUNT_MARKER, "").replace(WORD_MARKER, "$2").replace(OPEN_TAIL, "");
}

/**
 * A RECORD'S OWN LINK, BY ITS KIND, AS ITS TOOL BUILDS IT (item 2.13): a document's share link, a published page's address, the website's
 * draft. A kind with none here has no link to give, and a marker for it is left out and named.
 */
const LINKS: Record<string, (businessId: number, id: number) => Promise<string | null>> = {
  document: async (businessId, id) => {
    const { storeFor } = await import("./entities/store");
    const p = await storeFor("document")?.get(businessId, id);
    const slug = (p?.facts as { slug?: string | null } | undefined)?.slug;
    return slug ? (await import("./_core/absoluteUrl")).absoluteUrl(`/d/${slug}`) : null;
  },
  page: async (businessId, id) => {
    const { storeFor } = await import("./entities/store");
    const p = await storeFor("page")?.get(businessId, id);
    const f = p?.facts as { status?: string; slug?: string } | undefined;
    return f?.status === "published" && f.slug ? (await import("./entities/horizontal/pageViews")).pageUrl({ slug: f.slug }) : null;
  },
  website: async (businessId) => {
    const { getBusinessById } = await import("./db");
    const biz = await getBusinessById(businessId);
    return biz ? (await import("./siteBuilder")).draftUrl(biz as never) : null;
  },
};

/**
 * A LINK IN CLAUDE'S WORDS THAT IS ONE OF THIS ACCOUNT'S RECORDS' OWN LINKS (IMPACT-2.13 v4, desk 1eq; checker PASS VERDICT-2.13-8): read
 * by the link's own structure, never its words: `/d/<slug>` a document of this account by its share slug, `/s/<slug>` a published page
 * of this account by its slug, a `?draft=<token>` link this account's website draft. Each one found is written over by the record's own
 * link, built by LINKS (one source, as {{link:kind:id}}), and returned to back the gate, whatever turn showed it. A link that is none of
 * them is left as written, for the gate to leave out and name.
 */
export async function ownLinks(businessId: number, text: string): Promise<{ text: string; links: string[] }> {
  const { storeFor } = await import("./entities/store");
  const { absoluteUrl } = await import("./_core/absoluteUrl");
  const bySlug = async (entity: string, slug: string): Promise<number | null> => {
    const rows = await storeFor(entity)?.find(businessId, { slug: [slug] });
    return Array.isArray(rows) && rows.length === 1 ? rows[0].id : null;
  };
  const own = async (written: string): Promise<string | null> => {
    let u: URL;
    // parse-only: URL syntax (a path of ours is read against the app's own address)
    try { u = new URL(absoluteUrl(written)); } catch { return null; }
    // parse-only: URL syntax, the path's own parts
    const [, first, slug] = u.pathname.split("/");
    if (first === "d" && slug) { const id = await bySlug("document", slug); return id == null ? null : LINKS.document(businessId, id); }
    if (first === "s" && slug) { const id = await bySlug("page", slug); return id == null ? null : LINKS.page(businessId, id); }
    if (u.searchParams.has("draft")) {
      const draft = await LINKS.website(businessId, 0);
      return draft && new URL(draft).searchParams.get("draft") === u.searchParams.get("draft") && new URL(draft).pathname === u.pathname ? draft : null;
    }
    return null;
  };
  let out = text;
  const links: string[] = [];
  // parse-only: a link (URL or our /d/ slug), as the gate reads one (replyFacts.ts)
  for (const m of Array.from(text.matchAll(/https?:\/\/[^\s)>\]]+|(?<![\w/])\/d\/[A-Za-z0-9_-]+/g))) {
    const written = m[0].replace(/[.,;:]+$/, ""); // parse-only: a link's trailing punctuation cut off, as the gate reads one (replyFacts.ts)
    const link = await own(written);
    if (!link) continue;
    links.push(link);
    if (link !== written) out = out.split(written).join(link);
  }
  return { text: out, links };
}

/** One fact of a record, as the record keeps it and shows it (entities/display.ts saidOf), read by its #id in this account. */
async function factOf(businessId: number, kind: string, id: number, field: string): Promise<string | null> {
  const [{ recordsFor }, { zoneOfId }, { allEntities }, { storeOf }, { saidOf }] = await Promise.all([
    import("./verticalModule"), import("./zone"), import("./entities/registry"), import("./entities/store"), import("./entities/display")]);
  const [kinds, tz, all] = await Promise.all([recordsFor(businessId), zoneOfId(businessId), allEntities()]);
  for (const name of kinds.find((k) => k.kind === kind)?.entities ?? [kind]) {
    const c = all.get(name);
    if (!c) continue;
    const p = await storeOf(c as never).get(businessId, id);
    if (!p) continue;
    const said = saidOf(c as never, p as never, tz)[field];
    return said != null && said !== "" ? said : null;
  }
  return null;
}

/**
 * THE ANSWER WITH EVERY MARKER WRITTEN BY CODE (item 2.13): names as withNames writes them; a field, a link and a count from the record,
 * read by its #id through the one resolver in this account (resolver.ts resolveFor; the checker's condition, VERDICT-2.13-2), and the
 * count from this message's last read of the kind (`counts`). A marker that cannot be written (no record on file, a field it does not
 * keep, a kind with no link, a kind not read this message) is left out with its sentence, and counted in `leftOut` to be named.
 */
export async function renderMarkers(businessId: number, text: string, named: string[] = [], counts: ReadonlyMap<string, number> = new Map()): Promise<{ text: string; leftOut: number }> {
  const LEFT = "\u0000";
  let out = text;
  const { resolveFor } = await import("./resolver");
  const onFile = async (kind: string, id: number) => { const r = await resolveFor(businessId, { by: "id", kind, id }); return "one" in r; };
  // parse-only: our own field markers
  for (const m of Array.from(out.matchAll(FIELD_MARKER))) {
    const v = (await onFile(m[1], Number(m[2]))) ? await factOf(businessId, m[1], Number(m[2]), m[3]) : null;
    out = out.split(m[0]).join(v ?? LEFT);
  }
  // parse-only: our own link markers
  for (const m of Array.from(out.matchAll(LINK_MARKER))) {
    const link = LINKS[m[1]] && (await onFile(m[1], Number(m[2]))) ? await LINKS[m[1]](businessId, Number(m[2])) : null;
    out = out.split(m[0]).join(link ?? LEFT);
  }
  out = out.replace(COUNT_MARKER, (_m, kind: string) => (counts.has(kind) ? String(counts.get(kind)) : LEFT));
  out = await withNames(businessId, out, named);
  // A marker with words in place of its #id (the retest of 2026-12-04: {{contact:wrenfield}} was shown as written) is those words.
  out = out.replace(WORD_MARKER, "$2"); // parse-only: our own marker's own words
  // parse-only: our own stand-in for a marker not written
  if (!out.includes(LEFT)) return { text: out, leftOut: 0 };
  // parse-only: a sentence's own end (. ! ? then a space) or a line break, as the reply gate splits them
  const parts = out.split(/(\n+|(?<=[^\d\s][.!?])[ \t]+)/);
  const leftOut = parts.reduce((n, p, i) => n + (i % 2 === 0 ? p.split(LEFT).length - 1 : 0), 0);
  // parse-only: the space left where a sentence was taken out
  const kept = parts.map((p, i) => (i % 2 === 0 && p.includes(LEFT) ? "" : p)).join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trim();
  return { text: kept, leftOut };
}

/** How many records each kind's LAST read this message found (its total), for {{count:<kind>}}: query_records' own result data. Pure. */
export function countsRead(steps: Array<{ tool: string; args?: Record<string, unknown>; text?: string }>): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of steps) {
    if (s.tool !== "query_records" || typeof s.args?.kind !== "string") continue;
    for (const line of String(s.text ?? "").split("\n")) {
      const t = line.trim();
      if (!t.startsWith("{") || !t.endsWith("}")) continue;
      try {
        const d = (JSON.parse(t) as { data?: { total?: unknown; rows?: unknown[] } }).data;
        if (typeof d?.total === "number") out.set(s.args.kind, d.total);
        else if (Array.isArray(d?.rows)) out.set(s.args.kind, d.rows.length);
      } catch { /* not the result's data */ }
    }
  }
  return out;
}
