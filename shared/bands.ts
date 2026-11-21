/**
 * How much the owner is asked.
 *
 * The firm's own words for what they want: "I'd rather review a document than have to
 * populate it." Review, not populate, and not supervise either. An approval on every
 * step is the fastest way to make somebody stop using a product, and an approval
 * everybody rubber-stamps is worse than none at all, because it launders the decision
 * while looking like control.
 *
 * So work sits in one of three bands, and the band is decided by what happens if it goes
 * wrong, never by what kind of task it is.
 *
 *   Band 1, just do it.        Reversible, internal, nobody outside the firm sees it.
 *                              Runs silently and appears in the activity log.
 *
 *   Band 2, review not block.  Something was produced and is waiting to be looked at.
 *                              Nothing has left. The next piece of work carries on.
 *
 *   Band 3, stop and ask.      Irreversible, or a third party sees it. Holds.
 *
 * Band 2 is the one that did not exist before, and it is most of what used to wait for a
 * yes. A filled contract does not need permission; it needs reading. The difference is
 * that band 2 never blocks the work behind it.
 */

export type Band = 1 | 2 | 3;

/**
 * Everything that can happen, and how much it is allowed to bother the owner.
 *
 * Adding a row is a decision somebody defends. A test fails if a band 3 action is not in
 * the terminal approval list, because those two lists describe the same thing and drift
 * between them is how a hold point appears that nobody argued for.
 */
export type BandRow = {
  band: Band;
  why: string;
  /**
   * The owner's own sentence asking for it ("publish it", "post it") IS the yes, once they
   * have seen the draft, so the chat gate runs it instead of holding it (Bug 53, decided by
   * the owner 09-27). Without this the gate held every call and held the yes on the next
   * turn as well, so the website could never go live from the chat. Still band 3, still a
   * terminal approval.
   */
  sentenceIsTheYes?: true;
  /**
   * The tools that make or change what this one publishes. When one of them ran in the SAME
   * turn ("build my website and publish it"), the owner has not seen the draft: it is shown
   * once and held, and their next yes runs it.
   */
  makers?: string[];
  /**
   * IT SPENDS MONEY (Improvement 34, the owner's decision through the desk 09-30): a paid
   * lookup. Claude decides to call it; the call is held like a send and runs only on the
   * owner's yes. It replaced word gates that refused the call unless the sentence matched a
   * pattern. Every path holds it: the chat and goal steps by band 3, the autopilot by this.
   */
  spendsMoney?: true;
};

