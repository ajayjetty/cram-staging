/**
 * WHAT EVERY LIFECYCLE TEST SHARES. Test code only.
 *
 *  - `rows`: a read-back of the database itself (its own connection, outside the app), so every assertion is on what is stored.
 *  - `newBusiness`: a fresh brokerage of its own (a user and a business row, as signup leaves them), so no test sees another's rows.
 *  - `tool`: one tool call as the chat's runner makes it (server/routers.ts, the chat turn's `oneStep`):
 *    query_records and change_record through their own executors, every other tool through the one capability door
 *    (executeGoalActionHeadless), all inside the business's tenant scope with the wall on. The arguments are the ones the
 *    model hands over; no model is called.
 *  - `upload`: a file put on file as the upload route puts it (insertBusinessDocument, the text read by the app's own extractor).
 */
import postgres from "postgres";

let client: ReturnType<typeof postgres> | null = null;
/** The database read back, outside the app (the superuser of the throwaway database: every business's rows). */
export function rawSql(): ReturnType<typeof postgres> {
  client ??= postgres(process.env.DATABASE_URL!, { max: 2, onnotice: () => {} });
  return client;
}
export async function rows<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]> {
  return (await rawSql().unsafe(query, params as never[])) as unknown as T[];
}
export async function one<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T> {
  const r = await rows<T>(query, params);
  if (r.length !== 1) throw new Error(`expected one row, got ${r.length}: ${query} ${JSON.stringify(params)}`);
  return r[0];
}

let seq = 0;
/** A new brokerage: its owner and its business row, onboarded, in the Pacific zone. A new name every time. */
export async function newBusiness(label: string): Promise<{ bizId: number; userId: number; name: string }> {
  seq++;
  const tag = `${label}-${process.pid}-${Date.now().toString(36)}-${seq}`;
  const name = `Lifecycle ${tag} Commercial Real Estate`;
  const u = await one<{ id: number }>(`insert into users (email, "passwordHash", name, role) values ($1, 'not-a-hash', $2, 'user') returning id`, [`owner+${tag}@lifecycle.test`, `Owner ${tag}`]);
  const b = await one<{ id: number }>(`insert into businesses ("userId", name, industry, timezone, address, "onboardingStep", "onboardingCompletedAt")
    values ($1, $2, 'realestate', 'America/Los_Angeles', '900 Victory Blvd, Redwood City, CA', 9, now()) returning id`, [u.id, name]);
  return { bizId: b.id, userId: u.id, name };
}

export type ToolOut = { text: string; held?: boolean; refused?: boolean; via?: string };

/** One tool call, as the chat's runner makes it (server/routers.ts oneStep), in the business's tenant scope. */
export async function tool(bizId: number, name: string, args: Record<string, unknown>, said = ""): Promise<ToolOut> {
  const { withBusinessScope } = await import("../../server/tenant");
  return withBusinessScope(bizId, async () => {
    const { recordsFor } = await import("../../server/verticalModule");
    const kinds = await recordsFor(bizId);
    const tz = "America/Los_Angeles";
    if (name === "query_records") {
      const { runQueryRecords } = await import("../../server/records/queryTool");
      return runQueryRecords(bizId, args as never, kinds, tz);
    }
    if (name === "change_record" && args.kind === "market_listing" && args.op === "create") return { text: await listingByItsTool(bizId, (args.patch ?? {}) as Record<string, unknown>, said) };
    // A listing's facts corrected: the same tool, on the listing by its #id (the old "update" op is that tool's work now).
    if (name === "change_record" && args.kind === "market_listing" && args.op === "update" && Number.isInteger(args.targetId)) return { text: await listingByItsTool(bizId, (args.patch ?? {}) as Record<string, unknown>, said, Number(args.targetId)) };
    if (name === "change_record") {
      const { execChangeRecord } = await import("../../server/records/change");
      // AN OP ITS OWN SAVE TOOL RUNS (a new contact by new_client, a listing by save_listing) is run here as that tool runs
      // it: the same op code, named by the tool the op itself declares. The chat cannot call it; the tool can.
      const ownTool = (kinds.find((k) => k.kind === args.kind) as { ops?: Record<string, { tool?: string; internal?: boolean }> } | undefined)?.ops?.[String(args.op ?? "")];
      const out = await execChangeRecord(bizId, args as never, said, kinds, ownTool?.internal && ownTool.tool ? { byTool: ownTool.tool } : {});
      if ("via" in out) return { ...(await tool(bizId, out.via, out.args ?? {}, said)), via: out.via };
      return { text: out.text, ...(out.held ? { held: true } : {}), ...((out as { refused?: boolean }).refused ? { refused: true } : {}) };
    }
    const { getBusinessById } = await import("../../server/db");
    const { executeGoalActionHeadless } = await import("../../server/routers");
    const biz = await getBusinessById(bizId);
    const out = await executeGoalActionHeadless(biz as never, (biz as { userId: number }).userId, { action: name, args, note: "" },
      { brief: said, tz, said, approved: false, claudeCall: true });
    return "blockedToOwner" in out ? { text: out.forModel ?? out.blockedToOwner, refused: true } : { text: out.note, ...(out.held ? { held: true } : {}) };
  });
}

