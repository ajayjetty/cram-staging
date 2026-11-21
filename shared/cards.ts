/**
 * The four result-card shapes every tactic's output falls into, shared so a server handler
 * cannot emit a card the client cannot draw.
 *
 * WHY FOUR SHAPES AND NOT ONE PER TACTIC
 *
 * The backlog has 111 unbuilt tactics. Read as OUTPUT, they are not 111 things: a lapsed-
 * customer radar, a dental recall, a missed-inquiry digest and a listicle target list are
 * all "named rows, each with a number and a date, and one action for the list". The
 * research goal already got its own card because a verdict is not a draft
 * (client/src/components/ResearchResult.tsx); this file does the same discrimination for
 * everything else, once. Four shapes here plus the four that exist (draft-for-approval,
 * artifact preview, research brief, owner instruction) cover the catalog.
 *
 *   list    , people or places: radar, who's due, missed inquiries, segments, targets
 *   readout , three or four numbers with a sentence: analytics, velocity, weekly numbers
 *   diff    , what a page or record said, what it says now, where it went: on-page,
 *              schema, alt text, crawler files, segment refresh
 *   schedule, steps with delays, who is in it, when the next fires: sequences, recurring
 *              jobs, reminder ladders
 *   blocked , the honest card for an integration that is not connected yet
 *   media   , you asked for a picture, you see the picture: posts, flyers, designs
 *   draft   , long-form to read before it is used, and what is NOT filled in it
 *   outbound, something on its way out of the building, held or already gone
 *   work    , started, queued, waiting on you, done: the things that take time
 *
 * ⚠️ A card may only show what the handler computed. No row names a person the CRM does
 * not hold; no tile is a number nothing calculated; no step says "sent" for a draft. The
 * action buttons send a prompt through the ordinary orchestrator, so every send still
 * stops at the same approval gate.
 *
 * `agent` is the crew member who signs the card (a feed_agent_type value), the roster
 * plan's rule that every capability has a face. See shared/crew.ts.
 */

export type CardAction = {
  label: string; prompt: string;
  /** What the button does, typed (shared/looks.ts ActionLook): its colour on every screen. Absent: neutral. */
  look?: import("./looks").ActionLook;
  /** A next step's record, typed (its kind and #id), so a screen showing the step later asks whether it is still open and reads its
   *  line from the record as it is then (the owner 10-25). Absent: a step about no record. */
  on?: { type: string; id: number };
  /** A next step's typed action (server/stepActions.ts): its words are built by code from it and the record's name. A Next card's
   *  button without one was written by Claude before 10-25 and is not shown (shared/answerCards.ts). */
  action?: string;
  /**
   * HIS ANSWER TO A HELD ITEM, TYPED (the owner 10-26: "yes/no and button presses on held items handled in code, no model turn"): a press
   * answers this held change by its #id through the same door as Today's Yes and No (records/change.ts answerHeldById), at once, with no
   * model round; `prompt` stays as the words the press puts in the conversation. Absent: the press is a sentence, as before.
   */
  answers?: { held: "change"; id: number; answer: "yes" | "no" };
};

export type CardTone = "good" | "gap" | "plain" | "warn";

/**
 * THE RECORDS A CARD SHOWS, TYPED (L110, the owner's screen 10-23: six cards under one answer, four of them records only read
 * on the way): each record by its kind and #id, with the deal it is part of (`deal`, the deal's #id; a deal itself carries
 * `isDeal`), and `read` when the card shows records read, not a change made. Set by the code that makes the card from the
 * typed rows; read only by shared/answerCards.ts. Absent on a card made before it: such a card is never folded.
 */
export type CardAbout = { read?: true; records: Array<{ kind: string; id: number; deal?: number; isDeal?: true }> };

