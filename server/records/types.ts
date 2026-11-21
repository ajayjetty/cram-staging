/**
 * What a record IS, declared once.
 *
 * Every turn in the broker catalogue that went wrong came down to one of two questions
 * the code was answering by guesswork: which record did this sentence mean, and what
 * may be done to it. A registry answers both from declarations: how an owner names a
 * record, which fields it has, which operations it allows and how dangerous each one
 * is. The three generated doors (query_records, query_records, change_record) read it,
 * so a new kind of record is a declaration, not a new tool.
 *
 * THE KINDS ARE THE ENTITY REGISTRY'S (G3.13, 10-17; ENTITY-CONTRACT-DESIGN.md 2.2): every registered contract is a kind
 * (records/doors.ts), its fields, filters and patches its contract's own generated forms, typed. A contract's own door
 * rules (a deal's stage moves by its stages, a contact taken off by the one removal) are a thin entry on it (DoorOverlay),
 * never a second declaration of its fields. A kind no contract covers yet (a note, a photo, a partner, a made document,
 * a market listing) declares its own typed form here, and the tripwire (records/doors.test.ts) keeps it apart from
 * every contract.
 */
import type { z } from "zod";
import type { Effect } from "../../shared/gatedActions";
import type { SQL } from "drizzle-orm";

