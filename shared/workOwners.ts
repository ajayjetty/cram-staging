/**
 * Who does what, in one place, with the reason written down.
 *
 * This file exists because of a mistake. The real estate documents were all signed by
 * Theo, who does search visibility, for no better reason than that his agent type already
 * existed in the database and I needed a value. Nobody chose that. It was never written
 * down, and it was only found because the owner asked.
 *
 * So every kind of work now declares its owner HERE, with a one line reason, and the code
 * that posts a receipt looks it up rather than typing a name. A wrong owner is then a
 * visible line in a small file instead of a string buried in a handler.
 *
 * Two rules, from the owner:
 *
 *   The same ten serve EVERY industry. Maya makes the flyer whether it is a restaurant or
 *   a brokerage; what differs is the brain she reads. Never invent a parallel roster per
 *   vertical.
 *
 *   Only a genuinely new KIND OF JOB gets a new person, never a new industry. The test is
 *   simple: does one of the ten already do this sort of work anywhere? Then it is theirs.
 */
import type { CrewMemberId } from "./crew";

export type WorkOwner = {
  /** The crew member, or null when no existing role honestly covers it. */
  owner: CrewMemberId | null;
  /** The agentType written on the receipt. Must be one the owner actually claims. */
  agentType: string;
  /** Why this person. One line. If it is hard to write, the owner is probably wrong. */
  because: string;
  /** Required when owner is null: what decision is outstanding. */
  blockedOn?: string;
};

export const WORK_OWNERS = {
  // ── Marketing pieces. A flyer is a flyer in any industry. ────────────────────
  property_flyer: {
    owner: "maya", agentType: "marketer",
    because: "A flyer is a marketing piece, and marketing pieces are Maya's in every industry.",
  },
  offering_memorandum: {
    owner: "maya", agentType: "marketer",
    because: "The package that markets a building to a buyer. Longer than a flyer, same job.",
  },

  // ── Numbers. Anything the owner would check against a statement. ─────────────
  opinion_of_value: {
    owner: "ivy", agentType: "analyst",
    because: "A valuation is arithmetic over comparable sales. Ivy owns the numbers.",
  },
  monthly_landlord_report: {
    owner: "ivy", agentType: "analyst",
    because: "Rent collected, spend, what is left. A statement, which is Ivy's work.",
  },

  // ── Admin. The file, the record, the running of the account. ─────────────────
  intake: {
    owner: "jett", agentType: "account_manager",
    because: "Turning a pile of material into a record is account admin before it is anything else.",
  },
  deal_opened: {
    owner: "jett", agentType: "account_manager",
    because: "Jett runs the account, and an engagement is the account's unit of work.",
  },
  deal_terms_recorded: {
    owner: "jett", agentType: "account_manager",
    because: "Keeping the record of what was agreed is account management.",
  },
  note_captured: {
    owner: "jett", agentType: "account_manager",
    because: "Remembering what the owner told us is Jett's, who holds the account.",
  },
  task_captured: {
    owner: "jett", agentType: "account_manager",
    because: "Holding the owner's list and briefing them on it is Jett's stated job.",
  },

  // ── Open questions. Deliberately unassigned rather than quietly defaulted. ───
  availability_report: {
    owner: "wren", agentType: "research",
    because: "Comparing options against what a client asked for, which is Wren's whole job in any trade.",
  },
  letter_of_intent: {
    owner: "reed", agentType: "contracts",
    because: "Filling somebody's own form from agreed terms. The same job as a work authorisation or a pay application.",
  },
  contract_addendum: {
    owner: "reed", agentType: "contracts",
    because: "Recording agreed changes onto a contract already in place. Filling a form from agreed terms, like the letter of intent.",
  },
  template_saved: {
    owner: "reed", agentType: "contracts",
    because: "Reading a form to find its blanks is the first half of filling it, so it belongs to whoever fills it.",
  },
  owner_review: {
    owner: "jett", agentType: "account_manager",
    because: "A client's answer about work already sent is the account's conversation, which Jett holds.",
  },
} as const satisfies Record<string, WorkOwner>;

export type WorkKind = keyof typeof WORK_OWNERS;

/** The agentType to write on a receipt. Never type one by hand. */
export function agentTypeFor(kind: WorkKind): string {
  return WORK_OWNERS[kind].agentType;
}