export type ListCard = {
  kind: "list";
  title: string;
  subtitle?: string;
  /** Top rows only; `total` says how many there are in all. */
  rows: Array<{
    name: string; meta?: string; right?: string; tone?: CardTone; /** The record's id, for the rows the answer names. */ id?: number;
    /** A Next card's line under a button written by code from stored records (L143); a line without it is not shown. */ fromRecords?: boolean;
    /**
     * A LEASE CHECK'S ROW, typed (the owner's phone redesign, 10-22; dealCounter.ts checkOf): where their paper stands on this term
     * against what was agreed (matches, differs, never_agreed, not_found, dropped). `right` says it in words.
     */
    check?: "matches" | "differs" | "never_agreed" | "not_found" | "dropped";
  }>;
  total?: number;
  /**
   * THE REST OF THE SEARCH'S MATCHES, ONE TAP AWAY (the owner, 10-20, #16/#19): when the answer names the records it is about (its
   * note's `shown`), the card's rows and table are exactly those, in that order, and every other match is here, never cut.
   */
  rest?: { rows: ListCard["rows"]; tableRows?: ListTable["rows"] };
  /** What one record and many are called ("listing", "listings"), for the card's title when its rows are the ones the answer names. */
  noun?: { one: string; many: string };
  /** The records it shows, typed (CardAbout). */
  about?: CardAbout;
  /** A column caption for the right-hand value, when it is not obvious ("last seen"). */
  rightLabel?: string;
  /** Where the rows live, buttons, never "go and look". Same shape as a DiffCard's. */
  links?: Array<{ label: string; url?: string; link?: string; primary?: boolean; icon?: "file" | "download" | "open" | "deal" }>;
  actions?: CardAction[];
  /** One line under the buttons, the rule the crew is applying ("first touch has no offer"). */
  note?: string;
  /**
   * WHAT THE PANEL SHOWS WHEN THE CARD IS OPENED, beyond its rows (the test lane's night #12, 10-12: a campaign's card
   * opened a panel with the same three lines and nothing of the email). Each record whole, as written; the thread's
   * card does not show it.
   */
  opened?: string;
  agent?: string;
  /**
   * THE RECORDS AS A TABLE (the owner's test, 10-18, rule 9): every record found, each a row of the few facts its contract's
   * card declares (figures first), sortable by any column, with the record whole on a tap and the whole list as a
   * spreadsheet to download. `rows` above stay the first lines the thread shows.
   */
  table?: ListTable;
  /**
   * EACH ROW IS A BUTTON (the Next card, Bug 224): one tap on a row sends that row's sentence
   * (the action at the same place in `actions`). No panel opens in between. Without it, a list
   * is a record to open and read.
   */
  oneTap?: boolean;
  /** THE NEXT STEPS OF THE ANSWER (nextSteps.ts nextCard): the right panel's YOU CAN DO NEXT reads this card (server/workspace.ts). */
  next?: true;
};

export type ListTable = {
  /** What the rows' first column is ("address"). */
  name: string;
  columns: Array<{ label: string; /** Sorted as figures (a size, a rent), not as words. */ figure: boolean }>;
  rows: Array<{
    id?: number;
    name: string;
    /** One per column, as said; `sort` the figure or words it sorts by, null when not stated (sorted last). */
    cells: Array<{ text: string; sort: number | string | null }>;
    /** The record whole: each stated fact by its label, figures first; then what it does not state. */
    whole: Array<{ label: string; value: string }>;
    notStated: string[];
  }>;
  /** The spreadsheet's file name, without .csv. */
  file: string;
};

export type ReadoutCard = {
  kind: "readout";
  title: string;
  tiles: Array<{ value: string; label: string; sub?: string; tone?: CardTone }>;
  /** What changed and why, one or two sentences, never a paragraph. */
  line?: string;
  actions?: CardAction[];
  agent?: string;
};