/** A file put on file as the upload route does (server/routers.ts: insertBusinessDocument), its text read by the app's extractor. */
export async function upload(bizId: number, fileName: string, bytes: Buffer, mimeType: string, fileKey: string | null = null): Promise<{ id: number; text: string }> {
  const { extractDocumentText } = await import("../../server/documents");
  const text = await extractDocumentText(fileName, mimeType, bytes);
  const { withBusinessScope } = await import("../../server/tenant");
  const { insertBusinessDocument } = await import("../../server/db");
  const { createHash } = await import("node:crypto");
  const doc = await withBusinessScope(bizId, () => insertBusinessDocument({ businessId: bizId, fileName, mimeType, charCount: text.length, extractedText: text,
    fileKey, fileSize: bytes.length, contentHash: createHash("sha256").update(bytes).digest("hex") } as never));
  return { id: (doc as { id: number }).id, text };
}

/** An .xlsx made with the app's own spreadsheet library (exceljs): one sheet, a heading row, then the rows. */
export async function xlsx(sheet: string, headings: string[], data: Array<Array<string | number | null>>): Promise<Buffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet);
  ws.addRow(headings);
  for (const r of data) ws.addRow(r.map((c) => (c == null ? null : c)));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** A text PDF made with pdf-lib, one page per entry. */
export async function pdf(pages: string[][]): Promise<Buffer> {
  const { PDFDocument, StandardFonts } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = doc.addPage([612, 792]);
    let y = 740;
    for (const l of lines) { page.drawText(l, { x: 46, y, size: 10, font }); y -= 14; }
  }
  return Buffer.from(await doc.save());
}

/** A custom field's value rows on a record, by key, as stored (typed columns). */
export async function customValues(bizId: number, entity: string, recordId: number): Promise<Record<string, Record<string, unknown>>> {
  const r = await rows<Record<string, unknown>>(`select d.key, d.type, d.unit as "defUnit", v.* from "entityAttributeValues" v join "entityAttributeDefs" d on d.id = v."defId"
    where v."businessId" = $1 and d.entity = $2 and v.entity = $2 and v."recordId" = $3 and v.current and d."retiredAt" is null`, [bizId, entity, recordId]);
  return Object.fromEntries(r.map((x) => [String(x.key), x]));
}

/** A listing's fields as a listing reads them (N1): its own, else its building's (the building's marked `of`). */
export async function listingFields(bizId: number, listingId: number): Promise<Record<string, Record<string, unknown>>> {
  const own = await customValues(bizId, "market_listing", listingId);
  const [l] = await rows<{ propertyId: number | null }>(`select "propertyId" from listings where id = $1`, [listingId]);
  const theirs = l?.propertyId != null ? await customValues(bizId, "property", l.propertyId) : {};
  return { ...Object.fromEntries(Object.entries(theirs).map(([k, v]) => [k, { ...v, of: "building" }])), ...own };
}

/** Waits until `check` holds (a background job's row), or fails with what was last seen. */
export async function until<T>(what: string, read: () => Promise<T>, ok: (v: T) => boolean, ms = 60_000): Promise<T> {
  const end = Date.now() + ms;
  let v = await read();
  while (!ok(v)) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}; last: ${JSON.stringify(v).slice(0, 600)}`);
    await new Promise((r) => setTimeout(r, 250));
    v = await read();
  }
  return v;
}

/** His yes (or no) to every change held for it, as answer_changes does in the chat (server/records/change.ts answerAllHeld). */
export async function answerHeld(bizId: number, answer: "yes" | "no"): Promise<string> {
  const { withBusinessScope } = await import("../../server/tenant");
  return withBusinessScope(bizId, async () => {
    const { recordsFor } = await import("../../server/verticalModule");
    const { heldChangesAwaiting, answerAllHeld } = await import("../../server/records/change");
    const held = await heldChangesAwaiting(bizId);
    return held.length ? answerAllHeld(bizId, held, answer, await recordsFor(bizId)) : "(nothing held)";
  });
}

/** A Word file (.docx) made with pizzip (the app's own dependency): one paragraph per line, the text as given. */
export async function docx(lines: string[]): Promise<Buffer> {
  const PizZip = (await import("pizzip")).default;
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const zip = new PizZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${lines.map((l) => `<w:p><w:r><w:t xml:space="preserve">${esc(l)}</w:t></w:r></w:p>`).join("")}</w:body></w:document>`);
  return zip.generate({ type: "nodebuffer" }) as Buffer;
}

