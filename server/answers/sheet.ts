/**
 * THE SCHEMA SHEET CLAUDE READS FOR query_sql (UPLOAD-PLAN phase 5): each view's columns, in the view's own order, with their type,
 * unit and choices. A column that is a contract's fact takes its label, unit, choices and line from the contract itself (fromFact),
 * so the sheet cannot say one thing while the contract says another; a column the view works out says how, once, here. A lifecycle
 * test checks every sheet against the views in the database, column by column, so neither can drift from the other.
 * Shared code: the contacts and the extras keys are every business's; a trade adds its own views' sheets (its module widens
 * query_sql with them). Pure.
 */
import type { EntityContract } from "../entities/defineEntity";
import { CONTACT } from "../entities/horizontal/contact";
import { withKindColumns } from "./kindViews";
import { SHARED_KIND_VIEWS } from "./kindViewSpecs";

export type SheetColumn = { name: string; type: string; unit?: string; choices?: readonly string[]; openChoices?: boolean; says: string };
export type ViewSheet = { view: string; rows: string; columns: SheetColumn[] };

/** A fact's kind as the column's SQL type. */
const SQL_TYPE: Record<string, string> = {
  text: "text", words: "text", integer: "integer", number: "number", date: "date (YYYY-MM-DD)", datetime: "timestamp with time zone",
  enum: "text (a choice)", boolean: "boolean", ref: "integer (#id)", list: "text[]", object: "jsonb",
};

/** A view column that is the contract's fact `key`: its type, unit, choices and line from the contract. */
export function fromFact(contract: EntityContract, key: string, name: string, also?: string): SheetColumn {
  const f = (contract.facts as Record<string, { kind: string; label?: string; unit?: string; vocabulary?: readonly string[]; open?: string; describe?: string }>)[key];
  if (!f) throw new Error(`schema sheet: ${contract.name} has no fact ${key}`);
  return {
    name, type: SQL_TYPE[f.kind] ?? f.kind,
    ...(f.unit && f.unit !== "count" ? { unit: f.unit } : {}),
    ...(f.vocabulary ? { choices: f.vocabulary, ...(f.open ? { openChoices: true } : {}) } : {}),
    says: `${f.describe ?? f.label ?? key}${also ? ` ${also}` : ""}`,
  };
}

/** A column the view works out or reads from a table no contract covers: its type, unit and what it is. */
export const own = (name: string, type: string, says: string, unit?: string): SheetColumn => ({ name, type, ...(unit ? { unit } : {}), says });

/** The document and page a record was read from (every view has them): what an answer cites. */
export const CITED: SheetColumn[] = [
  own("document_id", "integer (#id)", "The upload it was read from, by #id."),
  own("document_name", "text", "That upload's file name."),
  own("source_page", "integer", "The page of that upload it was read from."),
];

/** The extras column: every fact the document states that no fixed column holds. */
export const EXTRAS_SAYS = "Every other fact the document states of it, typed: {key: {value, unit, basis, raw, page}}; read one with extras->'<key>'->>'value' (cast it: ::numeric for a figure), its unit with extras->'<key>'->>'unit'. The keys this account has are in v_extra_keys.";

/** His contacts (every business). */
export const CONTACT_SHEET: ViewSheet = {
  view: "v_contacts",
  rows: "one row per contact on his list (merged and removed ones are not in it)",
  columns: [
    own("contact_id", "integer (#id)", "The contact's #id."),
    fromFact(CONTACT as unknown as EntityContract, "name", "name"),
    own("name_raw", "text", "The name exactly as the document printed it."),
    own("company", "text", "The contact's company, as the document printed it."),
    fromFact(CONTACT as unknown as EntityContract, "email", "email"),
    fromFact(CONTACT as unknown as EntityContract, "phone", "phone"),
    fromFact(CONTACT as unknown as EntityContract, "address", "address"),
    fromFact(CONTACT as unknown as EntityContract, "city", "town"),
    fromFact(CONTACT as unknown as EntityContract, "state", "state"),
    fromFact(CONTACT as unknown as EntityContract, "postalCode", "zip"),
    fromFact(CONTACT as unknown as EntityContract, "tags", "tags"),
    own("persona", "text", "new, regular, occasional, lapsed or lost, from their visits."),
    own("source", "text", "How the contact came in (manual, csv_import, web_assistant)."),
    own("total_visits", "integer", "How many visits are on file."),
    own("last_visit_at", "timestamp with time zone", "Their last visit."),
    own("email_opted_out", "boolean", "True when they asked for no email."),
    own("sms_opted_out", "boolean", "True when they asked for no texts."),
    ...CITED,
    own("created_at", "timestamp with time zone", "When the contact was added."),
    own("contact_type", "text (a choice)", "What they are: client, lead, tenant, broker (a report's leasing contacts are brokers) or vendor, or a word of his; null when not typed yet. Count contacts by it (GROUP BY contact_type), never one bare total."),
  ],
};

/** The extras keys this account has (every business with extras). */
export const EXTRA_KEYS_SHEET: ViewSheet = {
  view: "v_extra_keys",
  rows: "one row per extras key per entity, worked out live from the stored extras",
  columns: [
    own("entity", "text (a choice)", "Whose extras: suite (v_suites.extras) or property (v_properties.extras, v_suites.property_extras)."),
    own("key", "text", "The key, as extras->'<key>'."),
    own("records", "integer", "How many records hold it."),
    own("usual_unit", "text", "Its most common unit (extras->'<key>'->>'unit'); null when its values have none."),
    own("example_raw", "text", "One value exactly as a document printed it."),
  ],
};