export type DiffCard = {
  kind: "diff";
  title: string;
  /**
   * THE FILES THIS CHANGE STARTED READING, by their #ids (the owner's panel, 10-21): the card's line follows each file's stored
   * read (deliverables.chatReads), never its own status word, which says only "Reading".
   */
  reads?: number[];
  /** What it is about, in a line: "1735 Science Dr, San Jose · filled from your deal". */
  subtitle?: string;
  /** Where it stands, "Ready to send". Stated, never implied by a colour alone. */
  status?: { label: string; tone?: CardTone };
  changes: Array<{
    field: string; before?: string; after: string;
    /**
     * A LETTER'S FIELD AGAINST THE DEAL'S LAST LETTER, typed (the owner's phone redesign, 10-22; loiWork.ts fieldRow): changed
     * (`before` is what the last letter said, absent when it said nothing), same, blank (still to fill), check (on the page,
     * not from his records). Absent when there is no last letter to compare with.
     */
    state?: "changed" | "same" | "blank" | "check";
  }>;
  /** Who it goes to, by name, and how it reaches them when that is on file (a letter's addressee). */
  to?: { name: string; detail?: string };
  /**
   * Where it went, buttons, not text. `url` opens in a new tab (a document, a file); `link`
   * is an in-app route. `primary` marks the one thing the owner most likely wants next.
   * `icon` is a hint the client maps to its own set.
   */
  links?: Array<{ label: string; url?: string; link?: string; primary?: boolean; icon?: "file" | "download" | "open" | "deal" }>;
  /** Text for the owner to paste somewhere we cannot reach (their own site). */
  copyBlock?: { label: string; text: string };
  actions?: CardAction[];
  /**
   * Boxes to fill what is missing, in the panel. On submit the client says
   * `${say}: <field> <value>, ...` into the conversation, so the fill is one ordinary
   * sentence the model handles like any other. The phone puts that sentence in the composer.
   */
  fill?: { say: string; fields: string[]; current?: Record<string, string>; hints?: Record<string, string> };
  /**
   * The draft loop in the panel. `change`: a box whose text goes into the conversation as
   * `${say}: <what they typed>`. `approve`: one button that says `say` (with `confirm`
   * shown first when set). Both are ordinary sentences the model handles; the phone puts
   * them in the composer.
   */
  change?: { say: string };
  approve?: { label: string; say: string; confirm?: string };
  /**
   * The record this card is about, opened on the right IN PLACE of the card itself. A
   * terms change is about the deal: the owner wants the deal with the change marked, not
   * a summary of the summary. The phone ignores it and shows the card's text and buttons.
   */
  opens?: { deal: number };
  /** The records it shows, typed (CardAbout): a view of a deal read on the way is one. */
  about?: CardAbout;
  /** The document it is, by its kind's look (shared/looks.ts DocLook): its chip's colour and icon on every screen. */
  look?: import("./looks").DocLook;
  /**
   * The round of terms this card records, by its id (the test lane's Flow 2, 10-14): a round withdrawn (op withdraw) marks the card it
   * finds by this id as undone, so a removed round no longer reads "Recorded on the deal" on its panel.
   */
  round?: number;
  /** The change this card records or holds, by its #id (records/change.ts): its own key, never said to him. */
  changeId?: number;
  /**
   * The filed document this card is, by its #id (the desk, 10-14): when a newer copy replaces it, the card is found by
   * this id and marked "Replaced" in place; nothing is deleted. `was`: its status and note before, put back on an undo.
   */
  document?: number;
  was?: { status?: { label: string; tone?: CardTone }; note?: string };
  /** One line under the buttons, what did NOT happen ("Nothing was sent"). */
  note?: string;
  agent?: string;
};

export type ScheduleCard = {
  kind: "schedule";
  title: string;
  subtitle?: string;
  steps: Array<{ when: string; title: string; status?: string; tone?: CardTone }>;
  /** "Thu 11 Sep, 9:00am", the next thing that fires. */
  next?: string;
  actions?: CardAction[];
  agent?: string;
};

export type BlockedCard = {
  kind: "blocked";
  title: string;
  /** What is not connected, an integration name, never a key value. */
  needs: string;
  /** What turning it on would let the crew do. */
  wouldDo: string;
  agent?: string;
};

