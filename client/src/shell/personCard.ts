/**
 * A PERSON'S CARD IN THE PANEL (Stable 1.0 item 1, 10-28): the sections the server built (server/contactCard.ts), each under its
 * title, in its order; nothing added or left out here. The Customers and Clients places both open a person this way.
 */
import type { ContactCard } from "@shared/contactCard";
import type { PanelContent } from "./Panel";

export function personRows(card: ContactCard): NonNullable<PanelContent["rows"]> {
  return card.sections.flatMap((s) => [
    { name: s.title, heading: true },
    ...s.lines.map((l) => ({ name: l.text, ...(l.detail ? { meta: l.detail } : {}), ...(l.right ? { right: l.right } : {}), ...(l.url ? { href: l.url } : {}), ...(l.flag ? { flag: l.flag } : {}) })),
  ]);
}

/** The deals the card names, each a button opened in the panel by the shell. */
export function personLinks(card: ContactCard): NonNullable<PanelContent["links"]> {
  return card.sections.flatMap((s) => s.lines).flatMap((l) => (l.dealId ? [{ label: l.text, link: `/deals/${l.dealId}` }] : []));
}
