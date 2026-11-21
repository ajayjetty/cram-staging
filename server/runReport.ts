/**
 * One report card for a whole goal run.
 *
 * WHY THIS EXISTS
 *
 * A six-step run wrote six answer cards. Each one opened with its own prose, closed with
 * its own "want me to carry on?", and carried its own offers, six conversations about a
 * plan the owner had already agreed to once, by pressing Start. Somewhere in the middle of
 * that was the actual work, and no single place said what the run had done.
 *
 * A run is one piece of work. It reports once, the way a person would: here is what I got
 * done, here is what is waiting on you, here is what I could not do alone.
 *
 * The crew rail on the right does the accounting, every step, who owned it, what came of
 * it, so the prose can stay prose instead of turning into a status table.
 */
import { invokeLLM } from "./_core/llm";
import { modelFor } from "./_core/models";
import type { MissionState } from "./missions";
import { renderBrief, type DecisionBrief } from "./researchBrief";
import { isTurnCard, type TurnCard } from "../shared/cards";
import { anyCapability } from "./capabilities/registry";

/** A row the client's CrewWork panel renders, see client/src/components/CrewWork.tsx. */
export type ReportStep = {
  n: number;
  title: string;
  /** "now" = done, "owner" = needs the owner, "next" = never reached. */
  state: "now" | "owner" | "next" | "running";
  /** The crew member who owned this move, so the panel shows the right face without a link. */
  agentType?: string | null;
  evidence?: string;
  /**
   * The full instruction for a step that needs the owner, when it runs to more than a line.
   *
   * A research goal's final step is a decision brief, a verdict, three reasons, the numbers,
   * the blockers. `evidence` is one line and renders in small green type; a brief crammed
   * into it was unreadable, which is how the one card the owner had to act on came to look
   * like the weakest. The client draws `how` in the boxed, pre-wrapped "your move" panel.
   */
  how?: string;
  /** The box's label, "How to do it" by default; a brief says "The brief". */
  howLabel?: string;
  artifacts?: Array<{ label: string; link?: string; cta?: string }>;
  /** The step's result card (shared/cards.ts), when its action produced one. */
  card?: TurnCard;
};

export type RunReport = { prose: string; steps: ReportStep[] };

/** Map a move's status to the badge the crew panel shows. */
function stateFor(status: string): ReportStep["state"] {
  if (status === "done") return "now";
  if (status === "blocked" || status === "skipped") return "owner";
  return "next";
}

/**
 * Build the rows. Deterministic, every line traces to a real move and its stored result,
 * so the panel can never claim something the run did not do.
 */
/**
 * Where a move's output can be opened, or undefined (competitor analysis / owner steps): the first action whose declaration
 * says where its work opens with the run report's words (its `page.opens`, server/capabilities/define.ts).
 * `run_competitor_analysis` declares none on purpose: its whole result is the bullets shown in the box, and no page lists
 * rivals, so an "Open" there was a dead end.
 */
function produced(actions: string[] | null): { link: string; label: string } | undefined {
  for (const a of actions ?? []) {
    const page = anyCapability(a)?.page;
    if (page?.opens) return { link: page.link, label: page.opens };
  }
  return undefined;
}