/**
 * A ranked shortlist of options scored against a requirement.
 *
 * The scoring reply used to be ~40 lines of prose that buried the one thing the broker
 * needed, which options fit and in what order. This is that answer as a card: the verdict
 * and a three-number strip first, the strongest options as scannable rows, and the honest
 * detail (why others were ruled out, where they are) as their own collapsed sections
 * instead of paragraphs glued to the ranking. Chosen over a carousel deliberately: this is
 * a comparison task with no photos, where item #12 must be as reachable as #1, a carousel
 * hides everything past the first slide, which is exactly the ranking we computed.
 */
export type ShortlistCard = {
  kind: "shortlist";
  /** The verdict: "12 of 227 listings fit." */
  title: string;
  subtitle?: string;
  /** The three-number strip: fit / ruled out / priced. */
  stats?: Array<{ value: string; label: string; tone?: CardTone }>;
  /** The ranked options, best first. Only what the row actually stated. */
  properties: Array<{
    rank: number;
    address: string;
    town?: string;
    /** One line: "2,000–9,661 SF · $3.00–$8.00/SF/mo · Triple Net". */
    facts?: string;
    /** Why it ranks here, in two words ("best rate"). A signal, not a sentence. */
    fit?: string;
  }>;
  /** How many rows to show before "show N more". Defaults to 3. */
  shownCount?: number;
  /**
   * FOR THE SIDE PANEL (the owner, 10-07 night: after "what fits", the panel listed only ruled-out buildings).
   * `fits`: every option that fits, in rank order, each with its one line of facts (space, size, rent, basis).
   * `close`: the ones kept that are not a fit, each with what it misses. `short`: the verdict in a few words
   * ("11 of 162 fit"), for a title that is not cut.
   */
  fits?: Array<{ rank: number; address: string; town?: string; facts?: string }>;
  close?: Array<{ address: string; town?: string; facts?: string; misses?: string }>;
  short?: string;
  /** The ruled-out options, structured, an address and the reason, never prose. */
  /**
   * What was excluded, and, separately, what could NOT be checked.
   *
   * `total: 0` used to be the whole story, and it meant two different things: every
   * listing qualified, OR the criteria could not be tested because the export has no
   * column for them. "Wants a showroom" against an export with no showroom column is the
   * second, and the card printed a bare 0. Nothing is missing, so the screen shows
   * nothing, and nothing reads as all clear. `untestable` names the criteria the export
   * could not answer, so 0 can say which it is.
   */
  ruledOut?: { total: number; rows: Array<{ name: string; why: string }>; untestable?: string[] };
  /** Where the listings are, as chips, with an optional caveat line. */
  geography?: { chips: Array<{ label: string; hi?: boolean }>; note?: string };
  links?: Array<{ label: string; url?: string; link?: string; primary?: boolean; icon?: "file" | "download" | "open" | "deal" }>;
  actions?: CardAction[];
  note?: string;
  agent?: string;
};

/**
 * A client's requirement, read back as a card the broker can act on.
 *
 * The read-back used to be a wall of bullets ending in a "Next: …" sentence, understood,
 * but with nothing to press. This is the same facts as a card: the space type up top, the
 * criteria as scannable rows badged must / nice-to-have, what was heard but can't be scored,
 * and, the point, the next moves as BUTTONS (score the options, add a detail), plus the
 * one thing it's waiting on (the right CoStar export), named.
 */
export type RequirementCard = {
  kind: "requirement";
  title: string;
  /** The trade space type, shown as a chip: "Flex · showroom + warehouse". */
  spaceUse?: string;
  /** Layout / business context under the title. */
  subtitle?: string;
  criteria: Array<{ label: string; value?: string; tone: "must" | "nice" }>;
  /** Things heard that cannot be scored yet, as one line. */
  alsoHeard?: string;
  /** The one input that unblocks progress: "your Flex market report". */
  waitingOn?: string;
  actions?: CardAction[];
  agent?: string;
};