export type OpSpec = {
  /**
   * WHAT THE OPERATION DOES, DECLARED (shared/gatedActions.ts, the owner's policy of 10-23): internal (only his own records change:
   * made at once on his word, with undo) or outside (it reaches someone outside the firm or what the public reads: held for his
   * yes). The one fact change_record's hold reads; never the model's, never his words.
   */
  effect: Effect;
  /** What it writes is Claude's reading of one of his files, not his word (shared/gatedActions.ts): shown to him first, kept on his yes. */
  valuesFrom?: "file";
  /** What the operation does, in the owner's words. The decline path quotes it. */
  describe: string;
  /**
   * The fields it may change, by name: the contract's own fields (each typed by the contract), or a field of `form`. Absent:
   * whatever the kind's schema allows.
   */
  fields?: string[];
  /**
   * FIELDS OF THIS OPERATION THAT ARE NO FACT OF THE CONTRACT, TYPED (G3.13): the record a merge folds into (its #id), the
   * newer document that replaces one (its #id), how a reminder goes. Never a fact's field again: those come from the contract.
   */
  form?: Record<string, z.ZodTypeAny>;
  /** The op runs with none of its fields too (G3.4: a contact brought back as it was, or with an email or number he gives now). */
  patchOptional?: boolean;
  /** Allowed moves for a state field: from → the states it may go to. */
  transitions?: Record<string, string[]>;
  /** Removes nothing: archives or marks, so it can be undone. */
  soft?: boolean;
  /** The op that reverses this one. Absent: the same op, given the values from before. */
  undo?: string;
  /** Not offered to the model; reached only by undo (bringing back a deleted record), or by its own tool (`tool`). */
  internal?: boolean;
  /** THE TOOL THAT RUNS THIS OP (plan 11-03, batch A): an internal op its own save tool runs, by name (execChangeRecord's byTool); never the chat. */
  tool?: string;
  /**
   * Moves a pointer only (which newer record replaces this one): no change card of its own, as it would show an
   * internal field ("by: nothing → #2"); the record's own card says it in plain words (the test lane, 10-15).
   */
  pointer?: boolean;
  /**
   * Only STARTS work that runs in the background and has its own live state on screen (a report read again: the Reports panel,
   * each file by its name, being read, done with what was saved, or not read with why). No change card of its own: a card that
   * said "Done" the moment the work was handed over said a read was finished that was cut and saved nothing (the owner's re-read
   * of SouthPR, 10-20, #24).
   */
  startsWork?: boolean;
  /**
   * THE FILES THIS OP STARTS READING IN THE BACKGROUND, by their #ids (the owner's panel, 10-21: the card said "Done" the moment a
   * report was named, while its read had only begun). Its card says "Reading" and carries their ids; the screen follows each
   * file's stored read on it, never the card's own word.
   */
  readsFiles?: (row: RecordRow | null, patch: Patch) => number[];
  /**
   * This op is the record of an ADDITION made by another tool (Bug 289): it is never applied,
   * only logged, and its `undo` is the op that takes the record away again.
   */
  adds?: boolean;
  /**
   * What an owner says, and the patch it becomes (the record is always named by its #id). The tool description is
   * generated from these, and a worked example is the one thing the model reliably copies.
   */
  example?: { say: string; patch?: Patch };
  /** Said with the question, for an op that reaches outside and so waits for his yes (a reminder reaches the customer). */
  confirmNote?: string;
  /** A message that went out cannot be taken back: undo says so instead (New feature 5). */
  noUndo?: boolean;
  /**
   * THIS OPERATION MAKES A NEW RECORD (deals rebuilt on the descriptions, 10-18): change_record takes no targetId for it, and
   * its patch is checked against the record's contract's own create form (with the op's `form` beside it). The contract of
   * the new record, on a door over two, is the one its patch names (the door's contractOf reads the patch as the row).
   * Without `run`, the record is made by its contract's store, logged there as its create.
   */
  creates?: boolean;
  /**
   * THE OP TAKES NO targetId: ITS PATCH NAMES WHAT IT ACTS ON (the horizontal kinds, 10-18: several contacts tagged in one
   * call, several tasks ticked off as one change, a new field defined on every record of a kind). Its patch is checked
   * against its own `form` alone, each field as the form declares it (required stays required); its `run` is handed no
   * record. Everything it writes is one change set under one key, so one undo puts all of it back.
   */
  noTarget?: boolean;
  /**
   * SAID ONCE FOR EVERY KIND, NOT IN EACH KIND'S OWN LINE (the fields he adds: every door's add_field and set_field): the op
   * is offered and run as any other, and change_record's description names it once.
   */
  general?: boolean;
  /**
   * A CORRECTION OF THE RECORD'S OWN FACTS: its form is the update form of the record's own contract (on a door over two, the
   * contract of the record found), so a door over two contracts corrects each record by its own facts.
   */
  correction?: boolean;
  /** The fields its patch takes, said short for the model in place of the full list (a round's many term fields, by pattern). */
  fieldsSaid?: string;
  /** On a door over two contracts: the contract this op's form and record are, by name (a listing opened, or another deal). */
  contract?: string;
  /**
   * THE OPERATION'S OWN BEHAVIOUR, WRITTEN ON THE DESCRIPTION THAT DECLARES IT (an apply per op): change_record runs it on
   * the record found (null for an op that `creates`), inside the change set of the call, after the patch is checked against
   * the op's form and the op's `check`. A refusal is thrown as RefusedWrite in his words; nothing of it is kept then.
   */
  run?: (businessId: number, row: RecordRow | null, patch: Patch, ctx: ApplyCtx) => Promise<Applied>;
  /**
   * THE RECORD FOUND BY A FACT PASSED, WHEN NO targetId IS (a contact's update with only an email or a number: its holder,
   * personMatch.ts): its #id, or a question in his words (several hold it, or none). Run only when targetId is absent;
   * a targetId always wins.
   */
  targetOf?: (businessId: number, patch: Patch) => Promise<{ id: number } | { ask: string } | null>;
  /** The op's own rules on this record and patch, before anything is held or applied: the reason in his words, or null. */
  check?: (businessId: number, row: RecordRow | null, patch: Patch) => Promise<string | null>;
  /**
   * THE OP'S WORKING FIELDS THAT ARE NO FACT OF THE RECORD (a file's words for each term, what he said and what was guessed):
   * passed to its behaviour, never shown as a field changed on the card or in the line of the change.
   */
  notOnCard?: string[];
  /**
   * The patch as the card and the line of the change say it, when a field's value is not plain words as passed (a list of
   * typed needs said as "ground floor (preference, at most 1)"). Only what is shown changes; the op runs on the patch.
   */
  onCard?: (patch: Patch) => Patch;
  /**
   * WHAT A HELD CHANGE WILL WRITE, AND WHAT IT WILL LEAVE OUT (rule 5; W3's request, 10-20: a file's round showed terms its run
   * leaves out): the op's own rule, run on the patch before his yes. `writes` is the patch the card and the line show; each of
   * `leftOut` is named under it, by his words, with why. Only what is shown changes; the op runs on the patch.
   */
  onHold?: (patch: Patch) => { writes: Patch; leftOut: Array<{ field: string; why: string }> };
  /**
   * THE OP'S OWN RUN SAYS WHAT IS ALREADY SO (a file named again with the kind it has: what follows from that kind is said
   * again, a rent roll's tenants, a Word file not yet a form): change_record runs it in place of answering "already has".
   */
  saysAlready?: boolean;
  /**
   * WHAT THIS CHANGE DID, IN HIS WORDS, FROM ITS OWN TYPED VALUES (the owner's test, 10-19: a file named read
   * "RetailReport3.pdf 1 change · file · changed"; rule 9). The change card's one line: "RetailReport3.pdf saved as a
   * market report". `label` is the record's name as he reads it, `held` true while it waits for his yes. Built from the
   * patch's typed values only, never from words. Absent: the card names the fields changed.
   */
  said?: (o: { label: string; patch: Patch; held: boolean }) => string;
};

