/**
 * The decision brief, the last step of a research goal, written from the four before it.
 *
 * WHY THIS EXISTS
 *
 * The research plan's fifth step used to be a paragraph of placeholder: "the research is the
 * crew's job; the decision is the owner's". Live, an owner who had just watched four steps
 * of real, cited work land got that sentence as the conclusion, the one card they had to
 * act on was the only one that said nothing. The evidence was all there and nothing read
 * it back.
 *
 * WHAT A BRIEF IS
 *
 * Analysed bottom-up, communicated top-down, the Minto rule. The four steps are the
 * bottom-up part: demand, the local field, the economics, the requirements, each with its
 * sources. This step is the top-down part, in the shape a decision memo takes:
 *
 *   1. THE ANSWER, first, worth doing / not yet / worth doing if. One line.
 *   2. WHY, at most three reasons, each traced to the step it came from, covering
 *      different ground (demand, competition, money) rather than three angles on one.
 *   3. THE NUMBERS it turns on, what it costs to start, what you could charge, how many a
 *      month covers the setup. Missing is said, never estimated.
 *   4. WHAT'S IN THE WAY, the licence, the kit, the lead time, each with where it applies.
 *   5. WHAT WOULD CHANGE THE ANSWER, the one or two unknowns that would flip it. A brief
 *      that cannot say what would change its mind is an opinion.
 *   6. YOUR NEXT MOVES, the concrete things the crew would do on a yes, so "yes" is a
 *      button rather than a blank page.
 *
 * ⚠️ GROUNDED OR NOTHING, the same rule as the research itself. The model is handed the four
 * stored findings and forbidden to reach past them. A reason it cannot trace to a step is
 * dropped in `parseBrief`, and a brief the model cannot produce falls back to a plain,
 * honest summary of what the steps found, never to the old placeholder.
 */
import { invokeLLM } from "./_core/llm";
import { modelFor } from "./_core/models";
import { extractJsonObject } from "./businessContext";

export type BriefSource = { title: string; url: string; date?: string };

/** One evidence step, as the brief reads it: the prose without its sources block, plus the sources. */
export type BriefEvidence = { n: number; title: string; findings: string; sources: BriefSource[] };

export type Verdict = "go" | "not_yet" | "go_if";

export type DecisionBrief = {
  verdict: Verdict;
  /** One sentence, the answer and the reason that carries it. */
  headline: string;
  /** ≤3, each traced to the evidence step (1–4) it came from. */
  reasons: Array<{ text: string; from: number }>;
  numbers: { setup?: string; price?: string; breakEven?: string };
  blockers: Array<{ text: string; level?: string }>;
  /** ≤2, the unknowns that would flip the verdict. */
  wouldChange: string[];
  /** ≤3, what the crew does on a yes. */
  nextMoves: string[];
  /** How much the evidence can carry: "solid" or "thin". */
  confidence: "solid" | "thin";
  /**
   * ONE line per evidence step, the single most useful thing it found.
   *
   * The result card prints these at reading size. The crew panel had every finding and
   * nobody read it: four steps of eleven-point text beside a summary that said nothing.
   */
  stepSummaries: Array<{ from: number; text: string }>;
  /**
   * ≤4 numbers the decision turns on, each traced to its step, price, break-even, how
   * many nearby do it, a lead time. A number no step found is a missing tile, never a dash.
   */
  tiles: Array<{ value: string; label: string; sub?: string; from: number }>;
};

/**
 * Take a stored research result apart.
 *
 * A `web_research` move stores what `formatFindings` wrote: a lead line, a blank, the
 * findings, a blank, `**Sources**` and one `• title (date): url` line per source (older results: `, url`). The
 * competitor step stores a heading and bullets with no sources block. Both parse here; a
 * result with no sources block simply has none.
 */