/** The text of his uploads' pages (0122, L39): every business's files. */
export const PAGES_SHEET: ViewSheet = {
  view: "v_pages",
  rows: "one row per stored page of his uploads (files he took off are not in it)",
  columns: [
    own("document_id", "integer (#id)", "The upload, by #id."),
    own("document_name", "text", "That upload's file name."),
    own("page", "integer", "The page number."),
    own("text", "text", "The page's text as it was read, whole: a page can hold several buildings' text (a park's listing, another building's overview)."),
    own("building_ids", "integer[] (#id)", "The buildings printed on this page, by #id: those of the spaces his files' readings read from this page (0216). Text of the page about a building not among them, or about another of them, is that building's, never the one asked about."),
    own("building_addresses", "text[]", "Those buildings' addresses, in the same order as building_ids."),
    own("page_building_ids", "integer[] (#id)", "Each of those links of the page to a building, by #id, in the same order."),
  ],
};

/** What he told that he approved for public use (0130, the owner's knowledge feed): every business's. */
export const KNOWLEDGE_SHEET: ViewSheet = {
  view: "v_knowledge",
  rows: "one row per entry of what he told that he approved for public use (private, internal, sensitive and deleted ones are never in it): the only entries a post, email, blog or page may use",
  columns: [
    own("entry_id", "integer (#id)", "The entry's #id: list it in a draft's record_links as kind note."),
    own("created_at", "timestamp with time zone", "When he told it."),
    own("kind", "text", "What it is: deal news, space news, market take, client story, business update, photo, personal, or a word of his."),
    own("summary", "text", "One line for it."),
    own("words", "text", "His own words."),
    own("medium", "text (a choice)", "text, voice or photo."),
    own("approved_at", "timestamp with time zone", "When he approved it for public use."),
    own("photo_url", "text", "The photo's public copy (location and camera details taken out); null when none."),
    own("extras", "jsonb", "Each value he gave in it, typed: {key: {value, unit, raw}}."),
    own("property_ids", "integer[]", "The buildings it is on (v_properties.property_id)."),
    own("suite_ids", "integer[]", "The spaces it is on (v_suites.suite_id)."),
    own("deal_ids", "integer[]", "The deals it is on."),
    own("contact_ids", "integer[]", "The contacts it is on (v_contacts.contact_id)."),
  ],
};

/**
 * THE VIEWS THAT HOLD THE SPACES ON FILE (build-1030 M6 and B6): query_sql refuses any view whose definition reads the listings (querySql.ts
 * refusalsOf, by Postgres's own dependencies), so the sheet does not list them: a listed view that is refused invites the call. The four
 * views M6's dependency walk finds on a copy of live (v_extra_keys, v_properties, v_reports, v_suites).
 */
export const ON_LISTINGS = new Set(["v_suites", "v_properties", "v_reports", "v_extra_keys"]);

// A view of one kind lists every field of its kind: its own lines, then the fields generated from the registry (build-1031 Rule 1B, 0202).
export const SHARED_SHEETS: ViewSheet[] = withKindColumns([CONTACT_SHEET, EXTRA_KEYS_SHEET, PAGES_SHEET, KNOWLEDGE_SHEET], SHARED_KIND_VIEWS, fromFact);

/** The heading of the sheet in the instructions: the name query_sql's description points to. */
export const SHEET_HEADING = "THE SCHEMA SHEET FOR query_sql";

/**
 * THE SHEET IN THE INSTRUCTIONS OF EVERY TURN (the owner, 10-22: the SQL is written in the first call, so the sheet is there from
 * the start, in the fixed part reused from turn to turn): how to write the query, then every view of this business, its trade's
 * after everyone's. Pure.
 */
export function schemaSheetText(module: { answerSheets?: ViewSheet[] } | null | undefined): string {
  return [
    `${SHEET_HEADING} (PostgreSQL; write one SELECT over these views and call query_sql at once):`,
    "- Only these views can be read; only this account's rows are visible; nothing can be written. At most 500 rows (\"more\": true means there were more: narrow it or aggregate); 5 s at most.",
    "- WHICH SPACES FIT A CLIENT, A SPACE'S SIZE OR RENT, AND WHAT SPACES COST SIDE BY SIDE are match and compare, never a query: the views of the spaces on file are not read here.",
    "- Name every worked-out column (count(*) AS n). Filter with real conditions; count and total in SQL.",
    "- EVERY COUNT, TOTAL, RANGE, AVERAGE OR PER-GROUP FIGURE YOU SAY COMES FROM A QUERY THAT COMPUTED IT (count, sum, min, max, avg, GROUP BY): never count, total, average, range or group returned rows yourself. When \"more\" is true the rows are partial: say so.",
    "- Cite: each row comes back with its document and page (sources); say them with the figures.",
    "- EVERYTHING ABOUT A PLACE (\"tell me everything we know about 2040 Rolston Ave\"): in the same turn, also search the pages of his files, v_pages WHERE text ILIKE '%2040 Rolston%', and say what they add with the document and page.",
    sheetText([...SHARED_SHEETS, ...(module?.answerSheets ?? [])].filter((s) => !ON_LISTINGS.has(s.view))),
  ].join("\n");
}

/** The sheets as Claude reads them, one view after another, every column on one line. Pure. */
export function sheetText(sheets: ViewSheet[]): string {
  return sheets.map((s) => [
    `${s.view}: ${s.rows}.`,
    ...s.columns.map((c) => `  ${c.name} ${c.type}${c.unit ? `, unit ${c.unit}` : ""}${c.choices ? `, ${c.openChoices ? "usually one of" : "one of"} ${c.choices.join(" | ")}` : ""}: ${c.says}`),
  ].join("\n")).join("\n");
}