export function reportSteps(state: MissionState): ReportStep[] {
  return state.moves.map((m) => {
    const result = (m.result ?? "").trim();
    // A result is written as a HEADING, then (optionally) a blank line and a detailed BODY.
    // The heading is the one-line green summary; the body is the black-and-white detail card.
    // Splitting them is what stops the two from being the SAME text shown twice.
    const brk = result.indexOf("\n");
    const heading = (brk >= 0 ? result.slice(0, brk) : result).trim();
    const body = (brk >= 0 ? result.slice(brk + 1) : "").trim();
    const dest = produced(m.actionNames);

    // The detail box carries the BODY (e.g. competitor bullets) when there is one, with an
    // "Open" only if the work also has a home. With no body, it's a plain "Open" row to that
    // home. A step with neither (competitor analysis) gets no box: no duplicate, no dead link.
    let artifacts: ReportStep["artifacts"];
    if (body) artifacts = [{ label: body, link: dest?.link, cta: dest?.link ? "Open" : undefined }];
    else if (dest) artifacts = [{ label: dest.label, link: dest.link, cta: "Open" }];
    else artifacts = undefined;

    // A blocked move's reason splits the same way a result does: first line is what the
    // owner sees at a glance, the rest is the instruction they open. One-line reasons
    // ("Waiting for you to approve the send.") have no rest and render exactly as before.
    // A research brief lives in its own typed columns and lines (missions.ts briefOf; step 6): the reason is its
    // one-line verdict, and the body is rendered from the structure. Any other multi-line
    // reason splits on its first newline.
    const brief = state.briefs?.[m.id];
    const reason = (m.blockedReason ?? "").trim();
    const rbrk = reason.indexOf("\n");
    const reasonHead = brief?.headline ? reason || renderBrief(brief).split("\n")[0] : (rbrk >= 0 ? reason.slice(0, rbrk) : reason).trim();
    const reasonBody = brief?.headline
      ? renderBrief(brief).split("\n").slice(1).join("\n").trim()
      : (rbrk >= 0 ? reason.slice(rbrk + 1) : "").trim();
    // A brief by its own typed column only, never by the reason's opening words (the owner's rule 14, 10-16).
    const isBrief = !!brief?.headline;

    return {
      n: m.n,
      title: m.title,
      // Attribution comes from the move's own agent now, not the artifact's route, so a step
      // with no link (an analysis step) still shows Theo/Maya, not a default to Jett.
      agentType: m.agentType ?? null,
      artifacts,
      // A stored result means the work happened, whatever the status column lags at.
      state: result ? "now" : stateFor(m.status),
      evidence: heading || reasonHead || undefined,
      ...(!result && reasonBody ? { how: reasonBody, howLabel: isBrief ? "The brief" : undefined } : {}),
      ...(isTurnCard((m as { card?: unknown }).card) ? { card: (m as { card?: unknown }).card as TurnCard } : {}),
    };
  });
}


/**
 * The conversational half.
 *
 * Grounded strictly in what the moves record: the model is given the titles and the stored
 * results and told to report them, never to embellish. A failed or empty call is said as it is,
 * with its error (the owner, 10-05: no stand-in written by code in its place).
 */
