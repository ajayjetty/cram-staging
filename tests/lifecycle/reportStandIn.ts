/**
 * THE MODEL'S PART OF A REPORT READ, STOOD IN (the owner's order: "where a model answer is needed, feed the lines the model would
 * hand over"; the real-model run is his). Only the edge is replaced: the sandbox's file transfer (server/sandboxFiles.ts) and the
 * one model call (server/_core/llm.ts invokeLLM). The read's own code runs whole: marketReportReader.ts readReport ->
 * readByClaude -> readingOfFiles (the spreadsheet reader) -> reportSpaces.ts readingOfSheet -> spacesOfRead -> buildingIdsOf ->
 * listingsTable.ts writeReportRows -> the stores. The read's call gets the next queued read as Claude leaves it in its output
 * folder (the owner's go, 10-22): listings.xlsx, a sheet of spaces and a sheet of properties with every value as printed, and
 * columns.json, each column's field. A test describes its report as before, one line per space in our field names with
 * report.json's buildings and fields (`spaces`, `about`), or as printed rows and labels; printedOf writes it as a report prints
 * it and workbookOf puts it in the workbook, so our code's reading and conversion is what the test proves.
 * Every other model call is refused, so a test that reaches one fails loudly. Test code only.
 *
 * In a test file:
 *   vi.hoisted(() => { process.env.VITEST = ""; });   // the reader's call is live (marketReportReader.ts:662 is null under vitest)
 *   vi.mock("../../server/sandboxFiles", async (o) => (await import("./reportStandIn")).sandboxFilesStandIn(await o()));
 *   vi.mock("../../server/_core/llm", async (o) => (await import("./reportStandIn")).llmStandIn(await o()));
 */
export const read = {
  /** The reads to hand over, in order: what Claude's sandbox command would leave, or a call that fails. */
  queue: [] as Array<{ spaces: string; about: string; program?: string } | { rows: string; labels: string; program?: string } | { fail: string } | { hang: true }>,
  /** The read of one upload, by its id (taken before the queue): for files read at once, whose calls come in any order. */
  forUpload: new Map<number, { spaces: string; about: string; program?: string } | { rows: string; labels: string; program?: string } | { fail: string }>(),
  /** A read whose first files are checked (check_read) and then fixed: the files Claude's fixed program writes, by upload id. */
  fixFor: new Map<number, { rows: string; labels: string; program: string }>(),
  /** What happens elsewhere while a read's call runs, by upload id: run once as the call hands over its first files (N5: another import makes a field). */
  meanwhile: new Map<number, () => Promise<void>>(),
  /** Every answer check_read gave, in order. */
  checks: [] as string[],
  /** Whether each read's call was given the file's own text in its sandbox, beside the file (a .txt). */
  textGiven: [] as boolean[],
  /** The instruction each read's call was given (what Claude was told: the fields on file, his buildings, the kept programs). */
  instructions: [] as string[],
  /** The names of the files each read's call was given beside the report (the kept programs). */
  given: [] as string[][],
  /** Every other model call that was tried, by purpose. */
  refused: [] as string[],
};
const files = new Map<string, { name: string; text: string; bytes?: Buffer }>();
let n = 0;

export function sandboxFilesStandIn(real: Record<string, unknown>) {
  return {
    ...real,
    openForSandbox: async (_biz: number, ids: number[]) => ({ parts: [{ type: "container_upload", file_id: `upload-${ids[0]}`, name: `upload-${ids[0]}.pdf` }], notOpened: [] }),
    filesApiUploader: async () => async () => ({ id: "script-file", expiresAt: Date.now() + 7 * 86_400_000 }),
    fileIdsWritten: (content: unknown) => (Array.isArray(content) ? content.filter((b) => (b as { type?: string }).type === "stand_in_file").map((b) => String((b as { id: string }).id)) : []),
    downloadSandboxFile: async (id: string) => { const f = files.get(id); if (!f) throw new Error(`no stand-in file ${id}`); return f; },
  };
}