/**
 * A LISTING STATED IN A TEST, MADE THE WAY THE APP MAKES ONE TODAY: its building first (the property door's add), then the
 * space by the listing tool (save_listing) with every part typed. Tests written before that tool said it as one "create"
 * on the listing; this is the same facts through the current path. A fact the tool has no slot for is left out and named.
 */
async function listingByItsTool(bizId: number, patch: Record<string, unknown>, said: string, listingId?: number): Promise<string> {
  if (listingId != null) return listingSaved(bizId, patch, said, { listingIds: [listingId], buildingIds: [] });
  const address = String(patch.address ?? "").trim(), town = String(patch.town ?? "").trim();
  if (!address) return "Nothing was saved: a listing needs its building's address.";
  const found = await rows<{ id: number }>(`select id from properties where "businessId" = $1 and lower(address) = lower($2) order by id limit 1`, [bizId, address]);
  let buildingId = found[0]?.id;
  if (buildingId == null) {
    const made = await tool(bizId, "change_record", { kind: "property", op: "add", patch: { address, ...(town ? { city: town } : {}), ...(patch.zip ? { postalCode: String(patch.zip) } : {}), stated: ["address", ...(town ? ["city"] : [])] } }, `a building at ${address}`);
    buildingId = Number(made.text.match(/#(\d+)/)?.[1]);
    if (!Number.isInteger(buildingId)) return made.text;
  }
  return listingSaved(bizId, patch, said, { listingIds: [], buildingIds: [buildingId] });
}

/** The listing tool's call for a set of stated facts, on a building (a new space) or on a listing by its #id. */
async function listingSaved(bizId: number, patch: Record<string, unknown>, said: string, on: { listingIds: number[]; buildingIds: number[] }): Promise<string> {
  const { LISTING_FACT_NAMES } = await import("../../server/verticals/realestate/capabilities/saveListing");
  const facts: Record<string, unknown[]> = Object.fromEntries(LISTING_FACT_NAMES.map((k) => [k, []]));
  const own = new Set(["address", "town", "zip", "space", "spaceUseKinds", "sfMin", "sfMax", "divisible", "rentMonthMin", "rentMonthMax", "leaseBasis", "availableBy", "availability", "stated", "inferred"]);
  const leftOut: string[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (own.has(k) || v == null) continue;
    if (k in facts) facts[k] = [v]; else leftOut.push(k);
  }
  const sfMax = Number(patch.sfMax ?? patch.sfMin), sfMin = Number(patch.sfMin ?? patch.sfMax);
  const sizes = [
    ...(Number.isFinite(sfMax) && sfMax > 0 ? [{ measure: "size", figure: sfMax }] : []),
    ...(Number.isFinite(sfMin) && sfMin > 0 && sfMin !== sfMax ? [{ measure: "divisible_to", figure: sfMin }] : []),
  ];
  const basis = typeof patch.leaseBasis === "string" && patch.leaseBasis ? [patch.leaseBasis] : [];
  const rent = [patch.rentMonthMin, patch.rentMonthMax].filter((r, i, a) => typeof r === "number" && r > 0 && a.indexOf(r) === i)
    .map((figure) => ({ figure, unit: "usd_per_sf_per_month", basis }));
  const kinds = Array.isArray(patch.spaceUseKinds) ? patch.spaceUseKinds : [];
  const out = await tool(bizId, "save_listing", {
    ...on, suite: patch.space != null && String(patch.space).trim() ? [String(patch.space)] : [], kinds, sizes, rent,
    available: [], availableNow: /^available now$/i.test(String(patch.availability ?? "")), source: [], relayedBy: [], facts,
  }, said);
  return leftOut.length ? `${out.text}\n(not passed on by the test helper: ${leftOut.join(", ")})` : out.text;
}

/** Run `fn` as one account's work, the way a signed-in request runs: inside that account's scope in the database. */
export async function inAccount<T>(bizId: number, fn: () => Promise<T>): Promise<T> {
  const { withBusinessScope } = await import("../../server/tenant");
  return withBusinessScope(bizId, () => fn());
}
