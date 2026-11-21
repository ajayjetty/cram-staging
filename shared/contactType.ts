/**
 * WHAT A PERSON IS TO HIM, IN PLAIN WORDS (Stable 1.0 item 1, the owner's check on 36, 10-28: the Customers list showed no type). From
 * typed records only, never a word read: the roles the roles view holds for them (answers.v_contact_roles, 0181: a role on a deal against
 * the deal kind's client role, CLIENT_ROLE; a building they own; a tenancy), a client's search, an open lead, and the kind of contact his
 * business set (customers.contactType). Which word their roles make is this rule's alone; the roles are the view's. One rule for the
 * list's word, its filter, the card, the web and the phone. Pure.
 */
export const CONTACT_TYPES = ["client", "prospect", "past client", "landlord", "tenant", "listing broker", "vendor"] as const;
export type ContactType = (typeof CONTACT_TYPES)[number];

/**
 * THE TYPED HOOK FOR THE BROKERS LIST (brokers-1024): the types that move to Brokers when it ships. Nothing reads it yet; the list
 * keeps them until then.
 */
export const MOVES_TO_BROKERS: readonly ContactType[] = ["listing broker"];

/** One role a person holds, as typed on its record. */
export type RoleFact =
  | { on: "deal"; role: string; clientRole: string | null; ended: boolean }
  | { on: "search"; open: boolean }
  | { on: "building" }
  | { on: "tenancy" }
  | { on: "lead"; open: boolean };

/** The broker's roles a deal party row holds for a broker on the other side of a deal. */
const BROKER_ROLES = ["co_broker"];
/** The kind of contact his business set, as the type it is (customers.contactType, 0114): only these words, by equality. */
const KIND_AS_TYPE: Record<string, ContactType> = { client: "client", lead: "prospect", prospect: "prospect", broker: "listing broker", vendor: "vendor", landlord: "landlord", tenant: "tenant" };

/**
 * The one word, first that holds: a client (the client's role on an open deal, or an open search), a prospect (a listing's prospect,
 * an open lead), a past client (the client's role on deals that ended only), a landlord (a landlord on a deal, a building they own),
 * a tenant (a tenancy), a listing broker, a vendor; else the kind his business set; else none (no word shown).
 */
export function contactTypeOf(roles: readonly RoleFact[], kind: string | null | undefined): ContactType | null {
  const deal = roles.filter((r): r is Extract<RoleFact, { on: "deal" }> => r.on === "deal");
  const asClient = deal.filter((r) => r.clientRole != null && r.role === r.clientRole);
  if (asClient.some((r) => !r.ended) || roles.some((r) => r.on === "search" && r.open)) return "client";
  if (deal.some((r) => r.role === "prospect" && !r.ended) || roles.some((r) => r.on === "lead" && r.open)) return "prospect";
  if (asClient.length) return "past client";
  if (deal.some((r) => r.role === "landlord") || roles.some((r) => r.on === "building")) return "landlord";
  if (roles.some((r) => r.on === "tenancy")) return "tenant";
  if (deal.some((r) => BROKER_ROLES.indexOf(r.role) >= 0)) return "listing broker";
  if (deal.some((r) => r.role === "vendor")) return "vendor";
  const k = String(kind ?? "").trim().toLowerCase();
  return KIND_AS_TYPE[k] ?? null;
}