export const BANDS: Record<string, BandRow> = {
  // The generated door that edits any record. It holds for the owner's yes, inside the tool, only a
  // change that reaches outside (or writes a file's reading), by the one policy (shared/gatedActions.ts)
  // from each op's declared effect, and says exactly what will change. Band 3 here would ask twice.
  query_records: { band: 1, why: "Lists, counts and totals the owner's own records. Writes nothing" },
  change_record: { band: 1, why: "Holds a change that reaches outside for a yes; his own records change at once, with undo" },
  // Horizontal publishes and sends. Classified here because the model can now call them
  // directly: before the tool-calling front door these were only reachable through a
  // planner that held them itself, so the table never needed rows for them.
  // Paid lookups: held for the owner's yes, like a send (Improvement 34).
  draft_partner_pitch: { band: 2, why: "Drafts a pitch to one business and parks it for the owner to read. Nothing is sent" },
  operator_handoff: { band: 2, why: "Filed on the owner's own list for them to action; nobody on our side sees it yet (Bug 85)" },
  // Band 1. Nothing outside the firm can see any of it.
  read_document: { band: 1, why: "Reading changes nothing" },
  extract_text: { band: 1, why: "Reading changes nothing" },
  index_content: { band: 1, why: "Internal, and rebuildable at any time" },
  compute_figures: { band: 1, why: "Arithmetic over records the firm already holds" },
  enrich_address: { band: 1, why: "Public data against a record they already have" },
  file_note: { band: 1, why: "Reversible, and only the firm sees it" },
  compliance_check: { band: 1, why: "A check that produces a finding, not an action" },

  // Band 2. Produced and waiting. The owner reads it when they get to it.
  draft_document: { band: 2, why: "Written and sitting in review. It has not gone anywhere" },
  fill_contract: { band: 2, why: "Their signature is the gate, not ours. They read it first" },
  compose_survey: { band: 2, why: "A document to check, not a decision to make" },
  flag_confidential: { band: 2, why: "Something private may have got in. Worth a look, not a halt" },
  flag_compliance: { band: 2, why: "Wording to reconsider before it is used anywhere" },
  read_application: { band: 2, why: "A screening decision is theirs, and only theirs" },
  client_feedback: { band: 2, why: "An answer from outside about something already sent. Reading it is the job" },


  // ── The other 47 ────────────────────────────────────────────────────────────
  //
  // Forty-seven of the sixty-three actions the model can call had no band at all, and
  // "unclassified" meant two different things depending on which code asked. `bandOf()`
  // answered 3, treat it as if it leaves the building. The chat gate reads
  // `BANDS[name]?.band === 3`, which for a missing row is undefined, so it ran freely.
  // The chat path is the one that runs, so tools that genuinely reach customers were
  // never held: the reminder ladder, the booking funnel, the review wall.
  //
  // Read from what each one DOES, in the catalogue, not from its name. Where the
  // description left it genuinely unclear, the SAFER band was chosen: a wrong band 3
  // costs the owner a confirmation, a wrong band 1 sends something to their customer.

  // Reading. Nothing moves.

  // Writing, but only inside the firm. Reversible, and nobody outside sees it.
  // Unlisted, it fell to band 3 and was held for a yes with no words (the realtor's account, 10-12, #65): a company tied
  // to a client in his own contacts, from what he said. Nothing is sent.
  update_knowledge_base: { band: 1, why: "What the product knows about them. Internal" },
  update_record: { band: 1, why: "Correcting a record they already own, and it says what changed" },

  // Produced and waiting to be read. Nothing has left.

  // Someone outside the firm sees it, or it cannot be taken back.

  // Band 3. Someone outside the firm sees it, or it cannot be taken back.
  schedule_send: { band: 3, why: "Scheduling IS the irreversible act" },
  publish_live_page: { band: 3, why: "The public can read it" },

  // ── The real-estate module's own tools ──────────────────────────────────────
  //
  // The completeness test read only the horizontal catalogue, so 22 of the module's 29
  // tools had no row and the chat gate ran them without a word. Classified from what each
  // handler does. None is band 3: in the chat loop a band 3 tool is held on EVERY call,
  // including the one after the owner's yes, so a band 3 row here would make it unreachable
  // from chat. The two that can reach a person (a vendor, a tenant) only ever DRAFT and
  // hold; the one that fires a hold is approve_send, which carries its own gate.

  // Reading. Nothing moves.

  // Writing, inside the firm.

  // Produced and waiting to be read. Nothing has left.

};

/**
 * Whether the chat holds this call (Bug 53). Every band 3 call is held, except one whose
 * row says the owner's own sentence is the yes, and then only when nothing that made or
 * changed its draft ran earlier in the same turn.
 */
/**
 * A CAPABILITY'S ROW IS MADE FROM ITS DECLARATION (server/capabilities/define.ts, its tier and how it waits for his yes),
 * put here by its name when it is declared: no hand row for it above.
 */
export function registerBand(action: string, row: BandRow): void {
  BANDS[action] = row;
}

export function holdsInChat(action: string, ranThisTurn: string[], ownerTurn = false): boolean {
  const row = BANDS[action];
  if (row?.band !== 3) return false;
  // The owner's sentence is the yes only in the owner's own chat turn: a goal step, the
  // autopilot or a job has no person behind it and is held as before.
  if (!row.sentenceIsTheYes || !ownerTurn) return true;
  return (row.makers ?? []).some((m) => ranThisTurn.includes(m)); // parse-only: membership in a typed list, our own keys or ids
}

export function bandOf(action: string): Band {
  return BANDS[action]?.band ?? 3;
}

export function whyBand(action: string): string {
  return BANDS[action]?.why ?? "Not classified, so treated as if it leaves the building";
}