export function parseResearchResult(n: number, title: string, result: string | null | undefined): BriefEvidence {
  const raw = (result ?? "").replace(/\r/g, "").trim(); // parse-only: whitespace and line breaks
  const at = raw.indexOf("**Sources**");
  const prose = (at >= 0 ? raw.slice(0, at) : raw).trim();
  const sources: BriefSource[] = [];
  if (at >= 0) {
    for (const line of raw.slice(at).split("\n")) {
      const m = line.match(/^•\s*(.+?)(?:\s+\((\d{4}-\d{2}-\d{2}[^)]*)\))?(?::|\s+—)\s+(https?:\/\/\S+)/); // parse-only: our own research result bullet format and URL syntax
      if (m) sources.push({ title: m[1].trim(), url: m[3].trim(), ...(m[2] ? { date: m[2] } : {}) });
    }
  }
  // Drop the lead line ("Here's what I found on X, and where each part came from."), it is
  // the card's heading, not evidence, and it would be quoted back as a finding.
  const brk = prose.indexOf("\n");
  const findings = brk >= 0 ? prose.slice(brk + 1).trim() : prose;
  return { n, title, findings, sources };
}

const SYSTEM =
  "You write the decision brief at the end of a business owner's research. You are handed four evidence steps the crew already completed, with their sources. " +
  "You reason ONLY from those steps. You never add a fact, a figure, a rule or a competitor that is not in them. " +
  "If the evidence is thin, the brief says so and the verdict is 'not_yet' or 'go_if' with what would settle it. Output STRICT JSON only.";

/** The prompt, pure and exported so the shape is testable without a call. */
export function buildBriefPrompt(
  biz: { name: string; industry?: string | null; address?: string | null },
  topic: string,
  evidence: BriefEvidence[],
): string {
  const steps = evidence
    .map((e) => {
      const src = e.sources.length
        ? `\n  Sources: ${e.sources.map((s) => `${s.title}${s.date ? ` (${s.date})` : ""}: ${s.url}`).join("; ")}`
        : "";
      return `STEP ${e.n}: ${e.title}\n${e.findings || "(nothing usable came back)"}${src}`;
    })
    .join("\n\n");

  return `Business: ${biz.name}${biz.industry ? ` (${biz.industry})` : ""}${biz.address ? `, ${biz.address}` : ""}
The owner asked: "${topic}"

THE EVIDENCE: four steps the crew already completed:

${steps}

Write the brief. Rules:
- "verdict": "go" (worth doing), "not_yet" (the evidence says no, or is too thin to say yes), or "go_if" (worth doing on a condition you name in the headline).
- "headline": ONE sentence, the answer and the reason that carries it, addressed to the owner. Not the verdict's words: the card prints the verdict before it.
- "reasons": at most 3. Each covers DIFFERENT ground, demand, the local field, the money, and carries "from", the step number it came from. Never two reasons from the same angle.
- "numbers": "setup" (what it costs to start), "price" (what customers pay), "breakEven" (how many a month covers the setup), ONLY where a step gave the figure; omit the key otherwise. Quote the figure with its currency.
- "blockers": what step 4 said stands in the way, each with "level" (town / state / country) where it said one. Empty array if it found none.
- "wouldChange": 1 or 2 unknowns that would flip the verdict, the thing you'd want to know next.
- "nextMoves": up to 3 concrete things the crew would do on a yes, in the owner's terms, a page, an offer, a post, a supplier to call. On "not_yet", the one thing that would settle it.
- "confidence": "solid" if steps 1, 3 and 4 each had usable findings with sources; "thin" otherwise.
- "stepSummaries": exactly one per evidence step, "from" = the step number, "text" = the single most useful thing THAT step found, in one sentence with its figures and names. Not a verdict, what it found.
- "tiles": up to 4 numbers the decision turns on, each with "value" (the number, short, "$300–400", "≈15", "2"), "label" (what it is, ≤5 words), "sub" (where it comes from, ≤6 words), "from" (step). ONLY numbers a step actually gave. Fewer tiles is fine; an invented number is not.
- Every field is plain text. No markdown, no bullets inside strings.

Worked example, owner asked "whether I should add a coworking membership", evidence found real local demand, two rivals, $300–400/month rates, a city business licence:
{"verdict":"go_if","headline":"You would need to fill 15 desks, the demand is real and the licence is routine, but two studios in town already sell this at $300–400 a month.","reasons":[{"text":"Sound Urrow reports 200 members and 80% retention on the same model a mile away, so the demand is local, not theoretical.","from":1},{"text":"Two nearby studios already offer it, so you'd be entering a field with prices set, not opening one.","from":2},{"text":"At $300–400 a month against a $4,500 fit-out, the setup pays back inside a quarter with fifteen members.","from":3}],"numbers":{"setup":"$4,500 fit-out (step 3)","price":"$300–400 a month (step 3)","breakEven":"about 15 members for one month (arithmetic from step 3)"},"blockers":[{"text":"Business License Tax Certificate from the city, payment instructions within 5 business days","level":"town"},{"text":"Building permit if you add walls or change the space","level":"town"}],"wouldChange":["Whether the two existing studios are full, a waitlist means room for a third, empty desks mean there isn't.","A real quote for the fit-out; $4,500 is one source's figure."],"nextMoves":["Draft the membership page with the $300 tier and what it includes.","Write the email to your regulars offering the first month at $150.","Call the two studios as a customer and ask about availability."],"confidence":"solid","stepSummaries":[{"from":1,"text":"Demand is local, not theoretical, Sound Urrow reports 200 members and 80% retention on the same model a mile away."},{"from":2,"text":"Two studios in town already sell it: Sound Urrow (4.8★, 60 reviews) and Granary Rooms (4.6★, 120 reviews)."},{"from":3,"text":"Memberships run $300–400 a month locally; a small fit-out is about $4,500, so fifteen members cover it in a month."},{"from":4,"text":"A city Business License Tax Certificate (payment instructions within 5 business days) and a building permit if you change the space, nothing coworking-specific."}],"tiles":[{"value":"$300–400","label":"Monthly membership","sub":"Petaluma rates","from":3},{"value":"≈15","label":"Members to cover setup","sub":"$4,500 ÷ $300","from":3},{"value":"2","label":"Already doing it nearby","sub":"both well reviewed","from":2},{"value":"5 days","label":"Licence lead time","sub":"city tax certificate","from":4}]}

Return STRICT JSON only, in exactly that shape.`;
}