export function llmStandIn(real: Record<string, unknown>) {
  return {
    ...real,
    invokeLLM: async (p: { purpose?: string; signal?: AbortSignal; tools?: Array<{ function: { name: string } }>; messages?: Array<{ role?: string; content?: Array<{ type: string; text?: string }> | string }> }) => {
      // A FINISHED JOB'S MESSAGE (jobMessage.ts): its facts passed through, as that module's own stand-in does under the test runner.
      if (p.purpose === "job_message") {
        const facts = String((p.messages?.[p.messages.length - 1] as { content?: unknown } | undefined)?.content ?? "");
        return { choices: [{ message: { content: facts }, finish_reason: "stop" }] };
      }
      // THE UPLOAD PIPELINE'S CALL (uploadV2/extract.ts, 10-22): the next queued read as Claude's parser hands it back, typed
      // (handBackOf): listings.jsonl, properties.jsonl, report.json and parser.py. A read given as printed rows is the old path's.
      if (p.purpose === "upload.extract") {
        const first = (p.messages?.[0]?.content ?? []) as Array<{ type: string; text?: string; name?: string }>;
        const instruction = String(first.find((c) => c.type === "text")?.text ?? "");
        const upload = Number(/\(upload #(\d+)\)/.exec(instruction)?.[1]);
        read.instructions.push(instruction);
        read.given.push(first.filter((c) => c.type === "container_upload").map((c) => String(c.name)));
        read.textGiven.push(first.some((c) => c.type === "container_upload" && String(c.name).endsWith(".txt")));
        const own = read.forUpload.get(upload);
        if (own) read.forUpload.delete(upload);
        const next = own ?? read.queue.shift();
        if (!next) throw new Error("the stand-in has no read queued");
        if ("fail" in next) throw new Error(next.fail);
        if ("hang" in next) return new Promise((_ok, no) => p.signal?.addEventListener("abort", () => no(new Error("the call was given up")), { once: true }));
        if ("rows" in next) throw new Error("a read given as printed rows is the old upload path's (readingOfSheet); the pipeline takes a typed hand-back");
        const meanwhile = read.meanwhile.get(upload);
        if (meanwhile) { read.meanwhile.delete(upload); await meanwhile(); }
        n++;
        const h = handBackOf(next.spaces, next.about);
        files.set(`listings-${n}`, { name: "listings.jsonl", text: h.listings });
        files.set(`properties-${n}`, { name: "properties.jsonl", text: h.properties });
        files.set(`report-${n}`, { name: "report.json", text: h.report });
        files.set(`parser-${n}`, { name: "parser.py", text: next.program ?? `# the stand-in's parser ${n}\n` });
        return { choices: [{ message: { content: "Wrote parser.py, listings.jsonl, properties.jsonl and report.json.", claude: { content: ["listings", "properties", "report", "parser"].map((k) => ({ type: "stand_in_file", id: `${k}-${n}` })) } }, finish_reason: "stop" }] };
      }
      if (p.purpose !== "report.read") {
        read.refused.push(String(p.purpose ?? "unnamed"));
        throw new Error(`no model in the lifecycle tests (${p.purpose ?? "a call"})`);
      }
      const first = (p.messages?.[0]?.content ?? []) as Array<{ type: string; text?: string }>;
      // The instruction: the text part that names the upload (the file's own text, when given, comes before it).
      const instruction = String(first.find((c) => c.type === "text" && /\(upload #\d+\)/.test(c.text ?? ""))?.text ?? "");
      const upload = Number(/\(upload #(\d+)\)/.exec(instruction)?.[1]);
      // CHECK_READ'S ANSWER CAME BACK: the fixed program's files, checked once more; after that, the end.
      const last = p.messages?.[p.messages.length - 1];
      // OUR CODE'S OWN CHECK CAME BACK (the read ended unchecked, marketReportReader.ts): the same as check_read's answer.
      const ours = last?.role === "user" && (p.messages?.length ?? 0) > 1;
      if (last?.role === "tool" || ours) {
        read.checks.push(ours ? String(((last?.content ?? []) as Array<{ text?: string }>)[0]?.text ?? "") : String(last!.content));
        const fix = read.fixFor.get(upload);
        if (!fix) return { choices: [{ message: { content: "Nothing left to fix.", claude: { content: [] } }, finish_reason: "stop" }] };
        read.fixFor.delete(upload);
        n++;
        files.set(`spaces-${n}`, { name: "rows.jsonl", text: fix.rows });
        files.set(`about-${n}`, { name: "labels.json", text: fix.labels });
        files.set(`program-${n}`, { name: "read_report.py", text: fix.program });
        return checkCall(n);
      }
      read.instructions.push(instruction);
      read.textGiven.push(first.some((c) => c.type === "container_upload" && String((c as { name?: string }).name).endsWith(".txt")));
      read.given.push(first.filter((c) => c.type === "container_upload").map((c) => String((c as { name?: string }).name)));
      // The upload the call is about, by the id its instruction names (test code: the stand-in reads its own instruction).
      const own = read.forUpload.get(upload);
      if (own) read.forUpload.delete(upload);
      const next = own ?? read.queue.shift();
      if (!next) throw new Error("the stand-in has no read queued");
      if ("fail" in next) throw new Error(next.fail);
      if ("hang" in next) return new Promise((_ok, no) => p.signal?.addEventListener("abort", () => no(new Error("the call was given up")), { once: true }));
      n++;
      // Printed rows and labels as a test gives them (Claude's program's own files), else written from the test's spaces.
      const printed = "rows" in next ? { rows: next.rows, labels: next.labels } : printedOf(next.spaces, next.about);
      const book = await workbookOf(printed.rows, printed.labels);
      files.set(`spaces-${n}`, { name: "listings.xlsx", text: "", bytes: book.xlsx });
      files.set(`about-${n}`, { name: "columns.json", text: book.columns });
      files.set(`program-${n}`, { name: "read_report.py", text: next.program ?? `# the stand-in's program ${n}\n` });
      const meanwhile = read.meanwhile.get(upload);
      if (meanwhile) { read.meanwhile.delete(upload); await meanwhile(); }
      if (read.fixFor.has(upload) && p.tools?.some((t) => t.function.name === "check_read")) return checkCall(n);
      return { choices: [{ message: { content: "Wrote listings.xlsx and columns.json.", claude: { content: [{ type: "stand_in_file", id: `spaces-${n}` }, { type: "stand_in_file", id: `about-${n}` }, { type: "stand_in_file", id: `program-${n}` }] } }, finish_reason: "stop" }] };
    },
  };
}

/** Claude's turn that leaves round n's files and calls check_read. */
const checkCall = (k: number) => ({ choices: [{ message: { content: "Checking what the program wrote.",
  tool_calls: [{ id: `check-${k}`, type: "function", function: { name: "check_read", arguments: "{}" } }],
  claude: { content: [{ type: "stand_in_file", id: `spaces-${k}` }, { type: "stand_in_file", id: `about-${k}` }, { type: "stand_in_file", id: `program-${k}` }] } }, finish_reason: "tool_calls" }] });

/**
 * A TEST'S REPORT, AS A REPORT PRINTS IT (Claude's two files): each listing's building line (its address, town, ZIP, company,
 * broker and phone, and its building's name and state) and one line per space, every value written as printed ("3,172",
 * "$4.25/SF/MO NNN", "Yes"); and each printed label once with our field, the rent's unit, and the meanings of its words. Test
 * code only.
 */
export function printedOf(spacesText: string, aboutText: string): { rows: string; labels: string } {
  const lines = spacesText.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Record<string, unknown>);
  const about = JSON.parse(aboutText) as Record<string, unknown>;
  if (about.report === "none") return { rows: "", labels: aboutText };
  const declared = new Map(((about.fields as Array<Record<string, unknown>> | undefined) ?? []).map((f) => [String(f.key), f] as const));
  const buildings = new Map(((about.buildings as Array<Record<string, unknown>> | undefined) ?? []).map((b) => [String(b.ref), b] as const));
  const labels = new Map<string, Record<string, unknown>>();
  const label = (l: string, field: string, more: Record<string, unknown> = {}) => {
    const had = labels.get(l) ?? { label: l, field };
    labels.set(l, { ...had, ...more, meanings: { ...((had.meanings as object) ?? {}), ...((more.meanings as object) ?? {}) } });
    return l;
  };
  const n = (v: unknown) => (typeof v === "number" ? v.toLocaleString("en-US") : String(v));
  const LISTING_WIDE: Record<string, [string, string]> = { address: ["Address", "address"], city: ["City", "town"], town: ["City", "town"], postcode: ["ZIP", "zip"], zip: ["ZIP", "zip"],
    leasingCompany: ["Leasing Company", "leasingCompany"], contact: ["Broker", "contact"], contactPhone: ["Phone", "contactPhone"] };
  const PARTS = new Set(["listing", "page", "pages", "building", "basis", "uses", "availableOn", "custom", "rentPrinted", "rentMin", "rentMax", "sfMin", "sfMax", "leaseStructure", "spaceUse", "availability"]);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const o of lines) {
    const listing = String(o.listing ?? o.address);
    const page = Number(o.page) || undefined;
    const b = buildings.get(String(o.building ?? ""));
    const building: Record<string, string> = {}, space: Record<string, string> = {};
    for (const [k, [l, f]] of Object.entries(LISTING_WIDE)) if (o[k] != null) building[label(l, f)] = String(o[k]);
    if (b?.name) building[label("Building", "buildingName")] = String(b.name);
    if (b?.state) building[label("State", "state")] = String(b.state);
    if (!seen.has(listing)) { seen.add(listing); out.push(JSON.stringify({ ...(page ? { page } : {}), listing, level: "building", printed: building })); }
    if (o.space != null) space[label("Suite", "space")] = String(o.space);
    if (o.sfMin != null) space[label("SF Avail", "sfMin")] = o.sfMax != null && o.sfMax !== o.sfMin ? `${n(o.sfMin)} - ${n(o.sfMax)} SF` : `${n(o.sfMin)}`;
    // The rent as a report prints it: its figure per SF per month and its basis word, or its words ("Negotiable", "Call").
    const word = o.basis === "Modified Gross" ? "MG" : o.basis != null ? String(o.basis) : "";
    if (typeof o.rentMin === "number") {
      const r = (x: unknown) => `$${Number(x).toFixed(2)}`;
      space[label("Rent", "rentMin", { unit: "usd_per_sf_per_month", meanings: { ...(word ? { [word]: o.basis } : {}) } })] = `${o.rentMax != null && o.rentMax !== o.rentMin ? `${r(o.rentMin)} - ${r(o.rentMax)}` : r(o.rentMin)}/SF/MO${word ? ` ${word}` : ""}`;
    } else if (o.rentMin != null) space[label("Rent", "rentMin", { unit: "usd_per_sf_per_month" })] = String(o.rentMin);
    else if (o.rentPrinted != null) space[label("Rent", "rentMin", { unit: "usd_per_sf_per_month", meanings: { [String(o.rentPrinted)]: "not stated" } })] = String(o.rentPrinted);
    if (o.leaseStructure != null) space[label("Lease Type", "leaseStructure", { meanings: { [String(o.leaseStructure)]: o.basis ?? "not stated" } })] = String(o.leaseStructure);
    if (o.spaceUse != null) space[label("Use", "spaceUse", Array.isArray(o.uses) ? { meanings: { [String(o.spaceUse)]: o.uses } } : {})] = String(o.spaceUse);
    const on = o.availableOn != null ? String(o.availableOn) : null;
    if (o.availability != null || on) {
      const v = String(o.availability ?? (on === "now" ? "Now" : on));
      space[label("Availability", "availability", on ? { meanings: { [v]: on === "now" ? "yes" : on } } : {})] = v;
    }
    // Every other fact of ours by its own name, as its label; a field of his by its plain label (a yes or no as Yes or No).
    for (const [k, v] of Object.entries(o)) if (!PARTS.has(k) && !(k in LISTING_WIDE) && k !== "space" && v != null) space[label(k, k)] = n(v);
    for (const [k, v] of Object.entries((o.custom as Record<string, unknown> | undefined) ?? {})) {
      if (v == null) continue;
      const f = declared.get(k);
      const l = String(f?.label ?? k);
      const yesNo = typeof v === "boolean";
      space[label(l, k, { ...(f ? { type: f.type, ...(f.unit ? { unit: f.unit } : {}), ...(f.choices ? { choices: f.choices } : {}), fieldLabel: f.label, differentFrom: String(f.differentFrom ?? `a fact of the test's own report that no field holds: ${f.label}`) } : {}), ...(yesNo ? { meanings: { Yes: true, No: false } } : {}) })] = yesNo ? (v ? "Yes" : "No") : n(v);
    }
    out.push(JSON.stringify({ ...(page ? { page } : {}), listing, level: "space", printed: space }));
  }
  const keep = Object.fromEntries(Object.entries(about).filter(([k]) => k !== "fields" && k !== "buildings"));
  return { rows: out.join("\n"), labels: JSON.stringify({ ...keep, labels: Array.from(labels.values()) }) };
}

/**
 * A READ AS CLAUDE NOW HANDS IT BACK (the owner's go, 10-22): the printed rows put in listings.xlsx, each listing's building line a
 * row of the sheet "Properties" and each space line a row of "Listings", tied by a "Listing #" column (a line with no number is tied
 * by its building line's place), with a "Page" column; each label a column of columns.json with the field, unit, basis and
 * meanings it was named with. Test code only.
 */
export async function workbookOf(rowsText: string, labelsText: string): Promise<{ xlsx: Buffer; columns: string }> {
  const about = JSON.parse(labelsText) as Record<string, unknown>;
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  if (about.report === "none") return { xlsx: Buffer.from(await wb.xlsx.writeBuffer()), columns: labelsText };
  const lines = rowsText.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as { page?: number; listing?: string; level?: string; printed?: Record<string, string> });
  const sheets = { building: [] as Array<Record<string, string>>, space: [] as Array<Record<string, string>> };
  let tie = "";
  lines.forEach((o, i) => {
    const building = o.level === "building";
    if (o.listing) tie = String(o.listing); else if (building || !tie) tie = `line ${i + 1}`;
    sheets[building ? "building" : "space"].push({ "Listing #": tie, ...(o.page ? { Page: String(o.page) } : {}), ...(o.printed ?? {}) });
  });
  for (const [name, rows] of [["Properties", sheets.building], ["Listings", sheets.space]] as const) {
    const ws = wb.addWorksheet(name);
    const heads = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
    ws.addRow(heads.length ? heads : ["Listing #"]);
    for (const r of rows) ws.addRow(heads.map((h) => r[h] ?? null));
  }
  const labels = (Array.isArray(about.labels) ? about.labels : []) as Array<Record<string, unknown>>;
  const { labels: _l, ...rest } = about;
  const columns = { ...rest, link: "Listing #", columns: [{ column: "Page", field: "page" }, ...labels.map(({ label, ...l }) => ({ column: label, ...l }))] };
  return { xlsx: Buffer.from(await wb.xlsx.writeBuffer()), columns: JSON.stringify(columns) };
}

/** A report.json for `n` spaces, one listing each, with the fields declared and the buildings named. */
export const aboutOf = (n: number, fields: unknown[] = [], buildings: unknown[] = []): string => JSON.stringify({ report: "listings", listings: n, spaces: n, buildings, fields });

/** One space per line, as Claude writes spaces.jsonl. */
export const jsonl = (spaces: Array<Record<string, unknown>>): string => spaces.map((x) => JSON.stringify(x)).join("\n");

/**
 * A TEST'S REPORT AS THE UPLOAD PIPELINE'S HAND-BACK (uploadV2/handback.ts, 10-22): each space a suite line and each building a
 * property line, every value typed with its raw and page, as Claude's parser writes them; a test's fields of his are extras on the
 * suite (the pipeline makes no field). Rents are per SF per month, as the tests' reports print them. Test code only.
 */
/** A test's own column names as the hand-back's fields and their units ("words": a words value; "none": a figure with no unit). */
const COLUMN_OF: Record<string, [string, string]> = {
  parking: ["parking_spaces", "none"], parkingSpaces: ["parking_spaces", "none"], opex: ["opex", "usd_per_sf_per_month"], opexMonth: ["opex", "usd_per_sf_per_month"],
  clearHeightFt: ["clear_height", "ft"], clearHeight: ["clear_height", "ft"], dockDoors: ["dock_doors", "none"], gradeDoors: ["grade_doors", "words"], leaseTerm: ["lease_term", "words"],
  timeOnMarket: ["time_on_market", "words"], salePrice: ["sale_price", "usd"], yearBuilt: ["year_built", "none"], buildingSf: ["building_sf", "sf"],
};
export function handBackOf(spacesText: string, aboutText: string): { listings: string; properties: string; report: string } {
  const about = JSON.parse(aboutText) as Record<string, unknown>;
  const lines = spacesText.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Record<string, unknown>);
  const NS = { value: null, unit: null, basis: null, raw: "Not stated", page: null };
  if (about.report === "none") return { listings: "", properties: "", report: JSON.stringify({ pages: 1, stated_listings: 0, stated_spaces: 0, stated_properties: 0, rounds: [{ round: 1, started_at: 0, ended_at: 1, unparsed_lines: 0, pages_with_zero_rows: [], extracted_spaces: 0, extracted_properties: 0, failures: 0 }], flagged_pages: [], no_listings: true }) };
  const declared = new Map(((about.fields as Array<Record<string, unknown>> | undefined) ?? []).map((f) => [String(f.key), f] as const));
  const buildings = new Map(((about.buildings as Array<Record<string, unknown>> | undefined) ?? []).map((b) => [String(b.ref), b] as const));
  const w = (x: unknown, page: number) => (x == null || x === "" ? NS : { value: String(x), raw: String(x), page });
  const num = (x: unknown, page: number, unit: string | null = null) => (typeof x === "number" ? { value: x, unit, raw: x.toLocaleString("en-US"), page } : x == null ? NS : { value: null, unit: null, raw: String(x), page });
  const OWN = new Set(["listing", "page", "pages", "building", "address", "city", "town", "postcode", "zip", "space", "sfMin", "sfMax", "rentMin", "rentMax", "rentPrinted", "leaseStructure", "basis", "availability", "availableOn",
    "leasingCompany", "contact", "contactPhone", "contactEmail", "spaceUse", "uses", "floor", "leaseType", "custom", "listingId", ...Object.keys(COLUMN_OF)]);
  const props = new Map<string, Record<string, unknown>>();
  const suites = lines.map((o) => {
    const page = Number(o.page) || 1;
    const b = buildings.get(String(o.building ?? "")) as Record<string, unknown> | undefined;
    const pid = String(o.listing ?? o.address ?? "");
    const address = o.address ?? b?.address, city = o.city ?? o.town ?? b?.city, zip = o.postcode ?? o.zip ?? b?.postcode;
    const contact = { contact_name: w(o.contact, page), contact_company: w(o.leasingCompany, page), contact_phone: w(o.contactPhone, page), contact_email: o.contactEmail ? { value: String(o.contactEmail).toLowerCase(), raw: String(o.contactEmail), page } : NS };
    const pkey = String(b?.ref ?? `${address}|${zip ?? ""}`);
    if (!props.has(pkey)) props.set(pkey, { page, property_id: w(pid, page), name: w(b?.name, page), address: w(address, page), city: w(city, page), state: w(b?.state, page), zip: w(zip, page),
      property_type: NS, building_sf: NS, year_built: NS, ...contact, extras: {} });
    const rent = (x: unknown) => (typeof x === "number" ? { value: x, unit: "usd_per_sf_per_month", basis: (o.basis as string | undefined) ?? null, raw: String(o.rentPrinted ?? `$${x}/SF/MO`), page }
      : { value: null, unit: null, basis: (o.basis as string | undefined) ?? null, raw: String(o.rentPrinted ?? x ?? "Not stated"), page: o.rentPrinted != null || x != null ? page : null });
    const on = o.availableOn == null ? null : String(o.availableOn);
    const availability = on === "now" ? { value: "now", precision: "day", raw: String(o.availability ?? "Now"), page }
      : on && on.length === 10 ? { value: on, precision: "day", raw: String(o.availability ?? on), page }
        : o.availability != null ? { value: null, precision: null, raw: String(o.availability), page } : { ...NS, precision: null };
    const extras: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) if (!OWN.has(k) && v != null) extras[k] = { value: typeof v === "number" || typeof v === "boolean" ? v : String(v), unit: null, basis: null, raw: String(v), page };
    for (const [k, v] of Object.entries((o.custom as Record<string, unknown> | undefined) ?? {})) {
      if (v == null) continue;
      const f = declared.get(k);
      extras[k] = { value: typeof v === "number" || typeof v === "boolean" ? v : String(v), unit: (f?.unit as string | undefined) ?? null, basis: null, raw: String(v), page };
    }
    // The listing's own typed columns, as Claude's parser types them: a figure as a number, a word where a figure goes as the word.
    const typed: Record<string, unknown> = {};
    for (const [k, [field, unit]] of Object.entries(COLUMN_OF)) {
      const x = o[k];
      if (x == null) continue;
      typed[field] = unit === "words" ? w(x, page) : { value: x, unit: unit === "none" ? null : unit, raw: String(x), page };
    }
    return { ...typed, page, property_id: w(pid, page), suite: w(o.space, page), address: w(address, page), city: w(city, page), state: w(b?.state, page), zip: w(zip, page), floor: w(o.floor, page),
      space_use: w(o.spaceUse, page), lease_type: w(o.leaseType, page), sf_min: num(o.sfMin ?? o.sfMax, page, "sf"), sf_max: num(o.sfMax ?? o.sfMin, page, "sf"),
      rent_min: rent(o.rentMin ?? o.rentMax), rent_max: rent(o.rentMax ?? o.rentMin), availability, ...contact, extras };
  });
  const pages = Math.max(1, ...suites.map((s) => s.page));
  const report = { pages, stated_listings: typeof about.listings === "number" ? about.listings : null, stated_spaces: typeof about.spaces === "number" ? about.spaces : null, stated_properties: null,
    rounds: [{ round: 1, started_at: 0, ended_at: 1, unparsed_lines: 0, pages_with_zero_rows: [], extracted_spaces: suites.length, extracted_properties: props.size, failures: 0 }], flagged_pages: [] };
  return { listings: suites.map((x) => JSON.stringify(x)).join("\n"), properties: Array.from(props.values()).map((x) => JSON.stringify(x)).join("\n"), report: JSON.stringify(report) };
}