/**
 * A NAMED VIEW OF A KIND'S RECORDS (deals rebuilt on the descriptions, 10-18): something a reader computes over the records
 * that is more than a list of them (a deal's status as it stands, its negotiation round by round). Declared on the kind's
 * description and run by query_records with `view`; any kind may declare views. `one`: the view is of one record, named by
 * targetId; otherwise it is of the kind's records as a whole.
 */
/**
 * ONE TYPED HIDE RULE (RecordKind.hiddenUnlessAsked): a record is left out when its `fact` is one of `in`, is none of `notIn`
 * (an empty value is none of them), or, with `set`, holds any value.
 */
export type HideWhen = { fact: string; in?: readonly string[]; notIn?: readonly string[]; set?: true }
  /** A rule its record owns as SQL on its own columns (the deal's "open", entities/deal.ts dealOpenSql): left out when it holds. */
  | { where: (column: (fact: string) => SQL) => SQL };

export type ViewSpec = {
  /** What it shows, in the owner's words: said in query_records' own description. */
  describe: string;
  one: boolean;
  /** Its own typed arguments beside targetId, when it takes any (checked strictly; a field it has no place for is refused). */
  form?: Record<string, z.ZodTypeAny>;
  /**
   * THE VIEW IS OF THE RECORDS THE KIND'S OWN FILTERS KEEP (tenancies, 10-18: who is behind, narrowed by any fact of a tenancy):
   * query_records' `filters` (the contracts' whole generated search forms, every fact by its type) are run through the stores
   * first, and `run` is handed what they kept as ctx.only: the records by #id, each filter in his words, and the records with
   * none of a filtered fact on file, named apart (never dropped unseen). No filters: ctx.only is absent, the view is of all.
   */
  filtered?: boolean;
  /**
   * `listed`: the #ids of the records a view of many listed (all it matched, not only those shown): kept as "those" for the
   * next ask about this kind (queryTool.ts, the one list memory), so "which of those" narrows a view's list too.
   */
  run: (businessId: number, row: RecordRow | null, args: Record<string, unknown>, ctx: { tz: string; nowMs: number; only?: ViewOnly }) => Promise<{ text: string; card?: unknown; listed?: number[] }>;
  example?: { say: string; args?: Record<string, unknown> };
};

/** What a filtered view's filters kept (ViewSpec.filtered): the records by #id, the filters in his words, and those with none of a filtered fact. */
export type ViewOnly = { ids: Set<number>; said: string[]; none: Array<{ what: string; records: Array<{ id: number; label: string }> }> };

/** A change's new values, typed as the operation's form takes them (a figure a number, a day YYYY-MM-DD): never strings. */
export type Patch = Record<string, unknown>;

/** One record, as the registry hands it out: an id, what an owner calls it, its fields. */
export type RecordRow = {
  id: number;
  label: string;
  fields: Record<string, unknown>;
};

export type ApplyCtx = {
  turnId: string; reason: string; idempotencyKey: string; actor: "owner" | "agent";
  /** His own words of the turn the change came from (his chat message, or the held step's), as sent; absent off a turn. */
  said?: string;
  /** On an undo: the record's fields before the change being undone, so a reverse op can restore them. */
  before?: Record<string, unknown>;
};

