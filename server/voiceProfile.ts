/**
 * The voice profile, the Identity pillar of the Brain (PLAN-brain.md, B1).
 *
 * HOW THE BUSINESS SOUNDS, as structured data: tone, phrases to use and avoid, who
 * they're talking to, claims that must never appear, how they sign off, plus
 * LESSONS harvested every time the owner hand-edits a draft before approving (the
 * single most honest signal of voice we will ever get).
 *
 * Division of labour with what already exists:
 *  - `knowledgeBase`/`crewMemory` = WHAT is true about the business (facts).
 *  - `imageStyleMemory`/`brandStyleNotes` = how the business LOOKS (visual).
 *  - `voiceProfile` (this file) = how the business SOUNDS (words).
 *
 * Injection is opt-in by absence: a business with no profile renders no block and
 * every prompt reads exactly as before, same pattern as crewMemory.
 *
 * KEPT TYPED (0045; was one JSON column): each part is a column of the business (voiceTone, voicePhrasesUse,
 * voicePhrasesAvoid, voiceAudience, voiceForbiddenClaims, voiceSignoff, voiceLessons, voiceUpdatedAt). voiceProfileOf reads
 * them back into a profile; voiceColumns is what a write sets.
 */
import { invokeLLM } from "./_core/llm";
import { updateBusiness } from "./db";

export interface VoiceProfile {
  /** 3-5 adjectives, e.g. ["warm", "direct", "a little playful"]. */
  tone: string[];
  /** Words/phrases that sound like them. */
  phrasesUse: string[];
  /** Words/phrases that never sound like them ("synergy", "valued customer"). */
  phrasesAvoid: string[];
  /** Who they're talking to, one line. */
  audience: string;
  /** Claims that must never appear (guarantees, medical promises, discounts…). */
  forbiddenClaims: string[];
  /** How they sign off ("- Maria & the team"). Empty = no preference. */
  signoff: string;
  /** Lessons learned from the owner's own edits, newest last. */
  lessons: string[];
  updatedAt: string;
}

// Every item and every lesson kept whole (the owner's rule 1: nothing cuts what the model reads).
function cleanList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is string => typeof x === "string" && !!x.trim())
    .map(x => x.trim());
}

/** Validate anything (jsonb from the DB, LLM output) into a VoiceProfile, or null. */
export function parseVoiceProfile(raw: unknown): VoiceProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const tone = cleanList(o.tone);
  if (tone.length === 0) return null; // tone is the spine; without it there is no profile
  return {
    tone,
    phrasesUse: cleanList(o.phrasesUse),
    phrasesAvoid: cleanList(o.phrasesAvoid),
    audience: typeof o.audience === "string" ? o.audience.trim() : "",
    forbiddenClaims: cleanList(o.forbiddenClaims),
    signoff: typeof o.signoff === "string" ? o.signoff.trim() : "",
    lessons: cleanList(o.lessons),
    updatedAt: typeof o.updatedAt === "string" ? o.updatedAt : new Date().toISOString(),
  };
}

/** The voice's parts as the business row keeps them (0045). */
export type VoiceColumns = {
  voiceTone?: string[] | null; voicePhrasesUse?: string[] | null; voicePhrasesAvoid?: string[] | null; voiceAudience?: string | null;
  voiceForbiddenClaims?: string[] | null; voiceSignoff?: string | null; voiceLessons?: string[] | null; voiceUpdatedAt?: Date | string | null;
};

/** The business's voice from its columns, or null when it has no tone (no profile). Pure. */
export function voiceProfileOf(biz: VoiceColumns): VoiceProfile | null {
  return parseVoiceProfile({
    tone: biz.voiceTone ?? [], phrasesUse: biz.voicePhrasesUse ?? [], phrasesAvoid: biz.voicePhrasesAvoid ?? [], audience: biz.voiceAudience ?? "",
    forbiddenClaims: biz.voiceForbiddenClaims ?? [], signoff: biz.voiceSignoff ?? "", lessons: biz.voiceLessons ?? [],
    updatedAt: biz.voiceUpdatedAt ? new Date(biz.voiceUpdatedAt).toISOString() : undefined,
  });
}

/** What a write of the voice sets: each part in its column. Pure. */
export function voiceColumns(p: VoiceProfile) {
  return {
    voiceTone: p.tone, voicePhrasesUse: p.phrasesUse, voicePhrasesAvoid: p.phrasesAvoid, voiceAudience: p.audience || null,
    voiceForbiddenClaims: p.forbiddenClaims, voiceSignoff: p.signoff || null, voiceLessons: p.lessons, voiceUpdatedAt: new Date(p.updatedAt),
  };
}

/** The prompt block every generator sees. Reads as rules, not as decoration. */
export function formatVoiceProfile(p: VoiceProfile): string {
  const lines = [`VOICE (write ALL copy in this business's own voice):`, `- Tone: ${p.tone.join(", ")}`];
  if (p.audience) lines.push(`- Speaking to: ${p.audience}`);
  if (p.phrasesUse.length) lines.push(`- Sounds like them: ${p.phrasesUse.join(" · ")}`);
  if (p.phrasesAvoid.length) lines.push(`- Never sounds like them: ${p.phrasesAvoid.join(" · ")}`);
  if (p.forbiddenClaims.length) lines.push(`- NEVER claim: ${p.forbiddenClaims.join(" · ")}`);
  if (p.signoff) lines.push(`- Sign-off: ${p.signoff}`);
  if (p.lessons.length) lines.push(`- Lessons from the owner's own edits:\n${p.lessons.map(l => `    • ${l}`).join("\n")}`);
  return lines.join("\n");
}

