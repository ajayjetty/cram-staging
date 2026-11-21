/**
 * The property flyer, one page, the thing a broker hands out at a tour, emails to a
 * prospect list, or pins to a listing.
 *
 * Brokers build these in Gamma today, which means a separate tool, a
 * separate login, and re-typing facts that already exist. This is the single highest
 * FREQUENCY document in his week even though the memorandum is the heaviest, so it
 * is the one that most often makes him the glue between systems.
 *
 * Shares everything: the deliverables table, the share link, the PDF pass, the voice
 * profile, the publish gate, and the media library for photographs. The only new
 * things here are a one-page layout and a much shorter piece of prose.
 */
import { invokeLLM } from "../../_core/llm";
import { formatVoiceProfile, voiceProfileOf, type VoiceColumns } from "../../voiceProfile";
import { FAIR_HOUSING_RULES } from "../../fairHousing";
import { fmtInt } from "./offeringMemorandum";

export type FlyerPurpose = "for_lease" | "for_sale";

export type FlyerHighlight = { label: string; value: string };

export type FlyerInputs = {
  propertyName: string;
  address: string;
  purpose?: FlyerPurpose | null;
  /** "1,238 SF available", "$66.00 /SF/YR", kept as the broker writes them. */
  askingPrice?: string | null;
  availableSf?: string | null;
  propertyType?: string | null;
  /** Bullet features: "Ground-floor storefront", "Two parking stalls". */
  features?: string[];
  /** Extra facts for the sidebar: year built, zoning, parking ratio. */
  highlights?: FlyerHighlight[];
  /** mediaAssets ids. The hero is the first; up to three more sit below. */
  photoAssetIds?: number[];
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  licenseNumber?: string | null;
  notes?: string | null;
  /** Bullet lines he had left off, exactly as listed, kept so the flyer made again leaves them off too (#3743). */
  leaveOff?: string[];
};

export type FlyerSections = {
  /**
   * The text the publish gate reads before this is published. Declared here, never
   * guessed at: a gate that read the whole document would flag the firm's own standing
   * clauses and be switched off within a week. See server/deliverables/publish.ts.
   */
  checkText: string;
  headline: string;
  /** Lease or sale as the records say it; null when nothing on file says which (Rule 4: never taken as a lease). */
  purpose: FlyerPurpose | null;
  propertyName: string;
  address: string;
  blurb: string;
  facts: FlyerHighlight[];
  features: string[];
  photoAssetIds: number[];
  contact: { name: string | null; phone: string | null; email: string | null; licenseNumber: string | null };
};

export const PURPOSE_LABEL: Record<FlyerPurpose, string> = {
  for_lease: "For Lease",
  for_sale: "For Sale",
};
/** The badge's words, "For Lease" or "For Sale"; "" when neither is on file. Pure. */
export const purposeSaid = (p: FlyerPurpose | null | undefined): string => (p ? PURPOSE_LABEL[p] : "");

/** The facts strip, built only from what the broker actually supplied. */
export function flyerFacts(i: FlyerInputs): FlyerHighlight[] {
  const out: FlyerHighlight[] = [];
  if (i.availableSf?.trim()) out.push({ label: "Available", value: i.availableSf.trim() });
  if (i.askingPrice?.trim()) {
    out.push({ label: i.purpose === "for_sale" ? "Price" : "Rate", value: i.askingPrice.trim() });
  }
  if (i.propertyType?.trim()) out.push({ label: "Type", value: i.propertyType.trim() });
  for (const h of i.highlights ?? []) {
    if (h?.label?.trim() && h?.value?.trim()) out.push({ label: h.label.trim(), value: h.value.trim() });
  }
  return out;
}

/**
 * A FLYER MADE AGAIN, WITH HIS WORDS AND ITS COPY NOW (the test lane's long flyer, 10-15: "Make the headline shorter" sent
 * the writer the first prompt byte for byte, so "shorter" never reached it and the blurb was written again). The writer
 * reads his words and says which parts it changed; a part it did not name is kept exactly as it was.
 */
export type FlyerAgain = { headline: string; blurb: string; said: string };