export type Applied = {
  before: RecordRow;
  after: RecordRow;
  /**
   * Whether it wrote a data row: set by the record path from Postgres's own count of the rows the op wrote in its change set
   * (records/change.ts applyNow; the desk 11-02), never by the op. An op may say false when it knows it wrote nothing.
   */
  wrote?: boolean;
  changed: Array<{ field: string; before?: string; after: string }>;
  /**
   * THE PATCH AS THE OP KEPT IT, when the op held some of what was sent back (a fact not named in `stated`, provenance):
   * the change's "Done" line and card name these values, never what was sent and not stored (night 10-19, AUDIT-1).
   */
  kept?: Record<string, unknown>;
  /**
   * The kind's own words for what happened, used instead of the generic "Done ... undo that"
   * line (New feature 5): a reminder that could not go by text says so, never "done".
   */
  said?: string;
  /** Something true he should know beside the change, said after the generic line (Bug 226: the customer has not been told a new time). */
  note?: string;
  /**
   * THE NEXT STEP AS A BUTTON ON THE CHANGE'S CARD (a deal opened offers its letter): the sentence it sends names the record
   * by its name and #id, so a press works on this record whatever else the chat holds. Offered only when it can be done.
   */
  next?: { label: string; say: string };
  /**
   * WORK THAT BELONGS AFTER THE CHANGE IS ON FILE, ITS WORDS SAID IN THE REPLY (a new contact offered to the trade, which ties
   * it to its own records: contactTies.ts): change_record runs it once the change set has committed and says its words after
   * the change's own. Inside a transaction that is still open (a change made within a larger one) it runs when that one
   * commits, and its words are logged, not said.
   */
  afterCommit?: () => Promise<string>;
};

/** One record flattened for counting: numbers, dates, words. Nothing else is aggregated. */
export type FactValue = string | number | Date | null | undefined;
export type Fact = Record<string, FactValue>;
/** A file whose records are not all in: still being added, read or opened, or read only in part (`kept` of `total`). */
export type PartialFile = { fileName: string; state: "adding" | "reading" | "cutShort"; kept?: number; total?: number };

/**
 * What query_records may ask of a kind, declared: the only parts the query is built from.
 * The model names parts; code reads the rows through `facts`, which is scoped to the
 * business by code, and does the arithmetic. No part named here, no answer.
 */
export type QuerySpec = {
  /** Its records flattened; with ids, at least those (query_records' card reads only the records it found, #72). */
  facts: (businessId: number, ids?: number[]) => Promise<Fact[]>;
  /** Words the records can be split by: stage, city, status. */
  dimensions?: Record<string, {
    describe: string;
    field: string;
    /**
     * How a filter on it reads: "before" the noun ("32 open deals"), "in" ("deals in
     * Fremont"), or by default in brackets ("deals (stage: negotiating)").
     */
    says?: "before" | "in";
    /**
     * HOW A STORED VALUE IS SAID ON A ROW HE READS (the owner's screen, 10-10: a contact's row said "manual", our
     * stored word for where it came from). With this set, a row shows the value's words from here and nothing for
     * a value with no words here: a stored word of ours never reaches a row. Without it, the value as stored.
     */
    rowSays?: Record<string, string>;
    /** A money or figure fact's unit or basis (R1 round 3 item 1): split by it, never printed on a row without its number. */
    part?: "unit" | "basis";
    /** A status that only holds until a time (an appointment "scheduled" for a time gone by): said as `says` once that time has passed (fix round 4, item 1). */
    pastFrom?: { field: string; values: string[]; says: string };
    /** A value said in other words when the row is linked by `field` (a tour on a deal "scheduled" is "tentative" until the broker confirms; fix round 4, item 2). */
    linkedSays?: { field: string; says: Record<string, string> };
  }>;
  /**
   * Dates the records carry. The first is the default for a range or a time grouping. `rowSays` is the word a
   * row puts before that date ("added" gives "Added Oct 9"); without it the date stands alone.
   */
  time?: Record<string, { describe: string; field: string; rowSays?: string; /** The row says the time of day too (an appointment's 2:00 PM). */ clock?: boolean }>;
  /**
   * The words a record carries, when it has them: a campaign's email as written. Shown by
   * query_records only when asked for (withBody), a few records at a time.
   */
  body?: { describe: string; field: string };
  /**
   * Fields query_records shows on each row after its declared words, when the row has them: a
   * contact's email, phone and tags (Flow 6, 10-06: "what's Abby's number" had no read tool that
   * returned one). `says` goes before the value when the value alone would not say what it is.
   */
  shows?: Array<{ field: string; says?: string; /** A date, said as a day in his zone ("last visit Oct 5"). */ date?: boolean }>;
  /**
   * THE RECORD AS HE READS IT (a contract's kind: display.ts, from its facts' types): with it, a row's second line is this
   * and what `shows` adds, never the bare splits or a field's name.
   */
  display?: (f: Fact, tz: string) => string;
  /**
   * ITS RECORDS AS A TABLE (a contract's card, display.ts cardOf; the owner's test, 10-18): the card's columns, what the row's
   * name is, and each record's cells with the record whole. With it, a list's card is a table he sorts and downloads, and each
   * row's second line is its cells, never the record whole.
   */
  card?: { name: string; columns: Array<{ label: string; figure: boolean }>; row: (f: Fact, tz: string) => import("../entities/display").CardOf | null };
  /**
   * ITS RECORDS' FACTS BY NAME (a contract's kind: display.ts pickedOf; query_records `fields` and `sortField`, 10-20): every
   * name a fact of these records can be asked for by (the contract's fields, facts and ranges, and the fields he added that
   * they carry), one fact of a record as the display says it, and whether the card already shows it.
   */
  pick?: {
    names: (rows: Fact[]) => string[];
    one: (f: Fact, name: string, tz: string) => import("../entities/display").Picked | null | undefined;
    onCard: (f: Fact, name: string) => boolean;
    /** Whether the name's value is already said inside one of the other names' cells (a range's basis inside its range, N13). */
    within?: (f: Fact, name: string, others: string[]) => boolean;
    /** The fields he added that these records hold a value for, each by its name and label, and how many of them hold it. */
    added?: (rows: Fact[]) => Array<{ name: string; label: string; records: number }>;
  };
  /**
   * FILES OF ITS RECORDS NOT ALL IN YET (the listing contract, 10-18; was query_listings' note): each still being added, read
   * or opened, or read only in part, typed from its own work rows. Said under every find and count of the kind, so an
   * answer from part of the records is said as partial. Throws when they cannot be read (said as unchecked, never none).
   */
  partial?: (businessId: number) => Promise<PartialFile[]>;
  /**
   * Something true of the records shown that the list itself cannot say, said under it, or null
   * (Bug 370: a sent email campaign's opens are not tracked while the provider's events are not
   * connected, and the list alone let "who opened it" be answered as if they were).
   */
  note?: (shown: Fact[]) => string | null;
  /**
   * The row's picture, for a kind whose records ARE pictures (his photos and videos): a list of them is shown as the
   * pictures themselves, never as words (the owner's screen, 10-12: "2 photos and videos" listed with no picture).
   */
  picture?: (f: Fact) => { url: string; kind: "image" | "video" } | null;
};