const VERDICTS = new Set<Verdict>(["go", "not_yet", "go_if"]);

/** Parse and vet the model's brief. Exported so the rules are testable without a call. */
export function parseBrief(text: string, evidenceSteps: number[] = [1, 2, 3, 4]): DecisionBrief | null {
  const o = extractJsonObject(text) as Record<string, unknown> | null;
  if (!o) return null;
  const verdict = String(o.verdict ?? "").trim() as Verdict;
  const headline = String(o.headline ?? "").trim().replace(/\s+/g, " "); // parse-only: whitespace and line breaks
  if (!VERDICTS.has(verdict) || headline.length < 10) return null;

  const str = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : ""); // parse-only: whitespace and line breaks
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  const allowed = new Set(evidenceSteps);

  // ⚠️ A reason with no traceable step is dropped, not kept. The whole brief is built on
  // "every claim points at a step you can open"; an untraceable reason is the one line that
  // would break that promise.
  // ⚠️ ONE reason per step. The prompt asks for three reasons on different ground, demand,
  // the local field, the money, and the model still handed back two about competition,
  // one of them filed under the demand step. Each evidence step IS a distinct angle, so
  // "one per step" is the checkable form of "different ground": the first reason a step
  // gets is kept, the rest are dropped.
  const usedStep = new Set<number>();
  const reasons = list(o.reasons)
    .map((r) => {
      const rr = r as Record<string, unknown>;
      const from = Number(rr?.from);
      return { text: str(rr?.text), from };
    })
    .filter((r) => r.text && Number.isInteger(r.from) && allowed.has(r.from))
    .filter((r) => (usedStep.has(r.from) ? false : (usedStep.add(r.from), true)));

  const nums = (o.numbers && typeof o.numbers === "object" ? o.numbers : {}) as Record<string, unknown>;
  const numbers: DecisionBrief["numbers"] = {};
  if (str(nums.setup)) numbers.setup = str(nums.setup);
  if (str(nums.price)) numbers.price = str(nums.price);
  if (str(nums.breakEven)) numbers.breakEven = str(nums.breakEven);

  const blockers = list(o.blockers)
    .map((b) => {
      const bb = b as Record<string, unknown>;
      const level = str(bb?.level);
      return { text: str(bb?.text), ...(level ? { level } : {}) };
    })
    .filter((b) => b.text);

  const wouldChange = list(o.wouldChange).map(str).filter(Boolean);
  const nextMoves = list(o.nextMoves).map(str).filter(Boolean);
  const confidence = str(o.confidence) === "solid" ? "solid" : "thin";

  // One summary per step, in step order, only for steps that exist.
  const summarised = new Set<number>();
  const stepSummaries = list(o.stepSummaries)
    .map((s) => { const ss = s as Record<string, unknown>; return { from: Number(ss?.from), text: str(ss?.text) }; })
    .filter((s) => s.text && Number.isInteger(s.from) && allowed.has(s.from))
    .filter((s) => (summarised.has(s.from) ? false : (summarised.add(s.from), true)))
    .sort((a, b) => a.from - b.from);

  // Tiles: a value and a label are required, the step must exist; every one kept.
  const tiles = list(o.tiles)
    .map((t) => {
      const tt = t as Record<string, unknown>;
      const sub = str(tt?.sub);
      return { value: str(tt?.value), label: str(tt?.label), ...(sub ? { sub } : {}), from: Number(tt?.from) };
    })
    .filter((t) => t.value && t.label && Number.isInteger(t.from) && allowed.has(t.from));

  return { verdict, headline, reasons, numbers, blockers, wouldChange, nextMoves, confidence, stepSummaries, tiles };
}