/**
 * YOU ASKED FOR A PICTURE, SO YOU SEE THE PICTURE.
 *
 * Every other card in this file describes something in words, which is right for a list
 * of deals and wrong for a poster. Asking Cleo for an open-house flyer returned a
 * sentence and a URL: the owner had to leave the conversation, open a tab and come back
 * to say whether it was any good. For the one part of the product whose whole output is
 * visual, that is the product not showing its work.
 *
 * ## It cannot post anything
 *
 * There is no publish affordance here and there must not be one. Putting a picture in
 * front of somebody is looking; putting it on their Instagram is an outbound act, and
 * every outbound act goes through the `outbound` card's held state and the same approval
 * gate as everything else. A Post button on a preview is exactly how a product starts
 * sending things nobody agreed to.
 *
 * ## `label` is what the image is FOR, never what is in it
 *
 * "Open house, Saturday" tells the owner which one to pick out of four. "A modern living
 * room with natural light" is the prompt we used, which they did not write and do not
 * care about.
 */
export type MediaCard = {
  kind: "media";
  title: string;
  subtitle?: string;
  items: Array<{
    url: string;
    kind?: "image" | "video";
    /** What it is for, in the owner's terms. */
    label?: string;
    /** Accessibility, and the words shown when the file will not load. */
    alt?: string;
  }>;
  /** One line under them, what has NOT happened yet, usually. */
  note?: string;
  links?: Array<{ label: string; url?: string; link?: string; primary?: boolean; icon?: "file" | "download" | "open" | "deal" }>;
  actions?: CardAction[];
  agent?: string;
};

/**
 * Something written, before it is used. A blog post, microsite copy, an email body, a
 * letter of intent.
 *
 * ## `blanks` is the reason this exists, not the text
 *
 * Showing the words would be easy and would repeat the worst bug in the product in a
 * nicer font. We pulled a letter of intent off the live account and measured it: 2,599
 * characters, letterhead present, date and address filled, and FIVE visible placeholders
 *, Premises, Use, Term, Option Period, Base Rate, stored as `status: "ready"`. It reads
 * as finished. It is not sendable. The owner finds out when the other side asks what the
 * rent is.
 *
 * So a draft names what is missing, at the top, in the owner's words, and `why` says what
 * would fill it. Same rule as the provenance design one layer up: a blank stays a blank,
 * and a blank that is not NAMED is worse than one left obviously empty, because the
 * reader's eye slides over it.
 *
 * An EMPTY `blanks` array is a claim: nothing is missing. Do not send `[]` because it was
 * easier than checking, omit the field when nothing checked.
 */
/**
 * WHICH DRAFT A CARD SHOWS, AND WHICH VERSION (the owner's phone redesign, 10-22: a follow-up changes the same card, the old one
 * kept): the draft's #id, its version, and the #id of the version it revises (null for a first one). For the phone to fold an
 * earlier version; never shown as an id.
 */
export type DraftLine = { id: number; version: number; revises: number | null };

export type DraftCard = {
  kind: "draft";
  title: string;
  /** What it is, by its kind's look (shared/looks.ts): its chip's colour and icon on every screen. */
  look?: import("./looks").DocLook;
  /** The draft it shows (drafts table), by id and version. */
  draft?: DraftLine;
  subtitle?: string;
  /** The writing itself, markdown. */
  body: string;
  /** Roughly how long it is, so the owner knows what they are about to read. */
  wordCount?: number;
  /**
   * What is NOT filled, each with the one thing that would fill it. Omitted when nothing
   * was checked; `[]` means checked and nothing is missing.
   */
  blanks?: Array<{ label: string; why: string }>;
  /** One line under it, what has NOT happened. "Nothing has been sent." */
  note?: string;
  links?: Array<{ label: string; url?: string; link?: string; primary?: boolean; icon?: "file" | "download" | "open" | "deal" }>;
  actions?: CardAction[];
  agent?: string;
};