/**
 * HOW A NEW RECORD OF A KIND IS MADE, DECLARED (2.10 part A; IMPACT-2.10 section 3 A): its own op; its tool (a job's tool makes it in
 * its run); its parent's op (a closing step by its closing's op); or none from the chat, with why (a webhook, an import, an outside
 * service). Typed data the reliability checks are generated from; it describes the path that already makes the record, and makes none.
 */
export type MadeBy =
  | { by: "op"; op: string }
  | { by: "tool"; tool: string }
  | { by: "parent"; parent: string; op: string }
  | { by: "none"; why: string };

/**
 * A LINK KIND (2.10 part B): a contract that only ties records to one of this kind, declared on that kind's door. `contract`: its name;
 * `from`: its own ref fact to this kind; `area`: the area it is in (IMPACT-2.10's table). What it ties to is its contract's other ref facts,
 * read from the registry, never restated. `writtenBy`: the op of this door that writes its rows (its write goes through its parent).
 */
export type LinkKind = { contract: string; from: string; area: string; through?: string; writtenBy?: string };

export type RecordKind = {
  /** Machine name: "deal", "terms_round", "customer". Unique across the registry. */
  kind: string;
  /** What an owner calls one, and several: "deal", "deals". */
  label: string;
  plural: string;
  /** Other words an owner uses for it: "listing", "client", "file". */
  synonyms: string[];
  /** Fields an owner names one by: a title, an address, a party's name. The resolver reads these. */
  display: string[];
  /**
   * THE CONTRACTS THIS KIND IS THE DOOR OF (G3.13): their forms are its fields, filters and patches. Every kind has them
   * (G3.15: the hand-written kinds are gone; records/doors.ts makes every kind from the registry).
   */
  entities: string[];
  /**
   * With more than one contract (a deal row is a listing's or another deal's): the contract of one record, by its name.
   * Absent: the first.
   */
  contractOf?: (row: RecordRow) => string;
  /**
   * The names this kind's lines carry on the record of changes from before it was the registry's (a contact's held change
   * was "customer"): a held change or an undo of such a line is answered by this kind. Never offered to the model.
   */
  was?: string[];
  /** Named views of its records query_records runs (ViewSpec): a status, a history. */
  views?: Record<string, ViewSpec>;
  /** Said on its line of query_records' description, for Claude: what a question about these records covers (#69). */
  readSaid?: string;
  /**
   * FILTERS ACROSS A LINK ITS RECORDS ARE READ BY, DECLARED (#68: "from upload #N" on a listing, through its readings): each a
   * path query_records walks (a reverse link, "listing_snapshot:listingId.documentId"), listed by describe with its label.
   */
  paths?: Array<{ field: string; label: string; type: "ref"; link: string }>;
  /** A contract's kind: the generated operations its door does not offer, each with why (doors.ts DoorOverlay.withhold). */
  withheld?: Record<string, string>;
  /** A contract's kind: the typed form of one operation's patch on one record, from the record's own contract (doors.ts). */
  formFor?: (op: string, row: RecordRow) => z.ZodObject<z.ZodRawShape>;
  ops: Record<string, OpSpec>;
  /** How a new record of it is made (2.10 part A): declared on its door for a kind no op of its own creates. Absent: its creating op. */
  madeBy?: MadeBy;
  /** Its link kinds (2.10 part B): declared here, each reached by the generated checks. */
  links?: LinkKind[];
  /** The rows, for resolving what a sentence meant and reading a change back. */
  read: (businessId: number, ids?: number[]) => Promise<RecordRow[]>;
  /**
   * What the records themselves say of an id that is no record of this kind (an id of another kind of
   * record passed in its place): a fact for Claude, said after "There is no <label> #id". Null: nothing more.
   */
  notFound?: (businessId: number, id: number) => Promise<string | null>;
  /** The ONLY writer from chat. Absent: this kind cannot be changed by change_record yet. */
  apply?: (businessId: number, id: number, op: string, patch: Patch, ctx: ApplyCtx) => Promise<Applied>;
    /**
   * THE KINDS ITS STORES LOG ITS CHANGES UNDER (G3.1; the audit's undoOne gap: a newer store line on the same record was not
   * seen by the undo of an older line of this kind). An undo of an older line is refused while a newer line of any of these
   * kinds is applied on the same record.
   */
  storeKinds?: string[];
  /**
   * The record's own rules, checked before anything is held or applied. Returns the
   * reason in the owner's words when the change cannot be made, or null. "Under contract"
   * is not a stage a lease listing has; the record knows that, the model does not.
   */
  check?: (businessId: number, row: RecordRow, op: string, patch: Patch) => Promise<string | null>;
  /**
   * THE FACTS HE ADDS ON THIS CHANGE, CHECKED AGAINST THE FIELDS ON FILE BEFORE ANYTHING IS HELD OR MADE (doors.ts, every
   * kind): a value that does not fit its field on file, or a new name with no type, said in his words; null when they fit.
   */
  checkAdded?: (businessId: number, row: RecordRow, patch: Patch) => Promise<string | null>;
  /**
   * The patch put in the record's own shape before anything is said or written (Bug 358: a town
   * typed inside the address goes in the city). Pure; returns the patch unchanged when nothing applies.
   */
  normalize?: (op: string, patch: Patch) => Patch;
  /**
   * What a change just made stale: a document drafted from this record before the change
   * still states the old values. Returns the documents to name, newest first.
   */
  invalidates?: (businessId: number, row: RecordRow, op: string) => Promise<Array<{ title: string; at: Date | null }>>;
  /**
   * What ELSE a held change would do, from the record's own rows, said on its card and in its answer beside the
   * fields that change (a deal's kind: the other deals on its listing that change with it, and its client's role).
   * Facts for him to say yes or no to; null when there is nothing beside the fields.
   */
  heldNote?: (businessId: number, row: RecordRow, op: string, patch: Patch) => Promise<string | null>;
  /**
   * THE TURN ACTED ON THIS RECORD, by this door: a change to it was asked for and held, answered yes or no, applied
   * at once, or undone. For a trade that keeps what each turn worked on (real estate: the deal a pointing sentence
   * means next turn), so a change made here counts as the turn's work as a tool call of the trade's own does.
   * `changed`: something was written. Called by change.ts wherever it acts on a row; a kind with nothing to keep
   * leaves it out.
   */
  worked?: (businessId: number, row: RecordRow, how: "asked" | "changed") => void;
  /**
   * THE WHOLE RECORD AS HE READS IT, for the card of a change made to it (the owner's screen, 10-12: a round of terms
   * changed showed only the change, the old value in its stored words, and no way to the deal). Each field by its key,
   * his name for it and its value as he reads it; and where the record lives. Read before and after the change: the
   * card shows every field, the changed ones as before → after. Absent: the card shows the change alone, as before.
   */
  /**
   * THE RECORD A CHANGE TO THIS ONE OPENS ON THE RIGHT (the owner's panel, 10-21: "a deal, LOI or other record the answer made: the
   * panel shows that record with its fields and its file, as before 10-19"). Its card carries it (`opens`), and the screen opens
   * that record whole. Absent: the card opens as itself.
   */
  opens?: (row: RecordRow) => { deal: number } | null;
  /**
   * WHAT ITS LINE IN A PRINTED LIST SAYS BESIDE THE RECORD'S OWN FACTS (plan 11-03, reg-display): a record of another kind it belongs
   * with, by that record's name, from typed ids (a deal's client, by the one rule of a deal's client). One read for the ids given; a
   * record with none has no entry. Absent: nothing beside.
   */
  /**
   * ITS READS ARE CLAUDE'S LOOKUPS, NOT HIS ANSWER (R1 P1 10, the owner 11-04: "4 forms on file" and "2 rankings kept" printed under
   * every letter turn): a read of this kind is not printed under the reply; its card stays, and Claude reads it whole.
   */
  quietRead?: true;
  /** A BOOKKEEPING PART OF ANOTHER RECORD (R1 round 2 item 8, the owner 11-04: "ranking kept" in Done in this chat): never its own line in
   *  the panel's Done; its parent's line says the work. */
  partOnly?: true;
  beside?: { label: string; of: (businessId: number, ids: number[]) => Promise<Map<number, string>>;
    /** What is read beside it IS the record's name (R1 P1 4: a person on a deal is labelled by their role; their name is their contact's):
     *  the line leads with it, its own label after it. */
    asName?: true;
    /** More beside it, each value after its label ("deal: <title> · phone: <number>"), by #id (R1 round 3 item 2). */
    more?: (businessId: number, ids: number[]) => Promise<Map<number, string>> };
  /**
   * WHERE EACH OF ITS RECORDS OPENS, FOR THE PANEL (tracker 21-25 T4; L110 for documents): each by its #id, with the address that
   * opens it and, for a document, its look (shared/looks.ts). A website or page by its own links (siteLinks.ts linksOf), the one of
   * its typed state: its live address when it is live, its private draft when it is not, said as such (`state`); a document by
   * /d/<slug>, with no state. One read for the ids given. Absent: its records open on the panel.
   */
  openOf?: (businessId: number, ids: number[]) => Promise<Map<number, { look: import("../../shared/looks").DocLook | null; open: string; state?: "live" | "draft"; /** A file it is (screen-rules, the Files slot): its type and where it downloads. */ file?: { type: "PDF" | "Word"; download: string } }>>;
  whole?: (businessId: number, row: RecordRow) => Promise<{ fields: Array<{ key: string; field: string; value: string }>; link?: { label: string; link: string } } | null>;
  /** What can be counted, totalled and compared over this kind (Phase D, query_records). */
  query?: QuerySpec;
  /**
   * THE RECORDS A LIST LEAVES OUT UNTIL THEY ARE ASKED FOR (a deal book leaves its closed, lost and archived deals out, as the
   * old list_deals did): `hide`, typed, each a fact of the record and the values that leave it out (any one is enough); they are
   * listed only with includeClosed, or when a condition on a field named in `unless` is given (asking by stage asks for them).
   * How many were left out is said under the list.
   */
  hiddenUnlessAsked?: { hide: HideWhen[]; unless: string[]; said: string;
    /** Left out of counts and figures only (aggregate), with how many said; every list shows them (a company's contact on its deal, roles-1027). */
    countsOnly?: true };
  /**
   * The hand-built reader query_records hands this kind to, and how its arguments map.
   * A trade that already has a good list tool keeps it; the door routes to it, so the
   * answer is the same whichever the model calls. Absent: the generic finder reads the
   * kind's facts (every fact then needs a `label`).
   */
  finder?: { tool: string; args: (a: { where?: string; filters?: Record<string, unknown>; sortBy?: string; limit?: number; countOnly?: boolean; includeClosed?: boolean }) => Record<string, unknown> };
};