export async function composeRunReport(
  state: MissionState,
  businessName: string,
  opts: { research?: boolean } = {},
): Promise<RunReport> {
  const steps = reportSteps(state);
  const ledger = state.moves
    .map((m) => {
      // ⚠️ Spell out the NEGATIVE cases. "not reached" was too soft: the model read a bare
      // step title next to it and reported the step as accomplished, claiming a Google
      // Business profile had been set up when nothing had touched it. A ledger line has to
      // be impossible to mistake for a result.
      const reason = m.blockedReason ?? "";
      // ⚠️ Three different kinds of "blocked", and the model must not confuse them. A send
      // held for approval WAS written. A research brief WAS written. An owner's own step
      // was NOT, live, "Pricing page / offer clarity pass" (the owner's conversion audit)
      // was labelled "WRITTEN AND WAITING ON THE OWNER'S APPROVAL" and the report told the
      // owner it needed their approval on "the rewritten pricing page". Nothing was written.
      // The kind is the move's own typed blockKind (missions.blockMove), never the reason's words (g10c).
      const heldSend = m.blockKind === "approval" || (m.actionNames?.length ?? 0) > 0;
      const outcome = m.status === "done"
        ? (/* rule4-ok: the step's status is done; the outcome word is that status */ m.result ?? "done")
        : m.status === "blocked"
          // A research run's blocked step is the decision brief, not a send awaiting approval.
          ? (m.blockKind === "brief"
              ? `THE BRIEF, waiting on the owner's decision:\n${reason}`
              : heldSend
                ? `WRITTEN AND WAITING ON THE OWNER'S APPROVAL: ${reason || "needs approval"}`
                : `NOT DONE: THE OWNER'S OWN STEP, nothing was written or changed by the crew: ${reason || "needs the owner"}`)
          : m.status === "skipped"
            ? "NOT DONE: the crew could not finish this without the owner"
            : "NOT DONE: nothing was produced for this step";
      return `${m.n}. ${m.title}: ${outcome}`;
    })
    .join("\n");

  // A research run is reported as a research run: the verdict first, then what carries it
  // and what stands in its way, then where the rest is. The acting-plan prompt below leads
  // with "what you MADE", and a research run made nothing, applied to it, that prompt
  // produced "I dug into X and outlined the information you'll need", which says nothing.
  // say-ok: an instruction to the model, not words to him
  const RESEARCH_SYSTEM = `You are Jett, the account manager, telling a business owner what your crew found when it researched a question for them.

Write TWO OR THREE short sentences, out loud, first person singular. The last step in the ledger is THE BRIEF: the crew's verdict, waiting on the owner's decision.

Say, in this order:
- the verdict, in your own words, "worth doing", "not yet", or "worth doing if…", with the ONE reason that carries it
- the ONE thing most in the way, in half a sentence, if the brief names one
- then point them on: the full brief is on the card below, and every step's sources are in the panel on the right

RULES:
- Use ONLY the ledger. Never add a fact, a figure or a name that isn't in it.
- If the brief says the evidence is thin, say so plainly, don't firm it up.
- No headings, no bullets. Prose. Don't say "leverage", "insights", "comprehensive" or "I've outlined".
- Under 70 words.`;

  try {
    const resp = await invokeLLM({ factsOnly: true,
      messages: [
        {
          role: "system",
          // say-ok: an instruction to the model, not words to him
          content: opts.research ? RESEARCH_SYSTEM : `You are Jett, the account manager, telling a business owner what your crew just got done on their goal.

Write TWO OR THREE short sentences, out loud, the way you'd actually say it to them. Warm, first person SINGULAR: "I measured…", "I drafted…", "I couldn't…". NEVER "We've drafted" or "The crew has completed", that reads like a corporate status update, and this is you talking to a person you work for.

⚠️ The full step-by-step, every check, every number, every step's outcome, is in the crew panel right next to this. So DON'T recap the list. Say the human summary, then point them to it: something like "the step-by-step's on the right" or "the details are in the crew panel". Vary the wording; never the same sentence twice.

Cover, in this order, only where there's something to say:
- the headline: what you MADE or CHANGED: the offer, the page, the email, the post, named as the owner would name them ("I set up the daytime rate, built it a page and wrote the email to your regulars")
- the ONE thing waiting on their yes, named
- anything you genuinely couldn't do, in half a sentence, and why it's theirs

⚠️ LEAD WITH WHAT YOU MADE, not with what you looked at. Research steps (measuring visibility,
mapping competitors, finding nearby businesses) are the REASON the made things are what they
are, they are context, never the headline. Live, a run that produced an offer, a page and an
email opened with "I checked who else pops up when someone searches" and never mentioned any
of the three: the owner reads that as a crew that spent an hour looking and building nothing.

RULES:
- Use ONLY the ledger. A line marked NOT DONE means NOTHING happened on that step, never describe it as achieved, set up or created. Say plainly you couldn't, and that it's theirs to do.
- No headings, no bullets, no numbered lists. Prose.
- Don't say "growth strategy", "leverage", "synergy", "online presence", or "I've set in motion".
- Don't offer to do more and don't ask a question, the panel lists what's left.
- Under 55 words. Shorter is better.`,
        },
        {
          role: "user",
          content: `Business: ${businessName}\nGoal: "${state.mission.title}"\n\nWhat happened, step by step:\n${ledger}\n\nReport back.`,
        },
      ],
      model: modelFor.brain() || undefined,
    });
    const msg = resp.choices?.[0]?.message as { content?: string; reasoning?: string } | undefined;
    const text = (msg?.content ?? "").trim();
    return { prose: cleanReport(text) || "The report came back empty: the AI wrote nothing for it.", steps };
  } catch (e: unknown) {
    const why = (e as { message?: string })?.message ?? String(e);
    console.error("[runReport] compose failed:", why);
    return { prose: `The report could not be written. The error: ${why}`, steps };
  }
}

/** Strip the shapes the prompt forbids but a model produces anyway. */
export function cleanReport(raw: string): string {
  let t = (raw ?? "").trim();
  if (!t) return "";
  t = t.replace(/^#{1,6}\s*/gm, ""); // parse-only: markdown syntax
  t = t.replace(/^\s*[-*•]\s+/gm, ""); // parse-only: markdown syntax
  t = t.replace(/^\s*\d+[.)]\s+/gm, ""); // parse-only: markdown syntax
  t = t.replace(/\n{3,}/g, "\n\n").trim(); // parse-only: whitespace and line breaks
  return t.length >= 30 ? t : "";
}