export function buildFlyerPrompt(
  biz: { name: string } & VoiceColumns,
  inputs: FlyerInputs,
  facts: FlyerHighlight[],
  again?: FlyerAgain | null,
): string {
  const voice = voiceProfileOf(biz);
  const purpose = purposeSaid(inputs.purpose) || "not on file";
  const lines = [
    `Property: ${inputs.propertyName || "not on file"}`,
    `Address: ${inputs.address}`,
    `Offering: ${purpose}`,
    ...facts.map((f) => `${f.label}: ${f.value}`),
    ...(inputs.features ?? []).filter(Boolean).map((f) => `Feature: ${f}`),
    ...(inputs.notes?.trim() ? [`Broker notes: ${inputs.notes.trim()}`] : []),
  ];

  return `Write the copy for a ONE-PAGE commercial property flyer from ${biz.name}.

VERIFIED FACTS: use these and nothing else:
${lines.join("\n")}
${voice ? `\n${formatVoiceProfile(voice)}\n` : ""}
Write:
1. HEADLINE: at most 8 words. Name this property or its street and say the one thing that makes it worth a call. Never open with puffery like premier, prestigious, stunning, unparalleled, exceptional or state-of-the-art.
2. BLURB: at most 70 words. What the space is, said from the facts above and nothing else. A flyer is read standing up, so it must land in one pass.

RULES:
- State only the facts given above. Invent no dimension, rate, date, feature or claim.
- Never name a use, a tenant type, an industry or a feature that is not written in the facts above. With no uses in the facts, write no uses at all: a property type on its own names no uses.
- The size of the space is the Available line above, and only that. With no Available line, say no size.
- Fewer facts make a shorter blurb. Never fill the word count with anything not in the facts.
- Describe the PROPERTY, never the kind of person who should occupy it.
- No guarantees about returns, traffic or timelines.
- No bracketed placeholders. No em or en dashes. No bullet points inside the blurb.
- Do not repeat the address in the blurb. It is already printed above it.
${again ? `
THIS FLYER IS BEING MADE AGAIN. Its copy now:
HEADLINE: ${again.headline}
BLURB: ${again.blurb}
The owner's words: "${again.said}"
Change only the part his words ask you to change, and any part that states a fact differing from the verified facts above. Return every other part exactly as it is now. In "changed", name each part you changed ("headline", "blurb"); [] when you changed neither.

Respond with ONLY a JSON object, no code fences:
{"headline": "...", "blurb": "...", "changed": ["..."]}` : `
Respond with ONLY a JSON object, no code fences:
{"headline": "...", "blurb": "..."}`}`;
}

export function parseFlyerProse(raw: string): { headline: string; blurb: string; changed?: string[] } | null {
  if (!raw) return null;
  // parse-only: code fences around JSON
  const text = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    const o = JSON.parse(text.slice(start, end + 1));
    const blurb = typeof o.blurb === "string" ? o.blurb.trim() : "";
    const headline = typeof o.headline === "string" ? o.headline.trim() : "";
    if (!blurb || !headline) return null;
    // Whole, never cut mid-word (the desk's order 6, the owner's go, 10-14): a page shows the whole of what it says, or leaves the item off.
    const changed = Array.isArray(o.changed) ? o.changed.map((x: unknown) => String(x ?? "").trim().toLowerCase()) : undefined;
    return { headline, blurb, ...(changed ? { changed } : {}) };
  } catch {
    return null;
  }
}

export async function composeFlyer(
  biz: { id?: number; name: string; phone?: string | null; email?: string | null } & VoiceColumns,
  inputs: FlyerInputs,
  again?: FlyerAgain | null,
): Promise<FlyerSections> {
  const purpose: FlyerPurpose | null = inputs.purpose ?? null;
  const facts = flyerFacts(inputs);

  // THE WRITER GETS THE TYPED FACTS ONLY (the owner, 10-16): no notes. A note matched by its words and handed over as
  // "standing notes, which outrank your own judgement" put the building's 6,000 SF on Suite A's flyer (#3801).
  // The headline and the blurb are Claude's to write. A failed call throws as it is, and a
  // reply without them is an error too: a flyer missing its copy is never built.
  const res = await invokeLLM({ factsOnly: true,
    messages: [{ role: "system", content: FAIR_HOUSING_RULES }, { role: "user", content: buildFlyerPrompt(biz, inputs, facts, again) }],
  } as any);
  const raw = ((res as any)?.choices?.[0]?.message?.content ?? "") as string;
  const parsed = parseFlyerProse(raw);
  if (!parsed) {
    throw new Error(`The flyer was not made: Claude's reply had no headline and blurb. Its reply was: ${raw.trim().slice(0, 300) || "(empty)"}`);
  }
  // Made again: a part the writer did not name as changed is the earlier copy, word for word. A reply that names none
  // of its changes is an error too, never read as "changed everything".
  if (again && !parsed.changed) {
    throw new Error(`The flyer was not made again: Claude's reply did not say which parts it changed. Its reply was: ${raw.trim().slice(0, 300) || "(empty)"}`);
  }
  const prose = again ? {
    // parse-only: the model's typed list of changed fields
    headline: parsed.changed!.includes("headline") ? parsed.headline : again.headline,
    // parse-only: the model's typed list of changed fields
    blurb: parsed.changed!.includes("blurb") ? parsed.blurb : again.blurb,
  } : parsed;

  // Each feature whole, every one.
  const features = (inputs.features ?? []).filter((f) => f?.trim()).map((f) => f.trim());

  // What the gate should read: our prose, plus the owner's own feature bullets, which
  // are marketing copy they typed. The violation on a flyer usually arrives in a bullet
  // somebody wrote in a hurry. See server/deliverables/publish.ts.
  const checkText = [prose.headline, prose.blurb, ...features].filter(Boolean).join("\n");

  return {
    headline: prose.headline,
    purpose,
    propertyName: inputs.propertyName,
    address: inputs.address,
    blurb: prose.blurb,
    facts,
    features,
    photoAssetIds: inputs.photoAssetIds ?? [],
    contact: {
      name: inputs.contactName?.trim() || null,
      phone: inputs.contactPhone?.trim() || biz.phone || null,
      email: inputs.contactEmail?.trim() || biz.email || null,
      licenseNumber: inputs.licenseNumber?.trim() || null,
    },
    checkText,
  };
}

export { fmtInt };