/**
 * What the result card renders, the brief, plus what only the moves know: each step's
 * title and how many sources it carried, and the move to tick when the owner parks it.
 */
export type ResearchBriefPayload = {
  verdict: Verdict;
  headline: string;
  confidence: "solid" | "thin";
  sourceCount: number;
  tiles: DecisionBrief["tiles"];
  findings: Array<{ n: number; title: string; text: string; sources: number }>;
  wouldChange: string[];
  nextMoves: string[];
  /** The full text brief, for the "read the whole thing" fold. */
  fullText: string;
  /** The decide-step's move id, "Park it" ticks it done. */
  moveId: number | null;
  topic: string;
};

export function briefPayloadFor(
  brief: DecisionBrief,
  moves: Array<{ id?: number; n: number; title: string; result?: string | null }>,
  decideMoveN: number,
  topic: string,
): ResearchBriefPayload {
  const evidence = moves.filter((m) => m.n < decideMoveN).map((m) => parseResearchResult(m.n, m.title, m.result));
  const byN = new Map(evidence.map((e) => [e.n, e]));
  const findings = brief.stepSummaries
    .filter((s) => byN.has(s.from))
    .map((s) => ({ n: s.from, title: byN.get(s.from)!.title, text: s.text, sources: byN.get(s.from)!.sources.length }));
  const decide = moves.find((m) => m.n === decideMoveN);
  return {
    verdict: brief.verdict,
    headline: brief.headline,
    confidence: brief.confidence,
    sourceCount: reportSourcesFrom(moves).filter((s) => s.status === "ok").length,
    tiles: brief.tiles,
    findings,
    wouldChange: brief.wouldChange,
    nextMoves: brief.nextMoves,
    fullText: renderBrief(brief),
    moveId: decide?.id ?? null,
    topic,
  };
}

const VERDICT_LABEL: Record<Verdict, string> = {
  go: "Worth doing",
  not_yet: "Not yet",
  go_if: "Worth doing, on one condition",
};

/**
 * The brief as the card shows it: the verdict line first (the green heading), then the
 * sections, in plain text, the "your move" box renders pre-wrapped text, not markdown, so
 * asterisks would print as asterisks.
 */
