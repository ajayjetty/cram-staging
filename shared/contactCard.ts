/**
 * A PERSON'S CARD AS THE SCREENS DRAW IT (Stable 1.0 item 1, 10-28): built by the server from his records (server/contactCard.ts),
 * drawn by the web's Customers and Clients panels and the phone's person screen. Plain words and figures only; a section with no
 * line is not sent.
 */
import type { ContactType } from "./contactType";

/** One line: its words, a line under them, a word at the right, the deal it opens, the page it opens, a word that needs his eye. */
export type CardLine = { text: string; detail?: string; right?: string; dealId?: number; url?: string; flag?: string };
export type CardSectionKey = "who" | "permission" | "requirements" | "deals" | "tasks" | "documents" | "history";
export type CardSection = { key: CardSectionKey; title: string; lines: CardLine[] };
/** asks: what he can ask about them (asksOf), chosen on the server so the web and the phone offer the same. */
export type ContactCard = { id: number; name: string; type: ContactType | null; subtitle: string; sections: CardSection[]; asks: string[] };

/**
 * WHAT HE CAN ASK ABOUT THEM (Stable 1.0 item 1, the desk 10-28: the evaluation's own asks in place of "When did X last come in?", "Send X
 * the current offer" and "Who else is like X?"), chosen by what the card holds, from his records: a client, "Catch me up on X" and "Quick
 * handoff on X"; each open deal they are on, "What's holding up <deal>?"; anyone else, "Catch me up on X". Each once, in that order. Pure.
 */
export function asksOf(card: Omit<ContactCard, "asks">): string[] {
  const deals = card.sections.find((s) => s.key === "deals")?.lines.filter((l) => l.dealId) ?? [];
  const out = [
    `Catch me up on ${card.name}`,
    ...(card.type === "client" ? [`Quick handoff on ${card.name}`] : []),
    ...deals.map((d) => `What's holding up ${d.text}?`),
  ];
  return Array.from(new Set(out));
}