/**
 * Something leaving the building, before or after it went.
 *
 * ## Two states, and the second one matters as much as the first
 *
 * `held` is the approval: who it reaches, what it says, and the two or three things worth
 * checking before it goes. `sent` is the RECEIPT. "Review request sent to 12 tenants" is
 * a thing the owner needs to see once and be able to find again a week later when
 * somebody asks whether it went out. A product that shows an approval and then says
 * nothing has told you half the story.
 *
 * ## Naming the recipients is the point
 *
 * "Send to your lapsed customers" is a number. `to` is people, by name, so the owner can
 * see the one who should not be on the list. Every send that went wrong in this product's
 * history went wrong because nobody could see who was on it. `total` carries the real
 * count when the list is truncated; showing eight of forty and implying it is forty is
 * the same failure in a smaller font.
 *
 * ## The Approve button is an ordinary action
 *
 * It is a `CardAction` like any other: a prompt through the ordinary orchestrator, which
 * stops at the same band-3 gate as every other send. The card does not get a private
 * route to the sender, and there is deliberately no way to add one.
 */
export type OutboundCard = {
  kind: "outbound";
  state: "held" | "sent";
  title: string;
  /** What kind of thing this is: "Review request", "Renewal reminder", "Campaign". */
  what: string;
  /** Who it reaches, by name. Truncate the array, never the truth, see `total`. */
  to: Array<{ name: string; detail?: string }>;
  /** How many there really are, when `to` is a sample. */
  total?: number;
  /** The actual copy, so approving is reading rather than trusting. */
  preview?: string;
  /** The two or three things to check first. Never a wall of caveats. */
  worthALook?: string[];
  /** `sent` only. When it went. */
  sentAt?: string;
  note?: string;
  actions?: CardAction[];
  agent?: string;
};

/**
 * Something that takes time: started, queued, waiting on you, done.
 *
 * One kind rather than four, because they are one thing at different moments and the
 * owner asks the same question of all of them, is it happening, and do you need me.
 *
 *   started   "Getting you found on Google", running now, nothing needed
 *   queued    "Added to your list" / "Added to your reminders", with a `when`
 *   waiting   stopped, and `needsYou` says what would unstick it
 *   done      finished, and `line` says what changed
 *
 * `steps` is what makes this the account manager handing over a PLAN rather than a
 * sentence: "here is what we are doing this month", in order, each with its own state.
 *
 * ⚠️ `state: "done"` is a claim about the world. Only set it when the work actually
 * finished, never when it was merely dispatched, an owner who reads "done" and finds
 * nothing happened stops believing every other card in the product.
 */
export type WorkCard = {
  kind: "work";
  title: string;
  state: "started" | "queued" | "waiting" | "done";
  /** What it will do, or did, in one sentence. */
  line: string;
  /** "by Friday", "every Monday", "in about ten minutes". The owner's clock, not ours. */
  when?: string;
  /** `waiting` only: the one thing that would unstick it. */
  needsYou?: string;
  steps?: Array<{ title: string; state: "started" | "queued" | "waiting" | "done"; when?: string }>;
  note?: string;
  actions?: CardAction[];
  agent?: string;
};

export type TurnCard = ListCard | ReadoutCard | DiffCard | ScheduleCard | BlockedCard | ShortlistCard | RequirementCard | MediaCard | DraftCard | OutboundCard | WorkCard;

export const CARD_KINDS = ["list", "readout", "diff", "schedule", "blocked", "shortlist", "requirement", "media", "draft", "outbound", "work"] as const;

/** Runtime guard for anything read back off a feed row's metadata. */
export function isTurnCard(x: unknown): x is TurnCard {
  const c = x as { kind?: unknown; title?: unknown } | null;
  // parse-only: membership in a typed list of ids, keys or enum values
  return !!c && typeof c === "object" && (CARD_KINDS as readonly string[]).includes(String(c.kind)) && typeof c.title === "string";
}