// ─── Generation ─────────────────────────────────────────────────────────────────

type BizLike = {
  id: number;
  name: string;
  industry?: string | null;
  knowledgeBase?: string | null;
  websiteSummary?: string | null;
  brandStyleNotes?: string | null;
};

export function buildGeneratePrompt(biz: BizLike, recentCopy: string[]): string {
  const samples = recentCopy
    .filter(Boolean)
    .map((c, i) => `Sample ${i + 1}:\n${c}`)
    .join("\n\n");
  return `Distill a VOICE PROFILE for ${biz.name}${biz.industry ? ` (${biz.industry})` : ""}, how this specific business sounds when it writes to its customers.

What we know about them:
${biz.websiteSummary ? `Website summary: ${biz.websiteSummary}\n` : ""}${biz.knowledgeBase ? `Notes: ${biz.knowledgeBase}\n` : ""}${biz.brandStyleNotes ? `Owner's style notes: ${biz.brandStyleNotes}\n` : ""}${samples ? `\nCopy they have approved before:\n${samples}` : ""}

RULES:
1. Describe THIS business, not a generic business. Every item must be defensible from the material above.
2. tone: 3-5 lowercase adjectives. audience: one concrete line.
3. phrasesUse/phrasesAvoid: short, real phrases (avoid list should include generic marketing filler a business like this would hate).
4. forbiddenClaims: only what the material implies must never be said (regulated claims, guarantees, discounts they never run). Empty array when unsure, never invent.
5. signoff: only if the material shows one, else "".

Respond with ONLY a JSON object, no code fences:
{"tone": [], "phrasesUse": [], "phrasesAvoid": [], "audience": "", "forbiddenClaims": [], "signoff": ""}`;
}

/** The profile Claude distilled. A failed call or an unusable answer throws its direct error (the owner, 10-05). */
export async function generateVoiceProfile(biz: BizLike, recentCopy: string[]): Promise<VoiceProfile> {
  const res = await invokeLLM({ factsOnly: true,
    messages: [{ role: "user", content: buildGeneratePrompt(biz, recentCopy) }],
  } as any);
  const raw = String((res as any)?.choices?.[0]?.message?.content ?? "").trim();
  if (!raw) throw new Error(`The voice profile was not distilled: the AI returned no text (stop reason: ${(res as any)?.choices?.[0]?.finish_reason ?? "none"}).`);
  const text = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""); // parse-only: a JSON code fence
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  let parsed: unknown = null;
  if (start !== -1 && end > start) {
    try { parsed = JSON.parse(text.slice(start, end + 1)); }
    catch (e) { throw new Error(`The voice profile was not distilled: the AI's answer was not valid JSON (${(e as Error).message}): ${raw.slice(0, 200)}`); }
  }
  const profile = parseVoiceProfile(parsed);
  if (!profile) throw new Error(`The voice profile was not distilled: the AI's answer held no tone (${raw.slice(0, 200)}).`);
  return profile;
}

// ─── Lessons from the owner's own edits ─────────────────────────────────────────

/** Worth learning from? Both sides real, actually different, not a tiny tweak. */
export function editWorthLearning(before: string, after: string): boolean {
  if (!before?.trim() || !after?.trim()) return false;
  const a = before.trim();
  const b = after.trim();
  if (a === b) return false;
  // A handful of characters changed is a typo fix, not a voice statement.
  if (Math.abs(a.length - b.length) < 15 && a.slice(0, 40) === b.slice(0, 40)) return false;
  return true;
}

/**
 * Fire-and-forget: compare the crew's draft
 * with what the owner actually approved, distill ONE lesson, append it. Never
 * throws, never blocks the mutation that called it.
 */
export async function captureToneLesson(
  biz: { id: number; name: string } & VoiceColumns,
  before: string,
  after: string,
): Promise<void> {
  try {
    if (!editWorthLearning(before, after)) return;
    const res = await invokeLLM({
      messages: [{
        role: "user",
        content: `a business owner (${biz.name}) rewrote their AI crew's draft before sending. Distill the ONE voice lesson the crew should learn, phrasing, tone, length, formality, as a single imperative sentence under 25 words. If the edit teaches nothing about voice (typo fix, changed facts/dates/prices), there is no lesson.

DRAFT:\n${before}\n\nWHAT THE OWNER SENT:\n${after}

Respond with JSON only: {"lesson": "<the single sentence>"} or {"lesson": null} when there is none. No preamble.`,
      }],
    } as any);
    // The model types its answer (the owner's rule 14): a lesson, or null. No word of its reply is read for "none".
    const reply = (((res as any)?.choices?.[0]?.message?.content ?? "") as string).trim();
    let typed: unknown = null;
    try { typed = JSON.parse(reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1)); } catch { return; }
    const got = (typed as { lesson?: unknown } | null)?.lesson;
    const lesson = typeof got === "string" ? got.trim() : "";
    if (!lesson) return;

    const current = voiceProfileOf(biz) ?? {
      tone: ["their own words"], phrasesUse: [], phrasesAvoid: [], audience: "",
      forbiddenClaims: [], signoff: "", lessons: [], updatedAt: new Date().toISOString(),
    };
    // Newest last; every lesson kept.
    const lessons = [...current.lessons, lesson];
    await updateBusiness(biz.id, voiceColumns({ ...current, lessons, updatedAt: new Date().toISOString() }));
  } catch (e: any) {
    console.error("[voiceProfile] lesson capture failed:", e?.message);
  }
}