export function renderBrief(brief: DecisionBrief): string {
  const lines: string[] = [];
  // The verdict, then the model's headline as written (Improvement 34). A regex used to check
  // whether the headline already opened with the verdict ("Not yet: Not yet worth…"); the
  // prompt's example and field now give a headline without the verdict's words instead.
  lines.push(`${VERDICT_LABEL[brief.verdict]}: ${brief.headline}`);
  lines.push("");
  if (brief.reasons.length) {
    lines.push("WHY");
    for (const r of brief.reasons) lines.push(`• ${r.text} (step ${r.from})`);
    lines.push("");
  }
  const n = brief.numbers;
  if (n.setup || n.price || n.breakEven) {
    lines.push("THE NUMBERS IT TURNS ON");
    if (n.setup) lines.push(`• To start: ${n.setup}`);
    if (n.price) lines.push(`• What customers pay: ${n.price}`);
    if (n.breakEven) lines.push(`• To cover the setup: ${n.breakEven}`);
    lines.push("");
  }
  if (brief.blockers.length) {
    lines.push("WHAT'S IN THE WAY");
    for (const b of brief.blockers) lines.push(`• ${b.text}${b.level ? `: ${b.level}` : ""}`);
    lines.push("");
  }
  if (brief.wouldChange.length) {
    lines.push("WHAT WOULD CHANGE THE ANSWER");
    for (const w of brief.wouldChange) lines.push(`• ${w}`);
    lines.push("");
  }
  if (brief.nextMoves.length) {
    lines.push(brief.verdict === "not_yet" ? "WHAT WOULD SETTLE IT" : "IF YOU SAY YES, I'LL");
    for (const m of brief.nextMoves) lines.push(`• ${m}`);
    lines.push("");
  }
  lines.push(
    brief.confidence === "thin"
      ? "The evidence behind this is thin, treat it as a first read, not a verdict. Each step's sources are in the panel on the right."
      : "Every line above points at one of the four steps on the right, and each of those carries its sources.",
  );
  return lines.join("\n").trim();
}

/**
 * "What I checked" for a research run, the sites the crew actually read.
 *
 * The acting plans list the Google listing, the customer list and the website, because
 * those are what their verdicts rest on. A research verdict rests on the open web, so its
 * rail lists the sources across the four steps, one line each, deduplicated by URL. Every
 * source is listed.
 */
export function reportSourcesFrom(
  moves: Array<{ n: number; title: string; result?: string | null }>,
): Array<{ name: string; found: string; status: "ok" | "empty" }> {
  const seen = new Set<string>();
  const out: Array<{ name: string; found: string; status: "ok" | "empty" }> = [];
  for (const m of moves) {
    for (const s of parseResearchResult(m.n, m.title, m.result).sources) {
      const key = s.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "").toLowerCase(); // parse-only: URL syntax
      if (seen.has(key)) continue;
      seen.add(key);
      let host = s.url;
      try { host = new URL(s.url).hostname.replace(/^www\./, ""); } catch { /* keep the raw url */ } // parse-only: URL syntax
      out.push({ name: s.title, found: `${host}${s.date ? ` · ${s.date}` : ""}`, status: "ok" });
    }
  }
  return out.length ? out : [{ name: "The open web", found: "no sources survived the filters", status: "empty" }];
}

/** Compose the brief. Returns the rendered text; never throws into the turn. When the model
 *  call fails or its reply is not a usable brief, the text is the direct error. */
export async function composeResearchBrief(
  biz: { name: string; industry?: string | null; address?: string | null },
  topic: string,
  evidence: BriefEvidence[],
): Promise<{ text: string; brief: DecisionBrief | null }> {
  try {
    const resp = await invokeLLM({ factsOnly: true,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: buildBriefPrompt(biz, topic, evidence) },
      ],
      model: modelFor.brain() || undefined,
      response_format: { type: "json_object" },
    } as never);
    const msg = (resp as { choices?: Array<{ message?: { content?: string; reasoning?: string } }> }).choices?.[0]?.message;
    const text = (msg?.content ?? "").trim();
    const brief = parseBrief(text, evidence.map((e) => e.n));
    if (!brief) {
      const error = `The brief was not written: the model's reply was not a usable brief: ${text.slice(0, 200) || "(empty reply)"}`;
      console.warn(`[researchBrief] ${error}`);
      return { text: error, brief: null };
    }
    console.log(`[researchBrief] ${brief.verdict} · ${brief.reasons.length} reason(s) · ${brief.blockers.length} blocker(s) · ${brief.confidence}`);
    return { text: renderBrief(brief), brief };
  } catch (e) {
    const error = `The brief was not written: ${(e as { message?: string })?.message ?? String(e)}`;
    console.error(`[researchBrief] ${error}`);
    return { text: error, brief: null };
  }
}
