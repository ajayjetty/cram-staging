/**
 * ONE CONTRACT PER ENTITY, AND EVERYTHING MADE FROM IT (entity contracts, 10-17; ENTITY-CONTRACT-DESIGN.md 2.1, 2.2).
 *
 * defineEntity takes the facts of one kind of record (a listing, a building) with the table they are kept in and
 * hands back what every part of the product needs, generated, so no part declares a field of its own:
 *  - `fields`: each model-visible field, its fact, its value schema and its column;
 *  - `create` / `update`: the strict input forms (one zod object each: its z.toJSONSchema is what the model reads);
 *  - `search`: typed filters made from each fact's type and each typed part of an object fact (searchFormOf);
 *  - `project`: a stored row read back as typed facts, with any stored value that is not of its fact's type named;
 *  - `toColumns`: typed input to the columns it sets;
 *  - `check`: the record's own rules on the facts it would hold (a lease's available day, an agreement's end after its start).
 *
 * Owned by its module: a horizontal entity lives in server/, a trade's in its own folder, registered through the module
 * (VerticalModule.entities). Pure: no database here (store.ts writes).
 */
import { nameWithoutDashes } from "../../shared/noDashes";
import { z } from "zod";
import { and, getTableColumns, inArray, isNull, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { CustomRead } from "./customFields";
import { CUSTOM_FILTER, CUSTOM_FILTER_NAME } from "./customFilter";
import { DATE_PRECISIONS, periodFacts, writeDay } from "./datePrecision";
import { COLUMN_TYPES, fact, partSay, wholeNumber, type Col, type DateFact, type EnumSchema, type Fact, type FactKind, type MoneyFact, type PartSay } from "./facts";

export type Facts = Record<string, Fact>;

/**
 * THE GENERATED FIELDS, TYPED (so tRPC hands the web and the phone the same field types the tools take, rule 10): each
 * fact's field by its name with its own schema type; a money fact's as `<name>Value`, `<name>Unit`, `<name>Basis` and
 * `<name>` (his words).
 */
type UnionToIntersection<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void ? I : never;
type MoneyFieldsOf<K extends string, M> = M extends MoneyFact<infer U, infer B>
  ? { [P in `${K}Value`]: z.ZodNumber } & { [P in `${K}Unit`]: EnumSchema<U> } & { [P in `${K}Basis`]: EnumSchema<B> } & { [P in K]: z.ZodString }
  : never;
type OneFieldOf<K extends string, Fa> = Fa extends { schema: infer S extends z.ZodTypeAny } ? { [P in K]: S } : never;
export type FieldSchemas<F extends Facts> = UnionToIntersection<{ [K in keyof F & string]: F[K] extends { kind: "money" } ? MoneyFieldsOf<K, F[K]> : OneFieldOf<K, F[K]> }[keyof F & string]>;
/** Every field optional, as a form takes them (a create's required facts are checked by the form at run time). */
export type OptionalShape<F extends Facts> = { [P in keyof FieldSchemas<F> & string]: z.ZodOptional<FieldSchemas<F>[P] & z.ZodTypeAny> };

/** One model-visible field: its fact and part, its value schema, its column. */
export type FieldDef = {
  name: string;
  fact: string;
  /** For a money fact: which part this field is. */
  part?: "value" | "unit" | "basis" | "words";
  kind: FactKind;
  schema: z.ZodTypeAny;
  /** The form's schema where it differs from the read's: an enum with values no longer made (EnumFact.notMade) leaves them out. */
  formSchema?: z.ZodTypeAny;
  column: Col;
  /** The column's key on the table, as drizzle's set() takes it. */
  key: string;
};

/** The record's own rules, on the facts it would hold after the write. Returns the reason in his words, or null. */
export type Rule = (facts: Record<string, unknown>, ctx: { op: "create" | "update"; /** The fields this write gives: a rule speaks only of what it touches, so an older record is never refused for a fact nobody changed. */ touched: (...fields: string[]) => boolean }) => string | null;

export type EntitySpec<F extends Facts> = {
  /** The entity's name: "listing", "property". Unique across the registry. */
  name: string;
  /** What he calls one: "listing", "building". */
  label: string;
  /** What he calls several, when it is not the label with an "s" ("tenancies", "people on deals"). */
  plural?: string;
  /** Who owns it: "horizontal" or a module's id. */
  owner: string;
  table: PgTable;
  idColumn: Col;
  /** The column that scopes every read and write to one business (RLS backs it). */
  tenantColumn: Col;
  /**
   * THE ROWS OF THE TABLE THIS ENTITY IS (a listing is a deal of a listing kind): one column and the values it takes, typed.
   * From it come the SQL condition (`where`) and the test of a row already read (`covers`), so the store, the search and
   * every door that asks "is this record migrated" decide the same way (retire-legacy, 10-17). Absent: every row.
   */
  scope?: { column: Col; values: readonly string[] };
  /**
   * THE ROWS A READ OF THIS KIND LISTS, A PERMISSION (desk 10-20): rows of its scope that belong to other doors are left out of
   * every list and count of the kind, each by a typed column: one that must be empty (a task row kept as another kind's record),
   * or a boolean that must not be true (a row kept in confidence). Their own doors read them. Absent: every row of the scope.
   */
  listed?: { empty?: Col[]; notTrue?: Col[] };
  /**
   * COLUMNS OF THE TABLE KEPT ON FILE AND READ BY NOTHING (step 6, 10-19: a document's old JSON, `oldInputs`): left out of
   * every read and every row the store hands back, so a read through the contract never loads them. Absent: none.
   */
  unread?: Col[];
  /**
   * CREDENTIALS KEPT ON THE ROW (build-1031, the desk 10-30): a token, a key or a password, each column named. Never a fact, so never in
   * query_records, a kind view, a change line or a form; the code that uses one reads it from the row (check-secret-and-kept-1031 holds it).
   * Absent: none.
   */
  secret?: Col[];
  /**
   * FACTS ITS OWN CODE DOORS KEEP, EACH WITH WHY (build-1031, the desk 10-30): declared facts the model reads (the complete read
   * carries them) and never sets. Each is left out of the create and update forms, never searched and never on a card; a door's
   * write of one (store write and add) goes to the row's columns exactly as before it was declared. check-secret-and-kept-1031 holds
   * that no model-facing form takes one. Absent: none.
   */
  keptByDoors?: Partial<Record<keyof F & string, string>>;
  /**
   * THE RECORD'S OWN BODY (the desk's ruling 10-30, BUILD-1031 Rule 1B): a column the record's own readers read whole (rule 1: never cut),
   * such as a file's extracted text or a document's rendered page. Never a fact, a filter or a change line; it is read and handed back as
   * it is. Declared so the registry knows it (tableCheck columnsDeclared). Absent: none.
   */
  body?: Col[];
  /**
   * A FACT READ THROUGH ITS SOURCE BY ID (RC1, the owner 10-23: no copies; every fact lives in one record, everything else references
   * it): the SQL of the value as its source holds it now (a booking's email as its contact has it, a task's deal title as the deal
   * has it), read in place of the column in every read, search and row the store hands back. The column stays as written then (what
   * it was when made), never read as the value. One column fact each (never a money fact). Absent: every fact is its own column.
   */
  follows?: { [K in keyof F & string]?: SQL };
  /**
   * A VALUE READ FROM ANOTHER RECORD BY ID THAT THIS RECORD KEEPS NO COLUMN OF (RC1): a deal party's number as the listing of its deal prints
   * it. Read only: in every read and row the store hands back and in query_records (its fields and filters), never in a form. Absent: none.
   */
  reads?: Record<string, { label: string; describe: string; sql: SQL }>;
  /** The name a change to it is logged under (recordChanges.kind), for undo. */
  changeKind: string;
  /**
   * THE RECORD'S VERSION (tenancies, G3.2): a column every write raises, so a write made on what was read before another write
   * is refused (store.ts StoreCtx.expectVersion). Not a fact: never on a form, never on the record of changes.
   */
  version?: Col;
  /**
   * THE RECORD THIS ONE BELONGS TO (a tenancy's charge, a building's tenancy): the reference fact and its contract. A create
   * is refused when that record is not this business's.
   */
  parent?: { fact: string; to: () => EntityContract;
    /**
     * HOW IT IS READ WITH THE RECORD IT BELONGS TO (FIX4 B, the owner 11-01: "a read of a saved shortlist returns its spaces and their
     * buildings, from the shortlist record; fix the read for every saved list"): "whole", a part of what that record is (a ranking's rows,
     * a survey's places, a letter's lines), carried by every read of that record (records/childRecords.ts); or apart, with why, a record of
     * its own or that record's history (a building's tenancies, a listing's readings), read by its own kind. Required: every child says.
     */
    read: "whole" | { apart: string } };
  /**
   * WHERE EACH FEATURE COMES FROM (0213, the owner's FIX2: "the door is confirmed only by a note"): for a feature fact, the facts that keep
   * its typed source (report, broker_confirmed, client_said, owner_said, toured) and who relayed it. Code writes them from the reading that
   * gave the value; a read and match say them, and a source that confirms it (broker_confirmed, toured) is the typed label "confirmed".
   */
  sourcesOf?: { facts: Partial<Record<keyof F & string, { source: keyof F & string; via: keyof F & string }>>; /** The sources that confirm a value. */ confirms: readonly string[] };
  /**
   * HIS FIELDS IT TAKES FROM THE RECORD IT IS PART OF (N1, the owner's yes 10-21: a listing is a space of its building, and a
   * building's power or parking is the building's, kept once, on it): a field he added that this record has no value of is
   * searched and read as that record's (by the reference fact), and said as its. This record's own value always comes first.
   */
  fieldsFrom?: { fact: string; entity: string; label: string };
  /**
   * WHERE ITS OTHER FACTS ARE KEPT (#93, 10-22): the name of its jsonb fact of {key: {value, unit, basis, raw, page}} (the upload
   * pipeline's extras, 0096). A fact said in chat that no column holds is kept there, under the key on file (otherFacts.ts),
   * never as a separate added field, so one search reads one place.
   */
  otherFacts?: string;
  /**
   * KEYS OF ITS OTHER FACTS THAT ARE ONE OF ITS OWN FACTS (#93, 10-22): the upload's extras key (power) by the fact that is its one
   * typed place (powerAmps). A fact said in chat under that key is written to that fact, never into extras. Declared, never matched.
   */
  otherFactsAs?: Record<string, string>;
  /**
   * FACTS A CHANGE CARD LEAVES OUT (L29, 10-22: a close showed stage, status and outcome changing at once): written and kept on the
   * record of changes as ever, never said as a change of their own on the card (a deal's outcome follows its one stage).
   */
  cardLeavesOut?: string[];
  /** The field the change log and the cards name a record by. */
  labelField: string;
  /**
   * WHAT ONE RECORD IS CALLED, FROM ITS OWN TYPED FACT (R1 round 2 item 9, the owner 11-04: "contact" where it is a company or a person):
   * the enum fact whose stored value is the word ("company", "person"); none stored, the kind's own label.
   */
  wordBy?: string;
  /**
   * THE FIELDS THAT NAME A RECORD OF THIS KIND (item 2.8, one resolver): the facts he names it by (a name, an email, a phone, an address,
   * a title), each compared whole and exactly by server/resolver.ts resolveRef and by nothing else. query_records takes no `contains` on
   * them (queryRecords.ts conditionFits). scripts/check-one-resolver-1103.ts fails on a contract that declares none.
   */
  identity?: string[];
  /** How that field's value reads as the record's name, when it is no name by itself (a round's version is "Round 2"). Pure. */
  labelSaid?: (value: string) => string;
  /**
   * THE LABEL WITH THE RECORD'S OWN FACTS (the owner 10-24: a document's card read "space: <street>", the suite missing): the
   * label as said, and the record's stored facts, made into the name every card and link shows it by. Absent: the label as said.
   */
  labelWith?: (said: string, facts: Record<string, unknown>) => string;
  facts: F;
  create: {
    required: Array<keyof F & string>;
    /**
     * Facts a record cannot be made without, that a form may still leave out (the deal's open op opens a deal with no building
     * yet): the form takes them as optional, the store's create refuses a record without them, named.
     */
    mustHave?: Array<keyof F & string>;
    /** Facts a create never takes, each with why (a create door's gap must be a decision, not an accident). */
    forbidden?: Partial<Record<keyof F & string, string>>;
    /** Columns a create derives from the facts (a building's address key, a deal's side). */
    derive?: (facts: Record<string, unknown>) => Record<string, unknown>;
  };
  /**
   * THE LINKS A RECORD OF THIS KIND ALWAYS HAS (build-1031 Rule 1C, the owner's brief: links are set by code and enforced): each group,
   * one of its links at least, set on create and never all taken off by an update; the store refuses the write, the links named.
   */
  links?: { required: Array<Array<keyof F & string>>;
    /** A kind of record of it that has no such link by what it is (a blank form he keeps as a template), with why. */
    exempt?: { fact: keyof F & string; values: readonly string[]; why: string } };
  update: {
    forbidden?: Partial<Record<keyof F & string, string>>;
    /** Columns an update derives from the facts the record would hold (the address key follows the address). */
    derive?: (facts: Record<string, unknown>, changed: string[]) => Record<string, unknown>;
  };
  /**
   * ONE RECORD PER IDENTITY (a building per address and town): the column a create derives that names the record, unique
   * per business. upsert finds the record by it and writes what is given over what is on file, except the facts in
   * `never` (the identity's own facts, his notes) and a stored value `keeps` says stays.
   */
  upsert?: {
    by: string;
    never?: Array<keyof F & string>;
    keeps?: Partial<Record<keyof F & string, (stored: unknown) => boolean>>;
  };
  /**
   * ONE ROW PER PLACE, WRITTEN OVER (the store's update-or-insert, R3 11-05): the columns of the table's unique key, by their keys
   * (`on`, the conflict target exactly as the index has it). put makes the row when no row holds that key, else writes the facts
   * given over the row that does, nulls included (a place the code keeps, as a list's place i or a derived feed's key: what was
   * given is what it now holds), except the facts in `never` and a stored value `keeps` says stays. A row marked taken off is
   * put back. Logged as a create or an update, so an undo puts back what it held.
   */
  put?: {
    on: string[];
    never?: Array<keyof F & string>;
    keeps?: Partial<Record<keyof F & string, (stored: unknown) => boolean>>;
  };
  /**
   * WHAT SEARCH LEAVES OUT, EACH WITH WHY (search from types, 10-17). Every fact, and every typed part of an object fact, is
   * searched from its type (searchTargetsOf below); a contract names here only what may never be searched, by the fact's
   * name or a part's path ("specs.power.volts"), with its reason. There is no list of what is searched.
   */
  search?: { exclude?: Record<string, string> };
  /**
   * TWO FACTS THAT ARE THE ENDS OF ONE RANGE (the owner's test, 10-18: "4,000 to 10,000 SF" was fetched by town and sized by
   * the model, because a largest-space filter dropped every listing with no largest stated). Each by its name: its smallest
   * and largest facts (figures of one unit, said in that unit: "/SF/mo" for a rent per SF per month), what he calls it,
   * and the fact that holds its basis, when it has one. From each come one search filter, `<name>Overlaps` {from, to}: the
   * records whose range meets the one asked, a blank end open (store.ts searchWhere); and its cell on the record's card.
   */
  ranges?: Record<string, { min: keyof F & string; max: keyof F & string; label: string; basis?: keyof F & string }>;
  /**
   * WHAT THE SCREEN NEVER SHOWS OF IT, EACH WITH WHY (display.ts, rule 9): a fact that is the record's own machinery (a key
   * made from its address). Everything else is shown from its type.
   *
   * `card`: THE FEW FACTS ITS CARD SHOWS IN A LIST (the owner's test, 10-18, rule 9: a listing's row carried every fact, its
   * files and days, and a long "not stated" line). Each a fact's name or a range's (`ranges`), in the order shown, figures
   * first; the record whole is one tap away. Absent: the card shows the record whole.
   */
  display?: {
    hide?: Partial<Record<keyof F & string, string>>; card?: string[];
    /**
     * WHAT THE WHOLE READ LEAVES OUT, EACH WITH WHY (build-1031, the desk 10-30: a read names only the report its rows' values came from):
     * a fact a query with no select does not carry (a listing's every file that ever listed it; the file its values are from is on it).
     * A select reads it. Absent: the whole read carries every fact.
     */
    wholeReadLeavesOut?: Partial<Record<keyof F & string, string>>;
    /** What reading these records tells the conversation (a shortlist read: which report its spaces are read from, Rule 6). Never throws. */
    onRead?: (businessId: number, ids: number[]) => Promise<void>;
    /**
     * A READ PINNED TO ONE FILE IS THAT FILE'S READING (build-1031, the desk 10-30: a read names only the report its rows came from): when
     * a query names one file of this kind's readings (a condition "<kind>:<link>.<file>" equal to one #id), each row carries that file's
     * reading of it, every fact the reading holds by the same name, and `names` (the record's facts that name a file) as that reading's.
     */
    readingsByFile?: { kind: string; link: string; file: string; names: Record<string, string>; day?: string;
      /** The reports code pins a read's rows to when the query names none (a read of a shortlist's spaces: its report, Rule 6), by row id. */
      pinnedBy?: (businessId: number, ids: number[]) => Promise<Map<number, number[]> | null> };
    /**
     * A TEXT FACT THAT HOLDS ONE OF OUR CODES, SAID IN HIS WORDS (the owner 10-24: "kind of document: loi" on a card): the value as the
     * screen says it, from the code's own words (a document's kind: documentKindWords.ts). Pure.
     */
    said?: Partial<Record<keyof F & string, (value: string) => string>>;
    /**
     * A FACT SAID WITH ANOTHER OF THE SAME RECORD (B1, build-1030): its value as the screen says it, given the record's typed facts; null:
     * said as usual. By typed values only (a document's status with its count of blanks still empty). Pure.
     */
    saidWith?: Partial<Record<keyof F & string, (value: unknown, facts: Record<string, unknown>) => string | null>>;
    /**
     * WHO PUTS THE CELLS OF ITS FILE THAT WERE NOT UNDERSTOOD ON A RECORD (the owner, 10-19): its reader sets the projection's
     * `asWritten` (a list of { fact or field and label, asWritten }) from the typed rows that keep them. A fact with no value and
     * such a cell is said "in the file, not understood: <as written>", never "not stated" (display.ts).
     */
    asWritten?: string;
  };
  rules?: Rule[];
  /**
   * A RECORD THAT MAY BE TAKEN OFF, MARKED, NEVER WIPED (G3.1, 10-17; rule 5): the column the store's `remove` stamps with the
   * moment (`restore` clears it), and why such a record may be taken off. A marked record is out of every read of the store
   * (its `where`), and its readers outside skip it the same way. Absent: the store has no removal.
   */
  removable?: {
    column: Col; why: string;
    /** Why a record's ADD is not undone by taking it off (G3.14b): set, "undo" of its create says so and moves nothing, as on a
     *  contract with no removal. Absent, the undo of an add takes it off. */
    addStays?: string;
  };
  /**
   * TERMS THAT ARE THIS ENTITY'S FACTS (design 2.4): a negotiation's term key that duplicates a fact here, and the typed
   * fields it is kept in instead. A term with one of these keys is refused on this record, the fields named.
   */
  termKeys?: Record<string, string[]>;
};

/**
 * ONE THING A SEARCH CAN FILTER BY, MADE FROM A FACT'S TYPE (search from types, 10-17; trace 3832: the owner asked for at
 * least a height he named, the record kept it typed in its specs, and no filter took it, so the model read three
 * deals after the list). The rules, one per type, the same for a fact and for each typed part of an object fact:
 *  - a figure (integer, number) or a day: `<name>Min` / `<name>Max`, inclusive;
 *  - a money fact: `<name>ValueMin` / `<name>ValueMax` with `<name>Unit` (and `<name>Basis`), never across units;
 *  - a choice (enum): `<name>`, any of a list; a yes or no (boolean): `<name>`, that value; a reference: `<name>`, any of a
 *    list of #ids;
 *  - a part that is a count of a kind ({count, kind}, one or a list of them): `<name>Min` / `<name>Max`, each {kind, count}
 *    (the sum of that kind's counts; with no kind, of every kind);
 *  - a list of figures: `<name>Min` / `<name>Max`, met when one of them is in the range; a list of choices: `<name>`, met
 *    when one of them is in the list;
 *  - a text fact declared to name something (fact.text `match: "whole"`: a town, a ZIP): `<name>`, any of a list of values,
 *    each compared whole, case and spacing aside ("anyText"); and `<name>Contains`, any of a list of values each found
 *    inside it, case and spacing aside ("containsText": an address or a name he says in part, "1234 Main", "Lee"). The
 *    model chooses the filter and its values; SQL compares them;
 *  - other words (text, words, a string part) are no values and are not searched; nor is a list of other objects.
 * The NAME: a fact's is its own name; a part's is its path in the object, camel-cased, without the fact's name
 * (specs.clearHeightFt is clearHeightFt, specs.power.amps is powerAmps), unless the part says its own (part() `as`). Two
 * filters of one name are refused when the contract is made.
 */
export type SearchTarget = {
  fact: string;
  /** The part's path inside an object fact; [] for the fact itself. */
  path: string[];
  how: "range" | "money" | "in" | "eq" | "counts" | "anyRange" | "anyIn" | "anyText" | "containsText" | "overlaps";
  /** For "overlaps": the range's two facts (EntitySpec.ranges). */
  ends?: { min: string; max: string };
  /** The filter's own name, before Min/Max. */
  base: string;
  /** Its filter names, in the search form. */
  names: string[];
  label: string;
  unit?: string;
  short?: string;
  /** A day (a range said as days). */
  day?: boolean;
};

export type Projection = {
  id: number;
  /** Every fact as its type: a figure a number, a day YYYY-MM-DD, a choice from its list, a money {value, unit, basis, words}. Null: none kept. */
  facts: Record<string, unknown>;
  /** Stored values that are not of their fact's type (kept before the fact was typed; rule 5 keeps them): by fact. */
  untyped: Record<string, unknown>;
  /** The record's label (labelField). */
  label: string;
  /**
   * The record's own bookkeeping, read with it, by column key: every column that is no fact of the contract (when it was
   * made, an import's reference, its version). Never a fact, never on a form.
   */
  bookkeeping: Record<string, unknown>;
  /**
   * THE FIELDS HE ADDED ON IT (G3.12, customFields.ts), by name: label, type, unit and typed value. Set by the store's reads
   * and writes (a projection made from a row alone has none read yet).
   */
  custom?: Record<string, CustomRead>;
  /**
   * THE CELLS OF ITS FILE THAT WERE NOT UNDERSTOOD (display.asWritten), by the fact or his field each would have fed, each as
   * written. Set only by the contract's own reader (a listing's: the listing door, from its LISTING_CELL rows).
   */
  asWritten?: Array<{ fact?: string | null; field?: string | null; label?: string | null; asWritten: string }>;
};

export type EntityContract<F extends Facts = Facts> = EntitySpec<F> & {
  /** The table's columns the store reads and hands back, by key: every column but the contract's `unread` ones. */
  readColumns: Record<string, Col>;
  /** Each fact read through its source (EntitySpec.follows), and each value read from another record (EntitySpec.reads): its SQL. */
  followed: Record<string, SQL>;
  /** The scope as a condition (scope.column IN scope.values); undefined: every row of the table. */
  where: () => SQL | undefined;
  /** Whether a row of the table (or the values it would have) is this entity's. Pure. */
  covers: (row: Record<string, unknown>) => boolean;
  fields: Record<string, FieldDef>;
  /** A field's name by its column's key on the table (askingWords is the field "asking"). */
  fieldByKey: Record<string, string>;
  /**
   * Every field, each optional, strict: the form a DOMAIN operation's write is checked against (the deal's set_stage,
   * set_kind and archive ops): those doors may write the facts the update form forbids, because they are the door
   * each forbidden fact names.
   */
  domainSchema: z.ZodObject<z.ZodRawShape>;
  /** One field's value schema, typed. */
  schemaOf: <K extends keyof FieldSchemas<F> & string>(name: K) => FieldSchemas<F>[K];
  /** The create form's fields, each its own zod object, made once: tools pick from these. */
  createShape: OptionalShape<F>;
  updateShape: OptionalShape<F>;
  searchShape: Record<string, z.ZodTypeAny>;
  /** The search form's filter names of each fact it searches, by fact (searchShape's keys, grouped). */
  searchKeys: Record<string, string[]>;
  /** Everything the search form filters by, each from its type (searchShape's keys, by fact and part). */
  searchTargets: SearchTarget[];
  createSchema: z.ZodObject<z.ZodRawShape>;
  updateSchema: z.ZodObject<z.ZodRawShape>;
  searchSchema: z.ZodObject<z.ZodRawShape>;
  /** Field names, by fact. */
  fieldsOf: (fact: string) => string[];
  /** A field in his words ("available from", "asking unit"), never its name. */
  fieldLabel: (field: string) => string;
  toColumns: (input: Record<string, unknown>) => Record<string, unknown>;
  project: (row: Record<string, unknown>) => Projection;
  /**
   * The facts as stored fields (flattened), for the change log and undo. `withLabel`: the record's label field beside them
   * (for the `after` that names the record); a patch or a before carries only the fields that changed (retire-legacy, 10-17:
   * #238/#239 carried the unchanged title as if it had moved).
   */
  storedFields: (row: Record<string, unknown>, fields?: string[], withLabel?: boolean) => Record<string, unknown>;
  check: (facts: Record<string, unknown>, op: "create" | "update", changed: string[]) => string | null;
  /** Each fact's binding: its field, its column and what the column must be. */
  bindings: () => Array<{ field: string; fact: string; kind: FactKind | "moneyValue" | "moneyUnit" | "moneyWords"; column: Col; types: readonly string[]; maxLength?: number }>;
};

/** A table column's own key on the table, by identity. */
export function keyOn(table: PgTable, column: Col): string {
  const cols = getTableColumns(table) as Record<string, Col>;
  const found = Object.entries(cols).find(([, c]) => c === column);
  if (!found) throw new Error(`entity contract: column ${(column as { name?: string }).name} is not on its table`);
  return found[0];
}

/** The model-visible fields of one fact. */
function fieldsOfFact(table: PgTable, key: string, f: Fact): FieldDef[] {
  if (f.kind === "money") {
    const out: FieldDef[] = [
      { name: `${key}Value`, fact: key, part: "value", kind: "money", schema: f.schemas.value, column: f.columns.value, key: keyOn(table, f.columns.value) },
      { name: `${key}Unit`, fact: key, part: "unit", kind: "money", schema: f.schemas.unit, column: f.columns.unit, key: keyOn(table, f.columns.unit) },
    ];
    if (f.columns.basis && f.schemas.basis) out.push({ name: `${key}Basis`, fact: key, part: "basis", kind: "money", schema: f.schemas.basis, column: f.columns.basis, key: keyOn(table, f.columns.basis) });
    if (f.columns.words && f.schemas.words) out.push({ name: key, fact: key, part: "words", kind: "money", schema: f.schemas.words, column: f.columns.words, key: keyOn(table, f.columns.words) });
    return out;
  }
  // A choice with values no longer made (EnumFact.notMade): read whole, made only from the rest.
  const notMade = f.kind === "enum" && !f.open && f.notMade?.length ? new Set<string>(f.notMade) : null;
  const made = notMade ? (f as { vocabulary: readonly string[] }).vocabulary.filter((v) => !notMade.has(v)) : null;
  const formSchema = made && made.length ? z.enum(made as [string, ...string[]]).describe(f.describe) : undefined;
  return [{ name: key, fact: key, kind: f.kind, schema: f.schema, ...(formSchema ? { formSchema } : {}), column: f.column, key: keyOn(table, f.column) }];
}

const isBlank = (v: unknown) => v === undefined;

/**
 * A FACT'S VALUE SCHEMA, OPTIONAL, MADE ONCE (G3.1, 10-17): a fact two contracts share (dealShared.ts: a listing's and every
 * other deal's suite and space size) is the same optional field object in both, so a form that takes it reads one field
 * and one validator whichever contract it is checked by.
 */
const OPTIONAL = new WeakMap<z.ZodTypeAny, z.ZodTypeAny>();
function optionalOf(s: z.ZodTypeAny): z.ZodTypeAny {
  let o = OPTIONAL.get(s);
  if (!o) { o = s.optional(); OPTIONAL.set(s, o); }
  return o;
}

/** A stored value read as its field's type; undefined when it is not of that type. Pure. */
function readField(d: FieldDef, f: Fact, raw: unknown): unknown {
  if (raw === null || raw === undefined) return null;
  let v: unknown = raw;
  if (f.kind === "enum" && f.storedAs) {
    const back = Object.entries(f.storedAs).find(([, s]) => s === raw);
    if (back) v = back[0];
  }
  if ((d.kind === "number" || d.kind === "integer" || d.part === "value") && typeof v === "string" && v.trim() !== "") v = Number(v);
  if (v instanceof Date && d.kind === "date") v = v.toISOString().slice(0, 10);
  if (v instanceof Date && d.kind === "datetime") v = v.toISOString();
  const ok = d.schema.safeParse(v);
  return ok.success ? ok.data : undefined;
}

/** The schema inside optional/nullable/default wrappers, with what the part is called (on a wrapper or within). */
function unwrapPart(s: z.ZodTypeAny): { inner: z.ZodTypeAny; say?: PartSay } {
  let cur = s;
  let say = partSay(cur);
  while (cur instanceof z.ZodOptional || cur instanceof z.ZodNullable || cur instanceof z.ZodDefault) {
    cur = (cur as unknown as { unwrap: () => z.ZodTypeAny }).unwrap();
    say = say ?? partSay(cur);
  }
  return { inner: cur, say };
}

/** A count of one kind: an object of exactly a figure `count` and a choice `kind`. */
function countOfKindShape(s: z.ZodTypeAny): z.ZodEnum | null {
  if (!(s instanceof z.ZodObject)) return null;
  const shape = s.shape as Record<string, z.ZodTypeAny>;
  if (Object.keys(shape).length !== 2 || !shape.count || !shape.kind) return null;
  const count = unwrapPart(shape.count).inner, kind = unwrapPart(shape.kind).inner;
  return count instanceof z.ZodNumber && kind instanceof z.ZodEnum ? kind : null;
}

const UNIT_SAID: Partial<Record<string, string>> = { sq_ft: "SF", ft: "feet", amps: "amps", volts: "volts", usd: "dollars", usd_per_year: "dollars a year", usd_per_month: "dollars a month", usd_per_sf_per_month: "dollars per SF per month", percent: "percent", minutes: "minutes", seconds: "seconds", days: "days", months: "months", years: "years", miles: "miles", stars: "stars" };
const inUnit = (unit?: string) => (unit && UNIT_SAID[unit] ? `, ${UNIT_SAID[unit]}` : "");

/** The search filter of facts with no value on file (every contract's search has it; store.ts searchWhere runs it). */
export const NOT_STATED_FILTER = "notStated";

/**
 * THE SEARCH FORM, FROM THE FACTS' TYPES (SearchTarget's rules): every fact and every typed part of an object fact, less
 * the contract's exclusions. One line for the model per filter, made from the label and the unit. Throws on a part that
 * would be searched with no name to say it by, on two filters of one name, and on an exclusion that names nothing. Pure.
 */
/**
 * A contract's facts kept by its own doors (keptByDoors) merged into what it already declares: out of the create and update forms,
 * the search and the card, each with its why (an entry the contract names itself keeps its own words). A secret column bound as a
 * fact is refused here. Pure.
 */
/** The fact that keeps a date's precision: the one fact bound to its precision column (0218). Pure. */
function precisionFactOf(facts: Facts, day: string): string {
  const col = (facts[day] as { precision?: unknown }).precision;
  const found = Object.entries(facts).filter(([k, f]) => k !== day && (f as { column?: unknown }).column === col);
  if (found.length !== 1) throw new Error(`a date's precision column is bound to ${found.length} facts (${day}), not one`);
  return found[0][0];
}

/**
 * EVERY DATE KEEPS HOW EXACT IT WAS SAID (FIX3, 0218; one place for every record): a date whose precision column no fact of the record
 * keeps gets its own, `<date>Precision`, a typed choice of DATE_PRECISIONS; the date is said with it, as said (display.ts dateAsSaid).
 * A record that declares its precision fact itself (a search's move-in, a listing's availability) keeps it as declared. Pure.
 */
function withPrecisions<F extends Facts>(spec: EntitySpec<F>): EntitySpec<F> {
  const added: Record<string, Fact> = {};
  for (const [k, f] of Object.entries(spec.facts)) {
    if (f.kind !== "date") continue;
    const col = (f as DateFact).precision;
    if (Object.values(spec.facts).some((g) => (g as { column?: unknown }).column === col)) continue;
    const name = `${k}Precision`;
    if (spec.facts[name]) throw new Error(`entity ${spec.name}: ${name} is a fact on another column than ${k}'s precision`);
    // ONE HOME (Rule 5): the precision is kept where its date is: a date that is a copy of another record's has its precision a copy of
    // that one's; a date that is its own beside a namesake says so for its precision too.
    const home = f as { copyOf?: string; ownOf?: string };
    added[name] = { ...fact.enum({ label: `${f.label}, exact to`, column: col, vocabulary: DATE_PRECISIONS, describe: `How exact ${f.label} was said: day, month, season, quarter, half, third or year. Set from the period passed in ${k}; none is a day.` }),
      ...(home.copyOf ? { copyOf: `${home.copyOf}Precision` } : {}), ...(home.ownOf ? { ownOf: home.ownOf } : {}) } as Fact;
  }
  if (!Object.keys(added).length) return spec;
  return { ...spec, facts: { ...spec.facts, ...added } as F };
}

function withKeptByDoors<F extends Facts>(spec: EntitySpec<F>): EntitySpec<F> {
  const secret = new Set<unknown>(spec.secret ?? []);
  for (const [k, f] of Object.entries(spec.facts)) {
    if (secret.has((f as { column?: unknown }).column)) throw new Error(`entity ${spec.name}: ${k} is bound to a secret column`);
  }
  const kept = (spec.keptByDoors ?? {}) as Record<string, string>;
  const names = Object.keys(kept);
  if (!names.length) return spec;
  for (const k of names) if (!spec.facts[k]) throw new Error(`entity ${spec.name}: keptByDoors names ${k}, which is no fact`);
  return {
    ...spec,
    create: { ...spec.create, forbidden: { ...kept, ...(spec.create.forbidden ?? {}) } as never },
    update: { ...spec.update, forbidden: { ...kept, ...(spec.update.forbidden ?? {}) } as never },
    search: { ...spec.search, exclude: { ...kept, ...(spec.search?.exclude ?? {}) } },
    display: { ...spec.display, hide: { ...kept, ...(spec.display?.hide ?? {}) } as never },
  };
}

function searchFormOf<F extends Facts>(spec: EntitySpec<F>): { shape: Record<string, z.ZodTypeAny>; targets: SearchTarget[] } {
  const shape: Record<string, z.ZodTypeAny> = {};
  const targets: SearchTarget[] = [];
  const exclude = spec.search?.exclude ?? {};
  const named = new Set<string>();
  const add = (t: Omit<SearchTarget, "names">, filters: Record<string, z.ZodTypeAny>) => {
    for (const n of Object.keys(filters)) if (shape[n]) throw new Error(`entity ${spec.name}: two search filters are named ${n} (give a part its own name with part() as)`);
    Object.assign(shape, filters);
    targets.push({ ...t, names: Object.keys(filters) });
  };
  const range = (base: string, schema: z.ZodTypeAny, label: string, unit?: string, day?: boolean) => ({
    [`${base}Min`]: schema.optional().describe(day ? `${label}: on or after this day, YYYY-MM-DD; inclusive.` : `At least this ${unit === "count" ? "many " : ""}${label}${inUnit(unit)}; inclusive.`),
    [`${base}Max`]: schema.optional().describe(day ? `${label}: on or before this day, YYYY-MM-DD; inclusive.` : `At most this ${unit === "count" ? "many " : ""}${label}${inUnit(unit)}; inclusive.`),
  });
  /** Any of a list of choices: the choices bare, the line said once on the filter. */
  // An open list's words (item 10) are any words: searched as its own and his business's.
  const anyOf = (e: z.ZodEnum | z.ZodString, label: string) => z.array(e instanceof z.ZodString ? z.string().trim().min(1).max(64) : z.enum((e as z.ZodEnum).options as [string, ...string[]])).min(1).optional().describe(`${label}: any of these.`);
  /** A list of figures: met when one of them is in the range. */
  const anyRange = (base: string, label: string, unit?: string) => ({
    [`${base}Min`]: z.number().optional().describe(`A ${label} of at least this${inUnit(unit)}; inclusive.`),
    [`${base}Max`]: z.number().optional().describe(`A ${label} of at most this${inUnit(unit)}; inclusive.`),
  });
  const counts = (base: string, kinds: z.ZodEnum, label: string) => {
    // The filter's own lines only: the kind (none: every kind) and the count, said once on the filter.
    const one = z.object({ kind: z.enum(kinds.options as [string, ...string[]]).optional(), count: z.number().min(0) }).strict();
    return {
      [`${base}Min`]: one.optional().describe(`At least this many ${label} of the kind (no kind: of every kind); inclusive.`),
      [`${base}Max`]: one.optional().describe(`At most this many ${label} of the kind (no kind: of every kind); inclusive.`),
    };
  };
  /** One typed part of an object fact, by its path, searched by its type. */
  const walk = (key: string, schema: z.ZodTypeAny, path: string[]) => {
    const where = [key, ...path].join(".");
    if (exclude[where]) { named.add(where); return; }
    const { inner, say } = unwrapPart(schema);
    const base = say?.as ?? (path.length ? path.map((p, i) => (i ? p[0].toUpperCase() + p.slice(1) : p)).join("") : key);
    const t = { fact: key, path, base, label: say?.label ?? "", unit: say?.unit, short: say?.short };
    const sayNeeded = () => { if (!say) throw new Error(`entity ${spec.name}: ${where} is searched by its type and has no name to say it by (declare it with part())`); };
    const kinds = countOfKindShape(inner);
    if (kinds) { sayNeeded(); add({ ...t, how: "counts" }, counts(base, kinds, t.label)); return; }
    if (inner instanceof z.ZodObject) {
      for (const [k, s] of Object.entries(inner.shape as Record<string, z.ZodTypeAny>)) walk(key, s, [...path, k]);
      return;
    }
    if (inner instanceof z.ZodArray) {
      const el = unwrapPart(inner.element as z.ZodTypeAny).inner;
      const elKinds = countOfKindShape(el);
      if (elKinds) { sayNeeded(); add({ ...t, how: "counts" }, counts(base, elKinds, t.label)); return; }
      if (el instanceof z.ZodNumber) { sayNeeded(); add({ ...t, how: "anyRange" }, anyRange(base, t.label, t.unit)); return; }
      if (el instanceof z.ZodEnum) { sayNeeded(); add({ ...t, how: "anyIn" }, { [base]: anyOf(el, t.label) }); }
      return;
    }
    if (inner instanceof z.ZodNumber) { sayNeeded(); add({ ...t, how: "range" }, range(base, z.number(), t.label, t.unit)); return; }
    if (inner instanceof z.ZodEnum) { sayNeeded(); add({ ...t, how: "in" }, { [base]: anyOf(inner, t.label) }); return; }
    if (inner instanceof z.ZodBoolean) { sayNeeded(); add({ ...t, how: "eq" }, { [base]: z.boolean().optional().describe(`${t.label}: yes or no.`) }); }
    // A string part is words: not searched.
  };
  for (const [key, f] of Object.entries(spec.facts) as Array<[string, Fact]>) {
    if (exclude[key]) { named.add(key); continue; }
    const t = { fact: key, path: [] as string[], base: key, label: f.label, short: f.short, unit: (f as { unit?: string }).unit };
    switch (f.kind) {
      case "money":
        // A money range is compared in one unit (and basis) only: the unit is taken with it, never read from words or converted.
        add({ ...t, how: "money" }, {
          [`${key}ValueMin`]: f.schemas.value.optional().describe(`At least this ${f.label}, in ${key}Unit; inclusive.`),
          [`${key}ValueMax`]: f.schemas.value.optional().describe(`At most this ${f.label}, in ${key}Unit; inclusive.`),
          [`${key}Unit`]: f.schemas.unit.optional().describe(`The ${f.label} range's unit; needed with it.`),
          ...(f.schemas.basis ? { [`${key}Basis`]: f.schemas.basis.optional().describe(`Only this ${f.label} basis.`) } : {}),
        });
        break;
      case "integer": case "number":
        add({ ...t, how: "range" }, range(key, f.schema, f.label, f.unit));
        break;
      case "date":
        // A day's range is said as days (an "available from" on or before a day).
        add({ ...t, how: "range", day: true }, range(key, f.schema, f.label, undefined, true));
        break;
      case "datetime":
        // A moment's range is said as moments, the form its own fact takes (G3.4: a contact's last visit), never as days.
        add({ ...t, how: "range" }, {
          [`${key}Min`]: f.schema.optional().describe(`${f.label}: at or after this moment, YYYY-MM-DDTHH:MM with its offset; inclusive.`),
          [`${key}Max`]: f.schema.optional().describe(`${f.label}: at or before this moment, YYYY-MM-DDTHH:MM with its offset; inclusive.`),
        });
        break;
      case "enum":
        add({ ...t, how: "in" }, { [key]: anyOf(f.schema, f.label) });
        break;
      case "boolean":
        add({ ...t, how: "eq" }, { [key]: f.schema.optional().describe(`${f.label}: yes or no.`) });
        break;
      case "ref":
        add({ ...t, how: "in" }, { [key]: z.array(z.number().positive().refine(Number.isInteger, { message: "a whole number" })).min(1).optional().describe(`The ${f.label}: any of these #ids.`) });
        break;
      case "object": case "list":
        walk(key, f.schema, []);
        break;
      case "text":
        // A text fact that names something (a town, a ZIP): any of the values given, each compared whole.
        if (f.match === "whole") {
          add({ ...t, how: "anyText" }, { [key]: z.array(z.string().trim().min(1).max(f.maxLength)).min(1).optional().describe(`${f.label}: any of these, each as written (case and spacing aside).`) });
          // The same fact found by a part of it he says (a street number and name of an address, a name's one word).
          add({ ...t, base: `${key}Contains`, how: "containsText" }, { [`${key}Contains`]: z.array(z.string().trim().min(1).max(f.maxLength)).min(1).optional().describe(`${f.label} containing any of these, each as said (case and spacing aside).`) });
        }
        break;
      // words, and text that is his words: no values; not searched.
    }
  }
  // A RANGE OF TWO FACTS (EntitySpec.ranges): the records whose range meets the one asked, a blank end open.
  for (const [name, r] of Object.entries(spec.ranges ?? {})) {
    const lo = spec.facts[r.min], hi = spec.facts[r.max];
    const figure = (f: Fact | undefined) => !!f && (f.kind === "integer" || f.kind === "number");
    if (!figure(lo) || !figure(hi)) throw new Error(`entity ${spec.name}: range ${name} needs two figure facts (${r.min}, ${r.max})`);
    const unit = (lo as { unit?: string }).unit;
    if (unit !== (hi as { unit?: string }).unit) throw new Error(`entity ${spec.name}: range ${name}'s two ends are in different units`);
    add({ fact: r.min, path: [], base: name, label: r.label, unit, how: "overlaps", ends: { min: r.min, max: r.max } }, {
      [`${name}Overlaps`]: z.object({
        from: z.number().optional().describe(`The lowest ${r.label} asked${inUnit(unit)}.`),
        to: z.number().optional().describe(`The highest ${r.label} asked${inUnit(unit)}.`),
      }).strict().refine((v) => v.from != null || v.to != null, { message: "give from, to, or both" }).optional()
        .describe(`The ${r.label} asked, as a range: the records whose ${r.label} meets it. A record with only one end stated is open at the other (no largest: from its smallest up); one with neither is not kept.`),
    });
  }
  for (const k of Object.keys(exclude)) if (!named.has(k)) throw new Error(`entity ${spec.name}: search excludes ${k}, which is no searchable fact or part`);
  // THE FIELDS HE ADDED (G3.12, customFilter.ts): one typed filter on every contract's search, inherited, never declared.
  if (shape[CUSTOM_FILTER_NAME] || spec.facts[CUSTOM_FILTER_NAME]) throw new Error(`entity ${spec.name}: ${CUSTOM_FILTER_NAME} is the search of the fields he added; no fact may take its name`);
  shape[CUSTOM_FILTER_NAME] = CUSTOM_FILTER;
  // VALUE NOT STATED (10-18: "which listings have no rent" was no one search): every fact, by name, as one
  // typed filter on every contract's search, made from its facts: the records that state none of the facts listed.
  if (spec.facts[NOT_STATED_FILTER]) throw new Error(`entity ${spec.name}: ${NOT_STATED_FILTER} is the search of facts with no value; no fact may take its name`);
  const stateable = Object.keys(spec.facts);
  if (stateable.length) shape[NOT_STATED_FILTER] = z.array(z.enum(stateable as [string, ...string[]])).min(1).optional()
    .describe("Facts with no value on file, by name: the records that state none of them.");
  return { shape, targets };
}

export function defineEntity<F extends Facts>(given: EntitySpec<F>): EntityContract<F> {
  const spec = withPrecisions(withKeptByDoors(given));
  const fields: Record<string, FieldDef> = {};
  const byFact = new Map<string, string[]>();
  for (const [key, f] of Object.entries(spec.facts)) {
    for (const d of fieldsOfFact(spec.table, key, f)) {
      if (fields[d.name]) throw new Error(`entity ${spec.name}: field ${d.name} is declared twice`);
      fields[d.name] = d;
      byFact.set(key, [...(byFact.get(key) ?? []), d.name]);
    }
  }
  const required = new Set<string>(spec.create.required);
  const createShape: Record<string, z.ZodTypeAny> = {};
  const updateShape: Record<string, z.ZodTypeAny> = {};
  for (const d of Object.values(fields)) {
    const form = d.formSchema ?? d.schema;
    if (!spec.create.forbidden?.[d.fact as keyof F & string]) createShape[d.name] = required.has(d.fact) && d.part !== "basis" && d.part !== "words" ? form : optionalOf(form);
    if (!spec.update.forbidden?.[d.fact as keyof F & string]) updateShape[d.name] = optionalOf(form);
  }
  const domainShape: Record<string, z.ZodTypeAny> = Object.fromEntries(Object.values(fields).map((d) => [d.name, optionalOf(d.schema)]));
  const fieldByKey: Record<string, string> = Object.fromEntries(Object.values(fields).map((d) => [d.key, d.name]));
  const scope = spec.scope;
  const scopeKey = scope ? keyOn(spec.table, scope.column) : null;
  const { shape: searchShape, targets: searchTargets } = searchFormOf(spec);
  for (const n of spec.display?.card ?? []) if (!spec.facts[n] && !spec.ranges?.[n]) throw new Error(`entity ${spec.name}: its card names ${n}, which is no fact or range`);
  const searchKeys: Record<string, string[]> = {};
  for (const t of searchTargets) searchKeys[t.fact] = [...(searchKeys[t.fact] ?? []), ...t.names];
  const unread = new Set<unknown>(spec.unread ?? []);
  const readColumns = Object.fromEntries(Object.entries(getTableColumns(spec.table)).filter(([, col]) => !unread.has(col))) as Record<string, Col>;
  const followed: Record<string, SQL> = {};
  for (const [fact, expr] of Object.entries(spec.follows ?? {}) as Array<[string, SQL]>) {
    const f = spec.facts[fact] as unknown as { kind: string; column?: Col } | undefined;
    if (!f || f.kind === "money" || !f.column) throw new Error(`entity ${spec.name}: follows ${fact}, which is no one-column fact`);
    followed[fact] = expr;
    readColumns[keyOn(spec.table, f.column)] = sql`${expr}`.mapWith(f.column as never) as unknown as Col;
  }
  for (const [key, r] of Object.entries(spec.reads ?? {})) {
    if (spec.facts[key] || readColumns[key]) throw new Error(`entity ${spec.name}: reads ${key}, which is a fact or a column already`);
    followed[key] = r.sql;
    readColumns[key] = sql`${r.sql}` as unknown as Col;
  }
  // A DAY THAT MAY BE SAID AS A PERIOD (the owner 10-28, 0182; datePrecision.ts periodFacts): one place for every record that keeps one
  // (a fact.date with period). A period passed in its field is written as its first day with its precision, its confirm flag and the day
  // it was said beside it; a period that had ended before today is refused by the record's check. A record with none is as before.
  const periodDays = Object.keys(spec.facts).filter((k) => spec.facts[k].kind === "date").map((k) => ({ day: k, precision: precisionFactOf(spec.facts, k), ahead: (spec.facts[k] as { ahead?: true }).ahead === true }));
  const hasFact = (k: string) => k in spec.facts;
  // Today in his zone, as the store set it for this write (datePrecision.ts writeDay), read only when a day is checked or stamped.
  const today = () => writeDay();
  const periodsOf = (f: Record<string, unknown>, changed: string[]) => {
    const data = Object.fromEntries(changed.filter((k) => k in f).map((k) => [k, f[k]]));
    const r = periodFacts(periodDays, hasFact, data, { ...f }, today);
    return "refused" in r ? r : { extra: { ...Object.fromEntries(periodDays.filter((p) => p.day in data).map((p) => [p.day, data[p.day]])), ...Object.fromEntries(periodDays.filter((p) => p.precision in data && hasFact(p.precision)).map((p) => [p.precision, data[p.precision]])), ...r.extra } };
  };
  const contract: EntityContract<F> = {
    ...spec,
    ...(periodDays.length ? {
      create: { ...spec.create, derive: (f: Record<string, unknown>) => { const p = periodsOf(f, Object.keys(f)); return { ...("extra" in p ? p.extra : {}), ...(spec.create.derive?.(f) ?? {}) }; } },
      update: { ...spec.update, derive: (f: Record<string, unknown>, changed: string[]) => { const p = periodsOf(f, changed); return { ...("extra" in p ? p.extra : {}), ...(spec.update?.derive?.(f, changed) ?? {}) }; } },
    } : {}),
    readColumns,
    followed,
    // Its own rows of the table, and only those not taken off (removable).
    where: () => and(scope ? inArray(scope.column, scope.values as unknown as string[]) : undefined, spec.removable ? isNull(spec.removable.column) : undefined),
    covers: (row) => !scope || (row[scopeKey!] != null && scope.values.indexOf(String(row[scopeKey!])) >= 0),
    fields,
    fieldByKey,
    domainSchema: z.object(domainShape).strict(),
    schemaOf: (name) => fields[name].schema as never,
    createShape: createShape as OptionalShape<F>, updateShape: updateShape as OptionalShape<F>, searchShape, searchKeys, searchTargets,
    createSchema: z.object(createShape).strict() as unknown as z.ZodObject<z.ZodRawShape>,
    updateSchema: z.object(updateShape).strict(),
    searchSchema: z.object(searchShape).strict(),
    fieldsOf: (key) => byFact.get(key) ?? [],
    fieldLabel: (name) => {
      const d = fields[name];
      if (!d) return name;
      const label = spec.facts[d.fact].label;
      return d.part === "unit" ? `${label} unit` : d.part === "basis" ? `${label} basis` : d.part === "words" ? `${label} as said` : label;
    },
    toColumns: (input) => {
      const set: Record<string, unknown> = {};
      for (const [name, v] of Object.entries(input)) {
        const d = fields[name];
        if (!d || isBlank(v)) continue;
        const f = spec.facts[d.fact];
        // A date and time is kept as the column's own Date (its ISO text is what the forms take).
        set[d.key] = v !== null && f.kind === "enum" && f.storedAs?.[String(v)] ? f.storedAs[String(v)] : v !== null && f.kind === "datetime" && typeof v === "string" ? new Date(v) : v;
      }
      return set;
    },
    storedFields: (row, only, withLabel = true) => {
      const out: Record<string, unknown> = {};
      for (const d of Object.values(fields)) if (!only || only.indexOf(d.name) >= 0) out[d.name] = row[d.key] ?? null;
      if (withLabel) {
        const labelKey = fields[spec.labelField]?.key ?? spec.labelField;
        out[spec.labelField] = row[labelKey] ?? null;
      }
      return out;
    },
    project: (row) => {
      const facts: Record<string, unknown> = {};
      const untyped: Record<string, unknown> = {};
      for (const [key, f] of Object.entries(spec.facts)) {
        const defs = (byFact.get(key) ?? []).map((n) => fields[n]);
        if (f.kind === "money") {
          const parts: Record<string, unknown> = {};
          let bad = false;
          for (const d of defs) {
            const raw = row[d.key];
            const v = readField(d, f, raw);
            if (v === undefined) { bad = true; parts[d.part!] = raw; } else parts[d.part!] = v;
          }
          if (bad) untyped[key] = parts;
          // His words with no figure are the fact on a contract whose words stand alone (a round's term, G3.10).
          const kept = parts.value != null || (f.wordsAlone && parts.words != null);
          facts[key] = !bad && kept ? { value: parts.value ?? null, unit: parts.unit ?? null, basis: parts.basis ?? null, words: parts.words ?? null } : null;
          continue;
        }
        const d = defs[0];
        const raw = row[d.key];
        const v = readField(d, f, raw);
        if (v === undefined) { untyped[key] = raw; facts[key] = null; } else facts[key] = v;
      }
      const id = Number(row[keyOn(spec.table, spec.idColumn)]);
      const labelKey = fields[spec.labelField]?.key ?? spec.labelField;
      const factKeys = new Set(Object.values(fields).map((d) => d.key));
      const bookkeeping = Object.fromEntries(Object.entries(row).filter(([k]) => !factKeys.has(k)));
      // THE LABEL AS HE READS IT (#99, #106, the owner's live test 10-22: cards read "co_broker" and "1: stage changed"): the
      // contract's own way to say it (labelSaid), else a stored choice said in words (underscores as spaces); his own words as they are.
      const rawLabel = String(row[labelKey] ?? "");
      const lf = (spec.facts as Record<string, { kind?: string }>)[spec.labelField];
      // parse-only: underscores in a stored choice of ours, said as words
      const said = spec.labelSaid ? spec.labelSaid(rawLabel) : lf?.kind === "enum" ? rawLabel.split("_").join(" ") : rawLabel;
      // NO DASH IN A NAME ON ANY SCREEN (the owner 11-05, rule 9): a dash between words is a comma ("Client, 12 Main Street"); a document says its own (document.ts). The stored words unchanged.
      const label = nameWithoutDashes(spec.labelWith ? spec.labelWith(said, facts) : said);
      return { id, facts, untyped, label, bookkeeping };
    },
    check: (facts, op, changed) => {
      if (op === "create") {
        const missing = (spec.create.mustHave ?? []).find((k) => facts[k] == null || String(facts[k]).trim() === "");
        if (missing) return `a ${spec.label} needs its ${spec.facts[missing].label}.`;
      }
      // Its required links (Rule 1C): each group holds one at least, on every write.
      const exempt = spec.links?.exempt;
      for (const group of exempt && exempt.values.indexOf(String(facts[exempt.fact] ?? "")) >= 0 ? [] : spec.links?.required ?? []) {
        if (group.some((k) => facts[k] != null)) continue;
        if (op === "update" && !group.some((k) => changed.indexOf(k) >= 0)) continue;
        return `a ${spec.label} is always linked to its ${group.map((k) => spec.facts[k].label).join(" or ")}; none was given.`;
      }
      const given = new Set(changed);
      const touched = (...names: string[]) => names.some((n) => given.has(n));
      for (const r of spec.rules ?? []) {
        const why = r(facts, { op, touched });
        if (why) return why;
      }
      // A period said ahead is the coming one (the owner 10-28): one that had ended before today is refused, with why.
      if (periodDays.length) { const p = periodsOf(facts, changed); if ("refused" in p) return p.refused; }
      return null;
    },
    bindings: () => Object.values(fields).map((d) => {
      const f = spec.facts[d.fact];
      const kind = d.part === "value" ? "moneyValue" as const : d.part === "unit" || d.part === "basis" ? "moneyUnit" as const : d.part === "words" ? "moneyWords" as const : d.kind;
      return { field: d.name, fact: d.fact, kind, column: d.column, types: COLUMN_TYPES[kind], ...(f.kind === "text" || f.kind === "words" ? { maxLength: f.maxLength } : d.part === "words" && f.kind === "money" ? { maxLength: f.wordsMax ?? 200 } : {}) };
    }),
  };
  return contract;
}

/**
 * A FORM'S FIELDS TAKEN FROM CONTRACTS, BY NAME: the same zod objects the contract made (never a copy), so a tool's JSON
 * schema and its validator are the contract's own. Throws on a name the contract does not have. Pure.
 */
export function pickFields<S extends Record<string, z.ZodTypeAny>, const K extends keyof S & string>(shape: S, names: readonly K[]): Pick<S, K> {
  const out = {} as Pick<S, K>;
  for (const n of names) {
    if (!shape[n]) throw new Error(`no contract field ${n}`);
    out[n] = shape[n];
  }
  return out;
}

/**
 * THE TERMS A RECORD REFUSES (design 2.4): each term key given that is one of the contract's own facts, with the typed
 * fields it is kept in. Null when none is. Pure.
 */
export function termsBoundTo(contract: Pick<EntityContract, "termKeys" | "label">, terms: Record<string, unknown> | null | undefined): Array<{ term: string; fields: string[] }> | null {
  if (!terms || typeof terms !== "object" || !contract.termKeys) return null;
  const out = Object.keys(terms)
    .filter((k) => Object.prototype.hasOwnProperty.call(contract.termKeys, k) && String((terms as Record<string, unknown>)[k] ?? "").trim() !== "")
    .map((k) => ({ term: k, fields: contract.termKeys![k] }));
  return out.length ? out : null;
}

/**
 * WHAT HE SAID, WHAT WAS GUESSED, WHAT IS UNKNOWN (entity program phase 1, 10-17; the owner: "4,800 SF" said as the space
 * was also kept as the building's size, and nobody had said it). One declaration for every form made from the contracts:
 * the model names, by fact, what he said or confirmed (`stated`), and what it guessed (`inferred`, with why). Code reads
 * only these typed lists, never his words (rule 4).
 *
 *  - a fact passed and named in `stated` is kept;
 *  - a fact passed and not named there, or named in `inferred`, is NOT kept: it is handed back, with its value, to be asked;
 *  - a fact not passed is unknown and stays as it is (a new record's column stays empty).
 *
 * A form names the contracts' fields it takes; the declaration's two lists are made from the facts of those fields, so
 * every tool states provenance the same way. Pure.
 */
export type Provenance = { stated?: unknown; inferred?: unknown };
export type HeldFact = { fact: string; label: string; value: string; why: "not said" | "guessed"; reason?: string };
export type ProvenanceForm = {
  /** The facts the form takes, by name, each with its contract and the form's fields of it. */
  facts: Array<{ fact: string; contract: EntityContract; fields: string[] }>;
  /** The two typed lists the model passes beside the facts, made from the contracts. */
  shape: { stated: z.ZodOptional<z.ZodArray<z.ZodTypeAny>>; inferred: z.ZodOptional<z.ZodArray<z.ZodTypeAny>> };
  /** The facts this call passed, by name (what a model that heard them all would state). */
  passed: (args: Record<string, unknown>) => string[];
  /**
   * The call's facts as they may be kept: every field of a fact not stated, or guessed, taken out and handed back. The
   * other arguments (ids, names, terms) pass through as they came.
   */
  gate: (args: Record<string, unknown>) => { args: Record<string, unknown>; held: HeldFact[] };
};

const passedValue = (v: unknown) => v !== undefined && v !== null && !(typeof v === "string" && !v.trim());

/** A figure as said back, with its SF when it is a size. Pure. */
function figureSaid(c: EntityContract, fact: string, v: number): string {
  return `${v.toLocaleString("en-US")}${(c.facts[fact] as { unit?: string }).unit === "sq_ft" ? " SF" : ""}`;
}

/** A value as said back: figures first, a size with its SF (rule 9). Pure. */
function heldValue(c: EntityContract, fact: string, args: Record<string, unknown>, fields: string[]): string {
  const f = c.facts[fact];
  if (f.kind === "money") {
    const words = args[fact];
    if (typeof words === "string" && words.trim()) return words.trim();
    const v = args[`${fact}Value`];
    return [typeof v === "number" ? v.toLocaleString("en-US") : String(v ?? ""), String(args[`${fact}Unit`] ?? "").split("_").join(" "), String(args[`${fact}Basis`] ?? "").split("_").join(" ")].filter(Boolean).join(" ");
  }
  const v = args[fields[0]];
  if (typeof v === "number") return figureSaid(c, fact, v);
  if (typeof v === "object") return "as passed";
  return String(v);
}

/** The names of the call's own word on what he said (provenanceForm's stated and inferred): never a fact of a record, never on a card. */
export const PROVENANCE_KEYS: readonly string[] = ["stated", "inferred"];

/** Every form part the registry's own generators make (provenanceForm's stated and inferred), by its schema: read by the toolgen checks as
 *  generated from the registry, not typed by a tool (toolgen, 11-04). */
export const REGISTRY_MADE = new WeakSet<object>();

export function provenanceForm(parts: Array<[EntityContract, readonly string[]]>): ProvenanceForm {
  const facts: ProvenanceForm["facts"] = [];
  for (const [c, names] of parts) {
    for (const n of names) {
      const d = c.fields[n];
      if (!d) throw new Error(`provenance: ${c.name} has no field ${n}`);
      const had = facts.find((x) => x.fact === d.fact && x.contract === c);
      if (had) { if (had.fields.indexOf(n) < 0) had.fields.push(n); continue; }
      if (facts.some((x) => x.fact === d.fact)) throw new Error(`provenance: fact ${d.fact} is named by two contracts in one form`);
      facts.push({ fact: d.fact, contract: c, fields: [n] });
    }
  }
  // A fact is named by its own name or by any field it is passed in (the restaurant client, 10-20: "budgetValue" in stated,
  // the field the form names, was refused for not being the fact "budget"): both are the one fact.
  const factOfName = new Map<string, string>();
  for (const f of facts) { factOfName.set(f.fact, f.fact); for (const n of f.fields) if (!factOfName.has(n)) factOfName.set(n, f.fact); }
  const names = Array.from(factOfName.keys()) as [string, ...string[]];
  const factName = z.enum(names);
  const shape = {
    stated: z.array(factName.describe("A fact he said or confirmed.")).optional()
      .describe("The facts of this call he said or confirmed, by name. A fact passed but not named here is not kept, and is asked back."),
    inferred: z.array(z.object({
      fact: factName.describe("The fact you guessed."),
      value: z.union([z.string(), z.number()]).describe("Your guess."),
      why: z.string().describe("Why you guessed it."),
    }).strict()).optional().describe("Facts you guessed and he did not say: never kept; each is asked back. Leave its field out."),
  };
  for (const v of Object.values(shape)) REGISTRY_MADE.add((v as unknown as { _zod: { def: object } })._zod.def);
  const byName = new Map(facts.map((f) => [f.fact, f]));
  const passed = (args: Record<string, unknown>) => facts.filter((f) => f.fields.some((n) => passedValue(args[n]))).map((f) => f.fact);
  const gate = (args: Record<string, unknown>) => {
    const { stated: s, inferred: inf, ...rest } = args as Record<string, unknown>;
    const stated = new Set(Array.isArray(s) ? s.map((x) => factOfName.get(String(x)) ?? String(x)) : []);
    const guessed = new Map<string, { value: unknown; why: string }>();
    if (Array.isArray(inf)) for (const g of inf as Array<Record<string, unknown>>) { const fact = g ? factOfName.get(String(g.fact)) : undefined; if (fact && byName.has(fact)) guessed.set(fact, { value: g.value, why: String(g.why ?? "") }); }
    const out: Record<string, unknown> = { ...rest };
    const held: HeldFact[] = [];
    for (const f of facts) {
      const given = f.fields.filter((n) => passedValue(out[n]));
      const g = guessed.get(f.fact);
      if (!given.length) {
        if (g) held.push({ fact: f.fact, label: f.contract.facts[f.fact].label, value: typeof g.value === "number" ? figureSaid(f.contract, f.fact, g.value) : String(g.value ?? ""), why: "guessed", reason: g.why });
        continue;
      }
      if (stated.has(f.fact) && !g) continue;
      held.push({ fact: f.fact, label: f.contract.facts[f.fact].label, value: heldValue(f.contract, f.fact, out, given), why: g ? "guessed" : "not said", ...(g ? { reason: g.why } : {}) });
      for (const n of f.fields) delete out[n];
    }
    return { args: out, held };
  };
  return { facts, shape, passed, gate };
}
